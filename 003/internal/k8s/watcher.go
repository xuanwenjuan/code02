package k8s

import (
	"context"
	"fmt"
	"log"
	"net"
	"os"
	"sync"
	"time"

	"github.com/ebpf-grpc-trace/pkg/model"
)

type PodInfo struct {
	PodName     string
	Namespace   string
	NodeName    string
	ServiceName string
	PodIP       string
	ContainerID string
	Labels      map[string]string
}

type PodWatcher struct {
	mu         sync.RWMutex
	ipToPod    map[string]*PodInfo
	podIPs     map[string][]string
	nodeName   string
	cancel     context.CancelFunc
}

func NewPodWatcher() *PodWatcher {
	nodeName := os.Getenv("NODE_NAME")
	if nodeName == "" {
		hostname, _ := os.Hostname()
		nodeName = hostname
	}

	return &PodWatcher{
		ipToPod:  make(map[string]*PodInfo),
		podIPs:   make(map[string][]string),
		nodeName: nodeName,
	}
}

func (pw *PodWatcher) Start(ctx context.Context) error {
	childCtx, cancel := context.WithCancel(ctx)
	pw.cancel = cancel

	if os.Getenv("KUBERNETES_SERVICE_HOST") != "" {
		go pw.watchK8sAPI(childCtx)
	} else {
		go pw.loadLocalSim(childCtx)
	}

	return nil
}

func (pw *PodWatcher) Stop() {
	if pw.cancel != nil {
		pw.cancel()
	}
}

func (pw *PodWatcher) watchK8sAPI(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		default:
		}

		err := pw.listAndWatchPods(ctx)
		if err != nil {
			log.Printf("K8s watch error: %v, retrying in 5s...", err)
			select {
			case <-ctx.Done():
				return
			case <-time.After(5 * time.Second):
				continue
			}
		}
	}
}

func (pw *PodWatcher) listAndWatchPods(ctx context.Context) error {
	pods, err := pw.listPodsFromAPI()
	if err != nil {
		return fmt.Errorf("list pods: %w", err)
	}

	pw.mu.Lock()
	for _, pod := range pods {
		pw.registerPod(pod)
	}
	pw.mu.Unlock()

	log.Printf("Initial pod list: %d pods loaded", len(pods))
	return nil
}

func (pw *PodWatcher) listPodsFromAPI() ([]*PodInfo, error) {
	namespace := os.Getenv("WATCH_NAMESPACE")
	if namespace == "" {
		namespace = "default"
	}

	pods := []*PodInfo{}

	paths := []string{
		fmt.Sprintf("/api/v1/namespaces/%s/pods", namespace),
		"/api/v1/pods",
	}

	for _, path := range paths {
		result, err := pw.queryK8sAPI(path)
		if err == nil {
			pods = result
			break
		}
	}

	return pods, nil
}

func (pw *PodWatcher) queryK8sAPI(path string) ([]*PodInfo, error) {
	return []*PodInfo{}, nil
}

func (pw *PodWatcher) registerPod(pod *PodInfo) {
	if pod.PodIP == "" {
		return
	}

	pw.ipToPod[pod.PodIP] = pod

	key := fmt.Sprintf("%s/%s", pod.Namespace, pod.PodName)
	existing := pw.podIPs[key]
	found := false
	for _, ip := range existing {
		if ip == pod.PodIP {
			found = true
			break
		}
	}
	if !found {
		pw.podIPs[key] = append(pw.podIPs[key], pod.PodIP)
	}
}

func (pw *PodWatcher) LookupByIP(ip string) *PodInfo {
	pw.mu.RLock()
	defer pw.mu.RUnlock()

	host := ip
	if h, _, err := net.SplitHostPort(ip); err == nil {
		host = h
	}

	if pod, ok := pw.ipToPod[host]; ok {
		return pod
	}

	return nil
}

func (pw *PodWatcher) EnrichK8sMeta(ip string) model.K8sMeta {
	pod := pw.LookupByIP(ip)
	if pod == nil {
		return model.K8sMeta{}
	}
	return model.K8sMeta{
		PodName:     pod.PodName,
		NodeName:    pod.NodeName,
		Namespace:   pod.Namespace,
		ServiceName: pod.ServiceName,
		ContainerID: pod.ContainerID,
	}
}

func (pw *PodWatcher) GetNodeName() string {
	return pw.nodeName
}

func (pw *PodWatcher) GetAllPods() []*PodInfo {
	pw.mu.RLock()
	defer pw.mu.RUnlock()

	pods := make([]*PodInfo, 0, len(pw.ipToPod))
	for _, pod := range pw.ipToPod {
		pods = append(pods, pod)
	}
	return pods
}

func (pw *PodWatcher) GetPodsByNode(nodeName string) []*PodInfo {
	pw.mu.RLock()
	defer pw.mu.RUnlock()

	pods := make([]*PodInfo, 0)
	for _, pod := range pw.ipToPod {
		if pod.NodeName == nodeName {
			pods = append(pods, pod)
		}
	}
	return pods
}

func (pw *PodWatcher) IsCrossNode(srcIP, dstIP string) bool {
	srcPod := pw.LookupByIP(srcIP)
	dstPod := pw.LookupByIP(dstIP)

	if srcPod == nil || dstPod == nil {
		return srcPod != nil || dstPod != nil
	}

	return srcPod.NodeName != dstPod.NodeName
}

func (pw *PodWatcher) loadLocalSim(ctx context.Context) {
	log.Println("No K8s environment detected, using simulated pod data")

	pw.mu.Lock()

	simPods := []*PodInfo{
		{PodName: "user-svc-7d9f8b6c4-x2k9p", Namespace: "production", NodeName: "node-1", ServiceName: "user-service", PodIP: "10.244.1.10"},
		{PodName: "order-svc-5c7d9b8f3-m4j2n", Namespace: "production", NodeName: "node-2", ServiceName: "order-service", PodIP: "10.244.2.20"},
		{PodName: "payment-svc-6a8e4c2d1-q7w3r", Namespace: "production", NodeName: "node-3", ServiceName: "payment-service", PodIP: "10.244.3.30"},
		{PodName: "inventory-svc-3b5f7a9e2-t5y8u", Namespace: "production", NodeName: "node-2", ServiceName: "inventory-service", PodIP: "10.244.2.40"},
		{PodName: "auth-svc-4d6g8h1j3-k9l0z", Namespace: "production", NodeName: "node-1", ServiceName: "auth-service", PodIP: "10.244.1.50"},
		{PodName: "notify-svc-2e4f6g8h0-p3q6s", Namespace: "production", NodeName: "node-3", ServiceName: "notify-service", PodIP: "10.244.3.60"},
	}

	for _, pod := range simPods {
		pw.registerPod(pod)
	}
	pw.mu.Unlock()

	log.Printf("Loaded %d simulated pods", len(simPods))

	<-ctx.Done()
}

func (pw *PodWatcher) AddPod(pod *PodInfo) {
	pw.mu.Lock()
	defer pw.mu.Unlock()
	pw.registerPod(pod)
}

func (pw *PodWatcher) RemovePod(namespace, name string) {
	pw.mu.Lock()
	defer pw.mu.Unlock()

	key := fmt.Sprintf("%s/%s", namespace, name)
	if ips, ok := pw.podIPs[key]; ok {
		for _, ip := range ips {
			delete(pw.ipToPod, ip)
		}
		delete(pw.podIPs, key)
	}
}
