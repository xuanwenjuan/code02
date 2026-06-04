#include "SPHSolver.cuh"
#include <iostream>
#include <cstring>
#include <algorithm>

__device__ __constant__ SPHParams d_params;

__device__ inline float poly6Kernel(float r, float h) {
    if (r > h) return 0.0f;
    float factor = 315.0f / (64.0f * 3.14159265f * powf(h, 9));
    float diff = h * h - r * r;
    return factor * diff * diff * diff;
}

__device__ inline float3 spikyGradient(float3 r, float h) {
    float len = length(r);
    if (len > h || len < 1e-6f) return float3(0, 0, 0);
    float factor = -45.0f / (3.14159265f * powf(h, 6));
    float diff = h - len;
    return normalize(r) * factor * diff * diff;
}

__device__ inline float viscosityLaplacian(float r, float h) {
    if (r > h) return 0.0f;
    float factor = 45.0f / (3.14159265f * powf(h, 6));
    return factor * (h - r);
}

__device__ inline int3 getGridCell(float3 pos, float cellSize) {
    return int3(
        floorf(pos.x / cellSize),
        floorf(pos.y / cellSize),
        floorf(pos.z / cellSize)
    );
}

__device__ inline int getGridIndex(int3 cell, int3 gridSize) {
    return (cell.z * gridSize.y + cell.y) * gridSize.x + cell.x;
}

__global__ void computeGridIndicesKernel(
    Particle* particles,
    int* gridCellIndices,
    int* gridParticleIndices,
    int count,
    int3 gridSize,
    float cellSize) {
    int i = blockIdx.x * blockDim.x + threadIdx.x;
    if (i >= count) return;
    
    float3 pos = particles[i].position;
    int3 cell = getGridCell(pos, cellSize);
    
    cell.x = min(max(cell.x, 0), gridSize.x - 1);
    cell.y = min(max(cell.y, 0), gridSize.y - 1);
    cell.z = min(max(cell.z, 0), gridSize.z - 1);
    
    int cellIdx = getGridIndex(cell, gridSize);
    gridCellIndices[i] = cellIdx;
    gridParticleIndices[i] = i;
}

__global__ void blockHistogramKernel(
    int* gridCellIndices,
    int* blockHistograms,
    int count,
    int gridTotalSize,
    int numBlocks,
    int blockSize) {
    
    __shared__ int sharedHist[1024];
    
    for (int i = threadIdx.x; i < 1024; i += blockDim.x) {
        sharedHist[i] = 0;
    }
    __syncthreads();
    
    int blockId = blockIdx.x;
    int blockStart = blockId * blockSize;
    int blockEnd = min(blockStart + blockSize, count);
    
    for (int i = blockStart + threadIdx.x; i < blockEnd; i += blockDim.x) {
        int idx = gridCellIndices[i];
        int sharedIdx = idx & 1023;
        atomicAdd(&sharedHist[sharedIdx], 1);
    }
    __syncthreads();
    
    for (int i = threadIdx.x; i < 1024; i += blockDim.x) {
        blockHistograms[blockId * 1024 + i] = sharedHist[i];
    }
}

__global__ void mergeBlockHistogramsKernel(
    int* blockHistograms,
    int* cellCounts,
    int gridTotalSize,
    int numBlocks) {
    
    int i = blockIdx.x * blockDim.x + threadIdx.x;
    if (i >= gridTotalSize) return;
    
    int count = 0;
    int sharedIdx = i & 1023;
    
    for (int b = 0; b < numBlocks; b++) {
        count += blockHistograms[b * 1024 + sharedIdx];
    }
    
    cellCounts[i] = count;
}

__global__ void exclusiveScanKernel(
    int* input,
    int* output,
    int* blockSums,
    int n,
    int blockSize) {
    
    __shared__ int shared[2048];
    
    int tid = threadIdx.x;
    int blockId = blockIdx.x;
    int start = 2 * blockId * blockSize;
    
    shared[tid] = (start + tid < n) ? input[start + tid] : 0;
    shared[tid + blockSize] = (start + tid + blockSize < n) ? input[start + tid + blockSize] : 0;
    __syncthreads();
    
    for (int d = 1; d <= blockSize; d <<= 1) {
        int t = tid + d;
        int val = 0;
        if (t < 2 * blockSize) {
            val = shared[t - d];
        }
        __syncthreads();
        if (t < 2 * blockSize) {
            shared[t] += val;
        }
        __syncthreads();
    }
    
    if (tid == 0 && blockSums != nullptr) {
        blockSums[blockId] = shared[2 * blockSize - 1];
    }
    
    if (start + tid < n) {
        output[start + tid] = (tid > 0) ? shared[tid - 1] : 0;
    }
    if (start + tid + blockSize < n) {
        output[start + tid + blockSize] = shared[tid + blockSize - 1];
    }
}

__global__ void addBlockSumsKernel(
    int* output,
    int* blockSums,
    int n,
    int blockSize) {
    
    int tid = threadIdx.x;
    int blockId = blockIdx.x;
    
    if (blockId == 0) return;
    
    int addVal = blockSums[blockId];
    int start = blockId * 2 * blockSize + tid;
    int end = min((blockId + 1) * 2 * blockSize, n);
    
    for (int i = start; i < end; i += blockDim.x) {
        output[i] += addVal;
    }
}

