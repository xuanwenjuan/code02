package storage

import (
	"fmt"
	"sort"
	"sync"
	"time"

	"github.com/ebpf-grpc-trace/pkg/model"
)

type Storage struct {
	mu           sync.RWMutex
	traces       map[string]*model.Trace
	serviceMap   map[string]int
	edgeMap      map[string]*edgeData
	spanVersions map[string]int64
}

type edgeData struct {
	count        int
	totalLatency int64
	crossNode    bool
}

func NewStorage() *Storage {
	return &Storage{
		traces:       make(map[string]*model.Trace),
		serviceMap:   make(map[string]int),
		edgeMap:      make(map[string]*edgeData),
		spanVersions: make(map[string]int64),
	}
}

func (s *Storage) AddSpan(span *model.Span) {
	if span == nil || span.TraceID == "" {
		return
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	s.addSpanInternal(span, "")
}

func (s *Storage) AddSpanFromPeer(span *model.Span, sourceNode string) {
	if span == nil || span.TraceID == "" {
		return
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	s.addSpanInternal(span, sourceNode)
}

func (s *Storage) addSpanInternal(span *model.Span, sourceNode string) {
	trace, exists := s.traces[span.TraceID]
	if !exists {
		trace = &model.Trace{
			TraceID: span.TraceID,
			Spans:   make([]model.Span, 0),
			Nodes:   make([]string, 0),
		}
		s.traces[span.TraceID] = trace
	}

	spanKey := fmt.Sprintf("%s:%s", span.TraceID, span.SpanID)
	if existing, ok := s.spanVersions[spanKey]; ok {
		currentVersion := span.StartTime.UnixNano()
		if currentVersion <= existing {
			return
		}
	}

	s.spanVersions[spanKey] = span.StartTime.UnixNano()

	updated := false
	for i, existing := range trace.Spans {
		if existing.SpanID == span.SpanID {
			if existing.EndTime.IsZero() && !span.EndTime.IsZero() {
				trace.Spans[i] = *span
				updated = true
			} else if span.CollectedBy != "" && existing.CollectedBy == "" {
				trace.Spans[i] = *span
				updated = true
			} else if span.SourceK8s.NodeName != "" && existing.SourceK8s.NodeName == "" {
				trace.Spans[i] = *span
				updated = true
			}
			break
		}
	}
	if !updated {
		trace.Spans = append(trace.Spans, *span)
	}

	if span.SourceK8s.NodeName != "" {
		found := false
		for _, n := range trace.Nodes {
			if n == span.SourceK8s.NodeName {
				found = true
				break
			}
		}
		if !found {
			trace.Nodes = append(trace.Nodes, span.SourceK8s.NodeName)
		}
	}
	if span.DestK8s.NodeName != "" {
		found := false
		for _, n := range trace.Nodes {
			if n == span.DestK8s.NodeName {
				found = true
				break
			}
		}
		if !found {
			trace.Nodes = append(trace.Nodes, span.DestK8s.NodeName)
		}
	}

	serviceKey := span.Service
	if span.SourceK8s.Namespace != "" {
		serviceKey = fmt.Sprintf("%s/%s", span.SourceK8s.Namespace, span.Service)
	}
	if span.Service != "" {
		s.serviceMap[serviceKey]++
	}

	if span.ParentSpanID != "" {
		parent := s.findParentService(trace, span.ParentSpanID)
		if parent != "" && parent != serviceKey {
			key := fmt.Sprintf("%s->%s", parent, serviceKey)
			if _, ok := s.edgeMap[key]; !ok {
				s.edgeMap[key] = &edgeData{}
			}
			s.edgeMap[key].count++
			s.edgeMap[key].totalLatency += span.Duration

			crossNode := false
			parentSpan := s.findSpan(trace, span.ParentSpanID)
			if parentSpan != nil {
				crossNode = isCrossNodeSpan(parentSpan, span)
			}
			s.edgeMap[key].crossNode = s.edgeMap[key].crossNode || crossNode
		}
	}

	s.updateRootSpan(trace)
	s.updateCrossNodeFlag(trace)
}

func isCrossNodeSpan(parent, child *model.Span) bool {
	parentNode := parent.SourceK8s.NodeName
	if parentNode == "" {
		parentNode = parent.CollectedBy
	}
	childNode := child.SourceK8s.NodeName
	if childNode == "" {
		childNode = child.CollectedBy
	}
	if parentNode == "" || childNode == "" {
		return false
	}
	return parentNode != childNode
}

func (s *Storage) findSpan(trace *model.Trace, spanID string) *model.Span {
	for i := range trace.Spans {
		if trace.Spans[i].SpanID == spanID {
			return &trace.Spans[i]
		}
	}
	return nil
}

func (s *Storage) findParentService(trace *model.Trace, parentSpanID string) string {
	for _, span := range trace.Spans {
		if span.SpanID == parentSpanID {
			if span.SourceK8s.Namespace != "" {
				return fmt.Sprintf("%s/%s", span.SourceK8s.Namespace, span.Service)
			}
			return span.Service
		}
	}
	return ""
}

func (s *Storage) updateRootSpan(trace *model.Trace) {
	if len(trace.Spans) == 0 {
		return
	}

	sort.Slice(trace.Spans, func(i, j int) bool {
		return trace.Spans[i].StartTime.Before(trace.Spans[j].StartTime)
	})

	for i := range trace.Spans {
		if trace.Spans[i].ParentSpanID == "" {
			trace.RootSpan = &trace.Spans[i]
			break
		}
	}

	if trace.RootSpan == nil && len(trace.Spans) > 0 {
		trace.RootSpan = &trace.Spans[0]
	}
}

func (s *Storage) updateCrossNodeFlag(trace *model.Trace) {
	if len(trace.Nodes) > 1 {
		trace.CrossNode = true
		return
	}

	nodeSet := make(map[string]bool)
	for _, span := range trace.Spans {
		node := span.SourceK8s.NodeName
		if node == "" {
			node = span.CollectedBy
		}
		if node != "" {
			nodeSet[node] = true
		}
	}
	trace.CrossNode = len(nodeSet) > 1

	if trace.CrossNode {
		for node := range nodeSet {
			found := false
			for _, n := range trace.Nodes {
				if n == node {
					found = true
					break
				}
			}
			if !found {
				trace.Nodes = append(trace.Nodes, node)
			}
		}
	}
}

func (s *Storage) GetTrace(traceID string) (*model.Trace, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	trace, exists := s.traces[traceID]
	if !exists {
		return nil, fmt.Errorf("trace %s not found", traceID)
	}

	result := &model.Trace{
		TraceID:   trace.TraceID,
		Spans:     make([]model.Span, len(trace.Spans)),
		RootSpan:  nil,
		CrossNode: trace.CrossNode,
		Nodes:     make([]string, len(trace.Nodes)),
	}
	copy(result.Spans, trace.Spans)
	copy(result.Nodes, trace.Nodes)

	for i := range result.Spans {
		if trace.RootSpan != nil && result.Spans[i].SpanID == trace.RootSpan.SpanID {
			result.RootSpan = &result.Spans[i]
			break
		}
	}

	return result, nil
}

func (s *Storage) GetTopology() *model.Topology {
	s.mu.RLock()
	defer s.mu.RUnlock()

	topology := &model.Topology{
		Nodes: make([]model.TopologyNode, 0, len(s.serviceMap)),
		Edges: make([]model.TopologyEdge, 0, len(s.edgeMap)),
	}

	for service, count := range s.serviceMap {
		node := model.TopologyNode{
			Service: service,
			Count:   count,
		}
		topology.Nodes = append(topology.Nodes, node)
	}

	sort.Slice(topology.Nodes, func(i, j int) bool {
		return topology.Nodes[i].Count > topology.Nodes[j].Count
	})

	for key, data := range s.edgeMap {
		parts := splitEdgeKey(key)
		if len(parts) != 2 {
			continue
		}
		avgLatency := int64(0)
		if data.count > 0 {
			avgLatency = data.totalLatency / int64(data.count)
		}
		topology.Edges = append(topology.Edges, model.TopologyEdge{
			From:       parts[0],
			To:         parts[1],
			Count:      data.count,
			AvgLatency: avgLatency,
			CrossNode:  data.crossNode,
		})
	}

	sort.Slice(topology.Edges, func(i, j int) bool {
		return topology.Edges[i].Count > topology.Edges[j].Count
	})

	return topology
}

func (s *Storage) ListTraces(limit, offset int) []*model.Trace {
	s.mu.RLock()
	defer s.mu.RUnlock()

	traces := make([]*model.Trace, 0, len(s.traces))
	for _, trace := range s.traces {
		t := &model.Trace{
			TraceID:   trace.TraceID,
			Spans:     make([]model.Span, len(trace.Spans)),
			RootSpan:  nil,
			CrossNode: trace.CrossNode,
			Nodes:     make([]string, len(trace.Nodes)),
		}
		copy(t.Spans, trace.Spans)
		copy(t.Nodes, trace.Nodes)
		for i := range t.Spans {
			if trace.RootSpan != nil && t.Spans[i].SpanID == trace.RootSpan.SpanID {
				t.RootSpan = &t.Spans[i]
				break
			}
		}
		traces = append(traces, t)
	}

	sort.Slice(traces, func(i, j int) bool {
		if traces[i].RootSpan == nil {
			return false
		}
		if traces[j].RootSpan == nil {
			return true
		}
		return traces[i].RootSpan.StartTime.After(traces[j].RootSpan.StartTime)
	})

	if offset >= len(traces) {
		return []*model.Trace{}
	}

	end := offset + limit
	if end > len(traces) {
		end = len(traces)
	}

	return traces[offset:end]
}

func (s *Storage) ListCrossNodeTraces(limit, offset int) []*model.Trace {
	s.mu.RLock()
	defer s.mu.RUnlock()

	traces := make([]*model.Trace, 0)
	for _, trace := range s.traces {
		if !trace.CrossNode {
			continue
		}
		t := &model.Trace{
			TraceID:   trace.TraceID,
			Spans:     make([]model.Span, len(trace.Spans)),
			RootSpan:  nil,
			CrossNode: trace.CrossNode,
			Nodes:     make([]string, len(trace.Nodes)),
		}
		copy(t.Spans, trace.Spans)
		copy(t.Nodes, trace.Nodes)
		for i := range t.Spans {
			if trace.RootSpan != nil && t.Spans[i].SpanID == trace.RootSpan.SpanID {
				t.RootSpan = &t.Spans[i]
				break
			}
		}
		traces = append(traces, t)
	}

	sort.Slice(traces, func(i, j int) bool {
		return traces[i].RootSpan.StartTime.After(traces[j].RootSpan.StartTime)
	})

	if offset >= len(traces) {
		return []*model.Trace{}
	}

	end := offset + limit
	if end > len(traces) {
		end = len(traces)
	}

	return traces[offset:end]
}

func (s *Storage) GetNodeTopology() map[string]interface{} {
	s.mu.RLock()
	defer s.mu.RUnlock()

	nodeMap := make(map[string]*nodeInfo)

	for _, trace := range s.traces {
		for _, span := range trace.Spans {
			nodeName := span.SourceK8s.NodeName
			if nodeName == "" {
				nodeName = span.CollectedBy
			}
			if nodeName == "" {
				continue
			}

			if _, ok := nodeMap[nodeName]; !ok {
				nodeMap[nodeName] = &nodeInfo{
					Services: make(map[string]int),
				}
			}
			nodeMap[nodeName].SpanCount++

			svc := span.Service
			if span.SourceK8s.Namespace != "" {
				svc = fmt.Sprintf("%s/%s", span.SourceK8s.Namespace, span.Service)
			}
			if svc != "" {
				nodeMap[nodeName].Services[svc]++
			}
		}
	}

	nodes := make([]map[string]interface{}, 0, len(nodeMap))
	for name, info := range nodeMap {
		services := make([]map[string]interface{}, 0)
		for svc, count := range info.Services {
			services = append(services, map[string]interface{}{
				"service": svc,
				"count":   count,
			})
		}
		nodes = append(nodes, map[string]interface{}{
			"node_name":  name,
			"span_count": info.SpanCount,
			"services":   services,
		})
	}

	return map[string]interface{}{
		"nodes": nodes,
		"total": len(nodes),
	}
}

type nodeInfo struct {
	SpanCount int
	Services  map[string]int
}

func (s *Storage) GetSpansSince(version int64, limit int) []model.SyncSpan {
	s.mu.RLock()
	defer s.mu.RUnlock()

	spans := make([]model.SyncSpan, 0, limit)
	for _, trace := range s.traces {
		for _, span := range trace.Spans {
			spanVer := span.StartTime.UnixNano()
			if spanVer > version {
				spans = append(spans, model.SyncSpan{
					Span:       span,
					SourceNode: span.CollectedBy,
					Version:    spanVer,
				})
				if len(spans) >= limit {
					return spans
				}
			}
		}
	}

	sort.Slice(spans, func(i, j int) bool {
		return spans[i].Version < spans[j].Version
	})

	return spans
}

func (s *Storage) GetAllSpanVersions() map[string]int64 {
	s.mu.RLock()
	defer s.mu.RUnlock()

	result := make(map[string]int64, len(s.spanVersions))
	for k, v := range s.spanVersions {
		result[k] = v
	}
	return result
}

func (s *Storage) CleanupOldTraces(maxAge time.Duration) {
	s.mu.Lock()
	defer s.mu.Unlock()

	cutoff := time.Now().Add(-maxAge)

	for traceID, trace := range s.traces {
		if trace.RootSpan != nil && trace.RootSpan.StartTime.Before(cutoff) {
			for _, span := range trace.Spans {
				serviceKey := span.Service
				if span.SourceK8s.Namespace != "" {
					serviceKey = fmt.Sprintf("%s/%s", span.SourceK8s.Namespace, span.Service)
				}
				if serviceKey != "" {
					s.serviceMap[serviceKey]--
					if s.serviceMap[serviceKey] <= 0 {
						delete(s.serviceMap, serviceKey)
					}
				}
				spanKey := fmt.Sprintf("%s:%s", span.TraceID, span.SpanID)
				delete(s.spanVersions, spanKey)
			}
			delete(s.traces, traceID)
		}
	}
}

func splitEdgeKey(key string) []string {
	for i := 0; i < len(key); i++ {
		if key[i] == '-' && i+1 < len(key) && key[i+1] == '>' {
			return []string{key[:i], key[i+2:]}
		}
	}
	return nil
}
