package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/ebpf-grpc-trace/internal/storage"
	"github.com/ebpf-grpc-trace/pkg/model"
)

func generateID() string {
	b := make([]byte, 16)
	rand.Read(b)
	return hex.EncodeToString(b)
}

type ServiceNode struct {
	Service   string
	Namespace string
	NodeName  string
	PodName   string
	PodIP     string
}

func generateSpan(traceID, parentSpanID string, svc ServiceNode, method string, depth int) model.Span {
	spanID := generateID()[:16]
	startTime := time.Now().Add(time.Duration(-depth) * 100 * time.Millisecond)
	endTime := startTime.Add(50 * time.Millisecond)

	return model.Span{
		TraceID:      traceID,
		SpanID:       spanID,
		ParentSpanID: parentSpanID,
		Service:      svc.Service,
		Method:       method,
		StartTime:    startTime,
		EndTime:      endTime,
		Duration:     endTime.Sub(startTime).Nanoseconds(),
		Status:       0,
		SourceAddr:   fmt.Sprintf("%s:50051", svc.PodIP),
		DestAddr:     fmt.Sprintf("%s:50051", svc.PodIP),
		SourceK8s: model.K8sMeta{
			PodName:     svc.PodName,
			NodeName:    svc.NodeName,
			Namespace:   svc.Namespace,
			ServiceName: svc.Service,
		},
		CollectedBy: svc.NodeName,
		Metadata: map[string]string{
			"x-b3-traceid":      traceID,
			"x-b3-spanid":       spanID,
			"x-b3-parentspanid": parentSpanID,
			":path":             fmt.Sprintf("/%s/%s", svc.Service, method),
			":method":           "POST",
		},
	}
}

