package ebpf

import (
	"context"
	"fmt"
	"net"
	"runtime"
	"sync"
	"sync/atomic"
	"time"
	"unsafe"

	"github.com/cilium/ebpf"
	"github.com/cilium/ebpf/link"
	"github.com/cilium/ebpf/perf"
)

//go:generate go run github.com/cilium/ebpf/cmd/bpf2go -tags linux -cc clang grpcTrace ../bpf/grpc_trace.bpf.c -- -I/usr/include/x86_64-linux-gnu -I../bpf

const (
	DefaultPerCPUBufferSize = 8 * 1024 * 1024
	DefaultChanSize        = 65536
	DefaultWorkerCount     = 8
	StatsUpdateInterval    = 5 * time.Second
	StreamTimeout          = 30 * time.Second
)

type GRPCEvent struct {
	Timestamp  uint64
	Pid        uint32
	SrcIP      [16]byte
	DstIP      [16]byte
	SrcPort    uint16
	DstPort    uint16
	PayloadLen uint32
	Payload    [512]byte
}

type TracerStats struct {
	EventsReceived   uint64
	EventsProcessed  uint64
	EventsDropped    uint64
	PerfLostSamples  uint64
	ChanBackpressure uint64
}

type Tracer struct {
	objs          *grpcTraceObjects
	ingressLink   link.Link
	egressLink    link.Link
	perfReader    *perf.Reader
	ifaceName     string
	eventChan     chan GRPCEvent
	workerCount   int
	stats         TracerStats
	cancel        context.CancelFunc
	wg            sync.WaitGroup
	lastStatsTime time.Time
	sampleRate    atomic.Uint32
}

type TracerOption func(*Tracer)

func WithPerCPUBufferSize(size int) TracerOption {
	return func(t *Tracer) {}
}

func WithWorkerCount(count int) TracerOption {
	return func(t *Tracer) {
		t.workerCount = count
	}
}

func WithChanSize(size int) TracerOption {
	return func(t *Tracer) {
		t.eventChan = make(chan GRPCEvent, size)
	}
}

func WithSampleRate(rate uint32) TracerOption {
	return func(t *Tracer) {
		t.sampleRate.Store(rate)
	}
}

func NewTracer(ifaceName string, opts ...TracerOption) (*Tracer, <-chan GRPCEvent, error) {
	t := &Tracer{
		ifaceName:   ifaceName,
		workerCount: runtime.NumCPU(),
		lastStatsTime: time.Now(),
	}

	for _, opt := range opts {
		opt(t)
	}

	if t.eventChan == nil {
		t.eventChan = make(chan GRPCEvent, DefaultChanSize)
	}

	if t.workerCount == 0 {
		t.workerCount = DefaultWorkerCount
	}

	return t, t.eventChan, nil
}

func (t *Tracer) Load() error {
	var err error
	t.objs = &grpcTraceObjects{}

	if err := loadGrpcTraceObjects(t.objs, nil); err != nil {
		return fmt.Errorf("loading eBPF objects: %w", err)
	}

	sampleRate := t.sampleRate.Load()
	key := uint32(0)
	t.objs.SampleRateMap.Put(key, sampleRate)

	iface, err := net.InterfaceByName(t.ifaceName)
	if err != nil {
		return fmt.Errorf("getting interface %s: %w", t.ifaceName, err)
	}

	t.ingressLink, err = link.AttachTCX(link.TCXOptions{
		Interface: iface.Index,
		Program:   t.objs.GrpcTraceIngress,
		Attach:    ebpf.AttachTCXIngress,
	})
	if err != nil {
		return fmt.Errorf("attaching ingress TC hook: %w", err)
	}

	t.egressLink, err = link.AttachTCX(link.TCXOptions{
		Interface: iface.Index,
		Program:   t.objs.GrpcTraceEgress,
		Attach:    ebpf.AttachTCXEgress,
	})
	if err != nil {
		return fmt.Errorf("attaching egress TC hook: %w", err)
	}

	perCPUBufferSize := DefaultPerCPUBufferSize
	t.perfReader, err = perf.NewReader(t.objs.Events, perCPUBufferSize, perf.WithWatermark(perCPUBufferSize/2))
	if err != nil {
		return fmt.Errorf("creating perf reader: %w", err)
	}

	return nil
}

func (t *Tracer) Run(ctx context.Context) error {
	childCtx, cancel := context.WithCancel(ctx)
	t.cancel = cancel

	for i := 0; i < t.workerCount; i++ {
		t.wg.Add(1)
		go t.worker(childCtx, i)
	}

	go t.statsReporter(childCtx)
	go t.adaptiveSampler(childCtx)

	return nil
}

