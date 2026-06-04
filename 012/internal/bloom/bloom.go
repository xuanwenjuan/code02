package bloom

import (
	"encoding/binary"
	"fmt"
	"math"
	"strconv"

	"github.com/cespare/xxhash/v2"
	"sketch-service/internal/redisclient"
)

type Config struct {
	KeyPrefix    string
	ExpectedN    uint64
	FalsePosRate float64
	BaseSeed     uint64
}

type Filter struct {
	client    *redisclient.Client
	keyPrefix string
	m         uint64
	k         uint64
	expectedN uint64
	baseSeed  uint64
}

func NewFilter(client *redisclient.Client, cfg Config) *Filter {
	m, k := optimalParams(cfg.ExpectedN, cfg.FalsePosRate)
	return &Filter{
		client:    client,
		keyPrefix: cfg.KeyPrefix,
		m:         m,
		k:         k,
		expectedN: cfg.ExpectedN,
		baseSeed:  cfg.BaseSeed,
	}
}

func optimalParams(n uint64, p float64) (uint64, uint64) {
	m := uint64(math.Ceil(-1 * float64(n) * math.Log(p) / math.Pow(math.Log(2), 2)))
	k := uint64(math.Ceil(float64(m) / float64(n) * math.Log(2)))
	if m < 1 {
		m = 1
	}
	if k < 1 {
		k = 1
	}
	return m, k
}

func (f *Filter) hash(data []byte, seed uint64) uint64 {
	h := xxhash.NewWithSeed(seed)
	h.Write(data)
	return h.Sum64()
}

func (f *Filter) getPositions(element []byte) []uint64 {
	positions := make([]uint64, f.k)
	h1 := f.hash(element, f.baseSeed)
	h2 := f.hash(element, f.baseSeed+1)
	for i := uint64(0); i < f.k; i++ {
		combined := h1 + i*h2
		positions[i] = combined % f.m
	}
	return positions
}

func (f *Filter) getKey(instanceID string) string {
	if instanceID == "" {
		return f.keyPrefix + ":default"
	}
	return f.keyPrefix + ":" + instanceID
}

func (f *Filter) getMetaKey(instanceID string) string {
	if instanceID == "" {
		return f.keyPrefix + ":meta:default"
	}
	return f.keyPrefix + ":meta:" + instanceID
}

func (f *Filter) ensureInstanceMeta(instanceID string) error {
	metaKey := f.getMetaKey(instanceID)
	exists, err := f.client.Exists(metaKey)
	if err != nil {
		return fmt.Errorf("failed to check instance metadata: %w", err)
	}
	if exists == 0 {
		_, err := f.client.HSet(metaKey,
			"m", strconv.FormatUint(f.m, 10),
			"k", strconv.FormatUint(f.k, 10),
			"base_seed", strconv.FormatUint(f.baseSeed, 10),
		)
		if err != nil {
			return fmt.Errorf("failed to write instance metadata: %w", err)
		}
	}
	return nil
}

type InstanceParams struct {
	M        uint64
	K        uint64
	BaseSeed uint64
}

func (f *Filter) getInstanceParams(instanceID string) (*InstanceParams, error) {
	metaKey := f.getMetaKey(instanceID)
	data, err := f.client.HGetAll(metaKey)
	if err != nil {
		return nil, fmt.Errorf("failed to read instance metadata: %w", err)
	}
	if len(data) == 0 {
		return nil, fmt.Errorf("instance %q has no metadata (may have been created with incompatible parameters)", instanceID)
	}
	m, err := strconv.ParseUint(data["m"], 10, 64)
	if err != nil {
		return nil, fmt.Errorf("invalid m in instance %q metadata: %w", instanceID, err)
	}
	k, err := strconv.ParseUint(data["k"], 10, 64)
	if err != nil {
		return nil, fmt.Errorf("invalid k in instance %q metadata: %w", instanceID, err)
	}
	baseSeed, err := strconv.ParseUint(data["base_seed"], 10, 64)
	if err != nil {
		return nil, fmt.Errorf("invalid base_seed in instance %q metadata: %w", instanceID, err)
	}
	return &InstanceParams{M: m, K: k, BaseSeed: baseSeed}, nil
}

