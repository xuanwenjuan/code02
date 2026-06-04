#include "Renderer.h"
#include <glm/gtc/matrix_transform.hpp>
#include <glm/gtx/euler_angles.hpp>
#include <vector>
#include <cmath>

Renderer::Renderer()
    : particleVAO(0), particleVBO(0), particlePositionVBO(0), particleColorVBO(0),
      boxVAO(0), boxVBO(0), boxEBO(0),
      sphereVAO(0), sphereVBO(0), sphereEBO(0), sphereIndexCount(0),
      particleColor(0.2f, 0.5f, 0.9f, 1.0f),
      rigidBodyColor(0.8f, 0.3f, 0.3f, 1.0f) {
}

Renderer::~Renderer() {
    cleanup();
}

bool Renderer::init() {
    if (!particleShader.loadFromFile("shaders/particle.vert", "shaders/particle.frag")) {
        return false;
    }
    
    if (!rigidBodyShader.loadFromFile("shaders/rigidbody.vert", "shaders/rigidbody.frag")) {
        return false;
    }
    
    initParticleBuffers();
    initBoxBuffers();
    initSphereBuffers();
    
    return true;
}

void Renderer::cleanup() {
    glDeleteVertexArrays(1, &particleVAO);
    glDeleteBuffers(1, &particleVBO);
    glDeleteBuffers(1, &particlePositionVBO);
    glDeleteBuffers(1, &particleColorVBO);
    
    glDeleteVertexArrays(1, &boxVAO);
    glDeleteBuffers(1, &boxVBO);
    glDeleteBuffers(1, &boxEBO);
    
    glDeleteVertexArrays(1, &sphereVAO);
    glDeleteBuffers(1, &sphereVBO);
    glDeleteBuffers(1, &sphereEBO);
}

void Renderer::setClearColor(float r, float g, float b, float a) {
    glClearColor(r, g, b, a);
}

void Renderer::clear() {
    glClear(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT);
}

void Renderer::beginScene(const Camera& camera) {
    viewMatrix = camera.getViewMatrix();
    projectionMatrix = camera.getProjectionMatrix(1280.0f / 720.0f);
}

void Renderer::endScene() {
}

void Renderer::initParticleBuffers() {
    std::vector<float> vertices;
    int segments = 16;
    int rings = 8;
    
    for (int i = 0; i <= rings; i++) {
        float phi = M_PI * i / rings;
        for (int j = 0; j <= segments; j++) {
            float theta = 2.0f * M_PI * j / segments;
            float x = sinf(phi) * cosf(theta);
            float y = cosf(phi);
            float z = sinf(phi) * sinf(theta);
            vertices.push_back(x);
            vertices.push_back(y);
            vertices.push_back(z);
        }
    }
    
    glGenVertexArrays(1, &particleVAO);
    glBindVertexArray(particleVAO);
    
    glGenBuffers(1, &particleVBO);
    glBindBuffer(GL_ARRAY_BUFFER, particleVBO);
    glBufferData(GL_ARRAY_BUFFER, vertices.size() * sizeof(float), vertices.data(), GL_STATIC_DRAW);
    glVertexAttribPointer(0, 3, GL_FLOAT, GL_FALSE, 0, (void*)0);
    glEnableVertexAttribArray(0);
    
    glGenBuffers(1, &particlePositionVBO);
    glBindBuffer(GL_ARRAY_BUFFER, particlePositionVBO);
    glVertexAttribPointer(1, 3, GL_FLOAT, GL_FALSE, 0, (void*)0);
    glEnableVertexAttribArray(1);
    glVertexAttribDivisor(1, 1);
    
    glGenBuffers(1, &particleColorVBO);
    glBindBuffer(GL_ARRAY_BUFFER, particleColorVBO);
    glVertexAttribPointer(2, 3, GL_FLOAT, GL_FALSE, 0, (void*)0);
    glEnableVertexAttribArray(2);
    glVertexAttribDivisor(2, 1);
    
    glBindVertexArray(0);
}

