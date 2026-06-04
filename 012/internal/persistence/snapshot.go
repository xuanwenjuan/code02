package persistence

import (
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"sketch-service/internal/redisclient"
)

const (
	SnapshotMagic     uint32 = 0x534B5443
	SnapshotVersion   uint16 = 1
	SnapshotMaxKeep   int    = 5
)

type SnapshotInstanceData struct {
	InstanceID    string
	BloomBitmap   []byte
	BloomM        uint64
	BloomK        uint64
	BloomBaseSeed uint64
	CMSDepth      int
	CMSWidth      int
	CMSBaseSeed   uint64
	CMSCounters   map[int]map[int]int64
}

type SnapshotData struct {
	Version       int64
	Timestamp     time.Time
	WALOffset     int64
	Instances     []*SnapshotInstanceData
}

type Snapshot struct {
	baseDir       string
	redisClient   *redisclient.Client
	bloomPrefix   string
	cmsPrefix     string
	bloomM        uint64
	bloomK        uint64
	bloomBaseSeed uint64
	cmsDepth      int
	cmsWidth      int
	cmsBaseSeed   uint64
	mu            sync.Mutex
}

func NewSnapshot(baseDir string, redisClient *redisclient.Client, bloomPrefix, cmsPrefix string) *Snapshot {
	return &Snapshot{
		baseDir:     baseDir,
		redisClient: redisClient,
		bloomPrefix: bloomPrefix,
		cmsPrefix:   cmsPrefix,
	}
}

func (s *Snapshot) SetBloomParams(m, k, baseSeed uint64) {
	s.bloomM = m
	s.bloomK = k
	s.bloomBaseSeed = baseSeed
}

func (s *Snapshot) SetCMSParams(depth, width int, baseSeed uint64) {
	s.cmsDepth = depth
	s.cmsWidth = width
	s.cmsBaseSeed = baseSeed
}

func (s *Snapshot) Init() error {
	return os.MkdirAll(s.baseDir, 0755)
}

func (s *Snapshot) Create(version int64, walOffset int64) (*SnapshotInfo, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := s.Init(); err != nil {
		return nil, fmt.Errorf("failed to init snapshot dir: %w", err)
	}

	data, err := s.collectData(walOffset)
	if err != nil {
		return nil, fmt.Errorf("failed to collect snapshot data: %w", err)
	}

	data.Version = version
	data.Timestamp = time.Now()

	fileName := filepath.Join(s.baseDir, fmt.Sprintf("snapshot_%d_%d.dat", version, data.Timestamp.Unix()))

	checksum, err := s.writeSnapshot(fileName, data)
	if err != nil {
		return nil, fmt.Errorf("failed to write snapshot: %w", err)
	}

	stat, err := os.Stat(fileName)
	if err != nil {
		return nil, fmt.Errorf("failed to stat snapshot: %w", err)
	}

	instanceIDs := make([]string, len(data.Instances))
	for i, inst := range data.Instances {
		instanceIDs[i] = inst.InstanceID
	}

	info := &SnapshotInfo{
		Version:     version,
		Timestamp:   data.Timestamp,
		FileName:    fileName,
		FileSize:    stat.Size(),
		WALOffset:   walOffset,
		InstanceIDs: instanceIDs,
		Checksum:    checksum,
	}

	if err := s.cleanupOldSnapshots(); err != nil {
		return info, fmt.Errorf("snapshot created but cleanup failed: %w", err)
	}

	return info, nil
}

func (s *Snapshot) collectData(walOffset int64) (*SnapshotData, error) {
	data := &SnapshotData{
		WALOffset: walOffset,
	}

	instanceIDs, err := s.discoverInstances()
	if err != nil {
		return nil, err
	}

	for _, instanceID := range instanceIDs {
		instData, err := s.collectInstanceData(instanceID)
		if err != nil {
			return nil, fmt.Errorf("failed to collect data for instance %s: %w", instanceID, err)
		}
		if instData != nil {
			data.Instances = append(data.Instances, instData)
		}
	}

	return data, nil
}