__global__ void reorderParticlesKernel(
    Particle* particles,
    Particle* sortedParticles,
    int* gridCellIndices,
    int* gridParticleIndices,
    int* gridOffsets,
    int* particleIndices,
    int count,
    int3 gridSize,
    float cellSize) {
    int i = blockIdx.x * blockDim.x + threadIdx.x;
    if (i >= count) return;
    
    int cellIdx = gridCellIndices[i];
    int originalIdx = gridParticleIndices[i];
    
    int offset = gridOffsets[cellIdx];
    int localIdx = atomicAdd(&particleIndices[cellIdx], 1);
    
    sortedParticles[offset + localIdx] = particles[originalIdx];
}

__global__ void computeDensityPressureKernel(
    Particle* particles,
    int* gridOffsets,
    int count,
    int3 gridSize,
    float cellSize) {
    int i = blockIdx.x * blockDim.x + threadIdx.x;
    if (i >= count) return;
    
    SPHParams params = d_params;
    Particle pi = particles[i];
    float3 pos = pi.position;
    int type_i = pi.fluidType;
    float density = 0.0f;
    float h = params.smoothingRadius;
    float h2 = h * h;
    float restDensity_i = params.fluidTypes[type_i].restDensity;
    
    int3 cell = getGridCell(pos, cellSize);
    
    #pragma unroll(3)
    for (int z = -1; z <= 1; z++) {
        #pragma unroll(3)
        for (int y = -1; y <= 1; y++) {
            #pragma unroll(3)
            for (int x = -1; x <= 1; x++) {
                int3 neighborCell = cell + int3(x, y, z);
                neighborCell.x = min(max(neighborCell.x, 0), gridSize.x - 1);
                neighborCell.y = min(max(neighborCell.y, 0), gridSize.y - 1);
                neighborCell.z = min(max(neighborCell.z, 0), gridSize.z - 1);
                
                int cellIdx = getGridIndex(neighborCell, gridSize);
                int start = gridOffsets[cellIdx];
                int end = (cellIdx + 1 < gridSize.x * gridSize.y * gridSize.z) ? gridOffsets[cellIdx + 1] : count;
                
                int j = start;
                #pragma unroll(8)
                for (; j + 7 < end; j += 8) {
                    Particle pj0 = particles[j];
                    Particle pj1 = particles[j + 1];
                    Particle pj2 = particles[j + 2];
                    Particle pj3 = particles[j + 3];
                    Particle pj4 = particles[j + 4];
                    Particle pj5 = particles[j + 5];
                    Particle pj6 = particles[j + 6];
                    Particle pj7 = particles[j + 7];
                    
                    float3 d0 = pos - pj0.position;
                    float r2_0 = dot(d0, d0);
                    if (r2_0 < h2) {
                        float r0 = sqrtf(r2_0);
                        density += pj0.mass * poly6Kernel(r0, h);
                    }
                    
                    float3 d1 = pos - pj1.position;
                    float r2_1 = dot(d1, d1);
                    if (r2_1 < h2) {
                        float r1 = sqrtf(r2_1);
                        density += pj1.mass * poly6Kernel(r1, h);
                    }
                    
                    float3 d2 = pos - pj2.position;
                    float r2_2 = dot(d2, d2);
                    if (r2_2 < h2) {
                        float r2 = sqrtf(r2_2);
                        density += pj2.mass * poly6Kernel(r2, h);
                    }
                    
                    float3 d3 = pos - pj3.position;
                    float r2_3 = dot(d3, d3);
                    if (r2_3 < h2) {
                        float r3 = sqrtf(r2_3);
                        density += pj3.mass * poly6Kernel(r3, h);
                    }
                    
                    float3 d4 = pos - pj4.position;
                    float r2_4 = dot(d4, d4);
                    if (r2_4 < h2) {
                        float r4 = sqrtf(r2_4);
                        density += pj4.mass * poly6Kernel(r4, h);
                    }
                    
                    float3 d5 = pos - pj5.position;
                    float r2_5 = dot(d5, d5);
                    if (r2_5 < h2) {
                        float r5 = sqrtf(r2_5);
                        density += pj5.mass * poly6Kernel(r5, h);
                    }
                    
                    float3 d6 = pos - pj6.position;
                    float r2_6 = dot(d6, d6);
                    if (r2_6 < h2) {
                        float r6 = sqrtf(r2_6);
                        density += pj6.mass * poly6Kernel(r6, h);
                    }
                    
                    float3 d7 = pos - pj7.position;
                    float r2_7 = dot(d7, d7);
                    if (r2_7 < h2) {
                        float r7 = sqrtf(r2_7);
                        density += pj7.mass * poly6Kernel(r7, h);
                    }
                }
                
                #pragma unroll(4)
                for (; j < end; j++) {
                    Particle pj = particles[j];
                    float3 d = pos - pj.position;
                    float r2 = dot(d, d);
                    if (r2 < h2) {
                        float r = sqrtf(r2);
                        density += pj.mass * poly6Kernel(r, h);
                    }
                }
            }
        }
    }
    
    particles[i].density = max(density, restDensity_i * 0.1f);
    particles[i].pressure = params.stiffness * (density - restDensity_i);
}

__device__ inline float getMeanViscosity(float mu_i, float mu_j) {
    return 2.0f * mu_i * mu_j / (mu_i + mu_j + 1e-6f);
}

