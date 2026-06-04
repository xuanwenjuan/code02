#pragma once

#include "Common.h"
#include <PxPhysicsAPI.h>
#include <vector>
#include <map>

using namespace physx;

struct RigidBody {
    PxRigidDynamic* actor;
    PxShape* shape;
    int id;
    bool isStatic;
};

class PhysicsSystem {
public:
    PhysicsSystem();
    ~PhysicsSystem();
    
    bool init();
    void cleanup();
    
    void step(float dt);
    
    RigidBody* addBox(const float3& position, const float3& halfExtents, float mass, bool isStatic = false);
    RigidBody* addSphere(const float3& position, float radius, float mass, bool isStatic = false);
    
    void removeRigidBody(RigidBody* body);
    
    void setPosition(RigidBody* body, const float3& position);
    void setLinearVelocity(RigidBody* body, const float3& velocity);
    void setAngularVelocity(RigidBody* body, const float3& velocity);
    
    float3 getPosition(const RigidBody* body) const;
    float3 getLinearVelocity(const RigidBody* body) const;
    float3 getAngularVelocity(const RigidBody* body) const;
    float3 getHalfExtents(const RigidBody* body) const;
    
    void applyForce(RigidBody* body, const float3& force);
    void applyTorque(RigidBody* body, const float3& torque);
    
    std::vector<RigidBodyData> getRigidBodyData() const;
    const std::vector<RigidBody*>& getRigidBodies() const { return rigidBodies; }
    
    RigidBody* pickBody(const float3& rayOrigin, const float3& rayDir, float& t);
    
private:
    PxFoundation* foundation;
    PxPhysics* physics;
    PxScene* scene;
    PxDefaultCpuDispatcher* dispatcher;
    PxMaterial* defaultMaterial;
    
    std::vector<RigidBody*> rigidBodies;
    int nextId;
    
    PxFilterFlags filterShader(PxFilterObjectAttributes attributes0, PxFilterData filterData0,
                               PxFilterObjectAttributes attributes1, PxFilterData filterData1,
                               PxPairFlags& pairFlags, const void* constantBlock, PxU32 constantBlockSize);
    
    static PxFilterFlags filterShaderStatic(PxFilterObjectAttributes attributes0, PxFilterData filterData0,
                                            PxFilterObjectAttributes attributes1, PxFilterData filterData1,
                                            PxPairFlags& pairFlags, const void* constantBlock, PxU32 constantBlockSize);
};
