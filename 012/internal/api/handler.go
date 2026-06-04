package api

import (
	"encoding/json"
	"net/http"

	"sketch-service/internal/persistence"
	"sketch-service/internal/sketch"
)

type Handler struct {
	service *sketch.Service
}

func NewHandler(service *sketch.Service) *Handler {
	return &Handler{
		service: service,
	}
}

type AddRequest struct {
	Element    string `json:"element"`
	InstanceID string `json:"instance_id"`
}

type AddResponse struct {
	Success bool             `json:"success"`
	Data    *sketch.AddResult `json:"data,omitempty"`
	Error   string           `json:"error,omitempty"`
}

func (h *Handler) Add(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		h.sendError(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req AddRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		h.sendError(w, "Invalid request body: "+err.Error(), http.StatusBadRequest)
		return
	}

	if req.Element == "" {
		h.sendError(w, "Element is required", http.StatusBadRequest)
		return
	}

	result, err := h.service.Add(req.Element, req.InstanceID)
	if err != nil {
		h.sendError(w, "Failed to add element: "+err.Error(), http.StatusInternalServerError)
		return
	}

	h.sendJSON(w, AddResponse{
		Success: true,
		Data:    result,
	})
}

type UniqueEstimateRequest struct {
	InstanceID string `json:"instance_id"`
}

type UniqueEstimateResponse struct {
	Success bool                       `json:"success"`
	Data    *sketch.UniqueEstimateResult `json:"data,omitempty"`
	Error   string                     `json:"error,omitempty"`
}

func (h *Handler) UniqueEstimate(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodPost {
		h.sendError(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req UniqueEstimateRequest
	if r.Method == http.MethodPost {
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			h.sendError(w, "Invalid request body: "+err.Error(), http.StatusBadRequest)
			return
		}
	} else {
		req.InstanceID = r.URL.Query().Get("instance_id")
	}

	result, err := h.service.EstimateUniqueCount(req.InstanceID)
	if err != nil {
		h.sendError(w, "Failed to estimate unique count: "+err.Error(), http.StatusInternalServerError)
		return
	}

	h.sendJSON(w, UniqueEstimateResponse{
		Success: true,
		Data:    result,
	})
}

type FrequencyEstimateRequest struct {
	Element    string `json:"element"`
	InstanceID string `json:"instance_id"`
}

type FrequencyEstimateResponse struct {
	Success bool                          `json:"success"`
	Data    *sketch.FrequencyEstimateResult `json:"data,omitempty"`
	Error   string                        `json:"error,omitempty"`
}

func (h *Handler) FrequencyEstimate(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodPost {
		h.sendError(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req FrequencyEstimateRequest
	if r.Method == http.MethodPost {
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			h.sendError(w, "Invalid request body: "+err.Error(), http.StatusBadRequest)
			return
		}
	} else {
		req.Element = r.URL.Query().Get("element")
		req.InstanceID = r.URL.Query().Get("instance_id")
	}

	if req.Element == "" {
		h.sendError(w, "Element is required", http.StatusBadRequest)
		return
	}

	result, err := h.service.EstimateFrequency(req.Element, req.InstanceID)
	if err != nil {
		h.sendError(w, "Failed to estimate frequency: "+err.Error(), http.StatusInternalServerError)
		return
	}

	h.sendJSON(w, FrequencyEstimateResponse{
		Success: true,
		Data:    result,
	})
}

type MergeRequest struct {
	DestInstanceID   string   `json:"dest_instance_id"`
	SourceInstanceIDs []string `json:"source_instance_ids"`
}

type MergeResponse struct {
	Success bool               `json:"success"`
	Data    *sketch.MergeResult `json:"data,omitempty"`
	Error   string             `json:"error,omitempty"`
}

func (h *Handler) Merge(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		h.sendError(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req MergeRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		h.sendError(w, "Invalid request body: "+err.Error(), http.StatusBadRequest)
		return
	}

	if req.DestInstanceID == "" {
		h.sendError(w, "dest_instance_id is required", http.StatusBadRequest)
		return
	}

	if len(req.SourceInstanceIDs) == 0 {
		h.sendError(w, "source_instance_ids is required and cannot be empty", http.StatusBadRequest)
		return
	}

	result, err := h.service.Merge(req.DestInstanceID, req.SourceInstanceIDs)
	if err != nil {
		h.sendError(w, "Failed to merge instances: "+err.Error(), http.StatusInternalServerError)
		return
	}

	h.sendJSON(w, MergeResponse{
		Success: true,
		Data:    result,
	})
}

type InfoResponse struct {
	Success bool             `json:"success"`
	Data    *sketch.InfoResult `json:"data,omitempty"`
	Error   string           `json:"error,omitempty"`
}

func (h *Handler) Info(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		h.sendError(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	info := h.service.GetInfo()
	h.sendJSON(w, InfoResponse{
		Success: true,
		Data:    info,
	})
}

func (h *Handler) Health(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"status": "ok",
	})
}

type SnapshotResponse struct {
	Success bool                     `json:"success"`
	Data    *persistence.SnapshotInfo `json:"data,omitempty"`
	Error   string                   `json:"error,omitempty"`
}

func (h *Handler) Snapshot(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		h.sendError(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	pm := h.service.GetPersistenceManager()
	if pm == nil || !pm.IsEnabled() {
		h.sendError(w, "Persistence is not enabled", http.StatusServiceUnavailable)
		return
	}

	info, err := pm.TriggerSnapshot()
	if err != nil {
		h.sendError(w, "Failed to create snapshot: "+err.Error(), http.StatusInternalServerError)
		return
	}

	h.sendJSON(w, SnapshotResponse{
		Success: true,
		Data:    info,
	})
}

type RecoveryStatusResponse struct {
	Success bool                   `json:"success"`
	Data    *persistence.RecoveryStatus `json:"data,omitempty"`
	Status  map[string]interface{} `json:"status,omitempty"`
	Error   string                 `json:"error,omitempty"`
}

func (h *Handler) RecoveryStatus(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		h.sendError(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	pm := h.service.GetPersistenceManager()
	if pm == nil {
		h.sendJSON(w, RecoveryStatusResponse{
			Success: true,
			Status: map[string]interface{}{
				"enabled": false,
				"message": "Persistence is not configured",
			},
		})
		return
	}

	status := pm.GetStatus()
	lastRecovery := pm.GetLastRecovery()

	h.sendJSON(w, RecoveryStatusResponse{
		Success: true,
		Data:    lastRecovery,
		Status:  status,
	})
}

func (h *Handler) RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("/add", h.Add)
	mux.HandleFunc("/unique/estimate", h.UniqueEstimate)
	mux.HandleFunc("/freq/estimate", h.FrequencyEstimate)
	mux.HandleFunc("/merge", h.Merge)
	mux.HandleFunc("/snapshot", h.Snapshot)
	mux.HandleFunc("/recovery/status", h.RecoveryStatus)
	mux.HandleFunc("/info", h.Info)
	mux.HandleFunc("/health", h.Health)
}

func (h *Handler) sendError(w http.ResponseWriter, msg string, code int) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": false,
		"error":   msg,
	})
}

func (h *Handler) sendJSON(w http.ResponseWriter, data interface{}) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(data)
}
