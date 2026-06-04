package persistence

import (
	"bufio"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	WALOperationAdd    = "ADD"
	WALOperationMerge  = "MERGE"
	WALMaxEntries      = 100000
	WALMaxSize   int64 = 100 * 1024 * 1024
)

type WALLoaderFunc func(instanceID, element string, count int64) error

type WALEntry struct {
	Timestamp  time.Time
	Operation  string
	InstanceID string
	Element    string
	Count      int64
}

type WAL struct {
	baseDir       string
	currentFile   *os.File
	writer        *bufio.Writer
	currentInfo   *WALInfo
	entryCount    int64
	currentOffset int64
	mu            sync.Mutex
	maxEntries    int
	maxSize       int64
}

func NewWAL(baseDir string) *WAL {
	return &WAL{
		baseDir:    baseDir,
		maxEntries: WALMaxEntries,
		maxSize:    WALMaxSize,
	}
}

func (w *WAL) Init() error {
	if err := os.MkdirAll(w.baseDir, 0755); err != nil {
		return fmt.Errorf("failed to create WAL directory: %w", err)
	}

	if err := w.openNewFile(); err != nil {
		return fmt.Errorf("failed to open WAL file: %w", err)
	}

	return nil
}

func (w *WAL) openNewFile() error {
	timestamp := time.Now().UnixNano()
	fileName := filepath.Join(w.baseDir, fmt.Sprintf("wal_%d.log", timestamp))

	file, err := os.OpenFile(fileName, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0644)
	if err != nil {
		return fmt.Errorf("failed to create WAL file %s: %w", fileName, err)
	}

	stat, err := file.Stat()
	if err != nil {
		file.Close()
		return fmt.Errorf("failed to stat WAL file: %w", err)
	}

	now := time.Now()
	w.currentFile = file
	w.writer = bufio.NewWriter(file)
	w.currentOffset = stat.Size()
	w.entryCount = 0
	w.currentInfo = &WALInfo{
		FileName:    fileName,
		StartOffset: w.currentOffset,
		EndOffset:   w.currentOffset,
		EntryCount:  0,
		StartTime:   now,
		EndTime:     now,
		IsRotated:   false,
	}

	return nil
}

func (w *WAL) AppendAdd(instanceID, element string) (int64, error) {
	return w.Append(WALEntry{
		Timestamp:  time.Now(),
		Operation:  WALOperationAdd,
		InstanceID: instanceID,
		Element:    element,
		Count:      1,
	})
}

func (w *WAL) Append(entry WALEntry) (int64, error) {
	w.mu.Lock()
	defer w.mu.Unlock()

	if w.writer == nil {
		return 0, fmt.Errorf("WAL not initialized")
	}

	line := fmt.Sprintf("%d|%s|%s|%s|%d\n",
		entry.Timestamp.UnixNano(),
		entry.Operation,
		entry.InstanceID,
		entry.Element,
		entry.Count,
	)

	n, err := w.writer.WriteString(line)
	if err != nil {
		return 0, fmt.Errorf("failed to write WAL entry: %w", err)
	}

	if err := w.writer.Flush(); err != nil {
		return 0, fmt.Errorf("failed to flush WAL: %w", err)
	}

	if err := w.currentFile.Sync(); err != nil {
		return 0, fmt.Errorf("failed to sync WAL file: %w", err)
	}

	offset := w.currentOffset
	w.currentOffset += int64(n)
	w.entryCount++
	w.currentInfo.EndOffset = w.currentOffset
	w.currentInfo.EntryCount = w.entryCount
	w.currentInfo.EndTime = time.Now()

	if w.needsRotation() {
		if err := w.rotate(); err != nil {
			return offset, fmt.Errorf("WAL appended but rotation failed: %w", err)
		}
	}

	return offset, nil
}

func (w *WAL) needsRotation() bool {
	return w.entryCount >= int64(w.maxEntries) ||
		(w.currentOffset - w.currentInfo.StartOffset) >= w.maxSize
}

func (w *WAL) rotate() (*WALInfo, error) {
	rotatedInfo := w.currentInfo
	rotatedInfo.IsRotated = true
	rotatedInfo.EndTime = time.Now()

	if err := w.writer.Flush(); err != nil {
		return nil, fmt.Errorf("failed to flush before rotation: %w", err)
	}

	if err := w.currentFile.Sync(); err != nil {
		return nil, fmt.Errorf("failed to sync before rotation: %w", err)
	}

	if err := w.currentFile.Close(); err != nil {
		return nil, fmt.Errorf("failed to close old WAL file: %w", err)
	}

	if err := w.openNewFile(); err != nil {
		return nil, fmt.Errorf("failed to open new WAL file: %w", err)
	}

	return rotatedInfo, nil
}

