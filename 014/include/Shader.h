#pragma once

#include <GL/glew.h>
#include <glm/glm.hpp>
#include <string>

class Shader {
public:
    Shader();
    ~Shader();
    
    bool loadFromFile(const std::string& vertexPath, const std::string& fragmentPath);
    void use() const;
    
    void setUniform(const std::string& name, float value) const;
    void setUniform(const std::string& name, const glm::vec3& value) const;
    void setUniform(const std::string& name, const glm::mat4& value) const;
    
    GLuint getProgram() const { return program; }
    
private:
    GLuint program;
    GLuint vertexShader;
    GLuint fragmentShader;
    
    std::string readFile(const std::string& path) const;
    bool compileShader(GLuint shader, const std::string& source, const std::string& type) const;
};
