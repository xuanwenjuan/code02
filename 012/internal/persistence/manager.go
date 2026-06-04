package persistence

import (
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sync"
	"time"

	"sketch-service/internal/redisclient"
)

const (
	DefaultSnapshotInterval = 5 * time.Minute
	DefaultWALMaxEntries    = 100000
	DefaultWALMaxSize       = 100 * 1024 * 1024
)

type PersistenceConfig struct {
	Enabled          bool
	BaseDir          string
	SnapshotInterval time.Duration
	WALMaxEntries    int
	WALMaxSize       int64
	BloomPrefix      string
	CMSPrefix        string
}

type PersistenceManager struct {
	config      PersistenceConfig
	redisClient *redisclient.Client

	metadata *Metadata
	wal      *WAL
	snapshot *Snapshot
	recovery *Recovery

	snapshotVersion int64
	snapshotTicker  *time.Ticker
	stopChan        chan struct{}
	wg              sync.WaitGroup
	mu              sync.Mutex

	running     bool
	lastRecover *RecoveryStatus
}

func NewPersistenceManager(config PersistenceConfig, redisClient *redisclient.Client) *PersistenceManager {
	if config.BaseDir == "" {
		config.BaseDir = "./data/persistence"
	}
	if config.SnapshotInterval <= 0 {
		config.SnapshotInterval = DefaultSnapshotInterval
	}
	if config.WALMaxEntries <= 0 {
		config.WALMaxEntries = DefaultWALMaxEntries
	}
	if config.WALMaxSize <= 0 {
		config.WALMaxSize = DefaultWALMaxSize
	}

	baseDir := config.BaseDir
	metadataDir := baseDir
	walDir := filepath.Join(baseDir, "wal")
	snapshotDir := filepath.Join(baseDir, "snapshots")

	metadata := NewMetadata(metadataDir)
	wal := NewWAL(walDir)
	wal.maxEntries = config.WALMaxEntries
	wal.maxSize = config.WALMaxSize
	snapshot := NewSnapshot(snapshotDir, redisClient, config.BloomPrefix, config.CMSPrefix)
	recovery := NewRecovery(baseDir, metadata, snapshot, wal)

	return &PersistenceManager{
		config:      config,
		redisClient: redisClient,
		metadata:    metadata,
		wal:         wal,
		snapshot:    snapshot,
		recovery:    recovery,
		stopChan:    make(chan struct{}),
	}
}

func (pm *PersistenceManager) Init() error {
	if !pm.config.Enabled {
		log.Println("Persistence is disabled")
		return nil
	}

	if err := os.MkdirAll(pm.config.BaseDir, 0755); err != nil {
		return fmt.Errorf("failed to create persistence dir: %w", err)
	}

	if err := pm.metadata.Load(); err != nil {
		return fmt.Errorf("failed to load metadata: %w", err)
	}

	if err := pm.wal.Init(); err != nil {
		return fmt.Errorf("failed to init WAL: %w", err)
	}

	if err := pm.snapshot.Init(); err != nil {
		return fmt.Errorf("failed to init snapshot: %w", err)
	}

	if pm.metadata.LastSnapshotVersion > 0 {
		pm.snapshotVersion = pm.metadata.LastSnapshotVersion + 1
	} else {
		pm.snapshotVersion = 1
	}

	currentWalInfo := pm.wal.GetCurrentInfo()
	if currentWalInfo != nil {
		pm.metadata.UpdateCurrentWAL(currentWalInfo)
		if err := pm.metadata.Save(); err != nil {
			return fmt.Errorf("failed to save initial metadata: %w", err)
		}
	}

	return nil
}

func (pm *PersistenceManager) Start() error {
	if !pm.config.Enabled {
		return nil
	}

	pm.mu.Lock()
	if pm.running {
		pm.mu.Unlock()
		return fmt.Errorf("persistence manager already running")
	}
	pm.running = true
	pm.mu.Unlock()

	pm.wg.Add(1)
	go pm.snapshotLoop()

	pm.wg.Add(1)
	go pm.walMonitorLoop()

	log.Printf("Persistence manager started: snapshot interval=%v, wal max entries=%d, wal max size=%d",
		pm.config.SnapshotInterval, pm.config.WALMaxEntries, pm.config.WALMaxSize)

	return nil
}

func (pm *PersistenceManager) Stop() error {
	if !pm.config.Enabled {
		return nil
	}

	pm.mu.Lock()
	if !pm.running {
		pm.mu.Unlock()
		return nil
	}
	pm.running = false
	pm.mu.Unlock()

	close(pm.stopChan)
	pm.wg.Wait()

	if _, err := pm.CreateSnapshot(); err != nil {
		log.Printf("Warning: failed to create final snapshot: %v", err)
	}

	if err := pm.wal.Close(); err != nil {
		log.Printf("Warning: failed to close WAL: %v", err)
	}

	if err := pm.metadata.Save(); err != nil {
		log.Printf("Warning: failed to save final metadata: %v", err)
	}

	log.Println("Persistence manager stopped")
	return nil
}

