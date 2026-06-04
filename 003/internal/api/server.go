package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/gorilla/mux"

	"github.com/ebpf-grpc-trace/internal/storage"
	"github.com/ebpf-grpc-trace/pkg/model"
)

type Server struct {
	store   *storage.Storage
	router  *mux.Router
	address string
}

type APIResponse struct {
	Success bool        `json:"success"`
	Data    interface{} `json:"data,omitempty"`
	Error   string      `json:"error,omitempty"`
}

func NewServer(store *storage.Storage, address string) *Server {
	s := &Server{
		store:   store,
		address: address,
		router:  mux.NewRouter(),
	}
	s.routes()
	return s
}

func (s *Server) routes() {
	api := s.router.PathPrefix("/api/v1").Subrouter()

	api.HandleFunc("/health", s.handleHealth).Methods("GET")
	api.HandleFunc("/traces", s.handleListTraces).Methods("GET")
	api.HandleFunc("/traces/{trace_id}", s.handleGetTrace).Methods("GET")
	api.HandleFunc("/traces/cross-node", s.handleListCrossNodeTraces).Methods("GET")
	api.HandleFunc("/topology", s.handleGetTopology).Methods("GET")
	api.HandleFunc("/topology/nodes", s.handleGetNodeTopology).Methods("GET")
	api.HandleFunc("/services", s.handleListServices).Methods("GET")
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	sendResponse(w, http.StatusOK, APIResponse{
		Success: true,
		Data: map[string]string{
			"status": "ok",
		},
	})
}

func (s *Server) handleListTraces(w http.ResponseWriter, r *http.Request) {
	limit := 20
	offset := 0

	if l := r.URL.Query().Get("limit"); l != "" {
		if parsed, err := strconv.Atoi(l); err == nil && parsed > 0 && parsed <= 100 {
			limit = parsed
		}
	}

	if o := r.URL.Query().Get("offset"); o != "" {
		if parsed, err := strconv.Atoi(o); err == nil && parsed >= 0 {
			offset = parsed
		}
	}

	traces := s.store.ListTraces(limit, offset)
	sendResponse(w, http.StatusOK, APIResponse{
		Success: true,
		Data: map[string]interface{}{
			"traces": traces,
			"total":  len(traces),
			"limit":  limit,
			"offset": offset,
		},
	})
}

func (s *Server) handleGetTrace(w http.ResponseWriter, r *http.Request) {
	vars := mux.Vars(r)
	traceID := vars["trace_id"]

	if traceID == "" {
		sendError(w, http.StatusBadRequest, "trace_id is required")
		return
	}

	trace, err := s.store.GetTrace(traceID)
	if err != nil {
		if strings.Contains(err.Error(), "not found") {
			sendError(w, http.StatusNotFound, err.Error())
		} else {
			sendError(w, http.StatusInternalServerError, err.Error())
		}
		return
	}

	callChain := buildCallChain(trace)
	crossNodeDetail := buildCrossNodeDetail(trace)

	sendResponse(w, http.StatusOK, APIResponse{
		Success: true,
		Data: map[string]interface{}{
			"trace":             trace,
			"call_chain":        callChain,
			"cross_node_detail": crossNodeDetail,
		},
	})
}

func (s *Server) handleListCrossNodeTraces(w http.ResponseWriter, r *http.Request) {
	limit := 20
	offset := 0

	if l := r.URL.Query().Get("limit"); l != "" {
		if parsed, err := strconv.Atoi(l); err == nil && parsed > 0 && parsed <= 100 {
			limit = parsed
		}
	}

	if o := r.URL.Query().Get("offset"); o != "" {
		if parsed, err := strconv.Atoi(o); err == nil && parsed >= 0 {
			offset = parsed
		}
	}

	traces := s.store.ListCrossNodeTraces(limit, offset)
	sendResponse(w, http.StatusOK, APIResponse{
		Success: true,
		Data: map[string]interface{}{
			"traces":     traces,
			"total":      len(traces),
			"limit":      limit,
			"offset":     offset,
			"cross_node": true,
		},
	})
}

func (s *Server) handleGetTopology(w http.ResponseWriter, r *http.Request) {
	topology := s.store.GetTopology()
	sendResponse(w, http.StatusOK, APIResponse{
		Success: true,
		Data:    topology,
	})
}

func (s *Server) handleGetNodeTopology(w http.ResponseWriter, r *http.Request) {
	nodeTopology := s.store.GetNodeTopology()
	sendResponse(w, http.StatusOK, APIResponse{
		Success: true,
		Data:    nodeTopology,
	})
}

func (s *Server) handleListServices(w http.ResponseWriter, r *http.Request) {
	topology := s.store.GetTopology()

	services := make([]map[string]interface{}, 0, len(topology.Nodes))
	for _, node := range topology.Nodes {
		services = append(services, map[string]interface{}{
			"service":   node.Service,
			"namespace": node.Namespace,
			"node_name": node.NodeName,
			"count":     node.Count,
		})
	}

	sendResponse(w, http.StatusOK, APIResponse{
		Success: true,
		Data: map[string]interface{}{
			"services": services,
			"total":    len(services),
		},
	})
}

