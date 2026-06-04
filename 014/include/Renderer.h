#pragma once

#include "Common.h"
#include "Shader.h"
#include "Camera.h"
#include <GL/glew.h>
#include <vector>

class Renderer {
public:
    Renderer();
    ~Renderer();
    
    bool init();
    void cleanup();
    
    void setClearColor(float r, float g, float b, float a);
    void clear();
    
    void beginScene(const Camera& camera);
    void endScene();
    
    void renderParticles(const float3* positions, const float3* colors, int count, float particleRadius);
    void renderBox(const float3& position, const float3& rotation, const float3& halfExtents);
    void renderSphere(const float3& position, float radius);
    void renderRigidBody(const RigidBodyData& body);
    
    void setParticleColor(float r, float g, float b);
    void setRigidBodyColor(float r, float g, float b);
    
private:
    Shader particleShader;
    Shader rigidBodyShader;
    
    GLuint particleVAO;
    GLuint particleVBO;
    GLuint particlePositionVBO;
    GLuint particleColorVBO;
    
    GLuint boxVAO;
    GLuint boxVBO;
    GLuint boxEBO;
    
    GLuint sphereVAO;
    GLuint sphereVBO;
    GLuint sphereEBO;
    int sphereIndexCount;
    
    glm::vec4 particleColor;
    glm::vec4 rigidBodyColor;
    
    glm::mat4 viewMatrix;
    glm::mat4 projectionMatrix;
    
    void initParticleBuffers();
    void initBoxBuffers();
    void initSphereBuffers(int segments = 32, int rings = 16);
    
    glm::mat4 createRotationMatrix(const float3& rotation) const;
};
