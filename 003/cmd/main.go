package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"runtime"
	"syscall"
	"time"

	"github.com/ebpf-grpc-trace/internal/api"
	bpf "github.com/ebpf-grpc-trace/internal/ebpf"
	"github.com/ebpf-grpc-trace/internal/k8s"
	"github.com/ebpf-grpc-trace/internal/parser"
	"github.com/ebpf-grpc-trace/internal/storage"
	"github.com/ebpf-grpc-trace/internal/sync"
	"github.com/ebpf-grpc-trace/pkg/model"
)

const (
	EventBatchSize = 100
	BatchTimeout   = 10 * time.Millisecond
)

func main() {
	iface := flag.String("iface", "eth0", "Network interface to trace")
	apiAddr := flag.String("api-addr", ":8080", "HTTP API server address")
	syncAddr := flag.String("sync-addr", ":8081", "Internal sync server address")
	syncPeers := flag.String("sync-peers", "", "Comma-separated list of peer sync addresses")
	syncService := flag.String("sync-service", "", "K8s service name for auto peer discovery")
	workerCount := flag.Int("workers", runtime.NumCPU(), "Number of parser workers")
	sampleRate := flag.Uint("sample-rate", 1, "Initial sample rate (1=100%, 10=10%, 100=1%)")
	flag.Parse()

	fmt.Println("=== eBPF gRPC Call Chain Tracer (High-Performance) ===")
	fmt.Printf("Tracing interface: %s\n", *iface)
	fmt.Printf("API server: %s\n", *apiAddr)
	fmt.Printf("Sync server: %s\n", *syncAddr)
	fmt.Printf("Parser workers: %d\n", *workerCount)
	fmt.Printf("Initial sample rate: 1/%d\n", *sampleRate)

	ctx, cancelMain := context.WithCancel(context.Background())
	defer cancelMain()

	store := storage.NewStorage()

	podWatcher := k8s.NewPodWatcher()
	if err := podWatcher.Start(ctx); err != nil {
		log.Printf("Warning: Pod watcher failed to start: %v", err)
	}
	defer podWatcher.Stop()

	grpcParser := parser.GetGlobalParser()
	grpcParser.SetPodWatcher(podWatcher)
	if err := grpcParser.Start(ctx); err != nil {
		log.Printf("Warning: Parser failed to start: %v", err)
	}
	defer grpcParser.Stop()

	syncer := sync.NewSyncer(*syncAddr, store)
	grpcParser.SetCurrentNode(syncer.GetNodeID())

	if *syncPeers != "" {
		os.Setenv("SYNC_PEERS", *syncPeers)
	}
	if *syncService != "" {
		os.Setenv("SYNC_SERVICE_NAME", *syncService)
	}

	if err := syncer.Start(ctx); err != nil {
		log.Printf("Warning: Syncer failed to start: %v", err)
	}
	defer syncer.Stop()

	fmt.Printf("Node ID: %s\n", syncer.GetNodeID())

	signalChan := make(chan os.Signal, 1)
	signal.Notify(signalChan, syscall.SIGINT, syscall.SIGTERM)

	tracer, eventChan, err := bpf.NewTracer(*iface,
		bpf.WithWorkerCount(*workerCount),
		bpf.WithChanSize(65536),
		bpf.WithSampleRate(uint32(*sampleRate)),
	)
	if err != nil {
		log.Fatalf("Failed to create tracer: %v", err)
	}

	if err := tracer.Load(); err != nil {
		log.Fatalf("Failed to load eBPF program: %v", err)
	}
	defer tracer.Close()

	if err := tracer.Run(ctx); err != nil {
		log.Fatalf("Failed to start tracer: %v", err)
	}

	for i := 0; i < *workerCount; i++ {
		go processEvents(ctx, eventChan, store, i)
	}

	go reportStats(ctx, tracer, grpcParser)

	go cleanupOldTraces(ctx, store)

	apiServer := api.NewServer(store, *apiAddr)
	go func() {
		if err := apiServer.Start(); err != nil {
			log.Printf("API server error: %v", err)
		}
	}()

	syncMux := http.NewServeMux()
	syncer.RegisterSyncRoutes(syncMux)
	go func() {
		fmt.Printf("Sync server starting on %s\n", *syncAddr)
		if err := http.ListenAndServe(*syncAddr, syncMux); err != nil {
			log.Printf("Sync server error: %v", err)
		}
	}()

	fmt.Println()
	fmt.Println("Tracer started successfully. Press Ctrl+C to stop.")
	fmt.Println()
	fmt.Println("External API endpoints:")
	fmt.Println("  GET /api/v1/health - Health check")
	fmt.Println("  GET /api/v1/traces - List all traces")
	fmt.Println("  GET /api/v1/traces/{trace_id} - Get trace with cross-node detail")
	fmt.Println("  GET /api/v1/traces/cross-node - List cross-node traces only")
	fmt.Println("  GET /api/v1/topology - Get service topology (with cross-node edges)")
	fmt.Println("  GET /api/v1/topology/nodes - Get node-level topology")
	fmt.Println("  GET /api/v1/services - List all services")
	fmt.Println()
	fmt.Println("Internal sync endpoints:")
	fmt.Println("  POST /internal/v1/sync - Receive span sync from peers")
	fmt.Println("  GET  /internal/v1/pull - Pull missing spans")
	fmt.Println("  GET  /internal/v1/peers - List known peers")
	fmt.Println()

	<-signalChan
	fmt.Println("\nReceived shutdown signal, stopping tracer...")

	cancelMain()

	fmt.Println("Tracer stopped successfully.")
}

