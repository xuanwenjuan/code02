#pragma once

#include "Camera.h"
#include "Window.h"
#include "PhysicsSystem.h"
#include <glm/glm.hpp>

enum class InteractionMode {
    None,
    AddFluid,
    MoveRigidBody
};

class InputHandler {
public:
    InputHandler(Window* window, Camera* camera, PhysicsSystem* physics);
    ~InputHandler();
    
    void update(float dt);
    
    void onMouseButton(int button, int action, int mods);
    void onCursorPos(double xpos, double ypos);
    void onKey(int key, int scancode, int action, int mods);
    
    InteractionMode getMode() const { return mode; }
    bool isAddingFluid() const { return mode == InteractionMode::AddFluid && addingFluid; }
    bool isMovingRigidBody() const { return mode == InteractionMode::MoveRigidBody && selectedBody != nullptr; }
    
    glm::vec3 getFluidSpawnPosition() const { return fluidSpawnPosition; }
    RigidBody* getSelectedBody() const { return selectedBody; }
    
    void setInteractionMode(InteractionMode mode) { this->mode = mode; }
    
private:
    Window* window;
    Camera* camera;
    PhysicsSystem* physics;
    
    InteractionMode mode;
    
    bool addingFluid;
    glm::vec3 fluidSpawnPosition;
    
    RigidBody* selectedBody;
    glm::vec3 pickOffset;
    
    double lastMouseX;
    double lastMouseY;
    bool firstMouse;
    
    float cameraYaw;
    float cameraPitch;
    bool cameraLocked;
    
    glm::vec3 screenToWorld(double x, double y, float depth) const;
    void updateCamera(float dt);
    void pickRigidBody();
    void moveSelectedBody();
};