func (s *Snapshot) discoverInstances() ([]string, error) {
	instancesMap := make(map[string]bool)

	ctx := s.redisClient.Context()
	iter := s.redisClient.Redis().Scan(ctx, 0, s.bloomPrefix+":*", 1000).Iterator()
	for iter.Next(ctx) {
		key := iter.Val()
		parts := strings.SplitN(key, ":", 3)
		if len(parts) >= 2 && parts[1] != "meta" {
			instancesMap[parts[1]] = true
		}
	}
	if err := iter.Err(); err != nil {
		return nil, fmt.Errorf("failed to scan bloom keys: %w", err)
	}

	iter2 := s.redisClient.Redis().Scan(ctx, 0, s.cmsPrefix+":*:row:*", 1000).Iterator()
	for iter2.Next(ctx) {
		key := iter2.Val()
		parts := strings.SplitN(key, ":", 4)
		if len(parts) >= 3 && parts[1] != "meta" {
			instancesMap[parts[1]] = true
		}
	}
	if err := iter2.Err(); err != nil {
		return nil, fmt.Errorf("failed to scan cms keys: %w", err)
	}

	instanceIDs := make([]string, 0, len(instancesMap))
	for id := range instancesMap {
		instanceIDs = append(instanceIDs, id)
	}
	sort.Strings(instanceIDs)

	return instanceIDs, nil
}

func (s *Snapshot) collectInstanceData(instanceID string) (*SnapshotInstanceData, error) {
	inst := &SnapshotInstanceData{
		InstanceID:    instanceID,
		BloomM:        s.bloomM,
		BloomK:        s.bloomK,
		BloomBaseSeed: s.bloomBaseSeed,
		CMSBaseSeed:   s.cmsBaseSeed,
	}

	bloomMetaKey := s.bloomPrefix + ":meta:" + instanceID
	bloomMeta, err := s.redisClient.HGetAll(bloomMetaKey)
	if err == nil && len(bloomMeta) > 0 {
		if m, e := strconv.ParseUint(bloomMeta["m"], 10, 64); e == nil {
			inst.BloomM = m
		}
		if k, e := strconv.ParseUint(bloomMeta["k"], 10, 64); e == nil {
			inst.BloomK = k
		}
		if seed, e := strconv.ParseUint(bloomMeta["base_seed"], 10, 64); e == nil {
			inst.BloomBaseSeed = seed
		}
	}

	cmsMetaKey := fmt.Sprintf("%s:meta:%s", s.cmsPrefix, instanceID)
	cmsMeta, err := s.redisClient.HGetAll(cmsMetaKey)
	if err == nil && len(cmsMeta) > 0 {
		if seed, e := strconv.ParseUint(cmsMeta["base_seed"], 10, 64); e == nil {
			inst.CMSBaseSeed = seed
		}
	}

	bloomKey := s.bloomPrefix + ":" + instanceID
	exists, err := s.redisClient.Exists(bloomKey)
	if err != nil {
		return nil, err
	}
	if exists > 0 {
		bitmap, err := s.redisClient.Redis().Get(s.redisClient.Context(), bloomKey).Bytes()
		if err != nil {
			return nil, fmt.Errorf("failed to get bloom bitmap: %w", err)
		}
		inst.BloomBitmap = bitmap
	}

	depth := 0
	width := 0
	cmsCounters := make(map[int]map[int]int64)

	for row := 0; ; row++ {
		cmsKey := fmt.Sprintf("%s:%s:row:%d", s.cmsPrefix, instanceID, row)
		exists, err := s.redisClient.Exists(cmsKey)
		if err != nil {
			return nil, err
		}
		if exists == 0 {
			break
		}
		depth = row + 1

		fields, err := s.redisClient.HGetAll(cmsKey)
		if err != nil {
			return nil, fmt.Errorf("failed to get cms row %d: %w", row, err)
		}

		rowCounters := make(map[int]int64)
		for field, valStr := range fields {
			if strings.HasPrefix(field, "c:") {
				colStr := strings.TrimPrefix(field, "c:")
				col, err := strconv.Atoi(colStr)
				if err != nil {
					continue
				}
				val, err := strconv.ParseInt(valStr, 10, 64)
				if err != nil {
					continue
				}
				rowCounters[col] = val
				if col+1 > width {
					width = col + 1
				}
			}
		}
		if len(rowCounters) > 0 {
			cmsCounters[row] = rowCounters
		}
	}

	if depth > 0 {
		inst.CMSDepth = depth
		inst.CMSWidth = width
		inst.CMSCounters = cmsCounters
	}

	if len(inst.BloomBitmap) == 0 && inst.CMSDepth == 0 {
		return nil, nil
	}

	return inst, nil
}

