cmake_minimum_required(VERSION 3.20)
project(SPH_Fluid_Rigid_Coupling LANGUAGES CXX CUDA)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CUDA_STANDARD 14)
set(CMAKE_CUDA_ARCHITECTURES 75)

set(CMAKE_RUNTIME_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/bin)

find_package(CUDA REQUIRED)
find_package(OpenGL REQUIRED)

set(GLFW_DIR "C:/glfw-3.3.8")
set(GLEW_DIR "C:/glew-2.1.0")
set(PHYSX_DIR "C:/PhysX-4.1/PhysX")

include_directories(
    ${CMAKE_SOURCE_DIR}/include
    ${CUDA_INCLUDE_DIRS}
    ${GLFW_DIR}/include
    ${GLEW_DIR}/include
    ${PHYSX_DIR}/include
)

link_directories(
    ${GLFW_DIR}/lib-vc2022
    ${GLEW_DIR}/lib/Release/x64
    ${PHYSX_DIR}/bin/win.x86_64.vc142.mt/checked
)

file(GLOB_RECURSE CPP_SOURCES "src/*.cpp")
file(GLOB_RECURSE CUDA_SOURCES "src/*.cu")
file(GLOB_RECURSE HEADERS "include/*.h" "include/*.cuh")

add_executable(${PROJECT_NAME}
    ${CPP_SOURCES}
    ${CUDA_SOURCES}
    ${HEADERS}
)

target_link_libraries(${PROJECT_NAME}
    ${CUDA_LIBRARIES}
    ${OPENGL_LIBRARIES}
    glfw3
    glew32
    PhysX_64
    PhysXCommon_64
    PhysXFoundation_64
    PhysXCooking_64
    PhysXExtensions_64
)

set_target_properties(${PROJECT_NAME} PROPERTIES
    CUDA_SEPARABLE_COMPILATION ON
    VS_DEBUGGER_WORKING_DIRECTORY ${CMAKE_SOURCE_DIR}
)

add_custom_command(TARGET ${PROJECT_NAME} POST_BUILD
    COMMAND ${CMAKE_COMMAND} -E copy_directory
    ${CMAKE_SOURCE_DIR}/shaders $<TARGET_FILE_DIR:${PROJECT_NAME}>/shaders
)
