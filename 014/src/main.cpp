#include "Common.h"
#include "Window.h"
#include "Camera.h"
#include "Shader.h"
#include "Renderer.h"
#include "SPHSolver.cuh"
#include "PhysicsSystem.h"
#include "InputHandler.h"
#include <iostream>
#include <vector>

int main() {
    std::cout << "Initializing SPH Fluid-Rigid Coupling Simulator..." << std::endl;
    
    Window window(1280, 720, "SPH Fluid-Rigid Coupling Simulator");
    if (!window.init()) {
        std::cerr << "Failed to initialize window" << std::endl;
        return -1;
    }
    
    Camera camera;
    camera.setPosition(glm::vec3(0.0f, 5.0f, 15.0f));
    camera.setTarget(glm::vec3(0.0f, 1.0f, 0.0f));
    
    Renderer renderer;
    if (!renderer.init()) {
        std::cerr << "Failed to initialize renderer" << std::endl;
        return -1;
    }
    
    renderer.setClearColor(0.1f, 0.1f, 0.15f, 1.0f);
    renderer.setParticleColor(0.2f, 0.6f, 0.9f);
    renderer.setRigidBodyColor(0.8f, 0.4f, 0.3f);
    
    SPHParams sphParams;
    sphParams.particleRadius = 0.1f;
    sphParams.smoothingRadius = 0.2f;
    sphParams.stiffness = 1000.0f;
    sphParams.gravity = 9.81f;
    sphParams.dt = 0.001f;
    sphParams.maxParticles = 200000;
    sphParams.boundaryMin = float3(-5.0f, 0.0f, -5.0f);
    sphParams.boundaryMax = float3(5.0f, 10.0f, 5.0f);
    sphParams.surfaceTension = 0.05f;
    sphParams.interfaceTension = 5.0f;
    
    // 水的参数
    sphParams.fluidTypes[FLUID_TYPE_WATER].restDensity = 1000.0f;
    sphParams.fluidTypes[FLUID_TYPE_WATER].viscosity = 0.1f;
    sphParams.fluidTypes[FLUID_TYPE_WATER].colorR = 0.2f;
    sphParams.fluidTypes[FLUID_TYPE_WATER].colorG = 0.6f;
    sphParams.fluidTypes[FLUID_TYPE_WATER].colorB = 0.9f;
    
    // 油的参数（密度小，会浮在上面）
    sphParams.fluidTypes[FLUID_TYPE_OIL].restDensity = 800.0f;
    sphParams.fluidTypes[FLUID_TYPE_OIL].viscosity = 0.5f;
    sphParams.fluidTypes[FLUID_TYPE_OIL].colorR = 0.9f;
    sphParams.fluidTypes[FLUID_TYPE_OIL].colorG = 0.7f;
    sphParams.fluidTypes[FLUID_TYPE_OIL].colorB = 0.2f;
    
    SPHSolver sphSolver;
    if (!sphSolver.init(sphParams)) {
        std::cerr << "Failed to initialize SPH solver" << std::endl;
        return -1;
    }
    
    // 油在上层（黄色），水在下层（蓝色）
    // 先添加下层的水（30x30x30 = 27000个粒子）
    sphSolver.addParticleBlock(float3(-3.0f, 1.0f, -3.0f), 40, 25, 40, 0.15f, FLUID_TYPE_WATER);
    // 再添加上层的油（30x15x30 = 13500个粒子）
    sphSolver.addParticleBlock(float3(-3.0f, 5.0f, -3.0f), 40, 15, 40, 0.15f, FLUID_TYPE_OIL);
    
    PhysicsSystem physicsSystem;
    if (!physicsSystem.init()) {
        std::cerr << "Failed to initialize physics system" << std::endl;
        return -1;
    }
    
    physicsSystem.addBox(float3(0.0f, 2.0f, 0.0f), float3(0.8f, 0.8f, 0.8f), 10.0f, false);
    physicsSystem.addBox(float3(2.0f, 4.0f, 0.0f), float3(0.6f, 0.6f, 0.6f), 5.0f, false);
    physicsSystem.addSphere(float3(-2.0f, 3.0f, 0.0f), 0.6f, 5.0f, false);
    
    physicsSystem.addBox(float3(0.0f, -0.5f, 0.0f), float3(6.0f, 0.5f, 6.0f), 0.0f, true);
    
    InputHandler inputHandler(&window, &camera, &physicsSystem);
    
    window.setMouseButtonCallback([&inputHandler](int button, int action, int mods) {
        inputHandler.onMouseButton(button, action, mods);
    });
    
    window.setCursorPosCallback([&inputHandler](double x, double y) {
        inputHandler.onCursorPos(x, y);
    });
    
    window.setKeyCallback([&inputHandler](int key, int scancode, int action, int mods) {
        inputHandler.onKey(key, scancode, action, mods);
    });
    
    std::cout << "Initialization complete!" << std::endl;
    std::cout << "Controls:" << std::endl;
    std::cout << "  - WASD/QE: Move camera" << std::endl;
    std::cout << "  - Mouse Left + Drag: Rotate camera" << std::endl;
    std::cout << "  - Key 1: Add fluid mode (hold left mouse to spawn)" << std::endl;
    std::cout << "  - Key 2: Move rigid body mode (click and drag)" << std::endl;
    std::cout << "  - Key 3: Camera control mode" << std::endl;
    std::cout << "  - Key Z: Toggle spawn fluid type (Water/Oil)" << std::endl;
    std::cout << "  - ESC: Exit" << std::endl;
    
    float lastTime = static_cast<float>(glfwGetTime());
    int frameCount = 0;
    float frameTimer = 0.0f;
    float fluidSpawnTimer = 0.0f;
    int currentFluidType = FLUID_TYPE_WATER;
    bool zKeyPressed = false;
    
    while (!window.shouldClose()) {
        float currentTime = static_cast<float>(glfwGetTime());
        float dt = currentTime - lastTime;
        lastTime = currentTime;
        
        frameTimer += dt;
        frameCount++;
        if (frameTimer >= 1.0f) {
            float fps = frameCount / frameTimer;
            std::string title = "SPH Fluid-Rigid Coupling Simulator | FPS: " + std::to_string(static_cast<int>(fps)) +
                              " | Particles: " + std::to_string(sphSolver.getParticleCount()) +
                              " | Fluid: " + std::string(currentFluidType == FLUID_TYPE_WATER ? "Water" : "Oil");
            glfwSetWindowTitle(window.getGLFWWindow(), title.c_str());
            frameCount = 0;
            frameTimer = 0.0f;
        }
        
        window.pollEvents();
        inputHandler.update(dt);
        
        // 按Z键切换流体类型
        if (glfwGetKey(window.getGLFWWindow(), GLFW_KEY_Z) == GLFW_PRESS) {
            if (!zKeyPressed) {
                currentFluidType = (currentFluidType == FLUID_TYPE_WATER) ? FLUID_TYPE_OIL : FLUID_TYPE_WATER;
                zKeyPressed = true;
            }
        } else {
            zKeyPressed = false;
        }
        
        if (inputHandler.isAddingFluid()) {
            fluidSpawnTimer += dt;
            if (fluidSpawnTimer >= 0.05f) {
                glm::vec3 pos = inputHandler.getFluidSpawnPosition();
                std::vector<Particle> particles;
                
                FluidTypeParams fluidParams = sphParams.fluidTypes[currentFluidType];
                float restDensity = fluidParams.restDensity;
                
                for (int i = 0; i < 5; i++) {
                    Particle p;
                    p.position = float3(
                        pos.x + (rand() % 100 - 50) / 200.0f,
                        pos.y + (rand() % 100 - 50) / 200.0f,
                        pos.z + (rand() % 100 - 50) / 200.0f
                    );
                    p.velocity = float3(0, -1, 0);
                    p.acceleration = float3(0, 0, 0);
                    p.density = restDensity;
                    p.pressure = 0;
                    p.mass = restDensity * 0.1f * 0.1f * 0.1f;
                    p.fluidType = currentFluidType;
                    p.colorR = fluidParams.colorR;
                    p.colorG = fluidParams.colorG;
                    p.colorB = fluidParams.colorB;
                    particles.push_back(p);
                }
                
                sphSolver.addParticles(particles);
                fluidSpawnTimer = 0.0f;
            }
        }
        
        int substeps = 2;
        float physicsDt = dt / substeps;
        
        for (int i = 0; i < substeps; i++) {
            std::vector<RigidBodyData> rigidBodyData = physicsSystem.getRigidBodyData();
            sphSolver.setRigidBodies(rigidBodyData);
            
            sphSolver.step();
            
            physicsSystem.step(physicsDt);
        }
        
        renderer.clear();
        renderer.beginScene(camera);
        
        std::vector<RigidBodyData> rigidBodyData = physicsSystem.getRigidBodyData();
        for (const auto& body : rigidBodyData) {
            renderer.renderRigidBody(body);
        }
        
        renderer.renderParticles(sphSolver.getPositions(), sphSolver.getColors(), sphSolver.getParticleCount(), sphParams.particleRadius);
        
        renderer.endScene();
        
        window.swapBuffers();
    }
    
    std::cout << "Shutting down..." << std::endl;
    
    return 0;
}
