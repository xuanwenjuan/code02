package cms

import (
	"fmt"
	"math"
	"strconv"

	"github.com/cespare/xxhash/v2"
	"github.com/go-redis/redis/v8"
	"sketch-service/internal/redisclient"
)

type Config struct {
	KeyPrefix  string
	Epsilon    float64
	Delta      float64
	Depth      int
	Width      int
	BaseSeed   uint64
}

type Sketch struct {
	client    *redisclient.Client
	keyPrefix string
	depth     int
	width     int
	seeds     []uint64
	baseSeed  uint64
}

func NewSketch(client *redisclient.Client, cfg Config) *Sketch {
	depth, width := cfg.Depth, cfg.Width
	if depth == 0 || width == 0 {
		depth, width = optimalParams(cfg.Epsilon, cfg.Delta)
	}
	seeds := make([]uint64, depth)
	for i := 0; i < depth; i++ {
		seeds[i] = cfg.BaseSeed + uint64(i)*1000 + 1
	}
	return &Sketch{
		client:    client,
		keyPrefix: cfg.KeyPrefix,
		depth:     depth,
		width:     width,
		seeds:     seeds,
		baseSeed:  cfg.BaseSeed,
	}
}

func optimalParams(epsilon, delta float64) (int, int) {
	if epsilon <= 0 {
		epsilon = 0.01
	}
	if delta <= 0 {
		delta = 0.01
	}
	depth := int(math.Ceil(math.Log(1/delta)))
	width := int(math.Ceil(math.E / epsilon))
	if depth < 2 {
		depth = 2
	}
	if width < 100 {
		width = 100
	}
	return depth, width
}

func (s *Sketch) hash(data []byte, seed uint64) uint64 {
	h := xxhash.NewWithSeed(seed)
	h.Write(data)
	return h.Sum64()
}

func (s *Sketch) getPositions(element []byte) []int {
	positions := make([]int, s.depth)
	for i := 0; i < s.depth; i++ {
		h := s.hash(element, s.seeds[i])
		positions[i] = int(h % uint64(s.width))
	}
	return positions
}

func (s *Sketch) getRowKey(row int, instanceID string) string {
	if instanceID == "" {
		return fmt.Sprintf("%s:default:row:%d", s.keyPrefix, row)
	}
	return fmt.Sprintf("%s:%s:row:%d", s.keyPrefix, instanceID, row)
}

func (s *Sketch) getCountKey(col int) string {
	return fmt.Sprintf("c:%d", col)
}

func (s *Sketch) getMetaKey(instanceID string) string {
	if instanceID == "" {
		return fmt.Sprintf("%s:meta:default", s.keyPrefix)
	}
	return fmt.Sprintf("%s:meta:%s", s.keyPrefix, instanceID)
}

func (s *Sketch) ensureInstanceMeta(instanceID string) error {
	metaKey := s.getMetaKey(instanceID)
	exists, err := s.client.Exists(metaKey)
	if err != nil {
		return fmt.Errorf("failed to check instance metadata: %w", err)
	}
	if exists == 0 {
		_, err := s.client.HSet(metaKey,
			"depth", strconv.Itoa(s.depth),
			"width", strconv.Itoa(s.width),
			"base_seed", strconv.FormatUint(s.baseSeed, 10),
		)
		if err != nil {
			return fmt.Errorf("failed to write instance metadata: %w", err)
		}
	}
	return nil
}

type InstanceParams struct {
	Depth    int
	Width    int
	BaseSeed uint64
}

func (s *Sketch) getInstanceParams(instanceID string) (*InstanceParams, error) {
	metaKey := s.getMetaKey(instanceID)
	data, err := s.client.HGetAll(metaKey)
	if err != nil {
		return nil, fmt.Errorf("failed to read instance metadata: %w", err)
	}
	if len(data) == 0 {
		return nil, fmt.Errorf("instance %q has no metadata (may have been created with incompatible parameters)", instanceID)
	}
	depth, err := strconv.Atoi(data["depth"])
	if err != nil {
		return nil, fmt.Errorf("invalid depth in instance %q metadata: %w", instanceID, err)
	}
	width, err := strconv.Atoi(data["width"])
	if err != nil {
		return nil, fmt.Errorf("invalid width in instance %q metadata: %w", instanceID, err)
	}
	baseSeed, err := strconv.ParseUint(data["base_seed"], 10, 64)
	if err != nil {
		return nil, fmt.Errorf("invalid base_seed in instance %q metadata: %w", instanceID, err)
	}
	return &InstanceParams{Depth: depth, Width: width, BaseSeed: baseSeed}, nil
}