func (s *Snapshot) writeSnapshot(fileName string, data *SnapshotData) (string, error) {
	tmpFile := fileName + ".tmp"
	file, err := os.Create(tmpFile)
	if err != nil {
		return "", fmt.Errorf("failed to create snapshot file: %w", err)
	}
	defer file.Close()

	hasher := sha256.New()

	header := make([]byte, 34)
	binary.LittleEndian.PutUint32(header[0:4], SnapshotMagic)
	binary.LittleEndian.PutUint16(header[4:6], SnapshotVersion)
	binary.LittleEndian.PutUint64(header[6:14], uint64(data.Version))
	binary.LittleEndian.PutUint64(header[14:22], uint64(data.Timestamp.UnixNano()))
	binary.LittleEndian.PutUint64(header[22:30], uint64(data.WALOffset))
	binary.LittleEndian.PutUint32(header[30:34], uint32(len(data.Instances)))

	if _, err := file.Write(header); err != nil {
		return "", err
	}
	hasher.Write(header)

	for _, inst := range data.Instances {
		if err := s.writeInstance(file, hasher, inst); err != nil {
			return "", err
		}
	}

	checksum := hasher.Sum(nil)
	if _, err := file.Write(checksum); err != nil {
		return "", err
	}

	if err := file.Sync(); err != nil {
		return "", err
	}

	if err := file.Close(); err != nil {
		return "", err
	}

	if err := os.Rename(tmpFile, fileName); err != nil {
		return "", fmt.Errorf("failed to rename snapshot: %w", err)
	}

	return hex.EncodeToString(checksum), nil
}

func (s *Snapshot) writeInstance(file *os.File, hasher interface{ Write([]byte) (int, error) }, inst *SnapshotInstanceData) error {
	idBytes := []byte(inst.InstanceID)
	idLen := uint16(len(idBytes))

	buf := make([]byte, 2)
	binary.LittleEndian.PutUint16(buf, idLen)
	if _, err := file.Write(buf); err != nil {
		return err
	}
	hasher.Write(buf)

	if _, err := file.Write(idBytes); err != nil {
		return err
	}
	hasher.Write(idBytes)

	bitmapLen := uint64(len(inst.BloomBitmap))
	buf = make([]byte, 8)
	binary.LittleEndian.PutUint64(buf, bitmapLen)
	if _, err := file.Write(buf); err != nil {
		return err
	}
	hasher.Write(buf)

	if bitmapLen > 0 {
		if _, err := file.Write(inst.BloomBitmap); err != nil {
			return err
		}
		hasher.Write(inst.BloomBitmap)
	}

	bloomMetaBuf := make([]byte, 24)
	binary.LittleEndian.PutUint64(bloomMetaBuf[0:8], inst.BloomM)
	binary.LittleEndian.PutUint64(bloomMetaBuf[8:16], inst.BloomK)
	binary.LittleEndian.PutUint64(bloomMetaBuf[16:24], inst.BloomBaseSeed)
	if _, err := file.Write(bloomMetaBuf); err != nil {
		return err
	}
	hasher.Write(bloomMetaBuf)

	buf = make([]byte, 16)
	binary.LittleEndian.PutUint32(buf[0:4], uint32(inst.CMSDepth))
	binary.LittleEndian.PutUint32(buf[4:8], uint32(inst.CMSWidth))
	binary.LittleEndian.PutUint64(buf[8:16], inst.CMSBaseSeed)
	if _, err := file.Write(buf); err != nil {
		return err
	}
	hasher.Write(buf)

	for row := 0; row < inst.CMSDepth; row++ {
		counters := inst.CMSCounters[row]
		count := uint32(len(counters))
		buf = make([]byte, 4)
		binary.LittleEndian.PutUint32(buf, count)
		if _, err := file.Write(buf); err != nil {
			return err
		}
		hasher.Write(buf)

		cols := make([]int, 0, len(counters))
		for col := range counters {
			cols = append(cols, col)
		}
		sort.Ints(cols)

		for _, col := range cols {
			val := counters[col]
			buf = make([]byte, 12)
			binary.LittleEndian.PutUint32(buf[0:4], uint32(col))
			binary.LittleEndian.PutUint64(buf[4:12], uint64(val))
			if _, err := file.Write(buf); err != nil {
				return err
			}
			hasher.Write(buf)
		}
	}

	return nil
}

