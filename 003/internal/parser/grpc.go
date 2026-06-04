package parser

import (
	"context"
	"encoding/binary"
	"fmt"
	"net"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/ebpf-grpc-trace/internal/k8s"
	"github.com/ebpf-grpc-trace/pkg/model"
)

const (
	HTTP2Magic       = "PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n"
	GRPCContentType  = "application/grpc"
	StreamTimeout    = 30 * time.Second
	CleanupInterval  = 10 * time.Second
	MaxStreamStates  = 100000
)

type ParserStats struct {
	EventsParsed    uint64
	SpansGenerated  uint64
	StreamsActive   uint64
	StreamsEvicted  uint64
	ParseErrors     uint64
}

type GRPCMessage struct {
	Compressed bool
	Length     uint32
	Payload    []byte
}

type ParsedGRPC struct {
	StreamID     uint32
	Headers      map[string]string
	Message      *GRPCMessage
	TraceID      string
	SpanID       string
	ParentSpanID string
	Service      string
	Method       string
	IsRequest    bool
	StatusCode   int32
}

type HTTP2Frame struct {
	Length   uint32
	Type     uint8
	Flags    uint8
	StreamID uint32
	Payload  []byte
}

type StreamState struct {
	RequestHeaders  map[string]string
	ResponseHeaders map[string]string
	RequestMsg      *GRPCMessage
	ResponseMsg     *GRPCMessage
	StartTime       time.Time
	LastSeen        time.Time
	EndTime         time.Time
	SrcAddr         string
	DstAddr         string
	IsRequest       bool
	StatusCode      int32
	Completed       bool
}

type GRPCParser struct {
	mu           sync.RWMutex
	streamStates map[uint32]*StreamState
	podWatcher   *k8s.PodWatcher
	currentNode  string
	stats        ParserStats
	cancel       context.CancelFunc
	wg           sync.WaitGroup
}

var globalParser *GRPCParser
var once sync.Once

func GetGlobalParser() *GRPCParser {
	once.Do(func() {
		globalParser = NewGRPCParser()
	})
	return globalParser
}

func NewGRPCParser() *GRPCParser {
	p := &GRPCParser{
		streamStates: make(map[uint32]*StreamState),
	}
	return p
}

func (p *GRPCParser) SetPodWatcher(pw *k8s.PodWatcher) {
	p.podWatcher = pw
}

func (p *GRPCParser) SetCurrentNode(nodeID string) {
	p.currentNode = nodeID
}

func (p *GRPCParser) Start(ctx context.Context) error {
	childCtx, cancel := context.WithCancel(ctx)
	p.cancel = cancel

	p.wg.Add(1)
	go p.cleanupLoop(childCtx)

	return nil
}

func (p *GRPCParser) Stop() {
	if p.cancel != nil {
		p.cancel()
	}
	p.wg.Wait()
}

func (p *GRPCParser) cleanupLoop(ctx context.Context) {
	defer p.wg.Done()

	ticker := time.NewTicker(CleanupInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			p.cleanupStaleStreams()
		}
	}
}

func (p *GRPCParser) cleanupStaleStreams() {
	p.mu.Lock()
	defer p.mu.Unlock()

	now := time.Now()
	evicted := 0

	for streamID, state := range p.streamStates {
		if state.Completed {
			delete(p.streamStates, streamID)
			evicted++
			continue
		}
		if now.Sub(state.LastSeen) > StreamTimeout {
			delete(p.streamStates, streamID)
			evicted++
		}
	}

	if evicted > 0 {
		atomic.AddUint64(&p.stats.StreamsEvicted, uint64(evicted))
	}

	atomic.StoreUint64(&p.stats.StreamsActive, uint64(len(p.streamStates)))

	if len(p.streamStates) > MaxStreamStates {
		oldestTime := now
		var oldestStream uint32
		for streamID, state := range p.streamStates {
			if state.LastSeen.Before(oldestTime) {
				oldestTime = state.LastSeen
				oldestStream = streamID
			}
		}
		delete(p.streamStates, oldestStream)
		atomic.AddUint64(&p.stats.StreamsEvicted, 1)
	}
}

