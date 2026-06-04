#include "Camera.h"

Camera::Camera()
    : position(0.0f, 5.0f, 15.0f),
      target(0.0f, 0.0f, 0.0f),
      up(0.0f, 1.0f, 0.0f),
      distance(15.0f) {
}

Camera::Camera(glm::vec3 position, glm::vec3 target, glm::vec3 up)
    : position(position), target(target), up(up) {
    distance = glm::length(position - target);
}

void Camera::setPosition(glm::vec3 position) {
    this->position = position;
    distance = glm::length(position - target);
}

void Camera::setTarget(glm::vec3 target) {
    this->target = target;
    distance = glm::length(position - target);
}

void Camera::setUp(glm::vec3 up) {
    this->up = up;
}

glm::mat4 Camera::getViewMatrix() const {
    return glm::lookAt(position, target, up);
}

glm::mat4 Camera::getProjectionMatrix(float aspectRatio, float fov, float near, float far) const {
    return glm::perspective(glm::radians(fov), aspectRatio, near, far);
}

void Camera::move(glm::vec3 offset) {
    position += offset;
    target += offset;
}

void Camera::rotate(float yaw, float pitch) {
    glm::vec3 direction = position - target;
    
    glm::mat4 yawRot = glm::rotate(glm::mat4(1.0f), glm::radians(yaw), glm::vec3(0.0f, 1.0f, 0.0f));
    direction = glm::vec3(yawRot * glm::vec4(direction, 1.0f));
    
    glm::vec3 right = glm::normalize(glm::cross(direction, up));
    glm::mat4 pitchRot = glm::rotate(glm::mat4(1.0f), glm::radians(pitch), right);
    direction = glm::vec3(pitchRot * glm::vec4(direction, 1.0f));
    
    direction = glm::normalize(direction) * distance;
    position = target + direction;
}

void Camera::zoom(float amount) {
    distance = glm::clamp(distance - amount, 2.0f, 50.0f);
    glm::vec3 direction = glm::normalize(position - target);
    position = target + direction * distance;
}