func (s *Snapshot) Load(fileName string) (*SnapshotData, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	absBaseDir, err := filepath.Abs(s.baseDir)
	if err != nil {
		return nil, fmt.Errorf("failed to resolve base dir: %w", err)
	}
	absFileName, err := filepath.Abs(fileName)
	if err != nil {
		return nil, fmt.Errorf("failed to resolve file name: %w", err)
	}
	relPath, err := filepath.Rel(absBaseDir, absFileName)
	if err != nil || strings.HasPrefix(relPath, "..") || strings.HasPrefix(relPath, string(filepath.Separator)) {
		return nil, fmt.Errorf("invalid file path: path traversal detected")
	}

	file, err := os.Open(fileName)
	if err != nil {
		return nil, fmt.Errorf("failed to open snapshot file: %w", err)
	}
	defer file.Close()

	stat, err := file.Stat()
	if err != nil {
		return nil, fmt.Errorf("failed to stat snapshot: %w", err)
	}

	fileSize := stat.Size()
	if fileSize < 66 {
		return nil, fmt.Errorf("snapshot file too small")
	}

	hasher := sha256.New()

	header := make([]byte, 34)
	if _, err := file.Read(header); err != nil {
		return nil, fmt.Errorf("failed to read header: %w", err)
	}
	hasher.Write(header)

	magic := binary.LittleEndian.Uint32(header[0:4])
	if magic != SnapshotMagic {
		return nil, fmt.Errorf("invalid snapshot magic: %x", magic)
	}

	version := binary.LittleEndian.Uint16(header[4:6])
	if version != SnapshotVersion {
		return nil, fmt.Errorf("unsupported snapshot version: %d", version)
	}

	data := &SnapshotData{
		Version:   int64(binary.LittleEndian.Uint64(header[6:14])),
		Timestamp: time.Unix(0, int64(binary.LittleEndian.Uint64(header[14:22]))),
		WALOffset: int64(binary.LittleEndian.Uint64(header[22:30])),
	}

	numInstances := int(binary.LittleEndian.Uint32(header[30:34]))

	for i := 0; i < numInstances; i++ {
		inst, err := s.readInstance(file, hasher)
		if err != nil {
			return nil, fmt.Errorf("failed to read instance %d: %w", i, err)
		}
		data.Instances = append(data.Instances, inst)
	}

	storedChecksum := make([]byte, 32)
	if _, err := file.Read(storedChecksum); err != nil {
		return nil, fmt.Errorf("failed to read checksum: %w", err)
	}

	calculatedChecksum := hasher.Sum(nil)
	if hex.EncodeToString(calculatedChecksum) != hex.EncodeToString(storedChecksum) {
		return nil, fmt.Errorf("snapshot checksum mismatch")
	}

	return data, nil
}

func (s *Snapshot) readInstance(file *os.File, hasher interface{ Write([]byte) (int, error) }) (*SnapshotInstanceData, error) {
	buf := make([]byte, 2)
	if _, err := file.Read(buf); err != nil {
		return nil, err
	}
	hasher.Write(buf)
	idLen := binary.LittleEndian.Uint16(buf)

	idBytes := make([]byte, idLen)
	if _, err := file.Read(idBytes); err != nil {
		return nil, err
	}
	hasher.Write(idBytes)

	buf = make([]byte, 8)
	if _, err := file.Read(buf); err != nil {
		return nil, err
	}
	hasher.Write(buf)
	bitmapLen := binary.LittleEndian.Uint64(buf)

	var bitmap []byte
	if bitmapLen > 0 {
		bitmap = make([]byte, bitmapLen)
		if _, err := file.Read(bitmap); err != nil {
			return nil, err
		}
		hasher.Write(bitmap)
	}

	bloomMetaBuf := make([]byte, 24)
	if _, err := file.Read(bloomMetaBuf); err != nil {
		return nil, err
	}
	hasher.Write(bloomMetaBuf)
	bloomM := binary.LittleEndian.Uint64(bloomMetaBuf[0:8])
	bloomK := binary.LittleEndian.Uint64(bloomMetaBuf[8:16])
	bloomBaseSeed := binary.LittleEndian.Uint64(bloomMetaBuf[16:24])

	cmsMetaBuf := make([]byte, 16)
	if _, err := file.Read(cmsMetaBuf); err != nil {
		return nil, err
	}
	hasher.Write(cmsMetaBuf)
	depth := int(binary.LittleEndian.Uint32(cmsMetaBuf[0:4]))
	width := int(binary.LittleEndian.Uint32(cmsMetaBuf[4:8]))
	cmsBaseSeed := binary.LittleEndian.Uint64(cmsMetaBuf[8:16])

	cmsCounters := make(map[int]map[int]int64)
	for row := 0; row < depth; row++ {
		buf = make([]byte, 4)
		if _, err := file.Read(buf); err != nil {
			return nil, err
		}
		hasher.Write(buf)
		count := int(binary.LittleEndian.Uint32(buf))

		rowCounters := make(map[int]int64)
		for j := 0; j < count; j++ {
			buf = make([]byte, 12)
			if _, err := file.Read(buf); err != nil {
				return nil, err
			}
			hasher.Write(buf)
			col := int(binary.LittleEndian.Uint32(buf[0:4]))
			val := int64(binary.LittleEndian.Uint64(buf[4:12]))
			rowCounters[col] = val
		}
		if len(rowCounters) > 0 {
			cmsCounters[row] = rowCounters
		}
	}

	return &SnapshotInstanceData{
		InstanceID:    string(idBytes),
		BloomBitmap:   bitmap,
		BloomM:        bloomM,
		BloomK:        bloomK,
		BloomBaseSeed: bloomBaseSeed,
		CMSDepth:      depth,
		CMSWidth:      width,
		CMSBaseSeed:   cmsBaseSeed,
		CMSCounters:   cmsCounters,
	}, nil
}

