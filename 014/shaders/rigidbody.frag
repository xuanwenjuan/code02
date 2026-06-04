#version 330 core

in vec3 vNormal;
in vec3 vWorldPos;

uniform vec3 uColor;
uniform vec3 uLightDir;
uniform vec3 uCameraPos;

out vec4 FragColor;

void main() {
    vec3 normal = normalize(vNormal);
    vec3 lightDir = normalize(uLightDir);
    
    float diff = max(dot(normal, lightDir), 0.0);
    
    vec3 viewDir = normalize(uCameraPos - vWorldPos);
    vec3 reflectDir = reflect(-lightDir, normal);
    float spec = pow(max(dot(viewDir, reflectDir), 0.0), 32.0);
    
    vec3 ambient = 0.2 * uColor;
    vec3 diffuse = diff * uColor;
    vec3 specular = spec * vec3(0.5);
    
    vec3 color = ambient + diffuse + specular;
    
    float dist = length(vWorldPos - uCameraPos);
    float fog = exp(-dist * 0.01);
    color = mix(vec3(0.1, 0.1, 0.15), color, fog);
    
    FragColor = vec4(color, 1.0);
}
