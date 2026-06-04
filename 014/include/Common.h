#pragma once

#include <cuda_runtime.h>
#include <vector_types.h>
#include <cmath>

struct float3 {
    float x, y, z;
    
    __host__ __device__ float3() : x(0), y(0), z(0) {}
    __host__ __device__ float3(float x, float y, float z) : x(x), y(y), z(z) {}
    
    __host__ __device__ float3 operator+(const float3& other) const {
        return float3(x + other.x, y + other.y, z + other.z);
    }
    
    __host__ __device__ float3 operator-(const float3& other) const {
        return float3(x - other.x, y - other.y, z - other.z);
    }
    
    __host__ __device__ float3 operator*(float s) const {
        return float3(x * s, y * s, z * s);
    }
    
    __host__ __device__ float3 operator/(float s) const {
        return float3(x / s, y / s, z / s);
    }
};

__host__ __device__ inline float dot(const float3& a, const float3& b) {
    return a.x * b.x + a.y * b.y + a.z * b.z;
}

__host__ __device__ inline float3 cross(const float3& a, const float3& b) {
    return float3(
        a.y * b.z - a.z * b.y,
        a.z * b.x - a.x * b.z,
        a.x * b.y - a.y * b.x
    );
}

__host__ __device__ inline float length(const float3& v) {
    return sqrtf(dot(v, v));
}

__host__ __device__ inline float3 normalize(const float3& v) {
    float len = length(v);
    return len > 0 ? v / len : float3(0, 0, 0);
}

const int FLUID_TYPE_WATER = 0;
const int FLUID_TYPE_OIL = 1;
const int MAX_FLUID_TYPES = 2;

struct Particle {
    float3 position;
    float3 velocity;
    float3 acceleration;
    float density;
    float pressure;
    float mass;
    int fluidType;
    float colorR;
    float colorG;
    float colorB;
};

struct FluidTypeParams {
    float restDensity;
    float viscosity;
    float colorR;
    float colorG;
    float colorB;
};

struct SPHParams {
    float particleRadius;
    float smoothingRadius;
    float stiffness;
    float gravity;
    float dt;
    int maxParticles;
    float3 boundaryMin;
    float3 boundaryMax;
    float surfaceTension;
    float interfaceTension;
    FluidTypeParams fluidTypes[MAX_FLUID_TYPES];
};

struct RigidBodyData {
    float3 position;
    float3 rotation;
    float3 linearVelocity;
    float3 angularVelocity;
    float mass;
    float3 halfExtents;
};

const int MAX_RIGID_BODIES = 16;
