package sync

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/ebpf-grpc-trace/pkg/model"
)

const (
	syncPath     = "/internal/v1/sync"
	peerPath     = "/internal/v1/peers"
	pullPath     = "/internal/v1/pull"
	syncInterval = 5 * time.Second
	peerTTL      = 30 * time.Second
	maxBatchSize = 100
)

type SyncStore interface {
	AddSpanFromPeer(span *model.Span, sourceNode string)
	GetSpansSince(version int64, limit int) []model.SyncSpan
	GetAllSpanVersions() map[string]int64
}

type Syncer struct {
	mu          sync.RWMutex
	nodeID      string
	syncAddr    string
	peers       map[string]*model.PeerNode
	store       SyncStore
	httpClient  *http.Client
	cancel      context.CancelFunc
	spanVersions map[string]int64
}

func NewSyncer(syncAddr string, store SyncStore) *Syncer {
	nodeID := generateNodeID()

	return &Syncer{
		nodeID:       nodeID,
		syncAddr:     syncAddr,
		peers:        make(map[string]*model.PeerNode),
		store:        store,
		spanVersions: make(map[string]int64),
		httpClient: &http.Client{
			Timeout: 10 * time.Second,
		},
	}
}

func generateNodeID() string {
	hostname, _ := os.Hostname()
	nodeName := os.Getenv("NODE_NAME")
	if nodeName != "" {
		hostname = nodeName
	}
	return fmt.Sprintf("%s-%d", hostname, time.Now().UnixNano())
}

func (s *Syncer) GetNodeID() string {
	return s.nodeID
}

func (s *Syncer) Start(ctx context.Context) error {
	childCtx, cancel := context.WithCancel(ctx)
	s.cancel = cancel

	go s.discoverPeersLoop(childCtx)
	go s.gossipLoop(childCtx)

	return nil
}

func (s *Syncer) Stop() {
	if s.cancel != nil {
		s.cancel()
	}
}

func (s *Syncer) AddPeer(address string) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if address == s.syncAddr {
		return
	}

	if _, exists := s.peers[address]; !exists {
		s.peers[address] = &model.PeerNode{
			NodeID:   "",
			Address:  address,
			LastSeen: time.Now().Unix(),
		}
		log.Printf("Added sync peer: %s", address)
	}
}

func (s *Syncer) RemovePeer(address string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.peers, address)
}

func (s *Syncer) GetPeers() []model.PeerNode {
	s.mu.RLock()
	defer s.mu.RUnlock()

	peers := make([]model.PeerNode, 0, len(s.peers))
	for _, p := range s.peers {
		peers = append(peers, *p)
	}
	return peers
}

func (s *Syncer) discoverPeersLoop(ctx context.Context) {
	s.discoverFromEnv()

	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			s.discoverFromEnv()
			s.discoverFromDNS()
			s.cleanupStalePeers()
		}
	}
}

func (s *Syncer) discoverFromEnv() {
	peers := os.Getenv("SYNC_PEERS")
	if peers == "" {
		return
	}

	for _, addr := range strings.Split(peers, ",") {
		addr = strings.TrimSpace(addr)
		if addr != "" {
			s.AddPeer(addr)
		}
	}
}

func (s *Syncer) discoverFromDNS() {
	serviceName := os.Getenv("SYNC_SERVICE_NAME")
	if serviceName == "" {
		return
	}

	ips, err := net.LookupIP(serviceName)
	if err != nil {
		return
	}

	syncPort := os.Getenv("SYNC_PORT")
	if syncPort == "" {
		syncPort = "8081"
	}

	for _, ip := range ips {
		addr := fmt.Sprintf("%s:%s", ip.String(), syncPort)
		if ip.To4() != nil {
			addr = fmt.Sprintf("http://%s:%s", ip.String(), syncPort)
		}
		s.AddPeer(addr)
	}
}

func (s *Syncer) cleanupStalePeers() {
	s.mu.Lock()
	defer s.mu.Unlock()

	now := time.Now().Unix()
	for addr, peer := range s.peers {
		if now-peer.LastSeen > int64(peerTTL.Seconds()) {
			delete(s.peers, addr)
			log.Printf("Removed stale peer: %s", addr)
		}
	}
}

func (s *Syncer) gossipLoop(ctx context.Context) {
	ticker := time.NewTicker(syncInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			s.gossipToPeers()
		}
	}
}

func (s *Syncer) gossipToPeers() {
	s.mu.RLock()
	peers := make([]*model.PeerNode, 0, len(s.peers))
	for _, p := range s.peers {
		peers = append(peers, p)
	}
	s.mu.RUnlock()

	if len(peers) == 0 {
		return
	}

	syncData := s.buildSyncData()
	if syncData == nil || len(syncData.Spans) == 0 {
		return
	}

	for _, peer := range peers {
		go s.sendSyncToPeer(peer.Address, syncData)
	}
}