func (w *WAL) Rotate() (*WALInfo, error) {
	w.mu.Lock()
	defer w.mu.Unlock()

	return w.rotate()
}

func (w *WAL) GetCurrentInfo() *WALInfo {
	w.mu.Lock()
	defer w.mu.Unlock()

	if w.currentInfo == nil {
		return nil
	}

	info := *w.currentInfo
	return &info
}

func (w *WAL) GetOffset() int64 {
	w.mu.Lock()
	defer w.mu.Unlock()

	return w.currentOffset
}

func (w *WAL) Close() error {
	w.mu.Lock()
	defer w.mu.Unlock()

	if w.writer != nil {
		if err := w.writer.Flush(); err != nil {
			return err
		}
	}

	if w.currentFile != nil {
		if err := w.currentFile.Sync(); err != nil {
			return err
		}
		return w.currentFile.Close()
	}

	return nil
}

func (w *WAL) ListFiles() ([]string, error) {
	pattern := filepath.Join(w.baseDir, "wal_*.log")
	matches, err := filepath.Glob(pattern)
	if err != nil {
		return nil, fmt.Errorf("failed to list WAL files: %w", err)
	}

	return matches, nil
}

func (w *WAL) ReplayFile(fileName string, startOffset int64, loader WALLoaderFunc) (int64, error) {
	absBaseDir, err := filepath.Abs(w.baseDir)
	if err != nil {
		return 0, fmt.Errorf("failed to resolve base dir: %w", err)
	}
	absFileName, err := filepath.Abs(fileName)
	if err != nil {
		return 0, fmt.Errorf("failed to resolve file name: %w", err)
	}
	relPath, err := filepath.Rel(absBaseDir, absFileName)
	if err != nil || strings.HasPrefix(relPath, "..") || strings.HasPrefix(relPath, string(filepath.Separator)) {
		return 0, fmt.Errorf("invalid file path: path traversal detected")
	}

	file, err := os.Open(fileName)
	if err != nil {
		return 0, fmt.Errorf("failed to open WAL file %s: %w", fileName, err)
	}
	defer file.Close()

	if startOffset > 0 {
		if _, err := file.Seek(startOffset, 0); err != nil {
			return 0, fmt.Errorf("failed to seek to offset %d: %w", startOffset, err)
		}
	}

	var replayed int64
	scanner := bufio.NewScanner(file)
	scanner.Buffer(make([]byte, 1024*1024), 10*1024*1024)

	for scanner.Scan() {
		line := scanner.Text()
		if line == "" {
			continue
		}

		entry, err := parseWALEntry(line)
		if err != nil {
			return replayed, fmt.Errorf("failed to parse WAL entry: %w", err)
		}

		switch entry.Operation {
		case WALOperationAdd:
			if err := loader(entry.InstanceID, entry.Element, entry.Count); err != nil {
				return replayed, fmt.Errorf("failed to replay entry: %w", err)
			}
			replayed++
		case WALOperationMerge:
		default:
		}
	}

	if err := scanner.Err(); err != nil {
		return replayed, fmt.Errorf("error scanning WAL file: %w", err)
	}

	return replayed, nil
}

func parseWALEntry(line string) (WALEntry, error) {
	parts := strings.SplitN(line, "|", 5)
	if len(parts) != 5 {
		return WALEntry{}, fmt.Errorf("invalid WAL entry format: expected 5 parts, got %d", len(parts))
	}

	timestampNano, err := strconv.ParseInt(parts[0], 10, 64)
	if err != nil {
		return WALEntry{}, fmt.Errorf("invalid timestamp: %w", err)
	}

	count, err := strconv.ParseInt(parts[4], 10, 64)
	if err != nil {
		return WALEntry{}, fmt.Errorf("invalid count: %w", err)
	}

	return WALEntry{
		Timestamp:  time.Unix(0, timestampNano),
		Operation:  parts[1],
		InstanceID: parts[2],
		Element:    parts[3],
		Count:      count,
	}, nil
}

func (w *WAL) CleanupFile(fileName string) error {
	return os.Remove(fileName)
}