func (p *GRPCParser) ParseGRPCEvent(event model.GRPCEvent) (*model.Span, error) {
	atomic.AddUint64(&p.stats.EventsParsed, 1)

	payload := event.Payload[:event.PayloadLen]

	if len(payload) < 9 {
		atomic.AddUint64(&p.stats.ParseErrors, 1)
		return nil, fmt.Errorf("payload too small")
	}

	frame, err := parseHTTP2Frame(payload)
	if err != nil {
		atomic.AddUint64(&p.stats.ParseErrors, 1)
		return nil, err
	}

	if frame.StreamID == 0 {
		return nil, nil
	}

	srcAddr := formatIP(event.SrcIP, event.SrcPort)
	dstAddr := formatIP(event.DstIP, event.DstPort)

	p.mu.Lock()
	state, exists := p.streamStates[frame.StreamID]
	if !exists {
		if len(p.streamStates) >= MaxStreamStates {
			p.mu.Unlock()
			return nil, nil
		}
		state = &StreamState{
			RequestHeaders:  make(map[string]string),
			ResponseHeaders: make(map[string]string),
			SrcAddr:         srcAddr,
			DstAddr:         dstAddr,
			StartTime:       time.Unix(0, int64(event.Timestamp)),
			LastSeen:        time.Now(),
		}
		p.streamStates[frame.StreamID] = state
	} else {
		state.LastSeen = time.Now()
	}
	p.mu.Unlock()

	var span *model.Span = nil
	switch frame.Type {
	case 1:
		headers, err := parseHTTP2Headers(frame.Payload)
		if err != nil {
			atomic.AddUint64(&p.stats.ParseErrors, 1)
			return nil, err
		}
		if isRequestHeaders(headers) {
			p.mu.Lock()
			for k, v := range headers {
				state.RequestHeaders[k] = v
			}
			state.IsRequest = true
			p.mu.Unlock()
		} else {
			p.mu.Lock()
			for k, v := range headers {
				state.ResponseHeaders[k] = v
			}
			if status, ok := headers[":status"]; ok {
				state.StatusCode = parseStatusCode(status)
			}
			state.EndTime = time.Unix(0, int64(event.Timestamp))
			state.Completed = true
			p.mu.Unlock()

			span = p.buildSpan(state, srcAddr, dstAddr)
			if span != nil {
				atomic.AddUint64(&p.stats.SpansGenerated, 1)
			}
		}
	case 0:
		msg, err := parseGRPCMessage(frame.Payload)
		if err != nil {
			atomic.AddUint64(&p.stats.ParseErrors, 1)
			return nil, err
		}
		p.mu.Lock()
		if state.IsRequest {
			state.RequestMsg = msg
		} else {
			state.ResponseMsg = msg
		}
		p.mu.Unlock()
	}

	return span, nil
}

func (p *GRPCParser) buildSpan(state *StreamState, srcAddr, dstAddr string) *model.Span {
	if state == nil {
		return nil
	}

	traceID, spanID, parentSpanID := extractTraceContext(state.RequestHeaders)
	if traceID == "" {
		return nil
	}

	service, method := parseServiceMethod(state.RequestHeaders[":path"])

	span := &model.Span{
		TraceID:      traceID,
		SpanID:       spanID,
		ParentSpanID: parentSpanID,
		Service:      service,
		Method:       method,
		StartTime:    state.StartTime,
		EndTime:      state.EndTime,
		Duration:     state.EndTime.Sub(state.StartTime).Nanoseconds(),
		Status:       state.StatusCode,
		SourceAddr:   srcAddr,
		DestAddr:     dstAddr,
		CollectedBy:  p.currentNode,
		Metadata:     state.RequestHeaders,
	}

	if p.podWatcher != nil {
		span.SourceK8s = p.podWatcher.EnrichK8sMeta(srcAddr)
		span.DestK8s = p.podWatcher.EnrichK8sMeta(dstAddr)
	}

	return span
}

func (p *GRPCParser) GetStats() ParserStats {
	return ParserStats{
		EventsParsed:   atomic.LoadUint64(&p.stats.EventsParsed),
		SpansGenerated: atomic.LoadUint64(&p.stats.SpansGenerated),
		StreamsActive:  atomic.LoadUint64(&p.stats.StreamsActive),
		StreamsEvicted: atomic.LoadUint64(&p.stats.StreamsEvicted),
		ParseErrors:    atomic.LoadUint64(&p.stats.ParseErrors),
	}
}

func (p *GRPCParser) ParseBatch(events []model.GRPCEvent) []*model.Span {
	spans := make([]*model.Span, 0, len(events))
	for _, event := range events {
		span, _ := p.ParseGRPCEvent(event)
		if span != nil {
			spans = append(spans, span)
		}
	}
	return spans
}

func parseHTTP2Frame(payload []byte) (*HTTP2Frame, error) {
	if len(payload) < 9 {
		return nil, fmt.Errorf("frame too small")
	}

	return &HTTP2Frame{
		Length:   uint32(payload[0])<<16 | uint32(payload[1])<<8 | uint32(payload[2]),
		Type:     payload[3],
		Flags:    payload[4],
		StreamID: binary.BigEndian.Uint32(payload[5:9]) & 0x7FFFFFFF,
		Payload:  payload[9:],
	}, nil
}