__global__ void computeForcesKernel(
    Particle* particles,
    int* gridOffsets,
    int count,
    int3 gridSize,
    float cellSize) {
    int i = blockIdx.x * blockDim.x + threadIdx.x;
    if (i >= count) return;
    
    SPHParams params = d_params;
    Particle pi = particles[i];
    float3 pos = pi.position;
    float3 vel_i = pi.velocity;
    float density_i = pi.density;
    float pressure_i = pi.pressure;
    float mass_i = pi.mass;
    int type_i = pi.fluidType;
    float viscosity_i = params.fluidTypes[type_i].viscosity;
    
    float3 pressureForce(0, 0, 0);
    float3 viscosityForce(0, 0, 0);
    float3 surfaceTensionForce(0, 0, 0);
    
    float h = params.smoothingRadius;
    float h2 = h * h;
    float invDensity_i = 1.0f / density_i;
    float surfaceTension = params.surfaceTension;
    float interfaceTension = params.interfaceTension;
    
    int3 cell = getGridCell(pos, cellSize);
    
    #pragma unroll(3)
    for (int z = -1; z <= 1; z++) {
        #pragma unroll(3)
        for (int y = -1; y <= 1; y++) {
            #pragma unroll(3)
            for (int x = -1; x <= 1; x++) {
                int3 neighborCell = cell + int3(x, y, z);
                neighborCell.x = min(max(neighborCell.x, 0), gridSize.x - 1);
                neighborCell.y = min(max(neighborCell.y, 0), gridSize.y - 1);
                neighborCell.z = min(max(neighborCell.z, 0), gridSize.z - 1);
                
                int cellIdx = getGridIndex(neighborCell, gridSize);
                int start = gridOffsets[cellIdx];
                int end = (cellIdx + 1 < gridSize.x * gridSize.y * gridSize.z) ? gridOffsets[cellIdx + 1] : count;
                
                int j = start;
                #pragma unroll(8)
                for (; j + 7 < end; j += 8) {
                    Particle pj0 = particles[j];
                    Particle pj1 = particles[j + 1];
                    Particle pj2 = particles[j + 2];
                    Particle pj3 = particles[j + 3];
                    Particle pj4 = particles[j + 4];
                    Particle pj5 = particles[j + 5];
                    Particle pj6 = particles[j + 6];
                    Particle pj7 = particles[j + 7];
                    
                    float3 r_vec0 = pos - pj0.position;
                    float r2_0 = dot(r_vec0, r_vec0);
                    if (r2_0 < h2 && r2_0 > 1e-12f && j != i) {
                        float r0 = sqrtf(r2_0);
                        float density_j0 = pj0.density;
                        float pressure_j0 = pj0.pressure;
                        int type_j0 = pj0.fluidType;
                        float viscosity_j0 = params.fluidTypes[type_j0].viscosity;
                        float meanVisc0 = getMeanViscosity(viscosity_i, viscosity_j0);
                        
                        float3 grad0 = spikyGradient(r_vec0, h);
                        pressureForce = pressureForce + grad0 * (-pj0.mass * (pressure_i + pressure_j0) / (2.0f * density_j0));
                        
                        float3 vel_diff0 = pj0.velocity - vel_i;
                        float lap0 = viscosityLaplacian(r0, h);
                        viscosityForce = viscosityForce + vel_diff0 * (meanVisc0 * pj0.mass * lap0 / density_j0);
                        
                        float3 n0 = normalize(r_vec0);
                        float kernel0 = poly6Kernel(r0, h);
                        if (type_i == type_j0) {
                            surfaceTensionForce = surfaceTensionForce - n0 * (surfaceTension * pj0.mass * kernel0 / density_j0);
                        } else {
                            surfaceTensionForce = surfaceTensionForce - n0 * (interfaceTension * pj0.mass * kernel0 / density_j0);
                        }
                    }
                    
                    int j1 = j + 1;
                    float3 r_vec1 = pos - pj1.position;
                    float r2_1 = dot(r_vec1, r_vec1);
                    if (r2_1 < h2 && r2_1 > 1e-12f && j1 != i) {
                        float r1 = sqrtf(r2_1);
                        float density_j1 = pj1.density;
                        float pressure_j1 = pj1.pressure;
                        int type_j1 = pj1.fluidType;
                        float viscosity_j1 = params.fluidTypes[type_j1].viscosity;
                        float meanVisc1 = getMeanViscosity(viscosity_i, viscosity_j1);
                        
                        float3 grad1 = spikyGradient(r_vec1, h);
                        pressureForce = pressureForce + grad1 * (-pj1.mass * (pressure_i + pressure_j1) / (2.0f * density_j1));
                        
                        float3 vel_diff1 = pj1.velocity - vel_i;
                        float lap1 = viscosityLaplacian(r1, h);
                        viscosityForce = viscosityForce + vel_diff1 * (meanVisc1 * pj1.mass * lap1 / density_j1);
                        
                        float3 n1 = normalize(r_vec1);
                        float kernel1 = poly6Kernel(r1, h);
                        if (type_i == type_j1) {
                            surfaceTensionForce = surfaceTensionForce - n1 * (surfaceTension * pj1.mass * kernel1 / density_j1);
                        } else {
                            surfaceTensionForce = surfaceTensionForce - n1 * (interfaceTension * pj1.mass * kernel1 / density_j1);
                        }
                    }
                    
                    int j2 = j + 2;
                    float3 r_vec2 = pos - pj2.position;
                    float r2_2 = dot(r_vec2, r_vec2);
                    if (r2_2 < h2 && r2_2 > 1e-12f && j2 != i) {
                        float r2 = sqrtf(r2_2);
                        float density_j2 = pj2.density;
                        float pressure_j2 = pj2.pressure;
                        int type_j2 = pj2.fluidType;
                        float viscosity_j2 = params.fluidTypes[type_j2].viscosity;
                        float meanVisc2 = getMeanViscosity(viscosity_i, viscosity_j2);
                        
                        float3 grad2 = spikyGradient(r_vec2, h);
                        pressureForce = pressureForce + grad2 * (-pj2.mass * (pressure_i + pressure_j2) / (2.0f * density_j2));
                        
                        float3 vel_diff2 = pj2.velocity - vel_i;
                        float lap2 = viscosityLaplacian(r2, h);
                        viscosityForce = viscosityForce + vel_diff2 * (meanVisc2 * pj2.mass * lap2 / density_j2);
                        
                        float3 n2 = normalize(r_vec2);
                        float kernel2 = poly6Kernel(r2, h);
                        if (type_i == type_j2) {
                            surfaceTensionForce = surfaceTensionForce - n2 * (surfaceTension * pj2.mass * kernel2 / density_j2);
                        } else {
                            surfaceTensionForce = surfaceTensionForce - n2 * (interfaceTension * pj2.mass * kernel2 / density_j2);
                        }
                    }
                    
                    int j3 = j + 3;
                    float3 r_vec3 = pos - pj3.position;
                    float r2_3 = dot(r_vec3, r_vec3);
                    if (r2_3 < h2 && r2_3 > 1e-12f && j3 != i) {
                        float r3 = sqrtf(r2_3);
                        float density_j3 = pj3.density;
                        float pressure_j3 = pj3.pressure;
                        int type_j3 = pj3.fluidType;
                        float viscosity_j3 = params.fluidTypes[type_j3].viscosity;
                        float meanVisc3 = getMeanViscosity(viscosity_i, viscosity_j3);
                        
                        float3 grad3 = spikyGradient(r_vec3, h);
                        pressureForce = pressureForce + grad3 * (-pj3.mass * (pressure_i + pressure_j3) / (2.0f * density_j3));
                        
                        float3 vel_diff3 = pj3.velocity - vel_i;
                        float lap3 = viscosityLaplacian(r3, h);
                        viscosityForce = viscosityForce + vel_diff3 * (meanVisc3 * pj3.mass * lap3 / density_j3);
                        
                        float3 n3 = normalize(r_vec3);
                        float kernel3 = poly6Kernel(r3, h);
                        if (type_i == type_j3) {
                            surfaceTensionForce = surfaceTensionForce - n3 * (surfaceTension * pj3.mass * kernel3 / density_j3);
                        } else {
                            surfaceTensionForce = surfaceTensionForce - n3 * (interfaceTension * pj3.mass * kernel3 / density_j3);
                        }
                    }
                    
                    int j4 = j + 4;
                    float3 r_vec4 = pos - pj4.position;
                    float r2_4 = dot(r_vec4, r_vec4);
                    if (r2_4 < h2 && r2_4 > 1e-12f && j4 != i) {
                        float r4 = sqrtf(r2_4);
                        float density_j4 = pj4.density;
                        float pressure_j4 = pj4.pressure;
                        int type_j4 = pj4.fluidType;
                        float viscosity_j4 = params.fluidTypes[type_j4].viscosity;
                        float meanVisc4 = getMeanViscosity(viscosity_i, viscosity_j4);
                        
                        float3 grad4 = spikyGradient(r_vec4, h);
                        pressureForce = pressureForce + grad4 * (-pj4.mass * (pressure_i + pressure_j4) / (2.0f * density_j4));
                        
                        float3 vel_diff4 = pj4.velocity - vel_i;
                        float lap4 = viscosityLaplacian(r4, h);
                        viscosityForce = viscosityForce + vel_diff4 * (meanVisc4 * pj4.mass * lap4 / density_j4);
                        
                        float3 n4 = normalize(r_vec4);
                        float kernel4 = poly6Kernel(r4, h);
                        if (type_i == type_j4) {
                            surfaceTensionForce = surfaceTensionForce - n4 * (surfaceTension * pj4.mass * kernel4 / density_j4);
                        } else {
                            surfaceTensionForce = surfaceTensionForce - n4 * (interfaceTension * pj4.mass * kernel4 / density_j4);
                        }
                    }
                    
                    int j5 = j + 5;
                    float3 r_vec5 = pos - pj5.position;
                    float r2_5 = dot(r_vec5, r_vec5);
                    if (r2_5 < h2 && r2_5 > 1e-12f && j5 != i) {
                        float r5 = sqrtf(r2_5);
                        float density_j5 = pj5.density;
                        float pressure_j5 = pj5.pressure;
                        int type_j5 = pj5.fluidType;
                        float viscosity_j5 = params.fluidTypes[type_j5].viscosity;
                        float meanVisc5 = getMeanViscosity(viscosity_i, viscosity_j5);
                        
                        float3 grad5 = spikyGradient(r_vec5, h);
                        pressureForce = pressureForce + grad5 * (-pj5.mass * (pressure_i + pressure_j5) / (2.0f * density_j5));
                        
                        float3 vel_diff5 = pj5.velocity - vel_i;
                        float lap5 = viscosityLaplacian(r5, h);
                        viscosityForce = viscosityForce + vel_diff5 * (meanVisc5 * pj5.mass * lap5 / density_j5);
                        
                        float3 n5 = normalize(r_vec5);
                        float kernel5 = poly6Kernel(r5, h);
                        if (type_i == type_j5) {
                            surfaceTensionForce = surfaceTensionForce - n5 * (surfaceTension * pj5.mass * kernel5 / density_j5);
                        } else {
                            surfaceTensionForce = surfaceTensionForce - n5 * (interfaceTension * pj5.mass * kernel5 / density_j5);
                        }
                    }
                    
                    int j6 = j + 6;
                    float3 r_vec6 = pos - pj6.position;
                    float r2_6 = dot(r_vec6, r_vec6);
                    if (r2_6 < h2 && r2_6 > 1e-12f && j6 != i) {
                        float r6 = sqrtf(r2_6);
                        float density_j6 = pj6.density;
                        float pressure_j6 = pj6.pressure;
                        int type_j6 = pj6.fluidType;
                        float viscosity_j6 = params.fluidTypes[type_j6].viscosity;
                        float meanVisc6 = getMeanViscosity(viscosity_i, viscosity_j6);
                        
                        float3 grad6 = spikyGradient(r_vec6, h);
                        pressureForce = pressureForce + grad6 * (-pj6.mass * (pressure_i + pressure_j6) / (2.0f * density_j6));
                        
                        float3 vel_diff6 = pj6.velocity - vel_i;
                        float lap6 = viscosityLaplacian(r6, h);
                        viscosityForce = viscosityForce + vel_diff6 * (meanVisc6 * pj6.mass * lap6 / density_j6);
                        
                        float3 n6 = normalize(r_vec6);
                        float kernel6 = poly6Kernel(r6, h);
                        if (type_i == type_j6) {
                            surfaceTensionForce = surfaceTensionForce - n6 * (surfaceTension * pj6.mass * kernel6 / density_j6);
                        } else {
                            surfaceTensionForce = surfaceTensionForce - n6 * (interfaceTension * pj6.mass * kernel6 / density_j6);
                        }
                    }
                    
                    int j7 = j + 7;
                    float3 r_vec7 = pos - pj7.position;
                    float r2_7 = dot(r_vec7, r_vec7);
                    if (r2_7 < h2 && r2_7 > 1e-12f && j7 != i) {
                        float r7 = sqrtf(r2_7);
                        float density_j7 = pj7.density;
                        float pressure_j7 = pj7.pressure;
                        int type_j7 = pj7.fluidType;
                        float viscosity_j7 = params.fluidTypes[type_j7].viscosity;
                        float meanVisc7 = getMeanViscosity(viscosity_i, viscosity_j7);
                        
                        float3 grad7 = spikyGradient(r_vec7, h);
                        pressureForce = pressureForce + grad7 * (-pj7.mass * (pressure_i + pressure_j7) / (2.0f * density_j7));
                        
                        float3 vel_diff7 = pj7.velocity - vel_i;
                        float lap7 = viscosityLaplacian(r7, h);
                        viscosityForce = viscosityForce + vel_diff7 * (meanVisc7 * pj7.mass * lap7 / density_j7);
                        
                        float3 n7 = normalize(r_vec7);
                        float kernel7 = poly6Kernel(r7, h);
                        if (type_i == type_j7) {
                            surfaceTensionForce = surfaceTensionForce - n7 * (surfaceTension * pj7.mass * kernel7 / density_j7);
                        } else {
                            surfaceTensionForce = surfaceTensionForce - n7 * (interfaceTension * pj7.mass * kernel7 / density_j7);
                        }
                    }
                }
                
                #pragma unroll(4)
                for (; j < end; j++) {
                    if (j == i) continue;
                    
                    Particle pj = particles[j];
                    float3 r_vec = pos - pj.position;
                    float r2 = dot(r_vec, r_vec);
                    
                    if (r2 < h2 && r2 > 1e-12f) {
                        float r = sqrtf(r2);
                        float density_j = pj.density;
                        float pressure_j = pj.pressure;
                        int type_j = pj.fluidType;
                        float viscosity_j = params.fluidTypes[type_j].viscosity;
                        float meanVisc = getMeanViscosity(viscosity_i, viscosity_j);
                        
                        float3 grad = spikyGradient(r_vec, h);
                        pressureForce = pressureForce + grad * (-pj.mass * (pressure_i + pressure_j) / (2.0f * density_j));
                        
                        float3 vel_diff = pj.velocity - vel_i;
                        float lap = viscosityLaplacian(r, h);
                        viscosityForce = viscosityForce + vel_diff * (meanVisc * pj.mass * lap / density_j);
                        
                        float3 n = normalize(r_vec);
                        float kernel = poly6Kernel(r, h);
                        if (type_i == type_j) {
                            surfaceTensionForce = surfaceTensionForce - n * (surfaceTension * pj.mass * kernel / density_j);
                        } else {
                            surfaceTensionForce = surfaceTensionForce - n * (interfaceTension * pj.mass * kernel / density_j);
                        }
                    }
                }
            }
        }
    }
    
    float3 gravity(0, -params.gravity, 0);
    float invMass_i = 1.0f / mass_i;
    particles[i].acceleration = (pressureForce + viscosityForce + surfaceTensionForce) * invDensity_i + gravity;
}

