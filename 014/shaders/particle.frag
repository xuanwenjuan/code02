#version 330 core

in vec3 vWorldPos;
in float vRadius;
in vec3 vColor;

uniform vec3 uCameraPos;

out vec4 FragColor;

void main() {
    vec3 normal = normalize(vWorldPos - uCameraPos);
    float light = dot(normal, vec3(0.5, 1.0, 0.5)) * 0.5 + 0.5;
    
    vec3 color = vColor * light;
    
    float dist = length(vWorldPos - uCameraPos);
    float fog = exp(-dist * 0.02);
    color = mix(vec3(0.1, 0.1, 0.15), color, fog);
    
    FragColor = vec4(color, 0.8);
}
