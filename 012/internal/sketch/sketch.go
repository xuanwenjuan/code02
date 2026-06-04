package sketch

import (
	"log"
	"sync"

	"sketch-service/internal/bloom"
	"sketch-service/internal/cms"
	"sketch-service/internal/persistence"
	"sketch-service/internal/redisclient"
)

type Config struct {
	BloomConfig bloom.Config
	CMSConfig   cms.Config
}

type Service struct {
	bf          *bloom.Filter
	cms         *cms.Sketch
	persistence *persistence.PersistenceManager
	mu          sync.RWMutex
}

func NewService(client *redisclient.Client, cfg Config, pm *persistence.PersistenceManager) *Service {
	bf := bloom.NewFilter(client, cfg.BloomConfig)
	cmsSketch := cms.NewSketch(client, cfg.CMSConfig)

	if pm != nil {
		pm.SetSnapshotParams(
			bf.M(), bf.K(), bf.BaseSeed(),
			cmsSketch.Depth(), cmsSketch.Width(), cmsSketch.BaseSeed(),
		)
	}

	return &Service{
		bf:          bf,
		cms:         cmsSketch,
		persistence: pm,
	}
}

func (s *Service) GetWALLoader() persistence.WALLoaderFunc {
	return func(instanceID, element string, count int64) error {
		elemBytes := []byte(element)
		if _, err := s.bf.Add(elemBytes, instanceID); err != nil {
			return err
		}
		if err := s.cms.Add(elemBytes, count, instanceID); err != nil {
			return err
		}
		return nil
	}
}

type AddResult struct {
	Element           string `json:"element"`
	InstanceID        string `json:"instance_id"`
	ProbablyDuplicate bool   `json:"probably_duplicate"`
	Added             bool   `json:"added"`
}

func (s *Service) Add(element string, instanceID string) (*AddResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	elemBytes := []byte(element)

	probablyExists, err := s.bf.MightContain(elemBytes, instanceID)
	if err != nil {
		return nil, err
	}

	allSet, err := s.bf.Add(elemBytes, instanceID)
	if err != nil {
		return nil, err
	}

	err = s.cms.Add(elemBytes, 1, instanceID)
	if err != nil {
		return nil, err
	}

	if s.persistence != nil && s.persistence.IsEnabled() {
		if _, err := s.persistence.LogAdd(instanceID, element); err != nil {
			log.Printf("Warning: failed to log add operation to WAL: %v", err)
		}
	}

	return &AddResult{
		Element:           element,
		InstanceID:        instanceID,
		ProbablyDuplicate: probablyExists,
		Added:             !allSet,
	}, nil
}

type UniqueEstimateResult struct {
	InstanceID string `json:"instance_id"`
	Estimate   uint64 `json:"estimate"`
	BloomM     uint64 `json:"bloom_m"`
	BloomK     uint64 `json:"bloom_k"`
}

func (s *Service) EstimateUniqueCount(instanceID string) (*UniqueEstimateResult, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	estimate, err := s.bf.EstimateUniqueCount(instanceID)
	if err != nil {
		return nil, err
	}

	return &UniqueEstimateResult{
		InstanceID: instanceID,
		Estimate:   estimate,
		BloomM:     s.bf.M(),
		BloomK:     s.bf.K(),
	}, nil
}

type FrequencyEstimateResult struct {
	Element    string `json:"element"`
	InstanceID string `json:"instance_id"`
	Frequency  int64  `json:"frequency"`
	CMSDepth   int    `json:"cms_depth"`
	CMSWidth   int    `json:"cms_width"`
}

func (s *Service) EstimateFrequency(element string, instanceID string) (*FrequencyEstimateResult, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	elemBytes := []byte(element)
	freq, err := s.cms.EstimateFrequency(elemBytes, instanceID)
	if err != nil {
		return nil, err
	}

	return &FrequencyEstimateResult{
		Element:    element,
		InstanceID: instanceID,
		Frequency:  freq,
		CMSDepth:   s.cms.Depth(),
		CMSWidth:   s.cms.Width(),
	}, nil
}

type MergeResult struct {
	DestInstanceID   string   `json:"dest_instance_id"`
	SourceInstanceIDs []string `json:"source_instance_ids"`
	Success          bool     `json:"success"`
}

func (s *Service) Merge(destID string, sourceIDs []string) (*MergeResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	err := s.bf.Merge(destID, sourceIDs...)
	if err != nil {
		return nil, err
	}

	err = s.cms.Merge(destID, sourceIDs...)
	if err != nil {
		return nil, err
	}

	return &MergeResult{
		DestInstanceID:   destID,
		SourceInstanceIDs: sourceIDs,
		Success:          true,
	}, nil
}

type InfoResult struct {
	Bloom struct {
		M         uint64 `json:"m"`
		K         uint64 `json:"k"`
		ExpectedN uint64 `json:"expected_n"`
		BaseSeed  uint64 `json:"base_seed"`
	} `json:"bloom"`
	CMS struct {
		Depth    int    `json:"depth"`
		Width    int    `json:"width"`
		BaseSeed uint64 `json:"base_seed"`
	} `json:"cms"`
}

func (s *Service) GetInfo() *InfoResult {
	info := &InfoResult{}
	info.Bloom.M = s.bf.M()
	info.Bloom.K = s.bf.K()
	info.Bloom.ExpectedN = s.bf.ExpectedN()
	info.Bloom.BaseSeed = s.bf.BaseSeed()
	info.CMS.Depth = s.cms.Depth()
	info.CMS.Width = s.cms.Width()
	info.CMS.BaseSeed = s.cms.BaseSeed()
	return info
}

func (s *Service) GetPersistenceManager() *persistence.PersistenceManager {
	return s.persistence
}