func generateMockData(store *storage.Storage) {
	services := []ServiceNode{
		{Service: "com.example.api.UserService", Namespace: "production", NodeName: "node-1", PodName: "user-svc-7d9f8b6c4-x2k9p", PodIP: "10.244.1.10"},
		{Service: "com.example.api.OrderService", Namespace: "production", NodeName: "node-2", PodName: "order-svc-5c7d9b8f3-m4j2n", PodIP: "10.244.2.20"},
		{Service: "com.example.api.PaymentService", Namespace: "production", NodeName: "node-3", PodName: "payment-svc-6a8e4c2d1-q7w3r", PodIP: "10.244.3.30"},
		{Service: "com.example.api.InventoryService", Namespace: "production", NodeName: "node-2", PodName: "inventory-svc-3b5f7a9e2-t5y8u", PodIP: "10.244.2.40"},
		{Service: "com.example.api.AuthService", Namespace: "production", NodeName: "node-1", PodName: "auth-svc-4d6g8h1j3-k9l0z", PodIP: "10.244.1.50"},
		{Service: "com.example.api.NotificationService", Namespace: "production", NodeName: "node-3", PodName: "notify-svc-2e4f6g8h0-p3q6s", PodIP: "10.244.3.60"},
	}

	methods := map[string]string{
		"com.example.api.UserService":         "GetUser",
		"com.example.api.OrderService":        "CreateOrder",
		"com.example.api.PaymentService":      "ProcessPayment",
		"com.example.api.InventoryService":    "CheckInventory",
		"com.example.api.AuthService":         "ValidateToken",
		"com.example.api.NotificationService": "SendNotification",
	}

	for i := 0; i < 5; i++ {
		traceID := generateID()

		rootSpan := generateSpan(traceID, "", services[0], methods[services[0].Service], 0)
		store.AddSpan(&rootSpan)

		span1 := generateSpan(traceID, rootSpan.SpanID, services[1], methods[services[1].Service], 1)
		span1.SourceK8s = rootSpan.SourceK8s
		span1.SourceAddr = rootSpan.SourceAddr
		span1.DestK8s = model.K8sMeta{
			PodName:     services[1].PodName,
			NodeName:    services[1].NodeName,
			Namespace:   services[1].Namespace,
			ServiceName: services[1].Service,
		}
		span1.DestAddr = fmt.Sprintf("%s:50051", services[1].PodIP)
		store.AddSpan(&span1)

		span2 := generateSpan(traceID, span1.SpanID, services[2], methods[services[2].Service], 2)
		span2.SourceK8s = model.K8sMeta{
			PodName:     services[1].PodName,
			NodeName:    services[1].NodeName,
			Namespace:   services[1].Namespace,
			ServiceName: services[1].Service,
		}
		span2.SourceAddr = fmt.Sprintf("%s:50051", services[1].PodIP)
		span2.DestK8s = model.K8sMeta{
			PodName:     services[2].PodName,
			NodeName:    services[2].NodeName,
			Namespace:   services[2].Namespace,
			ServiceName: services[2].Service,
		}
		span2.DestAddr = fmt.Sprintf("%s:50051", services[2].PodIP)
		store.AddSpan(&span2)

		span3 := generateSpan(traceID, span1.SpanID, services[3], methods[services[3].Service], 2)
		span3.SourceK8s = model.K8sMeta{
			PodName:     services[1].PodName,
			NodeName:    services[1].NodeName,
			Namespace:   services[1].Namespace,
			ServiceName: services[1].Service,
		}
		span3.SourceAddr = fmt.Sprintf("%s:50051", services[1].PodIP)
		span3.DestK8s = model.K8sMeta{
			PodName:     services[3].PodName,
			NodeName:    services[3].NodeName,
			Namespace:   services[3].Namespace,
			ServiceName: services[3].Service,
		}
		span3.DestAddr = fmt.Sprintf("%s:50051", services[3].PodIP)
		store.AddSpan(&span3)

		span4 := generateSpan(traceID, rootSpan.SpanID, services[4], methods[services[4].Service], 1)
		span4.SourceK8s = rootSpan.SourceK8s
		span4.SourceAddr = rootSpan.SourceAddr
		span4.DestK8s = model.K8sMeta{
			PodName:     services[4].PodName,
			NodeName:    services[4].NodeName,
			Namespace:   services[4].Namespace,
			ServiceName: services[4].Service,
		}
		span4.DestAddr = fmt.Sprintf("%s:50051", services[4].PodIP)
		store.AddSpan(&span4)

		span5 := generateSpan(traceID, rootSpan.SpanID, services[5], methods[services[5].Service], 1)
		span5.SourceK8s = rootSpan.SourceK8s
		span5.SourceAddr = rootSpan.SourceAddr
		span5.DestK8s = model.K8sMeta{
			PodName:     services[5].PodName,
			NodeName:    services[5].NodeName,
			Namespace:   services[5].Namespace,
			ServiceName: services[5].Service,
		}
		span5.DestAddr = fmt.Sprintf("%s:50051", services[5].PodIP)
		store.AddSpan(&span5)

		fmt.Printf("Generated trace %s with 6 spans (cross-node: node-1→node-2→node-3)\n", traceID)
	}
}