void Renderer::initBoxBuffers() {
    float vertices[] = {
        -1.0f, -1.0f,  1.0f,  0.0f,  0.0f,  1.0f,
         1.0f, -1.0f,  1.0f,  0.0f,  0.0f,  1.0f,
         1.0f,  1.0f,  1.0f,  0.0f,  0.0f,  1.0f,
        -1.0f,  1.0f,  1.0f,  0.0f,  0.0f,  1.0f,
        
        -1.0f, -1.0f, -1.0f,  0.0f,  0.0f, -1.0f,
        -1.0f,  1.0f, -1.0f,  0.0f,  0.0f, -1.0f,
         1.0f,  1.0f, -1.0f,  0.0f,  0.0f, -1.0f,
         1.0f, -1.0f, -1.0f,  0.0f,  0.0f, -1.0f,
        
        -1.0f,  1.0f, -1.0f,  0.0f,  1.0f,  0.0f,
        -1.0f,  1.0f,  1.0f,  0.0f,  1.0f,  0.0f,
         1.0f,  1.0f,  1.0f,  0.0f,  1.0f,  0.0f,
         1.0f,  1.0f, -1.0f,  0.0f,  1.0f,  0.0f,
        
        -1.0f, -1.0f, -1.0f,  0.0f, -1.0f,  0.0f,
         1.0f, -1.0f, -1.0f,  0.0f, -1.0f,  0.0f,
         1.0f, -1.0f,  1.0f,  0.0f, -1.0f,  0.0f,
        -1.0f, -1.0f,  1.0f,  0.0f, -1.0f,  0.0f,
        
         1.0f, -1.0f, -1.0f,  1.0f,  0.0f,  0.0f,
         1.0f,  1.0f, -1.0f,  1.0f,  0.0f,  0.0f,
         1.0f,  1.0f,  1.0f,  1.0f,  0.0f,  0.0f,
         1.0f, -1.0f,  1.0f,  1.0f,  0.0f,  0.0f,
        
        -1.0f, -1.0f, -1.0f, -1.0f,  0.0f,  0.0f,
        -1.0f, -1.0f,  1.0f, -1.0f,  0.0f,  0.0f,
        -1.0f,  1.0f,  1.0f, -1.0f,  0.0f,  0.0f,
        -1.0f,  1.0f, -1.0f, -1.0f,  0.0f,  0.0f
    };
    
    unsigned int indices[] = {
         0,  1,  2,  0,  2,  3,
         4,  5,  6,  4,  6,  7,
         8,  9, 10,  8, 10, 11,
        12, 13, 14, 12, 14, 15,
        16, 17, 18, 16, 18, 19,
        20, 21, 22, 20, 22, 23
    };
    
    glGenVertexArrays(1, &boxVAO);
    glBindVertexArray(boxVAO);
    
    glGenBuffers(1, &boxVBO);
    glBindBuffer(GL_ARRAY_BUFFER, boxVBO);
    glBufferData(GL_ARRAY_BUFFER, sizeof(vertices), vertices, GL_STATIC_DRAW);
    
    glGenBuffers(1, &boxEBO);
    glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, boxEBO);
    glBufferData(GL_ELEMENT_ARRAY_BUFFER, sizeof(indices), indices, GL_STATIC_DRAW);
    
    glVertexAttribPointer(0, 3, GL_FLOAT, GL_FALSE, 6 * sizeof(float), (void*)0);
    glEnableVertexAttribArray(0);
    glVertexAttribPointer(1, 3, GL_FLOAT, GL_FALSE, 6 * sizeof(float), (void*)(3 * sizeof(float)));
    glEnableVertexAttribArray(1);
    
    glBindVertexArray(0);
}

void Renderer::initSphereBuffers(int segments, int rings) {
    std::vector<float> vertices;
    std::vector<unsigned int> indices;
    
    for (int i = 0; i <= rings; i++) {
        float phi = M_PI * i / rings;
        for (int j = 0; j <= segments; j++) {
            float theta = 2.0f * M_PI * j / segments;
            float x = sinf(phi) * cosf(theta);
            float y = cosf(phi);
            float z = sinf(phi) * sinf(theta);
            
            vertices.push_back(x);
            vertices.push_back(y);
            vertices.push_back(z);
            vertices.push_back(x);
            vertices.push_back(y);
            vertices.push_back(z);
        }
    }
    
    for (int i = 0; i < rings; i++) {
        for (int j = 0; j < segments; j++) {
            unsigned int first = i * (segments + 1) + j;
            unsigned int second = first + segments + 1;
            
            indices.push_back(first);
            indices.push_back(second);
            indices.push_back(first + 1);
            
            indices.push_back(second);
            indices.push_back(second + 1);
            indices.push_back(first + 1);
        }
    }
    
    sphereIndexCount = indices.size();
    
    glGenVertexArrays(1, &sphereVAO);
    glBindVertexArray(sphereVAO);
    
    glGenBuffers(1, &sphereVBO);
    glBindBuffer(GL_ARRAY_BUFFER, sphereVBO);
    glBufferData(GL_ARRAY_BUFFER, vertices.size() * sizeof(float), vertices.data(), GL_STATIC_DRAW);
    
    glGenBuffers(1, &sphereEBO);
    glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, sphereEBO);
    glBufferData(GL_ELEMENT_ARRAY_BUFFER, indices.size() * sizeof(unsigned int), indices.data(), GL_STATIC_DRAW);
    
    glVertexAttribPointer(0, 3, GL_FLOAT, GL_FALSE, 6 * sizeof(float), (void*)0);
    glEnableVertexAttribArray(0);
    glVertexAttribPointer(1, 3, GL_FLOAT, GL_FALSE, 6 * sizeof(float), (void*)(3 * sizeof(float)));
    glEnableVertexAttribArray(1);
    
    glBindVertexArray(0);
}

