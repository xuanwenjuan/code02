class TerrainSculptingApp {
    constructor() {
        this.canvas = null;
        this.engine = null;
        this.scene = null;
        this.camera = null;
        this.light = null;
        this.terrainSystem = null;
        this.waterSim = null;
        this.erosionSim = null;
        this.ui = null;
        this.brushIndicator = null;
        this.lastBrushPosition = null;
        this.isSculpting = false;
        this.useServerExport = true;
        this.frameCount = 0;
        this.fps = 60;
        this.init();
    }

    async init() {
        this.canvas = document.getElementById('renderCanvas');
        
        this.ui = new UIController(this);
        this.ui.updateLoadingText('正在初始化引擎...', '检查 WebGPU 支持');
        
        try {
            this.engine = new BABYLON.Engine(
                this.canvas, 
                true, 
                { 
                    preserveDrawingBuffer: true, 
                    stencil: true,
                    useWebGPU: true
                },
                true
            );

            if (this.engine.isWebGPU) {
                console.log('WebGPU engine initialized successfully');
                this.ui.updateLoadingText('WebGPU 已启用', '创建 3D 场景');
            } else {
                console.log('Falling back to WebGL');
                this.ui.updateLoadingText('WebGPU 不可用，使用 WebGL', '创建 3D 场景');
            }
        } catch (e) {
            console.error('Failed to initialize engine:', e);
            this.ui.updateLoadingText('引擎初始化失败', '尝试使用 WebGL');
            
            this.engine = new BABYLON.Engine(
                this.canvas, 
                true, 
                { preserveDrawingBuffer: true, stencil: true },
                true
            );
        }

        this.createScene();
        this.setupInput();
        
        await this.initializeSystems();
        
        this.setupRenderLoop();
        
        this.ui.hideLoading();
        this.ui.showNotification('地形雕刻系统已就绪', 'success');
        this.ui.showNotification('侵蚀模拟已启动 - 观察地形演变', 'info');
        
        if (this.engine.isWebGPU) {
            this.ui.showNotification('WebGPU 计算着色器已激活 (地形+水流+侵蚀)', 'success');
        } else {
            this.ui.showNotification('使用 CPU 计算模式，性能可能受限', 'warning');
        }
        
        if (this.erosionSim && this.erosionSim.useGPUCompute) {
            console.log('Erosion simulation running on GPU');
        }

        window.addEventListener('resize', () => {
            this.engine.resize();
        });
    }

    createScene() {
        this.scene = new BABYLON.Scene(this.engine);
        this.scene.clearColor = new BABYLON.Color4(0.03, 0.03, 0.08, 1.0);
        this.scene.fogMode = BABYLON.Scene.FOGMODE_EXP2;
        this.scene.fogDensity = 0.002;
        this.scene.fogColor = new BABYLON.Color3(0.05, 0.05, 0.1);

        this.camera = new BABYLON.ArcRotateCamera(
            'camera',
            -Math.PI / 3,
            Math.PI / 2.5,
            200,
            new BABYLON.Vector3(0, 10, 0),
            this.scene
        );
        
        this.camera.attachControl(this.canvas, true);
        this.camera.upperRadiusLimit = 400;
        this.camera.lowerRadiusLimit = 20;
        this.camera.wheelPrecision = 50;
        this.camera.panningSensibility = 500;
        this.camera.useCtrlForPanning = true;
        this.camera.inertia = 0.8;
        this.camera.target = new BABYLON.Vector3(0, 5, 0);

        this.light = new BABYLON.DirectionalLight(
            'light',
            new BABYLON.Vector3(0.5, -1, 0.3),
            this.scene
        );
        this.light.intensity = 1.2;
        this.light.diffuse = new BABYLON.Color3(1, 0.98, 0.95);
        this.light.specular = new BABYLON.Color3(0.3, 0.3, 0.4);

        const ambientLight = new BABYLON.HemisphericLight(
            'ambient',
            new BABYLON.Vector3(0, 1, 0),
            this.scene
        );
        ambientLight.intensity = 0.4;
        ambientLight.diffuse = new BABYLON.Color3(0.6, 0.7, 0.9);
        ambientLight.groundColor = new BABYLON.Color3(0.3, 0.35, 0.4);

        this.createSkybox();
        this.createBrushIndicator();
    }

    createSkybox() {
        const skybox = BABYLON.MeshBuilder.CreateBox('skyBox', { size: 800 }, this.scene);
        
        const skyboxMaterial = new BABYLON.StandardMaterial('skyBoxMat', this.scene);
        skyboxMaterial.backFaceCulling = false;
        skyboxMaterial.disableLighting = true;
        
        skyboxMaterial.reflectionTexture = new BABYLON.ProceduralTexture(
            'skyProcedural',
            512,
            {
                fragment: `
                    precision highp float;
                    varying vec2 vUV;
                    
                    void main() {
                        float t = vUV.y;
                        
                        vec3 topColor = vec3(0.02, 0.05, 0.15);
                        vec3 midColor = vec3(0.15, 0.25, 0.45);
                        vec3 bottomColor = vec3(0.4, 0.5, 0.7);
                        
                        vec3 color;
                        if (t < 0.5) {
                            float blend = t / 0.5;
                            color = mix(bottomColor, midColor, blend);
                        } else {
                            float blend = (t - 0.5) / 0.5;
                            color = mix(midColor, topColor, blend);
                        }
                        
                        float starFactor = pow(sin(vUV.x * 100.0) * sin(vUV.y * 100.0), 20.0);
                        starFactor *= step(0.7, t);
                        color += vec3(starFactor * 0.5);
                        
                        gl_FragColor = vec4(color, 1.0);
                    }
                `
            },
            this.scene,
            false,
            false
        );
        
        skyboxMaterial.reflectionTexture.coordinatesMode = BABYLON.Texture.SKYBOX_MODE;
        skyboxMaterial.diffuseColor = new BABYLON.Color3(0, 0, 0);
        skyboxMaterial.specularColor = new BABYLON.Color3(0, 0, 0);
        
        skybox.material = skyboxMaterial;
        skybox.infiniteDistance = true;
    }

    createBrushIndicator() {
        this.brushIndicator = BABYLON.MeshBuilder.CreateTorus(
            'brushIndicator',
            { diameter: 10, thickness: 0.3, tessellation: 32 },
            this.scene
        );
        
        const indicatorMaterial = new BABYLON.StandardMaterial('indicatorMat', this.scene);
        indicatorMaterial.emissiveColor = new BABYLON.Color3(1, 0.3, 0.3);
        indicatorMaterial.disableLighting = true;
        indicatorMaterial.alpha = 0.8;
        
        this.brushIndicator.material = indicatorMaterial;
        this.brushIndicator.rotation.x = Math.PI / 2;
        this.brushIndicator.visibility = 0;
    }

    async initializeSystems() {
        this.ui.updateLoadingText('创建地形...', '生成高度图数据');
        this.terrainSystem = new TerrainSystem(this.scene, this.engine);
        
        await new Promise(resolve => setTimeout(resolve, 500));
        
        this.ui.updateLoadingText('初始化水流模拟...', '创建粒子系统');
        this.waterSim = new WaterSimulation(this.scene, this.engine, this.terrainSystem);
        
        await new Promise(resolve => setTimeout(resolve, 300));
        
        this.ui.updateLoadingText('初始化侵蚀模拟...', '加载水力侵蚀模型');
        this.erosionSim = new ErosionSimulation(this.scene, this.engine, this.terrainSystem, this.waterSim);
        
        await new Promise(resolve => setTimeout(resolve, 300));
    }

    setupInput() {
        let ray = new BABYLON.Ray(BABYLON.Vector3.Zero(), BABYLON.Vector3.Zero());
        let pickResult = null;

        const getGroundPosition = () => {
            const pickInfo = this.scene.pick(
                this.scene.pointerX,
                this.scene.pointerY,
                (mesh) => mesh === this.terrainSystem.ground
            );
            
            if (pickInfo && pickInfo.hit) {
                return pickInfo.pickedPoint;
            }
            return null;
        };

        this.canvas.addEventListener('pointerdown', (e) => {
            if (e.button === 0) {
                const pos = getGroundPosition();
                if (pos) {
                    this.isSculpting = true;
                    this.terrainSystem.brushActive = true;
                    this.terrainSystem.applyBrush(pos.x, pos.z);
                    this.lastBrushPosition = pos.clone();
                    this.brushIndicator.visibility = 1;
                }
            }
        });

        this.canvas.addEventListener('pointermove', (e) => {
            const pos = getGroundPosition();
            
            if (pos) {
                this.ui.updateBrushPosition(pos);
                
                this.brushIndicator.position.copyFrom(pos);
                this.brushIndicator.position.y += 0.1;
                this.brushIndicator.visibility = 1;
                
                if (this.isSculpting) {
                    if (this.lastBrushPosition) {
                        const dist = BABYLON.Vector3.Distance(pos, this.lastBrushPosition);
                        const steps = Math.max(1, Math.floor(dist / 0.5));
                        
                        for (let i = 1; i <= steps; i++) {
                            const t = i / steps;
                            const interpolatedPos = BABYLON.Vector3.Lerp(
                                this.lastBrushPosition,
                                pos,
                                t
                            );
                            this.terrainSystem.applyBrush(interpolatedPos.x, interpolatedPos.z);
                        }
                    } else {
                        this.terrainSystem.applyBrush(pos.x, pos.z);
                    }
                    
                    this.lastBrushPosition = pos.clone();
                }
            } else {
                this.brushIndicator.visibility = 0;
                this.ui.updateBrushPosition(null);
            }
        });

        this.canvas.addEventListener('pointerup', (e) => {
            if (e.button === 0) {
                this.isSculpting = false;
                this.terrainSystem.brushActive = false;
                this.lastBrushPosition = null;
            }
        });

        this.canvas.addEventListener('pointerleave', () => {
            this.isSculpting = false;
            this.terrainSystem.brushActive = false;
            this.lastBrushPosition = null;
            this.brushIndicator.visibility = 0;
            this.ui.updateBrushPosition(null);
        });

        this.canvas.addEventListener('wheel', (e) => {
            if (e.ctrlKey) {
                e.preventDefault();
                const delta = e.deltaY > 0 ? -0.5 : 0.5;
                const newRadius = Math.max(1, Math.min(20, this.terrainSystem.brushRadius + delta));
                this.terrainSystem.brushRadius = newRadius;
                document.getElementById('brushRadius').value = newRadius;
                document.getElementById('brushRadiusValue').textContent = newRadius.toFixed(1);
                this.updateBrushIndicator();
            }
        });

        document.addEventListener('keydown', (e) => {
            switch(e.key) {
                case '1':
                    document.getElementById('btnRaise').click();
                    break;
                case '2':
                    document.getElementById('btnLower').click();
                    break;
                case '3':
                    document.getElementById('btnSmooth').click();
                    break;
                case '4':
                    document.getElementById('toggleErosion').click();
                    break;
                case 'r':
                case 'R':
                    if (e.ctrlKey) {
                        e.preventDefault();
                        document.getElementById('btnReset').click();
                    }
                    break;
                case ' ':
                    e.preventDefault();
                    document.getElementById('toggleWater').click();
                    break;
            }
        });
    }

    updateBrushIndicator() {
        if (this.brushIndicator) {
            this.brushIndicator.scaling.x = this.terrainSystem.brushRadius / 5;
            this.brushIndicator.scaling.z = this.terrainSystem.brushRadius / 5;
            
            const colors = {
                'raise': new BABYLON.Color3(0.3, 1, 0.3),
                'lower': new BABYLON.Color3(1, 0.3, 0.3),
                'smooth': new BABYLON.Color3(1, 0.8, 0.3)
            };
            
            this.brushIndicator.material.emissiveColor = 
                colors[this.terrainSystem.brushMode] || colors['raise'];
        }
    }

    setupRenderLoop() {
        let lastTime = performance.now();
        let fpsAccumulator = 0;
        let fpsFrames = 0;

        this.engine.runRenderLoop(() => {
            const currentTime = performance.now();
            const deltaTime = (currentTime - lastTime) / 1000;
            lastTime = currentTime;

            fpsAccumulator += deltaTime;
            fpsFrames++;
            
            if (fpsAccumulator >= 0.5) {
                this.fps = fpsFrames / fpsAccumulator;
                fpsAccumulator = 0;
                fpsFrames = 0;
                this.ui.updateStats(this.fps);
            }

            if (this.waterSim) {
                this.waterSim.update(deltaTime);
            }

            if (this.erosionSim) {
                this.erosionSim.update(deltaTime);
            }

            if (this.brushIndicator && this.brushIndicator.visibility > 0) {
                this.brushIndicator.rotation.z += deltaTime * 2;
            }

            this.scene.render();
        });
    }
}

window.addEventListener('DOMContentLoaded', () => {
    if (typeof BABYLON === 'undefined') {
        const loadingText = document.querySelector('.loading-text');
        const loadingSubtext = document.getElementById('loadingSubtext');
        if (loadingText) {
            loadingText.textContent = '加载失败';
        }
        if (loadingSubtext) {
            loadingSubtext.textContent = 'Babylon.js 脚本加载失败，请检查网络连接';
        }
        return;
    }
    
    window.app = new TerrainSculptingApp();
});