func main() {
	store := storage.NewStorage()

	fmt.Println("Generating mock data with K8s metadata...")
	generateMockData(store)

	http.HandleFunc("/api/v1/health", func(w http.ResponseWriter, r *http.Request) {
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"data":    map[string]string{"status": "ok"},
		})
	})

	http.HandleFunc("/api/v1/traces", func(w http.ResponseWriter, r *http.Request) {
		traces := store.ListTraces(20, 0)
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"data": map[string]interface{}{
				"traces": traces,
				"total":  len(traces),
			},
		})
	})

	http.HandleFunc("/api/v1/traces/cross-node", func(w http.ResponseWriter, r *http.Request) {
		traces := store.ListCrossNodeTraces(20, 0)
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"data": map[string]interface{}{
				"traces":     traces,
				"total":      len(traces),
				"cross_node": true,
			},
		})
	})

	http.HandleFunc("/api/v1/traces/", func(w http.ResponseWriter, r *http.Request) {
		traceID := r.URL.Path[len("/api/v1/traces/"):]
		trace, err := store.GetTrace(traceID)
		if err != nil {
			json.NewEncoder(w).Encode(map[string]interface{}{
				"success": false,
				"error":   err.Error(),
			})
			return
		}

		type CallNode struct {
			SpanID     string     `json:"span_id"`
			Service    string     `json:"service"`
			Method     string     `json:"method"`
			Duration   int64      `json:"duration_ns"`
			SourceK8s  model.K8sMeta `json:"source_k8s,omitempty"`
			DestK8s    model.K8sMeta `json:"dest_k8s,omitempty"`
			CrossNode  bool       `json:"cross_node"`
			Children   []CallNode `json:"children,omitempty"`
		}

		spanMap := make(map[string]*model.Span)
		for i := range trace.Spans {
			spanMap[trace.Spans[i].SpanID] = &trace.Spans[i]
		}

		var buildCall func(spanID string) *CallNode
		buildCall = func(spanID string) *CallNode {
			span := spanMap[spanID]
			if span == nil {
				return nil
			}
			node := &CallNode{
				SpanID:    span.SpanID,
				Service:   span.Service,
				Method:    span.Method,
				Duration:  span.Duration,
				SourceK8s: span.SourceK8s,
				DestK8s:   span.DestK8s,
				CrossNode: span.SourceK8s.NodeName != "" && span.DestK8s.NodeName != "" &&
					span.SourceK8s.NodeName != span.DestK8s.NodeName,
			}
			for _, s := range trace.Spans {
				if s.ParentSpanID == spanID {
					if child := buildCall(s.SpanID); child != nil {
						node.Children = append(node.Children, *child)
					}
				}
			}
			return node
		}

		var callChain []CallNode
		for _, span := range trace.Spans {
			if span.ParentSpanID == "" {
				if root := buildCall(span.SpanID); root != nil {
					callChain = append(callChain, *root)
				}
			}
		}

		crossNodeDetail := map[string]interface{}{
			"cross_node": trace.CrossNode,
			"nodes":      trace.Nodes,
			"node_count": len(trace.Nodes),
		}

		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"data": map[string]interface{}{
				"trace":             trace,
				"call_chain":        callChain,
				"cross_node_detail": crossNodeDetail,
			},
		})
	})

	http.HandleFunc("/api/v1/topology", func(w http.ResponseWriter, r *http.Request) {
		topology := store.GetTopology()
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"data":    topology,
		})
	})

	http.HandleFunc("/api/v1/topology/nodes", func(w http.ResponseWriter, r *http.Request) {
		nodeTopology := store.GetNodeTopology()
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"data":    nodeTopology,
		})
	})

	http.HandleFunc("/api/v1/services", func(w http.ResponseWriter, r *http.Request) {
		topology := store.GetTopology()
		services := make([]map[string]interface{}, 0)
		for _, node := range topology.Nodes {
			services = append(services, map[string]interface{}{
				"service": node.Service,
				"count":   node.Count,
			})
		}
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"data": map[string]interface{}{
				"services": services,
				"total":    len(services),
			},
		})
	})

	fmt.Println("Mock API server starting on :8080")
	fmt.Println()
	fmt.Println("Simulated K8s cluster:")
	fmt.Println("  node-1: UserService, AuthService")
	fmt.Println("  node-2: OrderService, InventoryService")
	fmt.Println("  node-3: PaymentService, NotificationService")
	fmt.Println()
	fmt.Println("Available endpoints:")
	fmt.Println("  GET /api/v1/health")
	fmt.Println("  GET /api/v1/traces")
	fmt.Println("  GET /api/v1/traces/cross-node")
	fmt.Println("  GET /api/v1/traces/{trace_id}")
	fmt.Println("  GET /api/v1/topology")
	fmt.Println("  GET /api/v1/topology/nodes")
	fmt.Println("  GET /api/v1/services")
	fmt.Println()

	http.ListenAndServe(":8080", nil)
}