glm::mat4 Renderer::createRotationMatrix(const float3& rotation) const {
    return glm::eulerAngleXYZ(rotation.x, rotation.y, rotation.z);
}

void Renderer::renderParticles(const float3* positions, const float3* colors, int count, float particleRadius) {
    if (count == 0) return;
    
    particleShader.use();
    particleShader.setUniform("uView", viewMatrix);
    particleShader.setUniform("uProjection", projectionMatrix);
    particleShader.setUniform("uParticleRadius", particleRadius);
    
    glm::vec3 camPos = glm::vec3(viewMatrix[3]);
    particleShader.setUniform("uCameraPos", camPos);
    
    glBindVertexArray(particleVAO);
    
    glBindBuffer(GL_ARRAY_BUFFER, particlePositionVBO);
    glBufferData(GL_ARRAY_BUFFER, count * sizeof(float3), positions, GL_DYNAMIC_DRAW);
    
    glBindBuffer(GL_ARRAY_BUFFER, particleColorVBO);
    glBufferData(GL_ARRAY_BUFFER, count * sizeof(float3), colors, GL_DYNAMIC_DRAW);
    
    glDrawArraysInstanced(GL_TRIANGLE_FAN, 0, 18 * 17, count);
    
    glBindVertexArray(0);
}

void Renderer::renderBox(const float3& position, const float3& rotation, const float3& halfExtents) {
    rigidBodyShader.use();
    
    glm::mat4 model(1.0f);
    model = glm::translate(model, glm::vec3(position.x, position.y, position.z));
    model *= createRotationMatrix(rotation);
    model = glm::scale(model, glm::vec3(halfExtents.x, halfExtents.y, halfExtents.z));
    
    rigidBodyShader.setUniform("uModel", model);
    rigidBodyShader.setUniform("uView", viewMatrix);
    rigidBodyShader.setUniform("uProjection", projectionMatrix);
    rigidBodyShader.setUniform("uColor", glm::vec3(rigidBodyColor.r, rigidBodyColor.g, rigidBodyColor.b));
    rigidBodyShader.setUniform("uLightDir", glm::vec3(0.5f, 1.0f, 0.5f));
    
    glm::vec3 camPos = glm::vec3(viewMatrix[3]);
    rigidBodyShader.setUniform("uCameraPos", camPos);
    
    glBindVertexArray(boxVAO);
    glDrawElements(GL_TRIANGLES, 36, GL_UNSIGNED_INT, 0);
    glBindVertexArray(0);
}

void Renderer::renderSphere(const float3& position, float radius) {
    rigidBodyShader.use();
    
    glm::mat4 model(1.0f);
    model = glm::translate(model, glm::vec3(position.x, position.y, position.z));
    model = glm::scale(model, glm::vec3(radius, radius, radius));
    
    rigidBodyShader.setUniform("uModel", model);
    rigidBodyShader.setUniform("uView", viewMatrix);
    rigidBodyShader.setUniform("uProjection", projectionMatrix);
    rigidBodyShader.setUniform("uColor", glm::vec3(rigidBodyColor.r, rigidBodyColor.g, rigidBodyColor.b));
    rigidBodyShader.setUniform("uLightDir", glm::vec3(0.5f, 1.0f, 0.5f));
    
    glm::vec3 camPos = glm::vec3(viewMatrix[3]);
    rigidBodyShader.setUniform("uCameraPos", camPos);
    
    glBindVertexArray(sphereVAO);
    glDrawElements(GL_TRIANGLES, sphereIndexCount, GL_UNSIGNED_INT, 0);
    glBindVertexArray(0);
}

void Renderer::renderRigidBody(const RigidBodyData& body) {
    renderBox(body.position, body.rotation, body.halfExtents);
}

void Renderer::setParticleColor(float r, float g, float b) {
    particleColor = glm::vec4(r, g, b, 1.0f);
}

void Renderer::setRigidBodyColor(float r, float g, float b) {
    rigidBodyColor = glm::vec4(r, g, b, 1.0f);
}