func parseHTTP2Headers(payload []byte) (map[string]string, error) {
	headers := make(map[string]string)
	var name, value string
	var i int

	for i < len(payload) {
		if i+4 > len(payload) {
			break
		}

		blockLen := int(binary.BigEndian.Uint32(payload[i : i+4]))
		i += 4

		if i+blockLen > len(payload) {
			break
		}

		if blockLen < 1 {
			i++
			continue
		}

		idx := findByte(payload[i:i+blockLen], 0)
		if idx < 0 {
			break
		}

		name = string(payload[i : i+idx])
		value = string(payload[i+idx+1 : i+blockLen])
		headers[name] = value
		i += blockLen
	}

	return headers, nil
}

func findByte(b []byte, c byte) int {
	for i, v := range b {
		if v == c {
			return i
		}
	}
	return -1
}

func parseGRPCMessage(payload []byte) (*GRPCMessage, error) {
	if len(payload) < 5 {
		return nil, fmt.Errorf("grpc message too small")
	}

	return &GRPCMessage{
		Compressed: payload[0] == 1,
		Length:     binary.BigEndian.Uint32(payload[1:5]),
		Payload:    payload[5:],
	}, nil
}

func isRequestHeaders(headers map[string]string) bool {
	_, hasMethod := headers[":method"]
	_, hasPath := headers[":path"]
	return hasMethod && hasPath
}

func parseStatusCode(status string) int32 {
	var code int32
	fmt.Sscanf(status, "%d", &code)
	return code
}

func formatIP(ip [16]byte, port uint16) string {
	isIPv4 := true
	for i := 0; i < 10; i++ {
		if ip[i] != 0 {
			isIPv4 = false
			break
		}
	}
	if isIPv4 && ip[10] == 0xFF && ip[11] == 0xFF {
		return fmt.Sprintf("%d.%d.%d.%d:%d",
			ip[12], ip[13], ip[14], ip[15], port)
	}
	return fmt.Sprintf("[%s]:%d", net.IP(ip[:]).String(), port)
}

func extractTraceContext(headers map[string]string) (traceID, spanID, parentSpanID string) {
	if v, ok := headers["grpc-trace-bin"]; ok {
		return parseTraceBin(v)
	}
	traceID = headers["x-b3-traceid"]
	spanID = headers["x-b3-spanid"]
	parentSpanID = headers["x-b3-parentspanid"]
	return
}

func parseTraceBin(v string) (traceID, spanID, parentSpanID string) {
	if len(v) < 29 {
		return "", "", ""
	}
	b := []byte(v)
	traceID = fmt.Sprintf("%x", b[1:17])
	spanID = fmt.Sprintf("%x", b[17:25])
	parentSpanID = fmt.Sprintf("%x", b[25:29])
	return
}

func parseServiceMethod(path string) (service, method string) {
	if !strings.HasPrefix(path, "/") {
		return "", ""
	}
	parts := strings.Split(path[1:], "/")
	if len(parts) < 2 {
		return "", ""
	}
	return parts[0], parts[1]
}

func SetPodWatcher(pw *k8s.PodWatcher) {
	GetGlobalParser().SetPodWatcher(pw)
}

func SetCurrentNode(nodeID string) {
	GetGlobalParser().SetCurrentNode(nodeID)
}

func ParseGRPCEvent(event model.GRPCEvent) (*model.Span, error) {
	return GetGlobalParser().ParseGRPCEvent(event)
}

func parseProtoMessage(payload []byte) map[string]interface{} {
	result := make(map[string]interface{})
	i := 0
	for i < len(payload) {
		if i+1 > len(payload) {
			break
		}
		tag := payload[i]
		fieldNum := tag >> 3
		wireType := tag & 0x7

		i++

		switch wireType {
		case 0:
			v, n := binary.Uvarint(payload[i:])
			result[fmt.Sprintf("field_%d", fieldNum)] = v
			i += n
		case 1:
			if i+8 > len(payload) {
				break
			}
			v := binary.LittleEndian.Uint64(payload[i : i+8])
			result[fmt.Sprintf("field_%d", fieldNum)] = v
			i += 8
		case 2:
			length, n := binary.Uvarint(payload[i:])
			i += n
			if uint64(len(payload)-i) < length {
				break
			}
			result[fmt.Sprintf("field_%d", fieldNum)] = string(payload[i : i+int(length)])
			i += int(length)
		default:
			return result
		}
	}
	return result
}