__global__ void rigidBodyCollisionKernel(
    Particle* particles,
    RigidBodyData* rigidBodies,
    int rigidBodyCount,
    int count) {
    int i = blockIdx.x * blockDim.x + threadIdx.x;
    if (i >= count) return;
    
    SPHParams params = d_params;
    float3 pos = particles[i].position;
    float3 vel = particles[i].velocity;
    
    #pragma unroll(4)
    for (int b = 0; b < rigidBodyCount; b++) {
        RigidBodyData body = rigidBodies[b];
        
        float3 relPos = pos - body.position;
        float3 halfExt = body.halfExtents;
        
        float3 diff = relPos;
        diff.x = fmaxf(-halfExt.x, fminf(halfExt.x, diff.x));
        diff.y = fmaxf(-halfExt.y, fminf(halfExt.y, diff.y));
        diff.z = fmaxf(-halfExt.z, fminf(halfExt.z, diff.z));
        
        float3 closest = body.position + diff;
        float3 normal = pos - closest;
        float dist = length(normal);
        
        if (dist < params.particleRadius * 2.0f && dist > 1e-6f) {
            normal = normalize(normal);
            
            float3 r = closest - body.position;
            float3 bodyVelAtPoint = body.linearVelocity + cross(body.angularVelocity, r);
            
            float3 relVel = vel - bodyVelAtPoint;
            float velAlongNormal = dot(relVel, normal);
            
            if (velAlongNormal > 0) continue;
            
            float restitution = 0.3f;
            float impulse = -(1 + restitution) * velAlongNormal;
            impulse /= (1.0f / particles[i].mass + 1.0f / body.mass);
            
            float3 impulseVec = normal * impulse;
            
            particles[i].velocity = particles[i].velocity + impulseVec / particles[i].mass;
            
            float penetration = params.particleRadius * 2.0f - dist;
            particles[i].position = pos + normal * penetration * 0.5f;
        }
    }
}

