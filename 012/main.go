package main

import (
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"

	"sketch-service/internal/api"
	"sketch-service/internal/config"
	"sketch-service/internal/persistence"
	"sketch-service/internal/redisclient"
	"sketch-service/internal/sketch"
)

func main() {
	cfg := config.Load()

	redisClient := redisclient.NewClient(cfg.Redis)
	defer redisClient.Close()

	if err := redisClient.Ping(); err != nil {
		log.Printf("Warning: Failed to connect to Redis: %v", err)
		log.Println("Continuing without Redis connection...")
	} else {
		log.Println("Successfully connected to Redis")
	}

	pm := persistence.NewPersistenceManager(cfg.Persistence, redisClient)

	if err := pm.Init(); err != nil {
		log.Fatalf("Failed to initialize persistence manager: %v", err)
	}

	sketchService := sketch.NewService(redisClient, sketch.Config{
		BloomConfig: cfg.Bloom,
		CMSConfig:   cfg.CMS,
	}, pm)

	if pm.IsEnabled() {
		log.Println("Persistence is enabled, starting recovery...")
		recoveryStatus, err := pm.Recover(sketchService.GetWALLoader())
		if err != nil {
			log.Printf("Warning: Recovery completed with error: %v", err)
		}
		if recoveryStatus != nil {
			log.Printf("Recovery status: success=%v, message=%s",
				recoveryStatus.Success, recoveryStatus.Message)
			if recoveryStatus.SnapshotUsed != "" {
				log.Printf("  Snapshot used: %s", recoveryStatus.SnapshotUsed)
			}
			if recoveryStatus.WALReplayed > 0 {
				log.Printf("  WAL entries replayed: %d", recoveryStatus.WALReplayed)
			}
			if recoveryStatus.InstancesCount > 0 {
				log.Printf("  Instances restored: %d", recoveryStatus.InstancesCount)
			}
		}
	} else {
		log.Println("Persistence is disabled")
	}

	if err := pm.Start(); err != nil {
		log.Fatalf("Failed to start persistence manager: %v", err)
	}
	defer pm.Stop()

	handler := api.NewHandler(sketchService)

	mux := http.NewServeMux()
	handler.RegisterRoutes(mux)

	info := sketchService.GetInfo()
	log.Printf("Bloom Filter: m=%d, k=%d, expected_n=%d",
		info.Bloom.M, info.Bloom.K, info.Bloom.ExpectedN)
	log.Printf("Count-Min Sketch: depth=%d, width=%d",
		info.CMS.Depth, info.CMS.Width)

	if pm.IsEnabled() {
		log.Printf("Persistence: enabled, base_dir=%s, snapshot_interval=%v",
			cfg.Persistence.BaseDir, cfg.Persistence.SnapshotInterval)
	}

	log.Printf("Server starting on %s", cfg.ServerAddr)
	log.Println("Available endpoints:")
	log.Println("  POST   /add              - Add an element")
	log.Println("  GET/POST /unique/estimate - Get approximate unique count")
	log.Println("  GET/POST /freq/estimate   - Get element frequency estimate")
	log.Println("  POST   /merge            - Merge multiple sketch instances")
	log.Println("  POST   /snapshot         - Trigger manual snapshot")
	log.Println("  GET    /recovery/status  - Get recovery and persistence status")
	log.Println("  GET    /info             - Get service info")
	log.Println("  GET    /health           - Health check")

	setupSignalHandler(pm)

	if err := http.ListenAndServe(cfg.ServerAddr, mux); err != nil {
		log.Fatalf("Server failed to start: %v", err)
	}
}

func setupSignalHandler(pm *persistence.PersistenceManager) {
	sigChan := make(chan os.Signal, 1)
	signal.Notify(sigChan, syscall.SIGINT, syscall.SIGTERM)

	go func() {
		sig := <-sigChan
		log.Printf("Received signal: %v, initiating graceful shutdown...", sig)

		if err := pm.Stop(); err != nil {
			log.Printf("Error stopping persistence manager: %v", err)
		} else {
			log.Println("Persistence manager stopped successfully")
		}

		os.Exit(0)
	}()
}
