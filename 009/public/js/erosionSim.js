class ErosionSimulation {
    constructor(scene, engine, terrainSystem, waterSim) {
        this.scene = scene;
        this.engine = engine;
        this.terrainSystem = terrainSystem;
        this.waterSim = waterSim;

        this.resolution = terrainSystem.resolution;
        this.size = terrainSystem.size;

        this.enabled = true;
        this.erosionRate = 0.3;
        this.depositionRate = 0.3;
        this.sedimentCapacity = 0.8;
        this.evaporationRate = 0.02;
        this.rainRate = 0.01;
        this.infiltrationRate = 0.1;
        this.thermalRate = 0.05;
        this.talusAngle = 0.6;

        this.waterMap = null;
        this.sedimentMap = null;
        this.humidityMap = null;
        this.velocityMapX = null;
        this.velocityMapZ = null;

        this.swapWater = null;
        this.swapSediment = null;
        this.swapHumidity = null;
        this.swapVelX = null;
        this.swapVelZ = null;

        this.cachedStats = null;
        this._statsDirty = true;
        this._frameCounter = 0;

        this.useGPUCompute = false;
        this.computeShader = null;
        this.waterBuffer = null;
        this.sedimentBuffer = null;
        this.humidityBuffer = null;
        this.velXBuffer = null;
        this.velZBuffer = null;
        this.paramsBuffer = null;

        this.visTexture = null;
        this.visMaterial = null;

        this.init();
    }

    async init() {
        this.initializeDataLayers();
        this.createVisualization();
        await this.initGPUCompute();
    }

    initializeDataLayers() {
        const size = this.resolution * this.resolution;

        this.waterMap = new Float32Array(size);
        this.sedimentMap = new Float32Array(size);
        this.humidityMap = new Float32Array(size);
        this.velocityMapX = new Float32Array(size);
        this.velocityMapZ = new Float32Array(size);

        for (let i = 0; i < size; i++) {
            this.waterMap[i] = 0;
            this.sedimentMap[i] = 0;
            this.humidityMap[i] = 0.3 + Math.random() * 0.2;
            this.velocityMapX[i] = 0;
            this.velocityMapZ[i] = 0;
        }

        this.swapWater = new Float32Array(size);
        this.swapSediment = new Float32Array(size);
        this.swapHumidity = new Float32Array(size);
        this.swapVelX = new Float32Array(size);
        this.swapVelZ = new Float32Array(size);
    }

    createVisualization() {
        const packedData = new Float32Array(this.resolution * this.resolution * 4);
        for (let i = 0; i < this.resolution * this.resolution; i++) {
            packedData[i * 4] = this.humidityMap[i];
            packedData[i * 4 + 1] = this.waterMap[i];
            packedData[i * 4 + 2] = this.sedimentMap[i];
            packedData[i * 4 + 3] = 0;
        }

        this.visTexture = new BABYLON.RawTexture(
            packedData,
            this.resolution,
            this.resolution,
            BABYLON.Engine.TEXTUREFORMAT_RGBA,
            this.scene,
            false,
            false,
            BABYLON.Texture.TRILINEAR_SAMPLINGMODE,
            BABYLON.Engine.TEXTURETYPE_FLOAT
        );

        BABYLON.Effect.ShadersStore['erosionVisVertexShader'] = `
            attribute vec3 position;
            attribute vec3 normal;
            attribute vec2 uv;

            uniform mat4 worldViewProjection;

            varying vec3 vPosition;
            varying vec3 vNormal;
            varying vec2 vUV;
            varying float vHeight;

            void main() {
                vPosition = position;
                vNormal = normal;
                vUV = uv;
                vHeight = position.y;
                gl_Position = worldViewProjection * vec4(position, 1.0);
            }
        `;

        BABYLON.Effect.ShadersStore['erosionVisFragmentShader'] = `
            precision highp float;

            varying vec3 vPosition;
            varying vec3 vNormal;
            varying vec2 vUV;
            varying float vHeight;

            uniform sampler2D erosionSampler;
            uniform float showWater;
            uniform float showSediment;
            uniform float showHumidity;

            void main() {
                vec4 erosionData = texture2D(erosionSampler, vUV);
                float humidity = erosionData.r;
                float water = erosionData.g;
                float sediment = erosionData.b;

                vec3 grassColor = vec3(0.2, 0.55, 0.2);
                vec3 dirtColor = vec3(0.55, 0.45, 0.35);
                vec3 rockColor = vec3(0.5, 0.5, 0.5);
                vec3 snowColor = vec3(0.95, 0.95, 0.95);
                vec3 sandColor = vec3(0.85, 0.75, 0.55);
                vec3 waterColor = vec3(0.2, 0.4, 0.8);
                vec3 wetColor = vec3(0.15, 0.35, 0.25);
                vec3 sedimentColor = vec3(0.7, 0.6, 0.4);

                vec3 baseColor;
                if (vHeight < 0.5) {
                    baseColor = sandColor;
                } else if (vHeight < 8.0) {
                    float t = (vHeight - 0.5) / 7.5;
                    baseColor = mix(grassColor, dirtColor, t);
                } else if (vHeight < 14.0) {
                    float t = (vHeight - 8.0) / 6.0;
                    baseColor = mix(dirtColor, rockColor, t);
                } else {
                    float t = clamp((vHeight - 14.0) / 4.0, 0.0, 1.0);
                    baseColor = mix(rockColor, snowColor, t);
                }

                float slope = 1.0 - abs(dot(vNormal, vec3(0.0, 1.0, 0.0)));
                if (slope > 0.5 && vHeight > 2.0) {
                    float rockMix = smoothstep(0.5, 0.8, slope);
                    baseColor = mix(baseColor, rockColor, rockMix * 0.7);
                }

                if (showHumidity > 0.5) {
                    baseColor = mix(baseColor, wetColor, humidity * 0.6);
                }

                if (showWater > 0.5) {
                    float waterAmount = clamp(water * 2.0, 0.0, 1.0);
                    baseColor = mix(baseColor, waterColor, waterAmount);
                    float spec = pow(max(dot(normalize(vNormal), normalize(vec3(0.5, 1.0, 0.3))), 0.0), 32.0);
                    baseColor += vec3(spec * waterAmount * 0.3);
                }

                if (showSediment > 0.5) {
                    float sedimentAmount = clamp(sediment * 3.0, 0.0, 1.0);
                    baseColor = mix(baseColor, sedimentColor, sedimentAmount);
                }

                vec3 lightDir = normalize(vec3(0.5, 1.0, 0.3));
                float diffuse = max(dot(vNormal, lightDir), 0.0);
                float ambient = 0.3;

                vec3 finalColor = baseColor * (ambient + diffuse * 0.7);

                gl_FragColor = vec4(finalColor, 1.0);
            }
        `;

        const visMaterial = new BABYLON.ShaderMaterial(
            'erosionVis',
            this.scene,
            {
                vertex: 'erosionVis',
                fragment: 'erosionVis'
            },
            {
                attributes: ['position', 'normal', 'uv'],
                uniforms: ['worldViewProjection', 'showWater', 'showSediment', 'showHumidity'],
                samplers: ['erosionSampler']
            }
        );

        visMaterial.setTexture('erosionSampler', this.visTexture);
        visMaterial.setFloat('showWater', 0);
        visMaterial.setFloat('showSediment', 0);
        visMaterial.setFloat('showHumidity', 1);

        this.visMaterial = visMaterial;
    }

    async initGPUCompute() {
        if (!this.engine.isWebGPU) {
            this.useGPUCompute = false;
            return;
        }

        try {
            const computeCode = `
                struct ErosionParams {
                    resolution: f32,
                    terrainSize: f32,
                    deltaTime: f32,
                    erosionRate: f32,
                    depositionRate: f32,
                    sedimentCapacity: f32,
                    evaporationRate: f32,
                    rainRate: f32,
                    infiltrationRate: f32,
                    thermalRate: f32,
                    talusAngle: f32,
                }

                @group(0) @binding(0) var<storage, read_write> heightMap: array<f32>;
                @group(0) @binding(1) var<storage, read_write> waterMap: array<f32>;
                @group(0) @binding(2) var<storage, read_write> sedimentMap: array<f32>;
                @group(0) @binding(3) var<storage, read_write> humidityMap: array<f32>;
                @group(0) @binding(4) var<storage, read_write> velocityMapX: array<f32>;
                @group(0) @binding(5) var<storage, read_write> velocityMapZ: array<f32>;
                @group(0) @binding(6) var<uniform> params: ErosionParams;

                fn clamped(x: i32, z: i32, res: u32) -> vec2<u32> {
                    return vec2<u32>(clamp(x, 0, i32(res) - 1), clamp(z, 0, i32(res) - 1));
                }

                fn getHeight(x: i32, z: i32, res: u32) -> f32 {
                    let c = clamped(x, z, res);
                    return heightMap[c.y * res + c.x];
                }

                fn getWater(x: i32, z: i32, res: u32) -> f32 {
                    let c = clamped(x, z, res);
                    return waterMap[c.y * res + c.x];
                }

                @compute @workgroup_size(16, 16)
                fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
                    let x = global_id.x;
                    let z = global_id.y;
                    let res = u32(params.resolution);

                    if (x >= res || z >= res) {
                        return;
                    }

                    let idx = z * res + x;

                    var height = heightMap[idx];
                    var water = waterMap[idx];
                    var sediment = sedimentMap[idx];
                    var humidity = humidityMap[idx];

                    water += params.rainRate * params.deltaTime;

                    let hL = getHeight(i32(x) - 1, i32(z), res);
                    let hR = getHeight(i32(x) + 1, i32(z), res);
                    let hD = getHeight(i32(x), i32(z) - 1, res);
                    let hU = getHeight(i32(x), i32(z) + 1, res);

                    let wL = getWater(i32(x) - 1, i32(z), res);
                    let wR = getWater(i32(x) + 1, i32(z), res);
                    let wD = getWater(i32(x), i32(z) - 1, res);
                    let wU = getWater(i32(x), i32(z) + 1, res);

                    var gradX = (hR + wR - hL - wL) / 2.0;
                    var gradZ = (hU + wU - hD - wD) / 2.0;

                    var velX = -gradX * 9.8 * params.deltaTime;
                    var velZ = -gradZ * 9.8 * params.deltaTime;

                    velX = velocityMapX[idx] * 0.9 + velX * 0.1;
                    velZ = velocityMapZ[idx] * 0.9 + velZ * 0.1;

                    let velMag = sqrt(velX * velX + velZ * velZ);

                    let hGradX = (hR - hL) / 2.0;
                    let hGradZ = (hU - hD) / 2.0;
                    let slope = sqrt(hGradX * hGradX + hGradZ * hGradZ);
                    let slopeFactor = 1.0 + slope * 2.0;

                    let capacity = max(0.0, velMag * params.sedimentCapacity * slopeFactor);

                    let depositionFactor = 1.0 / (1.0 + velMag * 2.0);

                    if (sediment > capacity) {
                        let deposit = (sediment - capacity) * params.depositionRate * depositionFactor * params.deltaTime;
                        height += deposit;
                        sediment -= deposit;
                    } else {
                        let erode = (capacity - sediment) * params.erosionRate * slopeFactor * params.deltaTime;
                        let maxErode = min(erode, max(0.0, height + 10.0) * 0.1);
                        height -= maxErode;
                        sediment += maxErode;
                    }

                    if (slope > params.talusAngle) {
                        let maxH = max(max(hL, hR), max(hD, hU));
                        let excess = height - maxH;
                        if (excess > params.talusAngle * 0.5) {
                            let transfer = excess * params.thermalRate * params.deltaTime;
                            height -= transfer * 0.25;
                        }
                    }

                    var transportX = velX * water * params.deltaTime * 5.0;
                    var transportZ = velZ * water * params.deltaTime * 5.0;

                    let cellSize = params.terrainSize / params.resolution;
                    let tx = i32(x) + i32(transportX / cellSize);
                    let tz = i32(z) + i32(transportZ / cellSize);

                    if (tx >= 0 && tx < i32(res) && tz >= 0 && tz < i32(res)) {
                        let tidx = u32(tz) * res + u32(tx);
                        let transfer = water * 0.1;
                        water -= transfer;
                        waterMap[tidx] += transfer;

                        let sedTransfer = sediment * 0.1;
                        sediment -= sedTransfer;
                        sedimentMap[tidx] += sedTransfer;
                    }

                    water *= (1.0 - params.evaporationRate * params.deltaTime);

                    let infiltration = water * params.infiltrationRate * params.deltaTime;
                    water -= infiltration;
                    humidity = min(1.0, humidity + infiltration * 0.5);
                    humidity *= (1.0 - 0.001 * params.deltaTime);

                    height = clamp(height, -10.0, 20.0);
                    water = max(0.0, water);
                    sediment = max(0.0, sediment);
                    humidity = clamp(humidity, 0.0, 1.0);

                    heightMap[idx] = height;
                    waterMap[idx] = water;
                    sedimentMap[idx] = sediment;
                    humidityMap[idx] = humidity;
                    velocityMapX[idx] = velX;
                    velocityMapZ[idx] = velZ;
                }
            `;

            this.computeShader = new BABYLON.ComputeShader(
                'erosionCompute',
                this.engine,
                { computeSource: computeCode },
                {
                    bindingsMapping: {
                        'heightMap': { group: 0, binding: 0 },
                        'waterMap': { group: 0, binding: 1 },
                        'sedimentMap': { group: 0, binding: 2 },
                        'humidityMap': { group: 0, binding: 3 },
                        'velocityMapX': { group: 0, binding: 4 },
                        'velocityMapZ': { group: 0, binding: 5 },
                        'params': { group: 0, binding: 6 }
                    }
                }
            );

            const bufferSize = this.resolution * this.resolution * 4;

            this.waterBuffer = new BABYLON.StorageBuffer(
                this.engine, bufferSize,
                BABYLON.Constants.BUFFER_CREATIONFLAG_STORAGE | BABYLON.Constants.BUFFER_CREATIONFLAG_READWRITE
            );
            this.sedimentBuffer = new BABYLON.StorageBuffer(
                this.engine, bufferSize,
                BABYLON.Constants.BUFFER_CREATIONFLAG_STORAGE | BABYLON.Constants.BUFFER_CREATIONFLAG_READWRITE
            );
            this.humidityBuffer = new BABYLON.StorageBuffer(
                this.engine, bufferSize,
                BABYLON.Constants.BUFFER_CREATIONFLAG_STORAGE | BABYLON.Constants.BUFFER_CREATIONFLAG_READWRITE
            );
            this.velXBuffer = new BABYLON.StorageBuffer(
                this.engine, bufferSize,
                BABYLON.Constants.BUFFER_CREATIONFLAG_STORAGE | BABYLON.Constants.BUFFER_CREATIONFLAG_READWRITE
            );
            this.velZBuffer = new BABYLON.StorageBuffer(
                this.engine, bufferSize,
                BABYLON.Constants.BUFFER_CREATIONFLAG_STORAGE | BABYLON.Constants.BUFFER_CREATIONFLAG_READWRITE
            );

            this.waterBuffer.update(this.waterMap);
            this.sedimentBuffer.update(this.sedimentMap);
            this.humidityBuffer.update(this.humidityMap);
            this.velXBuffer.update(this.velocityMapX);
            this.velZBuffer.update(this.velocityMapZ);

            this.paramsBuffer = new BABYLON.UniformBuffer(this.engine);
            this.paramsBuffer.addUniform('resolution', 1);
            this.paramsBuffer.addUniform('terrainSize', 1);
            this.paramsBuffer.addUniform('deltaTime', 1);
            this.paramsBuffer.addUniform('erosionRate', 1);
            this.paramsBuffer.addUniform('depositionRate', 1);
            this.paramsBuffer.addUniform('sedimentCapacity', 1);
            this.paramsBuffer.addUniform('evaporationRate', 1);
            this.paramsBuffer.addUniform('rainRate', 1);
            this.paramsBuffer.addUniform('infiltrationRate', 1);
            this.paramsBuffer.addUniform('thermalRate', 1);
            this.paramsBuffer.addUniform('talusAngle', 1);
            this.paramsBuffer.create();

            this.useGPUCompute = true;
        } catch (e) {
            console.warn('Failed to initialize erosion compute shader:', e);
            this.useGPUCompute = false;
        }
    }

    update(deltaTime) {
        if (!this.enabled) return;

        const clampedDelta = Math.min(deltaTime, 0.05);

        if (this.useGPUCompute && this.computeShader && this.terrainSystem.heightBuffer) {
            this.updateGPU(clampedDelta);
        } else {
            this.updateCPU(clampedDelta);
        }

        this._statsDirty = true;
        this._frameCounter++;

        if (this._frameCounter % 3 === 0) {
            this.updateVisualization();
        }
    }

    updateGPU(deltaTime) {
        this.paramsBuffer.updateFloat('resolution', this.resolution);
        this.paramsBuffer.updateFloat('terrainSize', this.size);
        this.paramsBuffer.updateFloat('deltaTime', deltaTime);
        this.paramsBuffer.updateFloat('erosionRate', this.erosionRate);
        this.paramsBuffer.updateFloat('depositionRate', this.depositionRate);
        this.paramsBuffer.updateFloat('sedimentCapacity', this.sedimentCapacity);
        this.paramsBuffer.updateFloat('evaporationRate', this.evaporationRate);
        this.paramsBuffer.updateFloat('rainRate', this.rainRate);
        this.paramsBuffer.updateFloat('infiltrationRate', this.infiltrationRate);
        this.paramsBuffer.updateFloat('thermalRate', this.thermalRate);
        this.paramsBuffer.updateFloat('talusAngle', this.talusAngle);
        this.paramsBuffer.update();

        this.computeShader.setStorageBuffer('heightMap', this.terrainSystem.heightBuffer);
        this.computeShader.setStorageBuffer('waterMap', this.waterBuffer);
        this.computeShader.setStorageBuffer('sedimentMap', this.sedimentBuffer);
        this.computeShader.setStorageBuffer('humidityMap', this.humidityBuffer);
        this.computeShader.setStorageBuffer('velocityMapX', this.velXBuffer);
        this.computeShader.setStorageBuffer('velocityMapZ', this.velZBuffer);
        this.computeShader.setUniformBuffer('params', this.paramsBuffer);

        this.computeShader.dispatch(
            Math.ceil(this.resolution / 16),
            Math.ceil(this.resolution / 16),
            1
        );

        this.humidityBuffer.read().then((data) => {
            this.humidityMap = new Float32Array(data);
        });

        this.waterBuffer.read().then((data) => {
            this.waterMap = new Float32Array(data);
        });

        this.sedimentBuffer.read().then((data) => {
            this.sedimentMap = new Float32Array(data);
        });

        this.terrainSystem.heightBuffer.read().then((data) => {
            this.terrainSystem.heightData = new Float32Array(data);
            this.terrainSystem.updateTerrainMesh();
        });
    }

    updateCPU(deltaTime) {
        const res = this.resolution;
        const heightData = this.terrainSystem.heightData;

        this.swapWater.set(this.waterMap);
        this.swapSediment.set(this.sedimentMap);
        this.swapHumidity.set(this.humidityMap);
        this.swapVelX.set(this.velocityMapX);
        this.swapVelZ.set(this.velocityMapZ);

        const clampXZ = (x, z) => {
            return Math.max(0, Math.min(res - 1, x)) + Math.max(0, Math.min(res - 1, z)) * res;
        };

        const getH = (x, z) => heightData[clampXZ(x, z)];
        const getW = (x, z) => this.swapWater[clampXZ(x, z)];

        for (let i = 0; i < res; i++) {
            for (let j = 0; j < res; j++) {
                const idx = i * res + j;

                let height = heightData[idx];
                let water = this.waterMap[idx];
                let sediment = this.sedimentMap[idx];
                let humidity = this.humidityMap[idx];

                water += this.rainRate * deltaTime;

                const hL = getH(j - 1, i);
                const hR = getH(j + 1, i);
                const hD = getH(j, i - 1);
                const hU = getH(j, i + 1);

                const wL = getW(j - 1, i);
                const wR = getW(j + 1, i);
                const wD = getW(j, i - 1);
                const wU = getW(j, i + 1);

                let gradX = (hR + wR - hL - wL) / 2;
                let gradZ = (hU + wU - hD - wD) / 2;

                let velX = -gradX * 9.8 * deltaTime;
                let velZ = -gradZ * 9.8 * deltaTime;

                velX = this.swapVelX[idx] * 0.9 + velX * 0.1;
                velZ = this.swapVelZ[idx] * 0.9 + velZ * 0.1;

                const hGradX = (hR - hL) / 2;
                const hGradZ = (hU - hD) / 2;
                const slope = Math.sqrt(hGradX * hGradX + hGradZ * hGradZ);
                const slopeFactor = 1.0 + slope * 2.0;

                const velMag = Math.sqrt(velX * velX + velZ * velZ);

                const capacity = Math.max(0, velMag * this.sedimentCapacity * slopeFactor);

                const depositionFactor = 1.0 / (1.0 + velMag * 2.0);

                if (sediment > capacity) {
                    const deposit = (sediment - capacity) * this.depositionRate * depositionFactor * deltaTime;
                    height += deposit;
                    sediment -= deposit;
                } else {
                    const erode = (capacity - sediment) * this.erosionRate * slopeFactor * deltaTime;
                    const maxErode = Math.min(erode, Math.max(0, height + 10) * 0.1);
                    height -= maxErode;
                    sediment += maxErode;
                }

                if (slope > this.talusAngle) {
                    const maxH = Math.max(Math.max(hL, hR), Math.max(hD, hU));
                    const excess = height - maxH;
                    if (excess > this.talusAngle * 0.5) {
                        const transfer = excess * this.thermalRate * deltaTime;
                        height -= transfer * 0.25;

                        if (hL < height) this.swapWater[clampXZ(j - 1, i)] += transfer * 0.0625;
                        if (hR < height) this.swapWater[clampXZ(j + 1, i)] += transfer * 0.0625;
                        if (hD < height) this.swapWater[clampXZ(j, i - 1)] += transfer * 0.0625;
                        if (hU < height) this.swapWater[clampXZ(j, i + 1)] += transfer * 0.0625;
                    }
                }

                const transportX = velX * water * deltaTime * 5;
                const transportZ = velZ * water * deltaTime * 5;

                const cellSize = this.size / this.resolution;
                const tx = j + Math.round(transportX / cellSize);
                const tz = i + Math.round(transportZ / cellSize);

                if (tx >= 0 && tx < res && tz >= 0 && tz < res) {
                    const tidx = tz * res + tx;
                    const transfer = water * 0.1;
                    water -= transfer;
                    this.swapWater[tidx] += transfer;

                    const sedTransfer = sediment * 0.1;
                    sediment -= sedTransfer;
                    this.swapSediment[tidx] += sedTransfer;
                }

                water *= (1 - this.evaporationRate * deltaTime);

                const infiltration = water * this.infiltrationRate * deltaTime;
                water -= infiltration;
                humidity = Math.min(1, humidity + infiltration * 0.5);
                humidity *= (1 - 0.001 * deltaTime);

                height = Math.max(-10, Math.min(20, height));
                water = Math.max(0, water);
                sediment = Math.max(0, sediment);
                humidity = Math.max(0, Math.min(1, humidity));

                heightData[idx] = height;
                this.waterMap[idx] = water;
                this.sedimentMap[idx] = sediment;
                this.humidityMap[idx] = humidity;
                this.velocityMapX[idx] = velX;
                this.velocityMapZ[idx] = velZ;
            }
        }

        const total = res * res;
        for (let i = 0; i < total; i++) {
            const waterDelta = this.swapWater[i] - this.waterMap[i];
            if (waterDelta > 0) this.waterMap[i] += waterDelta;
            const sedDelta = this.swapSediment[i] - this.sedimentMap[i];
            if (sedDelta > 0) this.sedimentMap[i] += sedDelta;
        }

        if (this._frameCounter % 2 === 0) {
            this.terrainSystem.updateHeightDataFromErosion(heightData);
        }

        if (this.waterBuffer) {
            this.waterBuffer.update(this.waterMap);
            this.sedimentBuffer.update(this.sedimentMap);
            this.humidityBuffer.update(this.humidityMap);
            this.velXBuffer.update(this.velocityMapX);
            this.velZBuffer.update(this.velocityMapZ);
        }
    }

    updateVisualization() {
        if (!this.visTexture || !this.visMaterial) return;

        const packedData = new Float32Array(this.resolution * this.resolution * 4);
        for (let i = 0; i < this.resolution * this.resolution; i++) {
            packedData[i * 4] = this.humidityMap[i];
            packedData[i * 4 + 1] = this.waterMap[i];
            packedData[i * 4 + 2] = this.sedimentMap[i];
            const velMag = Math.sqrt(this.velocityMapX[i] * this.velocityMapX[i] + this.velocityMapZ[i] * this.velocityMapZ[i]);
            packedData[i * 4 + 3] = Math.min(1.0, velMag);
        }

        this.visTexture.update(packedData);
    }

    applyVisualization() {
        if (this.terrainSystem.ground && this.visMaterial) {
            this.terrainSystem.ground.material = this.visMaterial;
        }
    }

    removeVisualization() {
        if (this.terrainSystem.ground && this.terrainSystem.terrainShaderMaterial) {
            this.terrainSystem.ground.material = this.terrainSystem.terrainShaderMaterial;
        }
    }

    setVisualizationMode(mode) {
        if (!this.visMaterial) return;

        switch (mode) {
            case 'normal':
                this.removeVisualization();
                break;
            case 'humidity':
                this.visMaterial.setFloat('showWater', 0);
                this.visMaterial.setFloat('showSediment', 0);
                this.visMaterial.setFloat('showHumidity', 1);
                this.applyVisualization();
                break;
            case 'water':
                this.visMaterial.setFloat('showWater', 1);
                this.visMaterial.setFloat('showSediment', 0);
                this.visMaterial.setFloat('showHumidity', 0);
                this.applyVisualization();
                break;
            case 'sediment':
                this.visMaterial.setFloat('showWater', 0);
                this.visMaterial.setFloat('showSediment', 1);
                this.visMaterial.setFloat('showHumidity', 0);
                this.applyVisualization();
                break;
        }
    }

    addRain(intensity = 1) {
        this.rainRate = 0.05 * intensity;
    }

    stopRain() {
        this.rainRate = 0.01;
    }

    addSediment(x, z, amount = 10) {
        const j = Math.floor((x / this.size + 0.5) * this.resolution);
        const i = Math.floor((z / this.size + 0.5) * this.resolution);

        for (let di = -5; di <= 5; di++) {
            for (let dj = -5; dj <= 5; dj++) {
                const ni = i + di;
                const nj = j + dj;
                if (ni >= 0 && ni < this.resolution && nj >= 0 && nj < this.resolution) {
                    const dist = Math.sqrt(di * di + dj * dj);
                    if (dist < 5) {
                        const idx = ni * this.resolution + nj;
                        const factor = 1 - dist / 5;
                        this.sedimentMap[idx] += amount * factor;
                    }
                }
            }
        }
    }

    resetErosion() {
        this.initializeDataLayers();

        if (this.waterBuffer) {
            this.waterBuffer.update(this.waterMap);
            this.sedimentBuffer.update(this.sedimentMap);
            this.humidityBuffer.update(this.humidityMap);
            this.velXBuffer.update(this.velocityMapX);
            this.velZBuffer.update(this.velocityMapZ);
        }
    }

    getErosionData() {
        return {
            waterMap: this.waterMap,
            sedimentMap: this.sedimentMap,
            humidityMap: this.humidityMap,
            velocityMapX: this.velocityMapX,
            velocityMapZ: this.velocityMapZ,
            cachedStats: this.cachedStats
        };
    }

    computeStats() {
        if (!this._statsDirty) return this.cachedStats;

        let totalWater = 0;
        let totalSediment = 0;
        let totalErosionEnergy = 0;
        let maxVelocity = 0;

        const len = this.waterMap.length;
        const step = Math.max(1, Math.floor(len / 2048));

        for (let i = 0; i < len; i += step) {
            totalWater += this.waterMap[i];
            totalSediment += this.sedimentMap[i];

            if (this.waterMap[i] > 0.01) {
                const velX = this.velocityMapX[i];
                const velZ = this.velocityMapZ[i];
                const velMag2 = velX * velX + velZ * velZ;
                totalErosionEnergy += velMag2;
                if (velMag2 > maxVelocity * maxVelocity) {
                    maxVelocity = Math.sqrt(velMag2);
                }
            }
        }

        const scaleFactor = len / Math.floor(len / step);

        this.cachedStats = {
            totalWater: totalWater * scaleFactor,
            totalSediment: totalSediment * scaleFactor,
            erosionEnergy: Math.sqrt(totalErosionEnergy) * Math.sqrt(scaleFactor),
            maxVelocity: maxVelocity
        };
        this._statsDirty = false;

        return this.cachedStats;
    }

    exportErosionCSV(filename = 'erosion_data') {
        let csv = 'x,z,height,water,sediment,humidity,vel_x,vel_z\n';

        for (let i = 0; i < this.resolution; i++) {
            for (let j = 0; j < this.resolution; j++) {
                const idx = i * this.resolution + j;
                const worldX = (j / this.resolution - 0.5) * this.size;
                const worldZ = (i / this.resolution - 0.5) * this.size;

                csv += `${worldX.toFixed(4)},${worldZ.toFixed(4)},` +
                    `${this.terrainSystem.heightData[idx].toFixed(4)},` +
                    `${this.waterMap[idx].toFixed(6)},` +
                    `${this.sedimentMap[idx].toFixed(6)},` +
                    `${this.humidityMap[idx].toFixed(6)},` +
                    `${this.velocityMapX[idx].toFixed(6)},` +
                    `${this.velocityMapZ[idx].toFixed(6)}\n`;
            }
        }

        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);

        const link = document.createElement('a');
        link.href = url;
        link.download = `${filename}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    }
}