__global__ void integrateKernel(
    Particle* particles,
    int count) {
    int i = blockIdx.x * blockDim.x + threadIdx.x;
    if (i >= count) return;
    
    SPHParams params = d_params;
    
    particles[i].velocity = particles[i].velocity + particles[i].acceleration * params.dt;
    
    float speed = length(particles[i].velocity);
    if (speed > 50.0f) {
        particles[i].velocity = normalize(particles[i].velocity) * 50.0f;
    }
    
    particles[i].position = particles[i].position + particles[i].velocity * params.dt;
}

__global__ void boundaryConditionsKernel(
    Particle* particles,
    int count) {
    int i = blockIdx.x * blockDim.x + threadIdx.x;
    if (i >= count) return;
    
    SPHParams params = d_params;
    float3 pos = particles[i].position;
    float3 vel = particles[i].velocity;
    
    float boundaryDamping = 0.5f;
    float radius = params.particleRadius;
    
    if (pos.x < params.boundaryMin.x + radius) {
        pos.x = params.boundaryMin.x + radius;
        vel.x = -vel.x * boundaryDamping;
    }
    if (pos.x > params.boundaryMax.x - radius) {
        pos.x = params.boundaryMax.x - radius;
        vel.x = -vel.x * boundaryDamping;
    }
    if (pos.y < params.boundaryMin.y + radius) {
        pos.y = params.boundaryMin.y + radius;
        vel.y = -vel.y * boundaryDamping;
    }
    if (pos.y > params.boundaryMax.y - radius) {
        pos.y = params.boundaryMax.y - radius;
        vel.y = -vel.y * boundaryDamping;
    }
    if (pos.z < params.boundaryMin.z + radius) {
        pos.z = params.boundaryMin.z + radius;
        vel.z = -vel.z * boundaryDamping;
    }
    if (pos.z > params.boundaryMax.z - radius) {
        pos.z = params.boundaryMax.z - radius;
        vel.z = -vel.z * boundaryDamping;
    }
    
    particles[i].position = pos;
    particles[i].velocity = vel;
}