func (s *Snapshot) Restore(data *SnapshotData) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	for _, inst := range data.Instances {
		if err := s.restoreInstance(inst); err != nil {
			return fmt.Errorf("failed to restore instance %s: %w", inst.InstanceID, err)
		}
	}
	return nil
}

func (s *Snapshot) restoreInstance(inst *SnapshotInstanceData) error {
	if len(inst.BloomBitmap) > 0 {
		bloomKey := s.bloomPrefix + ":" + inst.InstanceID
		if err := s.redisClient.Redis().Set(s.redisClient.Context(), bloomKey, inst.BloomBitmap, 0).Err(); err != nil {
			return fmt.Errorf("failed to restore bloom bitmap: %w", err)
		}
	}

	bloomMetaKey := s.bloomPrefix + ":meta:" + inst.InstanceID
	if _, err := s.redisClient.HSet(bloomMetaKey,
		"m", strconv.FormatUint(inst.BloomM, 10),
		"k", strconv.FormatUint(inst.BloomK, 10),
		"base_seed", strconv.FormatUint(inst.BloomBaseSeed, 10),
	); err != nil {
		return fmt.Errorf("failed to restore bloom metadata: %w", err)
	}

	cmsMetaKey := fmt.Sprintf("%s:meta:%s", s.cmsPrefix, inst.InstanceID)
	if _, err := s.redisClient.HSet(cmsMetaKey,
		"depth", strconv.Itoa(inst.CMSDepth),
		"width", strconv.Itoa(inst.CMSWidth),
		"base_seed", strconv.FormatUint(inst.CMSBaseSeed, 10),
	); err != nil {
		return fmt.Errorf("failed to restore cms metadata: %w", err)
	}

	if inst.CMSDepth > 0 {
		for row := 0; row < inst.CMSDepth; row++ {
			cmsKey := fmt.Sprintf("%s:%s:row:%d", s.cmsPrefix, inst.InstanceID, row)
			counters := inst.CMSCounters[row]
			if len(counters) == 0 {
				continue
			}
			if err := s.redisClient.Del(cmsKey); err != nil {
				return fmt.Errorf("failed to clear cms row: %w", err)
			}
			values := make([]interface{}, 0, len(counters)*2)
			cols := make([]int, 0, len(counters))
			for col := range counters {
				cols = append(cols, col)
			}
			sort.Ints(cols)
			for _, col := range cols {
				values = append(values, fmt.Sprintf("c:%d", col), counters[col])
			}
			if _, err := s.redisClient.HSet(cmsKey, values...); err != nil {
				return fmt.Errorf("failed to restore cms row: %w", err)
			}
		}
	}

	return nil
}

func (s *Snapshot) ListFiles() ([]string, error) {
	pattern := filepath.Join(s.baseDir, "snapshot_*.dat")
	matches, err := filepath.Glob(pattern)
	if err != nil {
		return nil, fmt.Errorf("failed to list snapshot files: %w", err)
	}
	sort.Sort(sort.Reverse(sort.StringSlice(matches)))
	return matches, nil
}

func (s *Snapshot) GetLatestFile() (string, error) {
	files, err := s.ListFiles()
	if err != nil {
		return "", err
	}
	if len(files) == 0 {
		return "", nil
	}
	return files[0], nil
}

func (s *Snapshot) cleanupOldSnapshots() error {
	files, err := s.ListFiles()
	if err != nil {
		return err
	}
	if len(files) <= SnapshotMaxKeep {
		return nil
	}
	for i := SnapshotMaxKeep; i < len(files); i++ {
		if err := os.Remove(files[i]); err != nil {
			return fmt.Errorf("failed to remove old snapshot %s: %w", files[i], err)
		}
	}
	return nil
}
