#pragma once

#include <glm/glm.hpp>
#include <glm/gtc/matrix_transform.hpp>

class Camera {
public:
    Camera();
    Camera(glm::vec3 position, glm::vec3 target, glm::vec3 up);
    
    void setPosition(glm::vec3 position);
    void setTarget(glm::vec3 target);
    void setUp(glm::vec3 up);
    
    glm::mat4 getViewMatrix() const;
    glm::mat4 getProjectionMatrix(float aspectRatio, float fov = 45.0f, float near = 0.1f, float far = 1000.0f) const;
    
    glm::vec3 getPosition() const { return position; }
    glm::vec3 getTarget() const { return target; }
    glm::vec3 getUp() const { return up; }
    
    void move(glm::vec3 offset);
    void rotate(float yaw, float pitch);
    void zoom(float amount);
    
private:
    glm::vec3 position;
    glm::vec3 target;
    glm::vec3 up;
    float distance;
};