func processEvents(ctx context.Context, eventChan <-chan bpf.GRPCEvent, store *storage.Storage, workerID int) {
	batch := make([]model.GRPCEvent, 0, EventBatchSize)
	ticker := time.NewTicker(BatchTimeout)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case event, ok := <-eventChan:
			if !ok {
				return
			}

			modelEvent := convertToModelEvent(event)
			batch = append(batch, modelEvent)

			if len(batch) >= EventBatchSize {
				processBatch(batch, store)
				batch = batch[:0]
			}
		case <-ticker.C:
			if len(batch) > 0 {
				processBatch(batch, store)
				batch = batch[:0]
			}
		}
	}
}

func processBatch(events []model.GRPCEvent, store *storage.Storage) {
	grpcParser := parser.GetGlobalParser()
	for _, event := range events {
		span, err := grpcParser.ParseGRPCEvent(event)
		if err != nil || span == nil || span.TraceID == "" {
			continue
		}
		store.AddSpan(span)
	}
}

func reportStats(ctx context.Context, tracer *bpf.Tracer, grpcParser *parser.GRPCParser) {
	ticker := time.NewTicker(10 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			tracerStats := tracer.GetStats()
			parserStats := grpcParser.GetStats()
			sampleRate := tracer.GetSampleRate()

			fmt.Printf("[Performance Stats] SampleRate=1/%d\n", sampleRate)
			fmt.Printf("  Tracer:  Received=%d, Processed=%d, Dropped=%d, PerfLost=%d, Backpressure=%d\n",
				tracerStats.EventsReceived, tracerStats.EventsProcessed,
				tracerStats.EventsDropped, tracerStats.PerfLostSamples, tracerStats.ChanBackpressure)
			fmt.Printf("  Parser:  EventsParsed=%d, Spans=%d, StreamsActive=%d, StreamsEvicted=%d, Errors=%d\n",
				parserStats.EventsParsed, parserStats.SpansGenerated,
				parserStats.StreamsActive, parserStats.StreamsEvicted, parserStats.ParseErrors)
		}
	}
}

func convertToModelEvent(event bpf.GRPCEvent) model.GRPCEvent {
	return model.GRPCEvent{
		Timestamp:  event.Timestamp,
		Pid:        event.Pid,
		SrcIP:      event.SrcIP,
		DstIP:      event.DstIP,
		SrcPort:    event.SrcPort,
		DstPort:    event.DstPort,
		PayloadLen: event.PayloadLen,
		Payload:    event.Payload,
	}
}

func cleanupOldTraces(ctx context.Context, store *storage.Storage) {
	ticker := time.NewTicker(1 * time.Hour)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			store.CleanupOldTraces(24 * time.Hour)
		}
	}
}