func buildCallChain(trace *model.Trace) []map[string]interface{} {
	if trace == nil || len(trace.Spans) == 0 {
		return nil
	}

	spanMap := make(map[string]*model.Span)
	childrenMap := make(map[string][]*model.Span)

	for i := range trace.Spans {
		span := &trace.Spans[i]
		spanMap[span.SpanID] = span
		if span.ParentSpanID != "" {
			childrenMap[span.ParentSpanID] = append(childrenMap[span.ParentSpanID], span)
		}
	}

	var callChain []map[string]interface{}
	visited := make(map[string]bool)

	var root *model.Span
	if trace.RootSpan != nil {
		root = spanMap[trace.RootSpan.SpanID]
	} else {
		for _, span := range trace.Spans {
			if span.ParentSpanID == "" {
				root = span
				break
			}
		}
	}

	if root != nil {
		callChain = append(callChain, buildCallNode(root, spanMap, childrenMap, visited, 0))
	}

	return callChain
}

func buildCallNode(span *model.Span, spanMap map[string]*model.Span,
	childrenMap map[string][]*model.Span, visited map[string]bool, depth int) map[string]interface{} {

	if span == nil || visited[span.SpanID] {
		return nil
	}
	visited[span.SpanID] = true

	node := map[string]interface{}{
		"span_id":     span.SpanID,
		"service":     span.Service,
		"method":      span.Method,
		"duration_ns": span.Duration,
		"status":      span.Status,
		"source_addr": span.SourceAddr,
		"dest_addr":   span.DestAddr,
		"start_time":  span.StartTime,
		"depth":       depth,
		"collected_by": span.CollectedBy,
	}

	if span.SourceK8s.NodeName != "" || span.SourceK8s.PodName != "" {
		node["source_k8s"] = map[string]string{
			"pod_name":     span.SourceK8s.PodName,
			"node_name":    span.SourceK8s.NodeName,
			"namespace":    span.SourceK8s.Namespace,
			"service_name": span.SourceK8s.ServiceName,
		}
	}

	if span.DestK8s.NodeName != "" || span.DestK8s.PodName != "" {
		node["dest_k8s"] = map[string]string{
			"pod_name":     span.DestK8s.PodName,
			"node_name":    span.DestK8s.NodeName,
			"namespace":    span.DestK8s.Namespace,
			"service_name": span.DestK8s.ServiceName,
		}
	}

	isCross := span.SourceK8s.NodeName != "" && span.DestK8s.NodeName != "" &&
		span.SourceK8s.NodeName != span.DestK8s.NodeName
	node["cross_node"] = isCross

	children := childrenMap[span.SpanID]
	if len(children) > 0 {
		childNodes := make([]map[string]interface{}, 0, len(children))
		for _, child := range children {
			if childNode := buildCallNode(child, spanMap, childrenMap, visited, depth+1); childNode != nil {
				childNodes = append(childNodes, childNode)
			}
		}
		if len(childNodes) > 0 {
			node["children"] = childNodes
		}
	}

	return node
}

func buildCrossNodeDetail(trace *model.Trace) map[string]interface{} {
	if trace == nil || !trace.CrossNode {
		return nil
	}

	nodeSpans := make(map[string][]model.Span)
	for _, span := range trace.Spans {
		nodeName := span.SourceK8s.NodeName
		if nodeName == "" {
			nodeName = span.CollectedBy
		}
		if nodeName == "" {
			nodeName = "unknown"
		}
		nodeSpans[nodeName] = append(nodeSpans[nodeName], span)
	}

	crossNodeEdges := make([]map[string]interface{}, 0)
	for _, span := range trace.Spans {
		srcNode := span.SourceK8s.NodeName
		dstNode := span.DestK8s.NodeName
		if srcNode == "" {
			srcNode = span.CollectedBy
		}
		if dstNode == "" {
			dstNode = span.CollectedBy
		}
		if srcNode != "" && dstNode != "" && srcNode != dstNode {
			crossNodeEdges = append(crossNodeEdges, map[string]interface{}{
				"span_id":     span.SpanID,
				"service":     span.Service,
				"method":      span.Method,
				"from_node":   srcNode,
				"to_node":     dstNode,
				"from_pod":    span.SourceK8s.PodName,
				"to_pod":      span.DestK8s.PodName,
				"namespace":   span.SourceK8s.Namespace,
				"duration_ns": span.Duration,
			})
		}
	}

	return map[string]interface{}{
		"cross_node":        true,
		"nodes":             trace.Nodes,
		"node_count":        len(trace.Nodes),
		"node_spans":        nodeSpans,
		"cross_node_edges":  crossNodeEdges,
		"cross_edge_count":  len(crossNodeEdges),
	}
}

func sendResponse(w http.ResponseWriter, status int, response APIResponse) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(response)
}

func sendError(w http.ResponseWriter, status int, errMsg string) {
	sendResponse(w, status, APIResponse{
		Success: false,
		Error:   errMsg,
	})
}

func (s *Server) Start() error {
	fmt.Printf("HTTP API server starting on %s\n", s.address)
	return http.ListenAndServe(s.address, s.router)
}