func (pm *PersistenceManager) Recover(loader WALLoaderFunc) (*RecoveryStatus, error) {
	if !pm.config.Enabled {
		return &RecoveryStatus{
			Success:  true,
			Message:  "Persistence is disabled, no recovery needed",
			RecoveryTime: time.Now(),
		}, nil
	}

	log.Println("Starting recovery process...")

	status, err := pm.recovery.Execute(loader)
	if err != nil {
		log.Printf("Recovery failed: %v", err)
		return status, err
	}

	pm.lastRecover = status

	if status.Success {
		log.Printf("Recovery successful: %s", status.Message)
	} else {
		log.Printf("Recovery completed with issues: %s", status.Message)
	}

	if _, err := pm.recovery.CleanupOldFiles(); err != nil {
		log.Printf("Warning: failed to cleanup old files: %v", err)
	}

	return status, nil
}

func (pm *PersistenceManager) LogAdd(instanceID, element string) (int64, error) {
	if !pm.config.Enabled {
		return 0, nil
	}

	offset, err := pm.wal.AppendAdd(instanceID, element)
	if err != nil {
		return offset, err
	}

	pm.metadata.IncrementOperations()

	return offset, nil
}

func (pm *PersistenceManager) CreateSnapshot() (*SnapshotInfo, error) {
	if !pm.config.Enabled {
		return nil, fmt.Errorf("persistence is disabled")
	}

	pm.mu.Lock()
	version := pm.snapshotVersion
	pm.snapshotVersion++
	pm.mu.Unlock()

	walOffset := pm.wal.GetOffset()

	info, err := pm.snapshot.Create(version, walOffset)
	if err != nil {
		return nil, fmt.Errorf("failed to create snapshot: %w", err)
	}

	pm.metadata.UpdateSnapshot(info)
	if err := pm.metadata.Save(); err != nil {
		return info, fmt.Errorf("snapshot created but metadata save failed: %w", err)
	}

	log.Printf("Snapshot created: version=%d, size=%d bytes, instances=%d, wal_offset=%d",
		info.Version, info.FileSize, len(info.InstanceIDs), info.WALOffset)

	if _, err := pm.recovery.CleanupOldFiles(); err != nil {
		log.Printf("Warning: failed to cleanup old files after snapshot: %v", err)
	}

	return info, nil
}

func (pm *PersistenceManager) TriggerSnapshot() (*SnapshotInfo, error) {
	return pm.CreateSnapshot()
}

func (pm *PersistenceManager) snapshotLoop() {
	defer pm.wg.Done()

	pm.snapshotTicker = time.NewTicker(pm.config.SnapshotInterval)
	defer pm.snapshotTicker.Stop()

	for {
		select {
		case <-pm.snapshotTicker.C:
			if _, err := pm.CreateSnapshot(); err != nil {
				log.Printf("Error creating scheduled snapshot: %v", err)
			}
		case <-pm.stopChan:
			return
		}
	}
}

func (pm *PersistenceManager) walMonitorLoop() {
	defer pm.wg.Done()

	checkTicker := time.NewTicker(10 * time.Second)
	defer checkTicker.Stop()

	for {
		select {
		case <-checkTicker.C:
			currentInfo := pm.wal.GetCurrentInfo()
			if currentInfo != nil {
				pm.metadata.UpdateCurrentWAL(currentInfo)
				if err := pm.metadata.Save(); err != nil {
					log.Printf("Warning: failed to save WAL metadata: %v", err)
				}
			}
		case <-pm.stopChan:
			return
		}
	}
}

func (pm *PersistenceManager) RotateWAL() (*WALInfo, error) {
	if !pm.config.Enabled {
		return nil, fmt.Errorf("persistence is disabled")
	}

	rotatedInfo, err := pm.wal.Rotate()
	if err != nil {
		return nil, fmt.Errorf("failed to rotate WAL: %w", err)
	}

	newInfo := pm.wal.GetCurrentInfo()
	pm.metadata.RotateWAL(rotatedInfo, newInfo)

	if err := pm.metadata.Save(); err != nil {
		return rotatedInfo, fmt.Errorf("WAL rotated but metadata save failed: %w", err)
	}

	log.Printf("WAL rotated: old file=%s, entries=%d, new file=%s",
		filepath.Base(rotatedInfo.FileName), rotatedInfo.EntryCount,
		filepath.Base(newInfo.FileName))

	return rotatedInfo, nil
}

func (pm *PersistenceManager) GetLastRecovery() *RecoveryStatus {
	return pm.lastRecover
}

func (pm *PersistenceManager) GetStatus() map[string]interface{} {
	return map[string]interface{}{
		"enabled":        pm.config.Enabled,
		"base_dir":       pm.config.BaseDir,
		"snapshot_interval": pm.config.SnapshotInterval.String(),
		"running":        pm.running,
		"snapshot_version": pm.snapshotVersion,
		"recovery":       pm.recovery.GetRecoveryInfo(),
	}
}

func (pm *PersistenceManager) GetLastSnapshot() *SnapshotInfo {
	return pm.metadata.GetLastSnapshot()
}

func (pm *PersistenceManager) IsEnabled() bool {
	return pm.config.Enabled
}

func (pm *PersistenceManager) SetSnapshotParams(bloomM, bloomK, bloomBaseSeed uint64, cmsDepth, cmsWidth int, cmsBaseSeed uint64) {
	pm.snapshot.SetBloomParams(bloomM, bloomK, bloomBaseSeed)
	pm.snapshot.SetCMSParams(cmsDepth, cmsWidth, cmsBaseSeed)
}