func (s *Sketch) ValidateMergeCompatibility(destID string, sourceIDs ...string) error {
	destParams, err := s.getInstanceParams(destID)
	if err != nil {
		return fmt.Errorf("dest instance %q: %w", destID, err)
	}
	currentParams := &InstanceParams{Depth: s.depth, Width: s.width, BaseSeed: s.baseSeed}
	if destParams.Depth != currentParams.Depth || destParams.Width != currentParams.Width || destParams.BaseSeed != currentParams.BaseSeed {
		return fmt.Errorf("dest instance %q parameters (depth=%d, width=%d, seed=%d) do not match current service (depth=%d, width=%d, seed=%d); merge would produce incorrect results",
			destID, destParams.Depth, destParams.Width, destParams.BaseSeed,
			currentParams.Depth, currentParams.Width, currentParams.BaseSeed)
	}
	for _, srcID := range sourceIDs {
		if srcID == destID {
			continue
		}
		srcParams, err := s.getInstanceParams(srcID)
		if err != nil {
			return fmt.Errorf("source instance %q: %w", srcID, err)
		}
		if srcParams.Depth != destParams.Depth || srcParams.Width != destParams.Width || srcParams.BaseSeed != destParams.BaseSeed {
			return fmt.Errorf("source instance %q parameters (depth=%d, width=%d, seed=%d) are incompatible with dest instance %q (depth=%d, width=%d, seed=%d); merge would cause severe count inflation",
				srcID, srcParams.Depth, srcParams.Width, srcParams.BaseSeed,
				destID, destParams.Depth, destParams.Width, destParams.BaseSeed)
		}
	}
	return nil
}

func (s *Sketch) Add(element []byte, count int64, instanceID string) error {
	if err := s.ensureInstanceMeta(instanceID); err != nil {
		return err
	}
	positions := s.getPositions(element)
	for row, col := range positions {
		key := s.getRowKey(row, instanceID)
		field := s.getCountKey(col)
		_, err := s.client.HIncrBy(key, field, count)
		if err != nil {
			return err
		}
	}
	return nil
}

func (s *Sketch) EstimateFrequency(element []byte, instanceID string) (int64, error) {
	positions := s.getPositions(element)
	var minCount int64 = math.MaxInt64
	for row, col := range positions {
		key := s.getRowKey(row, instanceID)
		field := s.getCountKey(col)
		valStr, err := s.client.HGet(key, field)
		if err != nil {
			if err == redis.Nil {
				valStr = "0"
			} else {
				return 0, err
			}
		}
		val, err := strconv.ParseInt(valStr, 10, 64)
		if err != nil {
			return 0, err
		}
		if val < minCount {
			minCount = val
		}
	}
	if minCount == math.MaxInt64 {
		return 0, nil
	}
	return minCount, nil
}

func (s *Sketch) Merge(destID string, sourceIDs ...string) error {
	filteredSources := make([]string, 0, len(sourceIDs))
	for _, id := range sourceIDs {
		if id != destID {
			filteredSources = append(filteredSources, id)
		}
	}
	if len(filteredSources) == 0 {
		return nil
	}
	if err := s.ValidateMergeCompatibility(destID, filteredSources...); err != nil {
		return err
	}
	for row := 0; row < s.depth; row++ {
		destKey := s.getRowKey(row, destID)
		merged := make(map[string]int64)
		for _, sourceID := range filteredSources {
			sourceKey := s.getRowKey(row, sourceID)
			exists, err := s.client.Exists(sourceKey)
			if err != nil {
				return err
			}
			if exists == 0 {
				continue
			}
			fields, err := s.client.HGetAll(sourceKey)
			if err != nil {
				return err
			}
			for field, valStr := range fields {
				val, err := strconv.ParseInt(valStr, 10, 64)
				if err != nil {
					continue
				}
				merged[field] += val
			}
		}
		for field, val := range merged {
			_, err := s.client.HIncrBy(destKey, field, val)
			if err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *Sketch) Depth() int {
	return s.depth
}

func (s *Sketch) Width() int {
	return s.width
}

func (s *Sketch) BaseSeed() uint64 {
	return s.baseSeed
}

func (s *Sketch) Clear(instanceID string) error {
	for row := 0; row < s.depth; row++ {
		key := s.getRowKey(row, instanceID)
		_, err := s.client.Del(key)
		if err != nil {
			return err
		}
	}
	return nil
}
