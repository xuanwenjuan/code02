package config

import (
	"os"
	"strconv"
	"time"

	"sketch-service/internal/bloom"
	"sketch-service/internal/cms"
	"sketch-service/internal/persistence"
	"sketch-service/internal/redisclient"
)

type AppConfig struct {
	ServerAddr  string
	Redis       redisclient.Config
	Bloom       bloom.Config
	CMS         cms.Config
	Persistence persistence.PersistenceConfig
}

func Load() *AppConfig {
	bloomPrefix := getEnv("BLOOM_KEY_PREFIX", "bf")
	cmsPrefix := getEnv("CMS_KEY_PREFIX", "cms")

	return &AppConfig{
		ServerAddr: getEnv("SERVER_ADDR", ":8080"),
		Redis: redisclient.Config{
			Addr:     getEnv("REDIS_ADDR", "localhost:6379"),
			Password: getEnv("REDIS_PASSWORD", ""),
			DB:       getEnvInt("REDIS_DB", 0),
		},
		Bloom: bloom.Config{
			KeyPrefix:    bloomPrefix,
			ExpectedN:    uint64(getEnvInt("BLOOM_EXPECTED_N", 1000000)),
			FalsePosRate: getEnvFloat("BLOOM_FALSE_POS_RATE", 0.01),
			BaseSeed:     uint64(getEnvInt("BLOOM_BASE_SEED", 0)),
		},
		CMS: cms.Config{
			KeyPrefix: cmsPrefix,
			Epsilon:   getEnvFloat("CMS_EPSILON", 0.01),
			Delta:     getEnvFloat("CMS_DELTA", 0.01),
			Depth:     getEnvInt("CMS_DEPTH", 0),
			Width:     getEnvInt("CMS_WIDTH", 0),
			BaseSeed:  uint64(getEnvInt("CMS_BASE_SEED", 0)),
		},
		Persistence: persistence.PersistenceConfig{
			Enabled:          getEnvBool("PERSISTENCE_ENABLED", true),
			BaseDir:          getEnv("PERSISTENCE_BASE_DIR", "./data/persistence"),
			SnapshotInterval: getEnvDuration("PERSISTENCE_SNAPSHOT_INTERVAL", 5*time.Minute),
			WALMaxEntries:    getEnvInt("PERSISTENCE_WAL_MAX_ENTRIES", 100000),
			WALMaxSize:       int64(getEnvInt("PERSISTENCE_WAL_MAX_SIZE_MB", 100)) * 1024 * 1024,
			BloomPrefix:      bloomPrefix,
			CMSPrefix:        cmsPrefix,
		},
	}
}

func getEnv(key, defaultValue string) string {
	if value, exists := os.LookupEnv(key); exists {
		return value
	}
	return defaultValue
}

func getEnvInt(key string, defaultValue int) int {
	if value, exists := os.LookupEnv(key); exists {
		if intValue, err := strconv.Atoi(value); err == nil {
			return intValue
		}
	}
	return defaultValue
}

func getEnvFloat(key string, defaultValue float64) float64 {
	if value, exists := os.LookupEnv(key); exists {
		if floatValue, err := strconv.ParseFloat(value, 64); err == nil {
			return floatValue
		}
	}
	return defaultValue
}

func getEnvBool(key string, defaultValue bool) bool {
	if value, exists := os.LookupEnv(key); exists {
		if boolValue, err := strconv.ParseBool(value); err == nil {
			return boolValue
		}
	}
	return defaultValue
}

func getEnvDuration(key string, defaultValue time.Duration) time.Duration {
	if value, exists := os.LookupEnv(key); exists {
		if durationValue, err := time.ParseDuration(value); err == nil {
			return durationValue
		}
	}
	return defaultValue
}
