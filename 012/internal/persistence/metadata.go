package persistence

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"time"
)

type SnapshotInfo struct {
	Version     int64     `json:"version"`
	Timestamp   time.Time `json:"timestamp"`
	FileName    string    `json:"file_name"`
	FileSize    int64     `json:"file_size"`
	WALOffset   int64     `json:"wal_offset"`
	InstanceIDs []string  `json:"instance_ids"`
	Checksum    string    `json:"checksum"`
}

type WALInfo struct {
	FileName      string    `json:"file_name"`
	StartOffset   int64     `json:"start_offset"`
	EndOffset     int64     `json:"end_offset"`
	EntryCount    int64     `json:"entry_count"`
	StartTime     time.Time `json:"start_time"`
	EndTime       time.Time `json:"end_time"`
	IsRotated     bool      `json:"is_rotated"`
}

type Metadata struct {
	LastSnapshotVersion int64           `json:"last_snapshot_version"`
	LastSnapshotTime    time.Time       `json:"last_snapshot_time"`
	LastSnapshotInfo    *SnapshotInfo   `json:"last_snapshot_info"`
	CurrentWALInfo      *WALInfo        `json:"current_wal_info"`
	RotatedWALs         []*WALInfo      `json:"rotated_wals"`
	TotalOperations     int64           `json:"total_operations"`
	TotalSnapshots      int64           `json:"total_snapshots"`
	LastRecoveryTime    time.Time       `json:"last_recovery_time"`
	RecoveryStatus      string          `json:"recovery_status"`
	mu                  sync.RWMutex    `json:"-"`
	baseDir             string          `json:"-"`
	metadataFile        string          `json:"-"`
}

func NewMetadata(baseDir string) *Metadata {
	return &Metadata{
		baseDir:      baseDir,
		metadataFile: filepath.Join(baseDir, "metadata.json"),
	}
}

func (m *Metadata) Load() error {
	m.mu.Lock()
	defer m.mu.Unlock()

	data, err := os.ReadFile(m.metadataFile)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return fmt.Errorf("failed to read metadata: %w", err)
	}

	if err := json.Unmarshal(data, m); err != nil {
		return fmt.Errorf("failed to parse metadata: %w", err)
	}

	return nil
}

func (m *Metadata) Save() error {
	m.mu.RLock()
	defer m.mu.RUnlock()

	data, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		return fmt.Errorf("failed to marshal metadata: %w", err)
	}

	tmpFile := m.metadataFile + ".tmp"
	if err := os.WriteFile(tmpFile, data, 0644); err != nil {
		return fmt.Errorf("failed to write metadata: %w", err)
	}

	if err := os.Rename(tmpFile, m.metadataFile); err != nil {
		return fmt.Errorf("failed to rename metadata: %w", err)
	}

	return nil
}

func (m *Metadata) UpdateSnapshot(info *SnapshotInfo) {
	m.mu.Lock()
	defer m.mu.Unlock()

	m.LastSnapshotVersion = info.Version
	m.LastSnapshotTime = info.Timestamp
	m.LastSnapshotInfo = info
	m.TotalSnapshots++
}

func (m *Metadata) UpdateCurrentWAL(info *WALInfo) {
	m.mu.Lock()
	defer m.mu.Unlock()

	m.CurrentWALInfo = info
}

func (m *Metadata) RotateWAL(rotatedInfo *WALInfo, newInfo *WALInfo) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if rotatedInfo != nil {
		m.RotatedWALs = append(m.RotatedWALs, rotatedInfo)
	}
	m.CurrentWALInfo = newInfo
}

func (m *Metadata) IncrementOperations() {
	m.mu.Lock()
	defer m.mu.Unlock()

	m.TotalOperations++
}

func (m *Metadata) SetRecoveryStatus(status string, recoveryTime time.Time) {
	m.mu.Lock()
	defer m.mu.Unlock()

	m.RecoveryStatus = status
	m.LastRecoveryTime = recoveryTime
}

func (m *Metadata) GetLastSnapshot() *SnapshotInfo {
	m.mu.RLock()
	defer m.mu.RUnlock()

	return m.LastSnapshotInfo
}

func (m *Metadata) GetCurrentWAL() *WALInfo {
	m.mu.RLock()
	defer m.mu.RUnlock()

	return m.CurrentWALInfo
}

func (m *Metadata) GetRotatedWALs() []*WALInfo {
	m.mu.RLock()
	defer m.mu.RUnlock()

	wals := make([]*WALInfo, len(m.RotatedWALs))
	copy(wals, m.RotatedWALs)
	return wals
}

func (m *Metadata) CleanupOldWALs(beforeVersion int64) int {
	m.mu.Lock()
	defer m.mu.Unlock()

	remaining := make([]*WALInfo, 0)
	removed := 0

	for _, wal := range m.RotatedWALs {
		if wal.EndOffset > beforeVersion {
			remaining = append(remaining, wal)
		} else {
			removed++
		}
	}

	m.RotatedWALs = remaining
	return removed
}

type RecoveryStatus struct {
	Success        bool      `json:"success"`
	Message        string    `json:"message"`
	RecoveryTime   time.Time `json:"recovery_time"`
	SnapshotUsed   string    `json:"snapshot_used,omitempty"`
	WALReplayed    int64     `json:"wal_replayed,omitempty"`
	InstancesCount int       `json:"instances_count,omitempty"`
}
