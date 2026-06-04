class TerrainSystem {
    constructor(scene, engine) {
        this.scene = scene;
        this.engine = engine;
        this.size = 256;
        this.resolution = 128;
        this.heightData = null;
        this.originalHeightData = null;
        this.ground = null;
        this.computeShader = null;
        this.heightBuffer = null;
        this.brushBuffer = null;
        this.paramsBuffer = null;
        this.brushPosition = { x: 0, z: 0 };
        this.brushActive = false;
        this.brushMode = 'raise';
        this.brushRadius = 5;
        this.brushStrength = 0.5;
        this.brushFalloff = 0.5;
        this.useComputeShader = false;
        this.terrainShaderMaterial = null;
        this._frameCounter = 0;
        this.init();
    }

    async init() {
        this.generateHeightData();
        this.originalHeightData = new Float32Array(this.heightData);
        this.createTerrainMesh();
        await this.initComputeShader();
    }

    generateHeightData() {
        const size = this.resolution * this.resolution;
        this.heightData = new Float32Array(size);

        for (let i = 0; i < this.resolution; i++) {
            for (let j = 0; j < this.resolution; j++) {
                const idx = i * this.resolution + j;
                const x = (j / this.resolution - 0.5) * this.size;
                const z = (i / this.resolution - 0.5) * this.size;

                let height = 0;
                height += this.noise(x * 0.02, z * 0.02) * 8;
                height += this.noise(x * 0.05, z * 0.05) * 4;
                height += this.noise(x * 0.1, z * 0.1) * 2;
                height += this.noise(x * 0.2, z * 0.2) * 1;

                const distFromCenter = Math.sqrt(x * x + z * z) / (this.size * 0.5);
                height *= Math.max(0, 1 - distFromCenter * 0.5);

                this.heightData[idx] = height;
            }
        }
    }

    noise(x, y) {
        const X = Math.floor(x) & 255;
        const Y = Math.floor(y) & 255;
        const xf = x - Math.floor(x);
        const yf = y - Math.floor(y);

        const u = this.fade(xf);
        const v = this.fade(yf);

        const aa = this.hash(X + this.hash(Y));
        const ab = this.hash(X + this.hash(Y + 1));
        const ba = this.hash(X + 1 + this.hash(Y));
        const bb = this.hash(X + 1 + this.hash(Y + 1));

        const x1 = this.lerp(this.grad(aa, xf, yf), this.grad(ba, xf - 1, yf), u);
        const x2 = this.lerp(this.grad(ab, xf, yf - 1), this.grad(bb, xf - 1, yf - 1), u);

        return (this.lerp(x1, x2, v) + 1) * 0.5;
    }

    fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
    lerp(a, b, t) { return a + t * (b - a); }
    hash(n) { return ((n * 2654435761) % 4294967296) >>> 0; }
    grad(hash, x, y) {
        const h = hash & 3;
        const u = h < 2 ? x : y;
        const v = h < 2 ? y : x;
        return ((h & 1) ? -u : u) + ((h & 2) ? -v : v);
    }

    createTerrainMesh() {
        this.ground = new BABYLON.Mesh('terrain', this.scene);
        const vertexData = new BABYLON.VertexData();

        const vertexRes = this.resolution;
        const halfSize = this.size / 2;
        const vertexCount = vertexRes * vertexRes;
        const indexCount = (vertexRes - 1) * (vertexRes - 1) * 6;

        const positions = new Float32Array(vertexCount * 3);
        const normals = new Float32Array(vertexCount * 3);
        const uvs = new Float32Array(vertexCount * 2);
        const indices = new Uint32Array(indexCount);

        let posIdx = 0;
        let uvIdx = 0;
        for (let i = 0; i < vertexRes; i++) {
            for (let j = 0; j < vertexRes; j++) {
                const x = (j / (vertexRes - 1)) * this.size - halfSize;
                const z = (i / (vertexRes - 1)) * this.size - halfSize;
                const idx = i * vertexRes + j;
                const y = this.heightData[idx];

                positions[posIdx++] = x;
                positions[posIdx++] = y;
                positions[posIdx++] = z;

                uvs[uvIdx++] = j / (vertexRes - 1);
                uvs[uvIdx++] = i / (vertexRes - 1);
            }
        }

        let indIdx = 0;
        for (let i = 0; i < vertexRes - 1; i++) {
            for (let j = 0; j < vertexRes - 1; j++) {
                const idx = i * vertexRes + j;
                indices[indIdx++] = idx;
                indices[indIdx++] = idx + vertexRes;
                indices[indIdx++] = idx + 1;
                indices[indIdx++] = idx + 1;
                indices[indIdx++] = idx + vertexRes;
                indices[indIdx++] = idx + vertexRes + 1;
            }
        }

        BABYLON.VertexData.ComputeNormals(positions, indices, normals);

        vertexData.positions = positions;
        vertexData.normals = normals;
        vertexData.uvs = uvs;
        vertexData.indices = indices;

        vertexData.applyToMesh(this.ground);

        this.applyTerrainMaterial(this.ground);
        this.ground.position.y = 0;
        this.ground.receiveShadows = true;
        this.ground.checkCollisions = true;
    }

    applyTerrainMaterial(mesh) {
        const gradientData = new Uint8Array(256 * 4);

        for (let i = 0; i < 256; i++) {
            const t = i / 255;
            let r, g, b;
            if (t < 0.3) {
                const tt = t / 0.3;
                r = 0.2 + tt * 0.2;
                g = 0.5 + tt * 0.1;
                b = 0.2 + tt * 0.1;
            } else if (t < 0.5) {
                const tt = (t - 0.3) / 0.2;
                r = 0.4 + tt * 0.2;
                g = 0.6 - tt * 0.05;
                b = 0.3 + tt * 0.1;
            } else if (t < 0.7) {
                const tt = (t - 0.5) / 0.2;
                r = 0.6 - tt * 0.1;
                g = 0.55 - tt * 0.1;
                b = 0.4;
            } else {
                const tt = (t - 0.7) / 0.3;
                r = 0.5 + tt * 0.45;
                g = 0.45 + tt * 0.5;
                b = 0.4 + tt * 0.55;
            }
            gradientData[i * 4] = Math.floor(r * 255);
            gradientData[i * 4 + 1] = Math.floor(g * 255);
            gradientData[i * 4 + 2] = Math.floor(b * 255);
            gradientData[i * 4 + 3] = 255;
        }

        const gradientTexture = new BABYLON.RawTexture(
            gradientData, 256, 1,
            BABYLON.Engine.TEXTUREFORMAT_RGBA,
            this.scene, false, false,
            BABYLON.Texture.TRILINEAR_SAMPLINGMODE,
            BABYLON.Engine.TEXTURETYPE_UNSIGNED_INT
        );

        const shaderMaterial = new BABYLON.ShaderMaterial(
            'terrainShader',
            this.scene,
            {
                vertex: 'terrain',
                fragment: 'terrain'
            },
            {
                attributes: ['position', 'normal', 'uv'],
                uniforms: ['world', 'worldView', 'worldViewProjection', 'view', 'projection', 'time'],
                samplers: ['gradientSampler']
            }
        );

        BABYLON.Effect.ShadersStore['terrainVertexShader'] = `
            attribute vec3 position;
            attribute vec3 normal;
            attribute vec2 uv;

            uniform mat4 world;
            uniform mat4 worldView;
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

        BABYLON.Effect.ShadersStore['terrainFragmentShader'] = `
            precision highp float;

            varying vec3 vPosition;
            varying vec3 vNormal;
            varying vec2 vUV;
            varying float vHeight;

            uniform sampler2D gradientSampler;

            void main() {
                float normalizedHeight = clamp((vHeight + 5.0) / 25.0, 0.0, 1.0);

                float slope = 1.0 - abs(dot(vNormal, vec3(0.0, 1.0, 0.0)));

                vec3 grassColor = vec3(0.2, 0.55, 0.2);
                vec3 dirtColor = vec3(0.55, 0.45, 0.35);
                vec3 rockColor = vec3(0.5, 0.5, 0.5);
                vec3 snowColor = vec3(0.95, 0.95, 0.95);
                vec3 sandColor = vec3(0.85, 0.75, 0.55);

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

                if (slope > 0.5 && vHeight > 2.0) {
                    float rockMix = smoothstep(0.5, 0.8, slope);
                    baseColor = mix(baseColor, rockColor, rockMix * 0.7);
                }

                vec3 lightDir = normalize(vec3(0.5, 1.0, 0.3));
                float diffuse = max(dot(vNormal, lightDir), 0.0);
                float ambient = 0.3;

                vec3 finalColor = baseColor * (ambient + diffuse * 0.7);

                gl_FragColor = vec4(finalColor, 1.0);
            }
        `;

        shaderMaterial.setTexture('gradientSampler', gradientTexture);
        mesh.material = shaderMaterial;
        shaderMaterial.backFaceCulling = false;
        this.terrainShaderMaterial = shaderMaterial;
    }

    async initComputeShader() {
        if (!this.engine.isWebGPU) {
            console.log('WebGPU not available, falling back to CPU computation');
            this.useComputeShader = false;
            return;
        }

        try {
            const computeCode = `
                struct BrushParams {
                    positionX: f32,
                    positionZ: f32,
                    radius: f32,
                    strength: f32,
                    falloff: f32,
                    mode: f32,
                    terrainSize: f32,
                    resolution: f32,
                }

                @group(0) @binding(0) var<storage, read_write> heightBuffer: array<f32>;
                @group(0) @binding(1) var<uniform> params: BrushParams;

                @compute @workgroup_size(16, 16)
                fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
                    let x = global_id.x;
                    let z = global_id.y;
                    let resolution = u32(params.resolution);

                    if (x >= resolution || z >= resolution) {
                        return;
                    }

                    let idx = z * resolution + x;

                    let worldX = (f32(x) / params.resolution - 0.5) * params.terrainSize;
                    let worldZ = (f32(z) / params.resolution - 0.5) * params.terrainSize;

                    let dx = worldX - params.positionX;
                    let dz = worldZ - params.positionZ;
                    let dist = sqrt(dx * dx + dz * dz);

                    if (dist < params.radius) {
                        let normalizedDist = dist / params.radius;
                        let falloffFactor = pow(1.0 - normalizedDist, mix(1.0, 3.0, params.falloff));
                        let delta = params.strength * falloffFactor * 0.1;

                        if (params.mode == 0.0) {
                            heightBuffer[idx] += delta;
                        } else if (params.mode == 1.0) {
                            heightBuffer[idx] -= delta;
                        } else if (params.mode == 2.0) {
                            let avgHeight = 0.0;
                            let count = 0.0;
                            for (var ox = -2; ox <= 2; ox++) {
                                for (var oz = -2; oz <= 2; oz++) {
                                    let nx = i32(x) + ox;
                                    let nz = i32(z) + oz;
                                    if (nx >= 0 && nx < i32(resolution) && nz >= 0 && nz < i32(resolution)) {
                                        let nidx = u32(nz) * resolution + u32(nx);
                                        avgHeight += heightBuffer[nidx];
                                        count += 1.0;
                                    }
                                }
                            }
                            avgHeight /= count;
                            heightBuffer[idx] = mix(heightBuffer[idx], avgHeight, delta * 0.5);
                        }

                        heightBuffer[idx] = clamp(heightBuffer[idx], -10.0, 20.0);
                    }
                }
            `;

            this.computeShader = new BABYLON.ComputeShader(
                'terrainCompute',
                this.engine,
                { computeSource: computeCode },
                { bindingsMapping: {
                    'heightBuffer': { group: 0, binding: 0 },
                    'params': { group: 0, binding: 1 }
                }}
            );
        } catch (e) {
            console.warn('Failed to initialize Compute Shader:', e);
            this.useComputeShader = false;
            return;
        }

        try {
            this.heightBuffer = new BABYLON.StorageBuffer(
                this.engine,
                this.heightData.byteLength,
                BABYLON.Constants.BUFFER_CREATIONFLAG_STORAGE | BABYLON.Constants.BUFFER_CREATIONFLAG_READWRITE
            );
            this.heightBuffer.update(this.heightData);
        } catch (e) {
            console.warn('Failed to create StorageBuffer:', e);
            this.useComputeShader = false;
            return;
        }

        try {
            this.paramsBuffer = new BABYLON.UniformBuffer(this.engine);
            this.paramsBuffer.addUniform('positionX', 1);
            this.paramsBuffer.addUniform('positionZ', 1);
            this.paramsBuffer.addUniform('radius', 1);
            this.paramsBuffer.addUniform('strength', 1);
            this.paramsBuffer.addUniform('falloff', 1);
            this.paramsBuffer.addUniform('mode', 1);
            this.paramsBuffer.addUniform('terrainSize', 1);
            this.paramsBuffer.addUniform('resolution', 1);
            this.paramsBuffer.create();
        } catch (e) {
            console.warn('Failed to create UniformBuffer:', e);
            this.useComputeShader = false;
            return;
        }

        try {
            this.computeShader.setStorageBuffer('heightBuffer', this.heightBuffer);
            this.computeShader.setUniformBuffer('params', this.paramsBuffer);

            this.useComputeShader = true;
            console.log('WebGPU Compute Shader initialized successfully');
        } catch (e) {
            console.warn('Failed to bind Compute Shader buffers:', e);
            this.useComputeShader = false;
        }
    }

    applyBrush(worldX, worldZ) {
        if (!this.ground) return;

        this.brushPosition = { x: worldX, z: worldZ };

        if (this.useComputeShader && this.computeShader) {
            this.applyBrushGPU(worldX, worldZ);
        } else {
            this.applyBrushCPU(worldX, worldZ);
        }

        this.updateTerrainMesh();
    }

    applyBrushGPU(worldX, worldZ) {
        const modeValue = this.brushMode === 'raise' ? 0 : this.brushMode === 'lower' ? 1 : 2;

        this.paramsBuffer.updateFloat('positionX', worldX);
        this.paramsBuffer.updateFloat('positionZ', worldZ);
        this.paramsBuffer.updateFloat('radius', this.brushRadius);
        this.paramsBuffer.updateFloat('strength', this.brushStrength);
        this.paramsBuffer.updateFloat('falloff', this.brushFalloff);
        this.paramsBuffer.updateFloat('mode', modeValue);
        this.paramsBuffer.updateFloat('terrainSize', this.size);
        this.paramsBuffer.updateFloat('resolution', this.resolution);
        this.paramsBuffer.update();

        this.computeShader.setStorageBuffer('heightBuffer', this.heightBuffer);
        this.computeShader.setUniformBuffer('params', this.paramsBuffer);

        this.computeShader.dispatch(Math.ceil(this.resolution / 16), Math.ceil(this.resolution / 16), 1);

        this.heightBuffer.read().then((data) => {
            this.heightData = new Float32Array(data);
        });
    }

    applyBrushCPU(worldX, worldZ) {
        const mode = this.brushMode;
        const radius = this.brushRadius;
        const strength = this.brushStrength;
        const falloff = this.brushFalloff;

        for (let i = 0; i < this.resolution; i++) {
            for (let j = 0; j < this.resolution; j++) {
                const idx = i * this.resolution + j;
                const x = (j / this.resolution - 0.5) * this.size;
                const z = (i / this.resolution - 0.5) * this.size;

                const dx = x - worldX;
                const dz = z - worldZ;
                const dist = Math.sqrt(dx * dx + dz * dz);

                if (dist < radius) {
                    const normalizedDist = dist / radius;
                    const falloffFactor = Math.pow(1 - normalizedDist, 1 + falloff * 2);
                    const delta = strength * falloffFactor * 0.1;

                    if (mode === 'raise') {
                        this.heightData[idx] += delta;
                    } else if (mode === 'lower') {
                        this.heightData[idx] -= delta;
                    } else if (mode === 'smooth') {
                        let avgHeight = 0;
                        let count = 0;
                        for (let ox = -2; ox <= 2; ox++) {
                            for (let oz = -2; oz <= 2; oz++) {
                                const nx = j + ox;
                                const nz = i + oz;
                                if (nx >= 0 && nx < this.resolution && nz >= 0 && nz < this.resolution) {
                                    const nidx = nz * this.resolution + nx;
                                    avgHeight += this.heightData[nidx];
                                    count++;
                                }
                            }
                        }
                        avgHeight /= count;
                        this.heightData[idx] = this.heightData[idx] * (1 - delta * 0.5) + avgHeight * delta * 0.5;
                    }

                    this.heightData[idx] = Math.max(-10, Math.min(20, this.heightData[idx]));
                }
            }
        }

        if (this.heightBuffer && this.useComputeShader) {
            this.heightBuffer.update(this.heightData);
        }
    }

    updateTerrainMesh() {
        if (!this.ground) return;

        const positions = this.ground.getVerticesData(BABYLON.VertexBuffer.PositionKind);
        if (!positions) return;

        const vertexRes = this.resolution;

        for (let i = 0; i < vertexRes; i++) {
            for (let j = 0; j < vertexRes; j++) {
                const idx = i * vertexRes + j;
                const heightIdx = i * this.resolution + j;
                positions[idx * 3 + 1] = this.heightData[heightIdx];
            }
        }

        this.ground.updateVerticesData(BABYLON.VertexBuffer.PositionKind, positions);
        this.ground.refreshBoundingInfo();
        this.ground.computeWorldMatrix(true);

        this._frameCounter++;
        if (this._frameCounter % 3 === 0) {
            const normals = [];
            BABYLON.VertexData.ComputeNormals(positions, this.ground.getIndices(), normals);
            this.ground.updateVerticesData(BABYLON.VertexBuffer.NormalKind, normals);
        }
    }

    updateHeightDataFromErosion(newHeightData) {
        if (!this.ground) return;

        const positions = this.ground.getVerticesData(BABYLON.VertexBuffer.PositionKind);
        if (!positions) return;

        const vertexRes = this.resolution;
        let changed = false;

        for (let i = 0; i < vertexRes; i++) {
            for (let j = 0; j < vertexRes; j++) {
                const idx = i * vertexRes + j;
                const oldVal = this.heightData[idx];
                const newVal = newHeightData[idx];
                if (oldVal !== newVal) {
                    this.heightData[idx] = newVal;
                    positions[idx * 3 + 1] = newVal;
                    changed = true;
                }
            }
        }

        if (changed) {
            this.ground.updateVerticesData(BABYLON.VertexBuffer.PositionKind, positions);
            this.ground.refreshBoundingInfo();
            this.ground.computeWorldMatrix(true);

            this._frameCounter++;
            if (this._frameCounter % 3 === 0) {
                const normals = [];
                BABYLON.VertexData.ComputeNormals(positions, this.ground.getIndices(), normals);
                this.ground.updateVerticesData(BABYLON.VertexBuffer.NormalKind, normals);
            }
        }
    }

    getHeightAt(worldX, worldZ) {
        const j = Math.floor((worldX / this.size + 0.5) * this.resolution);
        const i = Math.floor((worldZ / this.size + 0.5) * this.resolution);

        if (i < 0 || i >= this.resolution || j < 0 || j >= this.resolution) {
            return 0;
        }

        const fx = (worldX / this.size + 0.5) * this.resolution - j;
        const fz = (worldZ / this.size + 0.5) * this.resolution - i;

        const h00 = this.heightData[i * this.resolution + j];
        const h10 = j + 1 < this.resolution ? this.heightData[i * this.resolution + j + 1] : h00;
        const h01 = i + 1 < this.resolution ? this.heightData[(i + 1) * this.resolution + j] : h00;
        const h11 = j + 1 < this.resolution && i + 1 < this.resolution ? this.heightData[(i + 1) * this.resolution + j + 1] : h00;

        const h0 = h00 * (1 - fx) + h10 * fx;
        const h1 = h01 * (1 - fx) + h11 * fx;

        return h0 * (1 - fz) + h1 * fz;
    }

    getNormalAt(worldX, worldZ) {
        const epsilon = 0.1;
        const hL = this.getHeightAt(worldX - epsilon, worldZ);
        const hR = this.getHeightAt(worldX + epsilon, worldZ);
        const hD = this.getHeightAt(worldX, worldZ - epsilon);
        const hU = this.getHeightAt(worldX, worldZ + epsilon);

        const dx = (hR - hL) / (2 * epsilon);
        const dz = (hU - hD) / (2 * epsilon);

        const normal = new BABYLON.Vector3(-dx, 1, -dz);
        normal.normalize();
        return normal;
    }

    getSlopeDirection(worldX, worldZ) {
        const normal = this.getNormalAt(worldX, worldZ);
        const direction = new BABYLON.Vector3(normal.x, 0, normal.z);
        if (direction.length() < 0.001) {
            return BABYLON.Vector3.Zero();
        }
        direction.normalize();
        return direction;
    }

    resetTerrain() {
        this.heightData = new Float32Array(this.originalHeightData);
        if (this.heightBuffer && this.useComputeShader) {
            this.heightBuffer.update(this.heightData);
        }
        this.updateTerrainMesh();
    }

    getHeightArray() {
        return new Float32Array(this.heightData);
    }

    getVertexCount() {
        return this.resolution * this.resolution;
    }
}
