package model

import "time"

type K8sMeta struct {
	PodName   string `json:"pod_name,omitempty"`
	NodeName  string `json:"node_name,omitempty"`
	Namespace string `json:"namespace,omitempty"`
	ServiceName string `json:"service_name,omitempty"`
	ContainerID string `json:"container_id,omitempty"`
}

type Span struct {
	TraceID      string            `json:"trace_id"`
	SpanID       string            `json:"span_id"`
	ParentSpanID string            `json:"parent_span_id,omitempty"`
	Service      string            `json:"service"`
	Method       string            `json:"method"`
	StartTime    time.Time         `json:"start_time"`
	EndTime      time.Time         `json:"end_time"`
	Duration     int64             `json:"duration_ns"`
	Status       int32             `json:"status"`
	SourceAddr   string            `json:"source_addr"`
	DestAddr     string            `json:"dest_addr"`
	SourceK8s    K8sMeta           `json:"source_k8s,omitempty"`
	DestK8s      K8sMeta           `json:"dest_k8s,omitempty"`
	CollectedBy  string            `json:"collected_by,omitempty"`
	Metadata     map[string]string `json:"metadata,omitempty"`
}

type Trace struct {
	TraceID    string    `json:"trace_id"`
	Spans      []Span    `json:"spans"`
	RootSpan   *Span     `json:"root_span,omitempty"`
	CrossNode  bool      `json:"cross_node"`
	Nodes      []string  `json:"nodes,omitempty"`
}

type TopologyNode struct {
	Service   string  `json:"service"`
	Namespace string  `json:"namespace,omitempty"`
	NodeName  string  `json:"node_name,omitempty"`
	Count     int     `json:"count"`
}

type TopologyEdge struct {
	From       string `json:"from"`
	To         string `json:"to"`
	Count      int    `json:"count"`
	AvgLatency int64  `json:"avg_latency_ns"`
	CrossNode  bool   `json:"cross_node"`
}

type Topology struct {
	Nodes []TopologyNode `json:"nodes"`
	Edges []TopologyEdge `json:"edges"`
}

type GRPCEvent struct {
	Timestamp  uint64
	Pid        uint32
	SrcIP      [16]byte
	DstIP      [16]byte
	SrcPort    uint16
	DstPort    uint16
	PayloadLen uint32
	Payload    [1024]byte
}

type SyncSpan struct {
	Span       Span   `json:"span"`
	SourceNode string `json:"source_node"`
	Version    int64  `json:"version"`
}

type PeerNode struct {
	NodeID   string `json:"node_id"`
	Address  string `json:"address"`
	LastSeen int64  `json:"last_seen"`
}

type SyncRequest struct {
	NodeID  string     `json:"node_id"`
	Spans   []SyncSpan `json:"spans"`
	Version int64      `json:"version"`
}

type SyncResponse struct {
	NodeID        string          `json:"node_id"`
	KnownVersions map[string]int64 `json:"known_versions"`
}

type PullResponse struct {
	Spans []SyncSpan `json:"spans"`
}
