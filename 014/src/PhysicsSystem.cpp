#include "PhysicsSystem.h"
#include <iostream>

PhysicsSystem* physicsSystemInstance = nullptr;

PhysicsSystem::PhysicsSystem()
    : foundation(nullptr), physics(nullptr), scene(nullptr),
      dispatcher(nullptr), defaultMaterial(nullptr), nextId(0) {
    physicsSystemInstance = this;
}

PhysicsSystem::~PhysicsSystem() {
    cleanup();
}

PxFilterFlags PhysicsSystem::filterShaderStatic(PxFilterObjectAttributes attributes0, PxFilterData filterData0,
                                             PxFilterObjectAttributes attributes1, PxFilterData filterData1,
                                             PxPairFlags& pairFlags, const void* constantBlock, PxU32 constantBlockSize) {
    if (physicsSystemInstance) {
        return physicsSystemInstance->filterShader(attributes0, filterData0, attributes1, filterData1,
                                                pairFlags, constantBlock, constantBlockSize);
    }
    return PxFilterFlag::eDEFAULT;
}

PxFilterFlags PhysicsSystem::filterShader(PxFilterObjectAttributes attributes0, PxFilterData filterData0,
                                      PxFilterObjectAttributes attributes1, PxFilterData filterData1,
                                      PxPairFlags& pairFlags, const void* constantBlock, PxU32 constantBlockSize) {
    pairFlags = PxPairFlag::eCONTACT_DEFAULT | PxPairFlag::eNOTIFY_TOUCH_FOUND | PxPairFlag::eNOTIFY_TOUCH_LOST;
    return PxFilterFlag::eDEFAULT;
}

bool PhysicsSystem::init() {
    foundation = PxCreateFoundation(PX_PHYSICS_VERSION, PxDefaultAllocator(), PxDefaultErrorCallback());
    if (!foundation) {
        std::cerr << "Failed to create PhysX foundation" << std::endl;
        return false;
    }

    PxTolerancesScale scale;
    scale.length = 1.0f;
    scale.speed = 9.81f;

    physics = PxCreatePhysics(PX_PHYSICS_VERSION, *foundation, scale);
    if (!physics) {
        std::cerr << "Failed to create PhysX physics" << std::endl;
        return false;
    }

    PxSceneDesc sceneDesc(physics->getTolerancesScale());
    sceneDesc.gravity = PxVec3(0.0f, -9.81f, 0.0f);
    dispatcher = PxDefaultCpuDispatcherCreate(4);
    sceneDesc.cpuDispatcher = dispatcher;
    sceneDesc.filterShader = filterShaderStatic;
    sceneDesc.flags |= PxSceneFlag::eENABLE_ACTIVE_ACTORS;

    scene = physics->createScene(sceneDesc);
    if (!scene) {
        std::cerr << "Failed to create PhysX scene" << std::endl;
        return false;
    }

    defaultMaterial = physics->createMaterial(0.5f, 0.5f, 0.6f);

    PxRigidStatic* groundPlane = PxCreatePlane(*physics, PxPlane(0, 1, 0, 0), *defaultMaterial);
    scene->addActor(*groundPlane);

    return true;
}

void PhysicsSystem::cleanup() {
    for (RigidBody* body : rigidBodies) {
        if (body->actor) {
            scene->removeActor(*body->actor);
            body->actor->release();
        }
        delete body;
    }
    rigidBodies.clear();

    if (scene) scene->release();
    if (dispatcher) dispatcher->release();
    if (defaultMaterial) defaultMaterial->release();
    if (physics) physics->release();
    if (foundation) foundation->release();

    scene = nullptr;
    dispatcher = nullptr;
    defaultMaterial = nullptr;
    physics = nullptr;
    foundation = nullptr;
}

void PhysicsSystem::step(float dt) {
    scene->simulate(dt);
    scene->fetchResults(true);
}

RigidBody* PhysicsSystem::addBox(const float3& position, const float3& halfExtents, float mass, bool isStatic) {
    RigidBody* body = new RigidBody();
    body->id = nextId++;
    body->isStatic = isStatic;

    PxBoxGeometry geometry(PxVec3(halfExtents.x, halfExtents.y, halfExtents.z));
    body->shape = physics->createShape(geometry, *defaultMaterial);

    if (isStatic || mass <= 0.0f) {
        PxRigidStatic* staticActor = PxCreateStatic(*physics,
            PxTransform(PxVec3(position.x, position.y, position.z)),
            *body->shape);
        body->actor = staticActor;
    } else {
        body->actor = PxCreateDynamic(*physics,
            PxTransform(PxVec3(position.x, position.y, position.z)),
            *body->shape,
            mass);
    }

    scene->addActor(*body->actor);
    rigidBodies.push_back(body);

    return body;
}

RigidBody* PhysicsSystem::addSphere(const float3& position, float radius, float mass, bool isStatic) {
    RigidBody* body = new RigidBody();
    body->id = nextId++;
    body->isStatic = isStatic;

    PxSphereGeometry geometry(radius);
    body->shape = physics->createShape(geometry, *defaultMaterial);

    if (isStatic || mass <= 0.0f) {
        PxRigidStatic* staticActor = PxCreateStatic(*physics,
            PxTransform(PxVec3(position.x, position.y, position.z)),
            *body->shape);
        body->actor = staticActor;
    } else {
        body->actor = PxCreateDynamic(*physics,
            PxTransform(PxVec3(position.x, position.y, position.z)),
            *body->shape,
            mass);
    }

    scene->addActor(*body->actor);
    rigidBodies.push_back(body);

    return body;
}

