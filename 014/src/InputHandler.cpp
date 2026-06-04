#include "InputHandler.h"
#include <glm/gtc/matrix_transform.hpp>

InputHandler::InputHandler(Window* window, Camera* camera, PhysicsSystem* physics)
    : window(window), camera(camera), physics(physics),
      mode(InteractionMode::None),
      addingFluid(false), fluidSpawnPosition(0.0f),
      selectedBody(nullptr),
      lastMouseX(0.0), lastMouseY(0.0), firstMouse(true),
      cameraYaw(0.0f), cameraPitch(-20.0f), cameraLocked(false) {
}

InputHandler::~InputHandler() {
}

void InputHandler::update(float dt) {
    updateCamera(dt);
    
    if (isAddingFluid()) {
        double x, y;
        glfwGetCursorPos(window->getGLFWWindow(), &x, &y);
        fluidSpawnPosition = screenToWorld(x, y, 5.0f);
    }
    
    if (isMovingRigidBody()) {
        moveSelectedBody();
    }
}

void InputHandler::onMouseButton(int button, int action, int mods) {
    if (button == GLFW_MOUSE_BUTTON_LEFT) {
        if (action == GLFW_PRESS) {
            if (mode == InteractionMode::AddFluid) {
                addingFluid = true;
            } else if (mode == InteractionMode::MoveRigidBody) {
                pickRigidBody();
            } else if (!cameraLocked) {
                cameraLocked = true;
                glfwSetInputMode(window->getGLFWWindow(), GLFW_CURSOR, GLFW_CURSOR_DISABLED);
            }
        } else if (action == GLFW_RELEASE) {
            addingFluid = false;
            selectedBody = nullptr;
            if (cameraLocked) {
                cameraLocked = false;
                glfwSetInputMode(window->getGLFWWindow(), GLFW_CURSOR, GLFW_CURSOR_NORMAL);
                firstMouse = true;
            }
        }
    }
}

void InputHandler::onCursorPos(double xpos, double ypos) {
    if (firstMouse) {
        lastMouseX = xpos;
        lastMouseY = ypos;
        firstMouse = false;
    }
    
    if (cameraLocked && mode == InteractionMode::None) {
        double xoffset = xpos - lastMouseX;
        double yoffset = lastMouseY - ypos;
        
        cameraYaw += xoffset * 0.1f;
        cameraPitch += yoffset * 0.1f;
        
        cameraPitch = glm::clamp(cameraPitch, -89.0f, 89.0f);
        
        float radius = 15.0f;
        float x = radius * sin(glm::radians(cameraYaw)) * cos(glm::radians(cameraPitch));
        float y = radius * sin(glm::radians(cameraPitch));
        float z = radius * cos(glm::radians(cameraYaw)) * cos(glm::radians(cameraPitch));
        
        camera->setPosition(glm::vec3(x, y, z));
    }
    
    lastMouseX = xpos;
    lastMouseY = ypos;
}

void InputHandler::onKey(int key, int scancode, int action, int mods) {
    if (action == GLFW_PRESS) {
        switch (key) {
            case GLFW_KEY_1:
                mode = InteractionMode::AddFluid;
                break;
            case GLFW_KEY_2:
                mode = InteractionMode::MoveRigidBody;
                break;
            case GLFW_KEY_3:
                mode = InteractionMode::None;
                break;
            case GLFW_KEY_ESCAPE:
                glfwSetWindowShouldClose(window->getGLFWWindow(), true);
                break;
        }
    }
}

glm::vec3 InputHandler::screenToWorld(double x, double y, float depth) const {
    float width = window->getWidth();
    float height = window->getHeight();
    
    float ndcX = (2.0f * x) / width - 1.0f;
    float ndcY = 1.0f - (2.0f * y) / height;
    
    glm::mat4 view = camera->getViewMatrix();
    glm::mat4 proj = camera->getProjectionMatrix(width / height);
    
    glm::mat4 invVP = glm::inverse(proj * view);
    glm::vec4 screenPos(ndcX, ndcY, depth, 1.0f);
    glm::vec4 worldPos = invVP * screenPos;
    
    return glm::vec3(worldPos) / worldPos.w;
}

void InputHandler::updateCamera(float dt) {
    float speed = 5.0f * dt;
    
    glm::vec3 forward = glm::normalize(camera->getTarget() - camera->getPosition());
    glm::vec3 right = glm::normalize(glm::cross(forward, glm::vec3(0, 1, 0)));
    
    if (window->isKeyPressed(GLFW_KEY_W)) {
        camera->move(forward * speed);
    }
    if (window->isKeyPressed(GLFW_KEY_S)) {
        camera->move(-forward * speed);
    }
    if (window->isKeyPressed(GLFW_KEY_A)) {
        camera->move(-right * speed);
    }
    if (window->isKeyPressed(GLFW_KEY_D)) {
        camera->move(right * speed);
    }
    if (window->isKeyPressed(GLFW_KEY_Q)) {
        camera->move(glm::vec3(0, -1, 0) * speed);
    }
    if (window->isKeyPressed(GLFW_KEY_E)) {
        camera->move(glm::vec3(0, 1, 0) * speed);
    }
}

void InputHandler::pickRigidBody() {
    double x, y;
    glfwGetCursorPos(window->getGLFWWindow(), &x, &y);
    
    glm::vec3 nearPoint = screenToWorld(x, y, 0.0f);
    glm::vec3 farPoint = screenToWorld(x, y, 1.0f);
    glm::vec3 dir = glm::normalize(farPoint - nearPoint);
    
    float t;
    float3 origin(nearPoint.x, nearPoint.y, nearPoint.z);
    float3 rayDir(dir.x, dir.y, dir.z);
    
    selectedBody = physics->pickBody(origin, rayDir, t);
    
    if (selectedBody) {
        glm::vec3 hitPoint = nearPoint + dir * t;
        float3 bodyPos = physics->getPosition(selectedBody);
        pickOffset = hitPoint - glm::vec3(bodyPos.x, bodyPos.y, bodyPos.z);
    }
}

void InputHandler::moveSelectedBody() {
    if (!selectedBody) return;
    
    double x, y;
    glfwGetCursorPos(window->getGLFWWindow(), &x, &y);
    
    glm::vec3 targetPos = screenToWorld(x, y, 0.5f) - pickOffset;
    float3 pos(targetPos.x, targetPos.y, targetPos.z);
    
    physics->setPosition(selectedBody, pos);
    physics->setLinearVelocity(selectedBody, float3(0, 0, 0));
}
