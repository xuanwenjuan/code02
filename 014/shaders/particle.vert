#version 330 core

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aInstancePos;
layout(location = 2) in vec3 aInstanceColor;

uniform mat4 uView;
uniform mat4 uProjection;
uniform float uParticleRadius;

out vec3 vWorldPos;
out float vRadius;
out vec3 vColor;

void main() {
    vec3 worldPos = aInstancePos + aPos * uParticleRadius;
    vWorldPos = worldPos;
    vRadius = uParticleRadius;
    vColor = aInstanceColor;
    gl_Position = uProjection * uView * vec4(worldPos, 1.0);
}
