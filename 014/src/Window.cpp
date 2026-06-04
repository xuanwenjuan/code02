#include "Window.h"
#include <iostream>

Window* windowInstance = nullptr;

Window::Window(int width, int height, const char* title)
    : width(width), height(height), title(title), window(nullptr) {
    windowInstance = this;
}

Window::~Window() {
    close();
}

bool Window::init() {
    if (!glfwInit()) {
        std::cerr << "Failed to initialize GLFW" << std::endl;
        return false;
    }
    
    glfwWindowHint(GLFW_CONTEXT_VERSION_MAJOR, 3);
    glfwWindowHint(GLFW_CONTEXT_VERSION_MINOR, 3);
    glfwWindowHint(GLFW_OPENGL_PROFILE, GLFW_OPENGL_CORE_PROFILE);
    
    window = glfwCreateWindow(width, height, title, nullptr, nullptr);
    if (!window) {
        std::cerr << "Failed to create GLFW window" << std::endl;
        glfwTerminate();
        return false;
    }
    
    glfwMakeContextCurrent(window);
    
    if (glewInit() != GLEW_OK) {
        std::cerr << "Failed to initialize GLEW" << std::endl;
        return false;
    }
    
    glfwSetWindowUserPointer(window, this);
    glfwSetMouseButtonCallback(window, mouseButtonCallbackStatic);
    glfwSetCursorPosCallback(window, cursorPosCallbackStatic);
    glfwSetKeyCallback(window, keyCallbackStatic);
    
    glEnable(GL_DEPTH_TEST);
    glEnable(GL_BLEND);
    glBlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
    
    return true;
}

void Window::close() {
    if (window) {
        glfwDestroyWindow(window);
        window = nullptr;
    }
    glfwTerminate();
}

bool Window::shouldClose() const {
    return glfwWindowShouldClose(window);
}

void Window::swapBuffers() const {
    glfwSwapBuffers(window);
}

void Window::pollEvents() const {
    glfwPollEvents();
}

glm::vec2 Window::getMousePosition() const {
    double x, y;
    glfwGetCursorPos(window, &x, &y);
    return glm::vec2(static_cast<float>(x), static_cast<float>(y));
}

bool Window::isMouseButtonPressed(int button) const {
    return glfwGetMouseButton(window, button) == GLFW_PRESS;
}

bool Window::isKeyPressed(int key) const {
    return glfwGetKey(window, key) == GLFW_PRESS;
}

void Window::setMouseButtonCallback(std::function<void(int, int, int)> callback) {
    mouseButtonCallback = callback;
}

void Window::setCursorPosCallback(std::function<void(double, double)> callback) {
    cursorPosCallback = callback;
}

void Window::setKeyCallback(std::function<void(int, int, int, int)> callback) {
    keyCallback = callback;
}

void Window::mouseButtonCallbackStatic(GLFWwindow* w, int button, int action, int mods) {
    Window* win = static_cast<Window*>(glfwGetWindowUserPointer(w));
    if (win && win->mouseButtonCallback) {
        win->mouseButtonCallback(button, action, mods);
    }
}

void Window::cursorPosCallbackStatic(GLFWwindow* w, double xpos, double ypos) {
    Window* win = static_cast<Window*>(glfwGetWindowUserPointer(w));
    if (win && win->cursorPosCallback) {
        win->cursorPosCallback(xpos, ypos);
    }
}

void Window::keyCallbackStatic(GLFWwindow* w, int key, int scancode, int action, int mods) {
    Window* win = static_cast<Window*>(glfwGetWindowUserPointer(w));
    if (win && win->keyCallback) {
        win->keyCallback(key, scancode, action, mods);
    }
}