func (f *Filter) ValidateMergeCompatibility(destID string, sourceIDs ...string) error {
	destParams, err := f.getInstanceParams(destID)
	if err != nil {
		return fmt.Errorf("dest instance %q: %w", destID, err)
	}
	currentParams := &InstanceParams{M: f.m, K: f.k, BaseSeed: f.baseSeed}
	if destParams.M != currentParams.M || destParams.K != currentParams.K || destParams.BaseSeed != currentParams.BaseSeed {
		return fmt.Errorf("dest instance %q parameters (m=%d, k=%d, seed=%d) do not match current service (m=%d, k=%d, seed=%d); merge would produce incorrect results",
			destID, destParams.M, destParams.K, destParams.BaseSeed,
			currentParams.M, currentParams.K, currentParams.BaseSeed)
	}
	for _, srcID := range sourceIDs {
		if srcID == destID {
			continue
		}
		srcParams, err := f.getInstanceParams(srcID)
		if err != nil {
			return fmt.Errorf("source instance %q: %w", srcID, err)
		}
		if srcParams.M != destParams.M || srcParams.K != destParams.K || srcParams.BaseSeed != destParams.BaseSeed {
			return fmt.Errorf("source instance %q parameters (m=%d, k=%d, seed=%d) are incompatible with dest instance %q (m=%d, k=%d, seed=%d); merge would cause severe count inflation",
				srcID, srcParams.M, srcParams.K, srcParams.BaseSeed,
				destID, destParams.M, destParams.K, destParams.BaseSeed)
		}
	}
	return nil
}

func (f *Filter) Add(element []byte, instanceID string) (bool, error) {
	if err := f.ensureInstanceMeta(instanceID); err != nil {
		return false, err
	}
	key := f.getKey(instanceID)
	positions := f.getPositions(element)
	allSet := true
	for _, pos := range positions {
		oldVal, err := f.client.SetBit(key, int64(pos), 1)
		if err != nil {
			return false, err
		}
		if oldVal == 0 {
			allSet = false
		}
	}
	return allSet, nil
}

func (f *Filter) MightContain(element []byte, instanceID string) (bool, error) {
	key := f.getKey(instanceID)
	positions := f.getPositions(element)
	for _, pos := range positions {
		val, err := f.client.GetBit(key, int64(pos))
		if err != nil {
			return false, err
		}
		if val == 0 {
			return false, nil
		}
	}
	return true, nil
}

func (f *Filter) EstimateUniqueCount(instanceID string) (uint64, error) {
	key := f.getKey(instanceID)
	bitsSet, err := f.client.BitCount(key)
	if err != nil {
		return 0, err
	}
	if bitsSet == 0 {
		return 0, nil
	}
	m := float64(f.m)
	k := float64(f.k)
	x := float64(bitsSet)
	n := -m / k * math.Log(1-x/m)
	return uint64(math.Round(n)), nil
}

func (f *Filter) Merge(destID string, sourceIDs ...string) error {
	filteredSources := make([]string, 0, len(sourceIDs))
	for _, id := range sourceIDs {
		if id != destID {
			filteredSources = append(filteredSources, id)
		}
	}
	if len(filteredSources) == 0 {
		return nil
	}
	if err := f.ValidateMergeCompatibility(destID, filteredSources...); err != nil {
		return err
	}
	destKey := f.getKey(destID)
	sourceKeys := make([]string, len(filteredSources))
	for i, id := range filteredSources {
		sourceKeys[i] = f.getKey(id)
	}
	_, err := f.client.BitOpOr(destKey, sourceKeys...)
	return err
}

func (f *Filter) M() uint64 {
	return f.m
}

func (f *Filter) K() uint64 {
	return f.k
}

func (f *Filter) ExpectedN() uint64 {
	return f.expectedN
}

func (f *Filter) BaseSeed() uint64 {
	return f.baseSeed
}

func (f *Filter) SerializeState() []byte {
	state := make([]byte, 24)
	binary.LittleEndian.PutUint64(state[0:8], f.m)
	binary.LittleEndian.PutUint64(state[8:16], f.k)
	binary.LittleEndian.PutUint64(state[16:24], f.baseSeed)
	return state
}