__global__ void copyPositionsKernel(
    Particle* particles,
    float3* positions,
    int count) {
    int i = blockIdx.x * blockDim.x + threadIdx.x;
    if (i >= count) return;
    positions[i] = particles[i].position;
}

__global__ void copyColorsKernel(
    Particle* particles,
    float3* colors,
    int count) {
    int i = blockIdx.x * blockDim.x + threadIdx.x;
    if (i >= count) return;
    colors[i] = float3(particles[i].colorR, particles[i].colorG, particles[i].colorB);
}

SPHSolver::SPHSolver()
    : particleCount(0), maxParticles(0),
      d_particles(nullptr), d_positions(nullptr), d_colors(nullptr),
      d_gridCellIndices(nullptr), d_gridParticleIndices(nullptr),
      d_gridOffsets(nullptr), d_cellCounts(nullptr),
      d_particleIndices(nullptr), d_sortedParticles(nullptr),
      d_blockHistograms(nullptr), d_blockSums(nullptr), d_blockSumsScan(nullptr),
      maxBlockHistograms(0),
      gridSize(int3(0, 0, 0)), gridTotalSize(0),
      d_rigidBodies(nullptr), rigidBodyCount(0),
      timeGrid(0), timeDensity(0), timeForces(0), timeIntegrate(0), timeCollision(0),
      frameCount(0), totalTime(0) {
    cudaEventCreate(&eventStart);
    cudaEventCreate(&eventStop);
}

SPHSolver::~SPHSolver() {
    cleanup();
}

bool SPHSolver::init(const SPHParams& params) {
    this->params = params;
    maxParticles = params.maxParticles;
    
    cudaMalloc(&d_particles, maxParticles * sizeof(Particle));
    cudaMalloc(&d_positions, maxParticles * sizeof(float3));
    cudaMalloc(&d_colors, maxParticles * sizeof(float3));
    cudaMalloc(&d_gridCellIndices, maxParticles * sizeof(int));
    cudaMalloc(&d_gridParticleIndices, maxParticles * sizeof(int));
    cudaMalloc(&d_rigidBodies, MAX_RIGID_BODIES * sizeof(RigidBodyData));
    cudaMalloc(&d_sortedParticles, maxParticles * sizeof(Particle));
    
    int initialGridSize = 100 * 100 * 100;
    cudaMalloc(&d_gridOffsets, initialGridSize * sizeof(int));
    cudaMalloc(&d_cellCounts, initialGridSize * sizeof(int));
    cudaMalloc(&d_particleIndices, initialGridSize * sizeof(int));
    
    maxBlockHistograms = (maxParticles + 1023) / 1024;
    cudaMalloc(&d_blockHistograms, maxBlockHistograms * 1024 * sizeof(int));
    cudaMalloc(&d_blockSums, 4096 * sizeof(int));
    cudaMalloc(&d_blockSumsScan, 4096 * sizeof(int));
    
    gridTotalSize = initialGridSize;
    
    cudaMemcpyToSymbol(d_params, &params, sizeof(SPHParams));
    
    return cudaGetLastError() == cudaSuccess;
}