func (t *Tracer) worker(ctx context.Context, workerID int) {
	defer t.wg.Done()

	var event GRPCEvent
	for {
		select {
		case <-ctx.Done():
			return
		default:
			record, err := t.perfReader.Read()
			if err != nil {
				if perf.IsClosed(err) {
					return
				}
				atomic.AddUint64(&t.stats.EventsDropped, 1)
				continue
			}

			if record.LostSamples != 0 {
				atomic.AddUint64(&t.stats.PerfLostSamples, record.LostSamples)
			}

			if len(record.RawSample) < int(unsafe.Sizeof(event)) {
				atomic.AddUint64(&t.stats.EventsDropped, 1)
				continue
			}

			atomic.AddUint64(&t.stats.EventsReceived, 1)

			offset := 0
			event.Timestamp = *(*uint64)(unsafePointer(record.RawSample[offset:]))
			offset += 8
			event.Pid = *(*uint32)(unsafePointer(record.RawSample[offset:]))
			offset += 4
			copy(event.SrcIP[:], record.RawSample[offset:offset+16])
			offset += 16
			copy(event.DstIP[:], record.RawSample[offset:offset+16])
			offset += 16
			event.SrcPort = *(*uint16)(unsafePointer(record.RawSample[offset:]))
			offset += 2
			event.DstPort = *(*uint16)(unsafePointer(record.RawSample[offset:]))
			offset += 2
			event.PayloadLen = *(*uint32)(unsafePointer(record.RawSample[offset:]))
			offset += 4
			if event.PayloadLen > 512 {
				event.PayloadLen = 512
			}
			copy(event.Payload[:], record.RawSample[offset:offset+int(event.PayloadLen)])

			select {
			case t.eventChan <- event:
				atomic.AddUint64(&t.stats.EventsProcessed, 1)
			default:
				atomic.AddUint64(&t.stats.EventsDropped, 1)
				atomic.AddUint64(&t.stats.ChanBackpressure, 1)
			}
		}
	}
}

func (t *Tracer) statsReporter(ctx context.Context) {
	ticker := time.NewTicker(StatsUpdateInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			stats := t.GetStats()
			fmt.Printf("[Tracer Stats] Received: %d, Processed: %d, Dropped: %d, PerfLost: %d, ChanBackpressure: %d\n",
				stats.EventsReceived, stats.EventsProcessed, stats.EventsDropped, stats.PerfLostSamples, stats.ChanBackpressure)
		}
	}
}

func (t *Tracer) adaptiveSampler(ctx context.Context) {
	ticker := time.NewTicker(1 * time.Second)
	defer ticker.Stop()

	var lastLost uint64
	var consecutiveHighLoss int

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			currentLost := atomic.LoadUint64(&t.stats.PerfLostSamples)
			lostInInterval := currentLost - lastLost
			lastLost = currentLost

			currentRate := t.sampleRate.Load()
			chanLen := len(t.eventChan)
			chanCap := cap(t.eventChan)
			chanUsage := float64(chanLen) / float64(chanCap)

			if lostInInterval > 100 || chanUsage > 0.8 {
				consecutiveHighLoss++
				if consecutiveHighLoss >= 3 && currentRate < 1000 {
					newRate := currentRate * 2
					if newRate > 1000 {
						newRate = 1000
					}
					t.sampleRate.Store(newRate)
					t.updateKernelSampleRate(newRate)
					fmt.Printf("[Adaptive Sampling] Increased sample rate to %d (lost=%d, chanUsage=%.2f%%)\n",
						newRate, lostInInterval, chanUsage*100)
				}
			} else if lostInInterval < 10 && chanUsage < 0.3 && currentRate > 1 {
				consecutiveHighLoss = 0
				newRate := currentRate / 2
				if newRate < 1 {
					newRate = 1
				}
				t.sampleRate.Store(newRate)
				t.updateKernelSampleRate(newRate)
				fmt.Printf("[Adaptive Sampling] Decreased sample rate to %d (lost=%d, chanUsage=%.2f%%)\n",
					newRate, lostInInterval, chanUsage*100)
			} else {
				consecutiveHighLoss = 0
			}
		}
	}
}

func (t *Tracer) updateKernelSampleRate(rate uint32) {
	if t.objs == nil || t.objs.SampleRateMap == nil {
		return
	}
	key := uint32(0)
	t.objs.SampleRateMap.Put(key, rate)
}

func (t *Tracer) GetStats() TracerStats {
	return TracerStats{
		EventsReceived:   atomic.LoadUint64(&t.stats.EventsReceived),
		EventsProcessed:  atomic.LoadUint64(&t.stats.EventsProcessed),
		EventsDropped:    atomic.LoadUint64(&t.stats.EventsDropped),
		PerfLostSamples:  atomic.LoadUint64(&t.stats.PerfLostSamples),
		ChanBackpressure: atomic.LoadUint64(&t.stats.ChanBackpressure),
	}
}

func (t *Tracer) GetSampleRate() uint32 {
	return t.sampleRate.Load()
}

func (t *Tracer) Close() error {
	if t.cancel != nil {
		t.cancel()
	}
	t.wg.Wait()
	if t.perfReader != nil {
		t.perfReader.Close()
	}
	if t.ingressLink != nil {
		t.ingressLink.Close()
	}
	if t.egressLink != nil {
		t.egressLink.Close()
	}
	if t.objs != nil {
		t.objs.Close()
	}
	if t.eventChan != nil {
		close(t.eventChan)
	}
	return nil
}

func unsafePointer(b []byte) unsafe.Pointer {
	if len(b) == 0 {
		return nil
	}
	return (unsafe.Pointer)(&b[0])
}
