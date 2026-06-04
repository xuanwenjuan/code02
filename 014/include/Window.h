#pragma once

#include <GL/glew.h>
#include <GLFW/glfw3.h>
#include <glm/glm.hpp>
#include <functional>

class Window {
public:
    Window(int width, int height, const char* title);
    ~Window();
    
    bool init();
    void close();
    bool shouldClose() const;
    void swapBuffers() const;
    void pollEvents() const;
    
    int getWidth() const { return width; }
    int getHeight() const { return height; }
    GLFWwindow* getGLFWWindow() const { return window; }
    
    glm::vec2 getMousePosition() const;
    bool isMouseButtonPressed(int button) const;
    bool isKeyPressed(int key) const;
    
    void setMouseButtonCallback(std::function<void(int, int, int)> callback);
    void setCursorPosCallback(std::function<void(double, double)> callback);
    void setKeyCallback(std::function<void(int, int, int, int)> callback);
    
private:
    int width;
    int height;
    const char* title;
    GLFWwindow* window;
    
    std::function<void(int, int, int)> mouseButtonCallback;
    std::function<void(double, double)> cursorPosCallback;
    std::function<void(int, int, int, int)> keyCallback;
    
    static void mouseButtonCallbackStatic(GLFWwindow* w, int button, int action, int mods);
    static void cursorPosCallbackStatic(GLFWwindow* w, double xpos, double ypos);
    static void keyCallbackStatic(GLFWwindow* w, int key, int scancode, int action, int mods);
};