void SPHSolver::cleanup() {
    cudaFree(d_particles);
    cudaFree(d_positions);
    cudaFree(d_colors);
    cudaFree(d_gridCellIndices);
    cudaFree(d_gridParticleIndices);
    cudaFree(d_gridOffsets);
    cudaFree(d_cellCounts);
    cudaFree(d_particleIndices);
    cudaFree(d_sortedParticles);
    cudaFree(d_blockHistograms);
    cudaFree(d_blockSums);
    cudaFree(d_blockSumsScan);
    cudaFree(d_rigidBodies);
    
    cudaEventDestroy(eventStart);
    cudaEventDestroy(eventStop);
}

void SPHSolver::resizeGridBuffers() {
    int newSize = gridTotalSize;
    
    if (newSize <= 0) {
        newSize = 100 * 100 * 100;
    }
    
    cudaFree(d_gridOffsets);
    cudaFree(d_cellCounts);
    cudaFree(d_particleIndices);
    
    cudaMalloc(&d_gridOffsets, newSize * sizeof(int));
    cudaMalloc(&d_cellCounts, newSize * sizeof(int));
    cudaMalloc(&d_particleIndices, newSize * sizeof(int));
}

void SPHSolver::addParticles(const std::vector<Particle>& particles) {
    int newCount = min(particleCount + (int)particles.size(), maxParticles);
    int copyCount = newCount - particleCount;
    
    if (copyCount > 0) {
        cudaMemcpy(d_particles + particleCount, particles.data(), 
                   copyCount * sizeof(Particle), cudaMemcpyHostToDevice);
        particleCount = newCount;
    }
}

void SPHSolver::addParticleBlock(const float3& position, int sizeX, int sizeY, int sizeZ, float spacing, int fluidType) {
    std::vector<Particle> particles;
    
    FluidTypeParams fluidParams = params.fluidTypes[fluidType];
    float restDensity = fluidParams.restDensity;
    
    for (int z = 0; z < sizeZ; z++) {
        for (int y = 0; y < sizeY; y++) {
            for (int x = 0; x < sizeX; x++) {
                Particle p;
                p.position = float3(
                    position.x + x * spacing,
                    position.y + y * spacing,
                    position.z + z * spacing
                );
                p.velocity = float3(0, 0, 0);
                p.acceleration = float3(0, 0, 0);
                p.density = restDensity;
                p.pressure = 0;
                p.mass = restDensity * spacing * spacing * spacing;
                p.fluidType = fluidType;
                p.colorR = fluidParams.colorR;
                p.colorG = fluidParams.colorG;
                p.colorB = fluidParams.colorB;
                particles.push_back(p);
            }
        }
    }
    
    addParticles(particles);
}

Particle* SPHSolver::getParticles() {
    return d_particles;
}

float3* SPHSolver::getPositions() {
    return d_positions;
}

float3* SPHSolver::getColors() {
    return d_colors;
}

void SPHSolver::setRigidBodies(const std::vector<RigidBodyData>& bodies) {
    rigidBodyCount = min((int)bodies.size(), MAX_RIGID_BODIES);
    cudaMemcpy(d_rigidBodies, bodies.data(), rigidBodyCount * sizeof(RigidBodyData), cudaMemcpyHostToDevice);
}

void SPHSolver::updateGrid() {
    float cellSize = params.smoothingRadius;
    int3 newGridSize = int3(
        (int)ceilf((params.boundaryMax.x - params.boundaryMin.x) / cellSize) + 2,
        (int)ceilf((params.boundaryMax.y - params.boundaryMin.y) / cellSize) + 2,
        (int)ceilf((params.boundaryMax.z - params.boundaryMin.z) / cellSize) + 2
    );
    int newGridTotalSize = newGridSize.x * newGridSize.y * newGridSize.z;
    
    if (newGridTotalSize != gridTotalSize || 
        newGridSize.x != gridSize.x || 
        newGridSize.y != gridSize.y || 
        newGridSize.z != gridSize.z) {
        gridSize = newGridSize;
        gridTotalSize = newGridTotalSize;
        resizeGridBuffers();
    }
    
    int blockSize = 256;
    int gridBlocks = (particleCount + blockSize - 1) / blockSize;
    
    computeGridIndicesKernel<<<gridBlocks, blockSize>>>(
        d_particles, d_gridCellIndices, d_gridParticleIndices,
        particleCount, gridSize, cellSize);
    
    int histogramBlockSize = 1024;
    int numHistogramBlocks = (particleCount + histogramBlockSize - 1) / histogramBlockSize;
    
    blockHistogramKernel<<<numHistogramBlocks, 64>>>(
        d_gridCellIndices, d_blockHistograms,
        particleCount, gridTotalSize, numHistogramBlocks, histogramBlockSize);
    
    int mergeBlocks = (gridTotalSize + 256 - 1) / 256;
    mergeBlockHistogramsKernel<<<mergeBlocks, 256>>>(
        d_blockHistograms, d_cellCounts, gridTotalSize, numHistogramBlocks);
    
    int scanBlockSize = 512;
    int scanBlocks = (gridTotalSize + 2 * scanBlockSize - 1) / (2 * scanBlockSize);
    
    exclusiveScanKernel<<<scanBlocks, scanBlockSize>>>(
        d_cellCounts, d_gridOffsets, d_blockSums, gridTotalSize, scanBlockSize);
    
    if (scanBlocks > 1) {
        int scan2Blocks = (scanBlocks + 2 * scanBlockSize - 1) / (2 * scanBlockSize);
        exclusiveScanKernel<<<scan2Blocks, scanBlockSize>>>(
            d_blockSums, d_blockSumsScan, nullptr, scanBlocks, scanBlockSize);
        
        addBlockSumsKernel<<<scanBlocks, scanBlockSize>>>(
            d_gridOffsets, d_blockSumsScan, gridTotalSize, scanBlockSize);
    }
    
    cudaMemset(d_particleIndices, 0, gridTotalSize * sizeof(int));
    
    reorderParticlesKernel<<<gridBlocks, blockSize>>>(
        d_particles, d_sortedParticles,
        d_gridCellIndices, d_gridParticleIndices,
        d_gridOffsets, d_particleIndices,
        particleCount, gridSize, cellSize);
    
    cudaMemcpy(d_particles, d_sortedParticles, particleCount * sizeof(Particle), cudaMemcpyDeviceToDevice);
}