void PhysicsSystem::removeRigidBody(RigidBody* body) {
    auto it = std::find(rigidBodies.begin(), rigidBodies.end(), body);
    if (it != rigidBodies.end()) {
        if (body->actor) {
            scene->removeActor(*body->actor);
            body->actor->release();
        }
        delete body;
        rigidBodies.erase(it);
    }
}

void PhysicsSystem::setPosition(RigidBody* body, const float3& position) {
    if (body && body->actor) {
        PxTransform transform = body->actor->getGlobalPose();
        transform.p = PxVec3(position.x, position.y, position.z);
        body->actor->setGlobalPose(transform);
    }
}

void PhysicsSystem::setLinearVelocity(RigidBody* body, const float3& velocity) {
    if (body && body->actor && !body->isStatic) {
        body->actor->setLinearVelocity(PxVec3(velocity.x, velocity.y, velocity.z));
    }
}

void PhysicsSystem::setAngularVelocity(RigidBody* body, const float3& velocity) {
    if (body && body->actor && !body->isStatic) {
        body->actor->setAngularVelocity(PxVec3(velocity.x, velocity.y, velocity.z));
    }
}

float3 PhysicsSystem::getPosition(const RigidBody* body) const {
    if (body && body->actor) {
        PxVec3 pos = body->actor->getGlobalPose().p;
        return float3(pos.x, pos.y, pos.z);
    }
    return float3(0, 0, 0);
}

float3 PhysicsSystem::getLinearVelocity(const RigidBody* body) const {
    if (body && body->actor && !body->isStatic) {
        PxVec3 vel = body->actor->getLinearVelocity();
        return float3(vel.x, vel.y, vel.z);
    }
    return float3(0, 0, 0);
}

float3 PhysicsSystem::getAngularVelocity(const RigidBody* body) const {
    if (body && body->actor && !body->isStatic) {
        PxVec3 vel = body->actor->getAngularVelocity();
        return float3(vel.x, vel.y, vel.z);
    }
    return float3(0, 0, 0);
}

float3 PhysicsSystem::getHalfExtents(const RigidBody* body) const {
    if (body && body->shape) {
        PxGeometryHolder holder;
        body->shape->getGeometry(holder);
        if (holder.getType() == PxGeometryType::eBOX) {
            PxBoxGeometry box = holder.box();
            return float3(box.halfExtents.x, box.halfExtents.y, box.halfExtents.z);
        } else if (holder.getType() == PxGeometryType::eSPHERE) {
            float r = holder.sphere().radius;
            return float3(r, r, r);
        }
    }
    return float3(0.5f, 0.5f, 0.5f);
}

void PhysicsSystem::applyForce(RigidBody* body, const float3& force) {
    if (body && body->actor && !body->isStatic) {
        body->actor->addForce(PxVec3(force.x, force.y, force.z));
    }
}

void PhysicsSystem::applyTorque(RigidBody* body, const float3& torque) {
    if (body && body->actor && !body->isStatic) {
        body->actor->addTorque(PxVec3(torque.x, torque.y, torque.z));
    }
}

std::vector<RigidBodyData> PhysicsSystem::getRigidBodyData() const {
    std::vector<RigidBodyData> data;
    for (const RigidBody* body : rigidBodies) {
        RigidBodyData d;
        d.position = getPosition(body);
        
        PxQuat q = body->actor->getGlobalPose().q;
        float sinr_cosp = 2 * (q.w * q.x + q.y * q.z);
        float cosr_cosp = 1 - 2 * (q.x * q.x + q.y * q.y);
        d.rotation.x = atan2(sinr_cosp, cosr_cosp);
        
        float sinp = 2 * (q.w * q.y - q.z * q.x);
        if (fabs(sinp) >= 1)
            d.rotation.y = copysign(3.14159f / 2, sinp);
        else
            d.rotation.y = asin(sinp);
        
        float siny_cosp = 2 * (q.w * q.z + q.x * q.y);
        float cosy_cosp = 1 - 2 * (q.y * q.y + q.z * q.z);
        d.rotation.z = atan2(siny_cosp, cosy_cosp);
        
        d.linearVelocity = getLinearVelocity(body);
        d.angularVelocity = getAngularVelocity(body);
        
        if (body->isStatic) {
            d.mass = 1000000.0f;
        } else {
            d.mass = body->actor->getMass();
        }
        
        d.halfExtents = getHalfExtents(body);
        
        data.push_back(d);
    }
    return data;
}

RigidBody* PhysicsSystem::pickBody(const float3& rayOrigin, const float3& rayDir, float& t) {
    PxRaycastBuffer hit;
    PxVec3 origin(rayOrigin.x, rayOrigin.y, rayOrigin.z);
    PxVec3 dir(rayDir.x, rayDir.y, rayDir.z);
    
    bool hasHit = scene->raycast(origin, dir, 1000.0f, hit);
    
    if (hasHit && hit.hasBlock) {
        t = hit.block.distance;
        PxActor* actor = hit.block.actor;
        for (RigidBody* body : rigidBodies) {
            if (body->actor == actor) {
                return body;
            }
        }
    }
    
    t = 0;
    return nullptr;
}
