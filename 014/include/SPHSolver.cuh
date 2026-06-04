#pragma once

#include "Common.h"
#include <cuda_runtime.h>
#include <vector>

class SPHSolver {
public:
    SPHSolver();
    ~SPHSolver();
    
    bool init(const SPHParams& params);
    void cleanup();
    
    void step();
    
    void addParticles(const std::vector<Particle>& particles);
    void addParticleBlock(const float3& position, int sizeX, int sizeY, int sizeZ, float spacing, int fluidType = 0);
    
    int getParticleCount() const { return particleCount; }
    Particle* getParticles();
    float3* getPositions();
    float3* getColors();
    
    void setRigidBodies(const std::vector<RigidBodyData>& bodies);
    void update();
    
private:
    SPHParams params;
    int particleCount;
    int maxParticles;
    
    Particle* d_particles;
    float3* d_positions;
    float3* d_colors;
    int* d_gridCellIndices;
    int* d_gridParticleIndices;
    int* d_gridOffsets;
    int* d_cellCounts;
    int* d_particleIndices;
    Particle* d_sortedParticles;
    
    int* d_blockHistograms;
    int* d_blockSums;
    int* d_blockSumsScan;
    int maxBlockHistograms;
    
    int3 gridSize;
    int gridTotalSize;
    
    RigidBodyData* d_rigidBodies;
    int rigidBodyCount;
    
    cudaEvent_t eventStart, eventStop;
    float timeGrid, timeDensity, timeForces, timeIntegrate, timeCollision;
    int frameCount;
    float totalTime;
    
    void initGrid();
    void computeDensityPressure();
    void computeForces();
    void integrate();
    void handleCollisions();
    void applyBoundaryConditions();
    void updateGrid();
    void resizeGridBuffers();
    
    void printPerformanceStats();
};