void SPHSolver::computeDensityPressure() {
    float cellSize = params.smoothingRadius;
    
    int blockSize = 256;
    int gridBlocks = (particleCount + blockSize - 1) / blockSize;
    
    computeDensityPressureKernel<<<gridBlocks, blockSize>>>(
        d_particles, d_gridOffsets, particleCount, gridSize, cellSize);
}

void SPHSolver::computeForces() {
    float cellSize = params.smoothingRadius;
    
    int blockSize = 256;
    int gridBlocks = (particleCount + blockSize - 1) / blockSize;
    
    computeForcesKernel<<<gridBlocks, blockSize>>>(
        d_particles, d_gridOffsets, particleCount, gridSize, cellSize);
}

void SPHSolver::handleCollisions() {
    if (rigidBodyCount == 0) return;
    
    int blockSize = 256;
    int gridBlocks = (particleCount + blockSize - 1) / blockSize;
    
    rigidBodyCollisionKernel<<<gridBlocks, blockSize>>>(
        d_particles, d_rigidBodies, rigidBodyCount, particleCount);
}

void SPHSolver::integrate() {
    int blockSize = 256;
    int gridBlocks = (particleCount + blockSize - 1) / blockSize;
    
    integrateKernel<<<gridBlocks, blockSize>>>(d_particles, particleCount);
}

void SPHSolver::applyBoundaryConditions() {
    int blockSize = 256;
    int gridBlocks = (particleCount + blockSize - 1) / blockSize;
    
    boundaryConditionsKernel<<<gridBlocks, blockSize>>>(d_particles, particleCount);
}

void SPHSolver::step() {
    if (particleCount == 0) return;
    
    float ms;
    
    cudaEventRecord(eventStart);
    updateGrid();
    cudaEventRecord(eventStop);
    cudaEventSynchronize(eventStop);
    cudaEventElapsedTime(&ms, eventStart, eventStop);
    timeGrid = ms;
    
    cudaEventRecord(eventStart);
    computeDensityPressure();
    cudaEventRecord(eventStop);
    cudaEventSynchronize(eventStop);
    cudaEventElapsedTime(&ms, eventStart, eventStop);
    timeDensity = ms;
    
    cudaEventRecord(eventStart);
    computeForces();
    cudaEventRecord(eventStop);
    cudaEventSynchronize(eventStop);
    cudaEventElapsedTime(&ms, eventStart, eventStop);
    timeForces = ms;
    
    cudaEventRecord(eventStart);
    handleCollisions();
    cudaEventRecord(eventStop);
    cudaEventSynchronize(eventStop);
    cudaEventElapsedTime(&ms, eventStart, eventStop);
    timeCollision = ms;
    
    cudaEventRecord(eventStart);
    integrate();
    applyBoundaryConditions();
    cudaEventRecord(eventStop);
    cudaEventSynchronize(eventStop);
    cudaEventElapsedTime(&ms, eventStart, eventStop);
    timeIntegrate = ms;
    
    int blockSize = 256;
    int gridBlocks = (particleCount + blockSize - 1) / blockSize;
    copyPositionsKernel<<<gridBlocks, blockSize>>>(d_particles, d_positions, particleCount);
    copyColorsKernel<<<gridBlocks, blockSize>>>(d_particles, d_colors, particleCount);
    
    totalTime = timeGrid + timeDensity + timeForces + timeCollision + timeIntegrate;
    frameCount++;
    
    if (frameCount % 60 == 0) {
        printPerformanceStats();
    }
}

void SPHSolver::printPerformanceStats() {
    printf("\n=== SPH Performance Stats (%d particles) ===\n", particleCount);
    printf("Grid Update:      %.2f ms (%.1f%%)\n", timeGrid, 100.0f * timeGrid / totalTime);
    printf("Density/Pressure: %.2f ms (%.1f%%)\n", timeDensity, 100.0f * timeDensity / totalTime);
    printf("Forces (SPH):     %.2f ms (%.1f%%)\n", timeForces, 100.0f * timeForces / totalTime);
    printf("Rigid Collision:  %.2f ms (%.1f%%)\n", timeCollision, 100.0f * timeCollision / totalTime);
    printf("Integrate:        %.2f ms (%.1f%%)\n", timeIntegrate, 100.0f * timeIntegrate / totalTime);
    printf("Total:            %.2f ms (%.1f FPS)\n", totalTime, 1000.0f / totalTime);
    printf("=========================================\n");
}

void SPHSolver::update() {
}
