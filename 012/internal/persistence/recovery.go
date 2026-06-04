package persistence

import (
	"fmt"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

type Recovery struct {
	metadata    *Metadata
	snapshot    *Snapshot
	wal         *WAL
	baseDir     string
}

func NewRecovery(baseDir string, metadata *Metadata, snapshot *Snapshot, wal *WAL) *Recovery {
	return &Recovery{
		baseDir:  baseDir,
		metadata: metadata,
		snapshot: snapshot,
		wal:      wal,
	}
}

func (r *Recovery) Execute(loader WALLoaderFunc) (*RecoveryStatus, error) {
	status := &RecoveryStatus{
		RecoveryTime: time.Now(),
	}

	if err := r.metadata.Load(); err != nil {
		status.Success = false
		status.Message = fmt.Sprintf("Failed to load metadata: %v", err)
		r.metadata.SetRecoveryStatus("failed", time.Now())
		r.metadata.Save()
		return status, err
	}

	snapshotInfo := r.metadata.GetLastSnapshot()
	var walOffset int64 = 0

	if snapshotInfo != nil {
		status.SnapshotUsed = snapshotInfo.FileName
		loaded, err := r.loadAndRestoreSnapshot(snapshotInfo.FileName)
		if err != nil {
			status.Success = false
			status.Message = fmt.Sprintf("Failed to restore snapshot: %v", err)
			r.metadata.SetRecoveryStatus("failed", time.Now())
			r.metadata.Save()
			return status, err
		}
		walOffset = snapshotInfo.WALOffset
		status.InstancesCount = len(loaded.Instances)
	}

	replayed, err := r.replayWALs(walOffset, loader)
	if err != nil {
		status.Success = false
		status.Message = fmt.Sprintf("Failed to replay WAL: %v", err)
		r.metadata.SetRecoveryStatus("failed", time.Now())
		r.metadata.Save()
		return status, err
	}

	status.WALReplayed = replayed
	status.Success = true

	if snapshotInfo == nil && replayed == 0 {
		status.Message = "No persistent data found, starting fresh"
	} else {
		status.Message = fmt.Sprintf("Recovery completed: restored %d instances, replayed %d WAL entries",
			status.InstancesCount, replayed)
	}

	r.metadata.SetRecoveryStatus("completed", time.Now())
	if err := r.metadata.Save(); err != nil {
		return status, fmt.Errorf("recovery completed but failed to save metadata: %w", err)
	}

	return status, nil
}

func (r *Recovery) loadAndRestoreSnapshot(fileName string) (*SnapshotData, error) {
	data, err := r.snapshot.Load(fileName)
	if err != nil {
		return nil, fmt.Errorf("failed to load snapshot %s: %w", fileName, err)
	}

	if err := r.snapshot.Restore(data); err != nil {
		return nil, fmt.Errorf("failed to restore snapshot data: %w", err)
	}

	return data, nil
}

func (r *Recovery) replayWALs(fromOffset int64, loader WALLoaderFunc) (int64, error) {
	walFiles, err := r.wal.ListFiles()
	if err != nil {
		return 0, fmt.Errorf("failed to list WAL files: %w", err)
	}

	if len(walFiles) == 0 {
		return 0, nil
	}

	sort.Strings(walFiles)

	var totalReplayed int64

	currentWalInfo := r.metadata.GetCurrentWAL()
	currentWalBaseName := ""
	if currentWalInfo != nil {
		currentWalBaseName = filepath.Base(currentWalInfo.FileName)
	}

	replayedFiles := make(map[string]bool)

	for _, walFile := range walFiles {
		walFileBaseName := filepath.Base(walFile)
		if replayedFiles[walFileBaseName] {
			continue
		}

		startOffset := int64(0)

		fileStartOffset, err := r.getWALFileStartOffset(walFile)
		if err == nil {
			if fileStartOffset >= fromOffset {
				startOffset = 0
			} else {
				rotatedWal := r.findRotatedWAL(walFile)
				if rotatedWal != nil && rotatedWal.EndOffset <= fromOffset {
					continue
				}
				startOffset = fromOffset - fileStartOffset
				if startOffset < 0 {
					startOffset = 0
				}
			}
		}

		replayed, err := r.wal.ReplayFile(walFile, startOffset, loader)
		if err != nil {
			return totalReplayed, fmt.Errorf("failed to replay WAL %s: %w", walFile, err)
		}

		replayedFiles[walFileBaseName] = true
		totalReplayed += replayed
	}

	if currentWalInfo != nil && !replayedFiles[currentWalBaseName] {
		if currentWalInfo.EndOffset > fromOffset {
			startOffset := fromOffset - currentWalInfo.StartOffset
			if startOffset < 0 {
				startOffset = 0
			}
			replayed, err := r.wal.ReplayFile(currentWalInfo.FileName, startOffset, loader)
			if err != nil {
				return totalReplayed, fmt.Errorf("failed to replay current WAL: %w", err)
			}
			totalReplayed += replayed
		}
	}

	return totalReplayed, nil
}

func (r *Recovery) getWALFileStartOffset(fileName string) (int64, error) {
	baseName := filepath.Base(fileName)

	currentWal := r.metadata.GetCurrentWAL()
	if currentWal != nil && filepath.Base(currentWal.FileName) == baseName {
		return currentWal.StartOffset, nil
	}

	rotatedWALs := r.metadata.GetRotatedWALs()
	for _, wal := range rotatedWALs {
		if filepath.Base(wal.FileName) == baseName {
			return wal.StartOffset, nil
		}
	}

	return 0, fmt.Errorf("WAL file not found in metadata")
}

func (r *Recovery) findRotatedWAL(fileName string) *WALInfo {
	baseName := filepath.Base(fileName)
	rotatedWALs := r.metadata.GetRotatedWALs()
	for _, wal := range rotatedWALs {
		if filepath.Base(wal.FileName) == baseName {
			return wal
		}
	}
	return nil
}

func (r *Recovery) CheckNeedRecovery() bool {
	if err := r.metadata.Load(); err != nil {
		return false
	}

	return r.metadata.LastSnapshotInfo != nil ||
		r.metadata.CurrentWALInfo != nil ||
		len(r.metadata.RotatedWALs) > 0
}

func (r *Recovery) GetRecoveryInfo() map[string]interface{} {
	info := make(map[string]interface{})

	snapshotInfo := r.metadata.GetLastSnapshot()
	if snapshotInfo != nil {
		info["last_snapshot"] = map[string]interface{}{
			"version":    snapshotInfo.Version,
			"timestamp":  snapshotInfo.Timestamp,
			"file_name":  filepath.Base(snapshotInfo.FileName),
			"file_size":  snapshotInfo.FileSize,
			"wal_offset": snapshotInfo.WALOffset,
			"checksum":   snapshotInfo.Checksum,
			"instances":  len(snapshotInfo.InstanceIDs),
		}
	} else {
		info["last_snapshot"] = nil
	}

	currentWal := r.metadata.GetCurrentWAL()
	if currentWal != nil {
		info["current_wal"] = map[string]interface{}{
			"file_name":    filepath.Base(currentWal.FileName),
			"start_offset": currentWal.StartOffset,
			"end_offset":   currentWal.EndOffset,
			"entry_count":  currentWal.EntryCount,
			"start_time":   currentWal.StartTime,
			"end_time":     currentWal.EndTime,
			"is_rotated":   currentWal.IsRotated,
		}
	} else {
		info["current_wal"] = nil
	}

	rotatedWALs := r.metadata.GetRotatedWALs()
	rotatedInfo := make([]map[string]interface{}, len(rotatedWALs))
	for i, wal := range rotatedWALs {
		rotatedInfo[i] = map[string]interface{}{
			"file_name":    filepath.Base(wal.FileName),
			"start_offset": wal.StartOffset,
			"end_offset":   wal.EndOffset,
			"entry_count":  wal.EntryCount,
			"start_time":   wal.StartTime,
			"end_time":     wal.EndTime,
		}
	}
	info["rotated_wals"] = rotatedInfo

	info["recovery_status"] = r.metadata.RecoveryStatus
	info["last_recovery_time"] = r.metadata.LastRecoveryTime
	info["total_operations"] = r.metadata.TotalOperations
	info["total_snapshots"] = r.metadata.TotalSnapshots

	return info
}

func (r *Recovery) CleanupOldFiles() (int, error) {
	removed := 0

	snapshotInfo := r.metadata.GetLastSnapshot()
	if snapshotInfo != nil {
		removed += r.metadata.CleanupOldWALs(snapshotInfo.WALOffset)

		rotatedWALs := r.metadata.GetRotatedWALs()
		keepMap := make(map[string]bool)
		for _, wal := range rotatedWALs {
			keepMap[filepath.Base(wal.FileName)] = true
		}

		walFiles, err := r.wal.ListFiles()
		if err == nil {
			for _, walFile := range walFiles {
				baseName := filepath.Base(walFile)
				if !keepMap[baseName] {
					if !strings.Contains(walFile, "current") {
						if err := r.wal.CleanupFile(walFile); err == nil {
							removed++
						}
					}
				}
			}
		}
	}

	return removed, nil
}