func (s *Syncer) buildSyncData() *model.SyncRequest {
	spans := s.store.GetSpansSince(0, maxBatchSize)
	if len(spans) == 0 {
		return nil
	}

	return &model.SyncRequest{
		NodeID:   s.nodeID,
		Spans:    spans,
		Version:  time.Now().UnixNano(),
	}
}

func (s *Syncer) sendSyncToPeer(peerAddr string, data *model.SyncRequest) {
	body, err := json.Marshal(data)
	if err != nil {
		log.Printf("Failed to marshal sync data: %v", err)
		return
	}

	url := fmt.Sprintf("%s%s", normalizeAddr(peerAddr), syncPath)

	resp, err := s.httpClient.Post(url, "application/json", bytes.NewReader(body))
	if err != nil {
		log.Printf("Failed to sync with peer %s: %v", peerAddr, err)
		s.mu.Lock()
		if p, ok := s.peers[peerAddr]; ok {
			p.LastSeen = time.Now().Unix() - int64(peerTTL.Seconds()) + 5
		}
		s.mu.Unlock()
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusOK {
		s.mu.Lock()
		if p, ok := s.peers[peerAddr]; ok {
			p.LastSeen = time.Now().Unix()
		}
		s.mu.Unlock()

		var response model.SyncResponse
		if err := json.NewDecoder(resp.Body).Decode(&response); err == nil {
			if response.NodeID != "" {
				s.mu.Lock()
				if p, ok := s.peers[peerAddr]; ok {
					p.NodeID = response.NodeID
				}
				s.mu.Unlock()
			}

			if len(response.KnownVersions) > 0 {
				s.pullMissingSpans(peerAddr, response.KnownVersions)
			}
		}
	}
}

func (s *Syncer) pullMissingSpans(peerAddr string, remoteVersions map[string]int64) {
	localVersions := s.store.GetAllSpanVersions()

	missing := make([]string, 0)
	for spanID, remoteVer := range remoteVersions {
		if localVer, ok := localVersions[spanID]; !ok || localVer < remoteVer {
			missing = append(missing, spanID)
		}
	}

	if len(missing) == 0 {
		return
	}

	url := fmt.Sprintf("%s%s?span_ids=%s", normalizeAddr(peerAddr), pullPath, strings.Join(missing, ","))

	resp, err := s.httpClient.Get(url)
	if err != nil {
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusOK {
		var pullResp model.PullResponse
		if err := json.NewDecoder(resp.Body).Decode(&pullResp); err == nil {
			for _, syncSpan := range pullResp.Spans {
				s.store.AddSpanFromPeer(&syncSpan.Span, syncSpan.SourceNode)
			}
		}
	}
}

func (s *Syncer) HandleSync(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	body, err := io.ReadAll(r.Body)
	if err != nil {
		http.Error(w, "read body failed", http.StatusBadRequest)
		return
	}

	var req model.SyncRequest
	if err := json.Unmarshal(body, &req); err != nil {
		http.Error(w, "invalid request", http.StatusBadRequest)
		return
	}

	for _, syncSpan := range req.Spans {
		if syncSpan.SourceNode != s.nodeID {
			s.store.AddSpanFromPeer(&syncSpan.Span, syncSpan.SourceNode)
		}
	}

	versions := s.store.GetAllSpanVersions()

	resp := model.SyncResponse{
		NodeID:         s.nodeID,
		KnownVersions:  versions,
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(resp)
}

func (s *Syncer) HandlePull(w http.ResponseWriter, r *http.Request) {
	spanIDsStr := r.URL.Query().Get("span_ids")
	if spanIDsStr == "" {
		http.Error(w, "span_ids required", http.StatusBadRequest)
		return
	}

	spanIDs := strings.Split(spanIDsStr, ",")
	allSpans := s.store.GetSpansSince(0, 10000)

	result := make([]model.SyncSpan, 0)
	spanIDSet := make(map[string]bool)
	for _, id := range spanIDs {
		spanIDSet[id] = true
	}

	for _, span := range allSpans {
		if spanIDSet[span.Span.SpanID] {
			result = append(result, span)
		}
	}

	resp := model.PullResponse{
		Spans: result,
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(resp)
}

func (s *Syncer) HandlePeers(w http.ResponseWriter, r *http.Request) {
	peers := s.GetPeers()
	peers = append(peers, model.PeerNode{
		NodeID:   s.nodeID,
		Address:  s.syncAddr,
		LastSeen: time.Now().Unix(),
	})

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"peers": peers,
		"count": len(peers),
	})
}

func (s *Syncer) RegisterSyncRoutes(mux *http.ServeMux) {
	mux.HandleFunc(syncPath, s.HandleSync)
	mux.HandleFunc(pullPath, s.HandlePull)
	mux.HandleFunc(peerPath, s.HandlePeers)
}

func normalizeAddr(addr string) string {
	if !strings.HasPrefix(addr, "http") {
		return "http://" + addr
	}
	return addr
}

func parsePort(addr string) int {
	parts := strings.Split(addr, ":")
	if len(parts) > 1 {
		port, err := strconv.Atoi(parts[len(parts)-1])
		if err == nil {
			return port
		}
	}
	return 8081
}
