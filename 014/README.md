# 基于CUDA + OpenGL的实时粒子流体与刚体耦合模拟器

## 项目简介

这是一个使用C++、CUDA、OpenGL和PhysX实现的实时SPH（光滑粒子流体动力学）流体与刚体耦合模拟器。

## 功能特性

- **SPH流体模拟**：使用CUDA加速的光滑粒子流体动力学
  - Poly6核函数用于密度计算
  - Spiky核函数用于压力梯度
  - 粘性拉普拉斯核用于粘度力
  - 空间网格加速邻居搜索

- **刚体物理**：集成NVIDIA PhysX物理引擎
  - 支持盒体和球体刚体
  - 静态和动态刚体
  - 刚体碰撞和响应

- **流体-刚体耦合**：
  - 粒子与刚体碰撞检测
  - 动量和角动量交换
  - 双向耦合效果

- **实时渲染**：
  - OpenGL实例化粒子渲染
  - Phong光照模型
  - 雾效果
  - 透明粒子

- **交互功能**：
  - 鼠标拖拽添加流体源
  - 鼠标选择和移动刚体
  - 自由相机控制

## 控制说明

| 按键/操作 | 功能 |
|---------|------|
| W/S | 相机前进/后退 |
| A/D | 相机左移/右移 |
| Q/E | 相机下降/上升 |
| 鼠标左键 + 拖动 | 旋转相机（默认模式） |
| 键 1 | 切换到添加流体模式（按住左键持续生成粒子） |
| 键 2 | 切换到移动刚体模式（点击刚体后拖动） |
| 键 3 | 切换回相机控制模式 |
| ESC | 退出程序 |

## 依赖库

- **CUDA Toolkit** 10.0+
- **OpenGL** 3.3+
- **GLFW** 3.3+
- **GLEW** 2.1+
- **GLM** 0.9.9+
- **PhysX** 4.1+

## 编译步骤

### Windows (Visual Studio)

1. 安装所有依赖库
2. 修改CMakeLists.txt中的库路径：
   ```cmake
   set(GLFW_DIR "C:/glfw-3.3.8")
   set(GLEW_DIR "C:/glew-2.1.0")
   set(PHYSX_DIR "C:/PhysX-4.1/PhysX")
   ```
3. 创建build目录并编译：
   ```bash
   mkdir build
   cd build
   cmake ..
   cmake --build . --config Release
   ```

## 项目结构

```
.
├── CMakeLists.txt          # CMake构建配置
├── include/                # 头文件
│   ├── Common.h            # 公共类型和工具函数
│   ├── Camera.h            # 相机类
│   ├── Window.h            # 窗口管理
│   ├── Shader.h            # Shader管理
│   ├── Renderer.h          # 渲染器
│   ├── SPHSolver.cuh       # SPH求解器(CUDA)
│   ├── PhysicsSystem.h     # PhysX物理系统
│   └── InputHandler.h      # 输入处理
├── src/                    # 源文件
│   ├── main.cpp            # 主程序入口
│   ├── Camera.cpp          # 相机实现
│   ├── Window.cpp          # 窗口实现
│   ├── Shader.cpp          # Shader实现
│   ├── Renderer.cpp        # 渲染器实现
│   ├── SPHSolver.cu        # SPH求解器实现(CUDA)
│   ├── PhysicsSystem.cpp   # 物理系统实现
│   └── InputHandler.cpp    # 输入处理实现
└── shaders/                # GLSL着色器
    ├── particle.vert       # 粒子顶点着色器
    ├── particle.frag       # 粒子片段着色器
    ├── rigidbody.vert      # 刚体顶点着色器
    └── rigidbody.frag      # 刚体片段着色器
```

## 核心算法说明

### SPH流体模拟

1. **密度计算**：使用Poly6核函数对邻近粒子的质量进行加权求和
2. **压力计算**：使用状态方程将密度转换为压力
3. **力计算**：
   - 压力力：使用Spiky核函数的梯度
   - 粘性力：使用粘性拉普拉斯核
   - 重力
4. **积分**：半隐式欧拉积分更新速度和位置
5. **边界处理**：碰撞检测和响应

### 流体-刚体耦合

1. 每个粒子检测与所有刚体的碰撞
2. 计算碰撞点和法线
3. 应用冲量响应
4. 更新粒子速度

## 参数调整

可以在main.cpp中调整以下参数来改变模拟效果：

```cpp
sphParams.particleRadius    // 粒子半径
sphParams.smoothingRadius   // 光滑核半径
sphParams.restDensity       // 静止密度
sphParams.viscosity         // 粘度系数
sphParams.stiffness         // 刚度系数
sphParams.gravity           // 重力
sphParams.dt                // 时间步长
```

## 技术亮点

1. **CUDA加速**：所有流体计算在GPU上并行执行
2. **空间网格**：高效的邻居粒子搜索
3. **实例化渲染**：大量粒子的高效渲染
4. **PhysX集成**：成熟的刚体物理引擎
5. **双向耦合**：流体影响刚体，刚体也影响流体

## 注意事项

- 确保显卡支持CUDA计算能力7.5或更高
- 首次运行会在左上角生成一个粒子块
- 粒子数量过多可能导致帧率下降
- PhysX的静态平面会在y=0处生成
