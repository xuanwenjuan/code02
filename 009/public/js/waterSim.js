class WaterSimulation {
    constructor(scene, engine, terrainSystem) {
        this.scene = scene;
        this.engine = engine;
        this.terrainSystem = terrainSystem;
        this.particleCount = 5000;
        this.maxParticles = 20000;
        this.particles = [];
        this.trails = [];
        this.maxTrailLength = 20;
        this.trailInterval = 10;
        this.trailParticleIndices = [];
        this.trailLinePoints = [];
        this.enabled = true;
        this.speed = 1.0;
        this.slopeInfluence = 0.8;
        this.evaporation = 0.01;
        this.gravity = 9.8;
        this.viscosity = 0.1;
        this.particleSystem = null;
        this.trailLines = null;
        this.trailMesh = null;
        this.useGPUCompute = false;
        this.particleBuffer = null;
        this.computeShader = null;
        this._trailUpdateCounter = 0;
        this.init();
    }

    async init() {
        this.createParticles();
        this.createParticleSystem();
        this.createTrailSystem();
        await this.initGPUCompute();
    }

    createParticles() {
        this.particles = [];
        this.trails = [];

        const size = this.terrainSystem.size;

        for (let i = 0; i < this.particleCount; i++) {
            const x = (Math.random() - 0.5) * size * 0.8;
            const z = (Math.random() - 0.5) * size * 0.8;
            const y = this.terrainSystem.getHeightAt(x, z) + 0.5 + Math.random() * 2;

            this.particles.push({
                position: new BABYLON.Vector3(x, y, z),
                velocity: new BABYLON.Vector3(
                    (Math.random() - 0.5) * 0.1,
                    0,
                    (Math.random() - 0.5) * 0.1
                ),
                life: 1.0,
                age: Math.random() * 100,
                active: true,
                trail: []
            });

            this.trails.push([]);
        }

        this.trailParticleIndices = [];
        for (let i = 0; i < this.particleCount; i += this.trailInterval) {
            this.trailParticleIndices.push(i);
        }
    }

    createParticleSystem() {
        this.particleSystem = {};

        this.particleSystem.mesh = new BABYLON.Mesh('waterParticles', this.scene);
        this.particleSystem.mesh.isPickable = false;
        const vertexData = new BABYLON.VertexData();

        const positions = new Float32Array(this.particleCount * 3);
        const colors = new Float32Array(this.particleCount * 4);
        const indices = [];

        for (let i = 0; i < this.particleCount; i++) {
            const particle = this.particles[i];
            positions[i * 3] = particle.position.x;
            positions[i * 3 + 1] = particle.position.y;
            positions[i * 3 + 2] = particle.position.z;

            colors[i * 4] = 0.3;
            colors[i * 4 + 1] = 0.6;
            colors[i * 4 + 2] = 1.0;
            colors[i * 4 + 3] = 0.8;

            indices.push(i);
        }

        vertexData.positions = positions;
        vertexData.colors = colors;
        vertexData.indices = indices;

        vertexData.applyToMesh(this.particleSystem.mesh);

        const particleMaterial = new BABYLON.StandardMaterial('waterParticleMat', this.scene);
        particleMaterial.emissiveColor = new BABYLON.Color3(0.3, 0.6, 1.0);
        particleMaterial.disableLighting = true;
        particleMaterial.pointsCloud = true;
        particleMaterial.pointSize = 2;

        this.particleSystem.mesh.material = particleMaterial;
        this.particleSystem.mesh.freezeWorldMatrix();

        this.particleSystem.positions = positions;
        this.particleSystem.colors = colors;

        this.particleSystem.updateMesh = () => {
            this.particleSystem.mesh.updateVerticesData(BABYLON.VertexBuffer.PositionKind, this.particleSystem.positions);
            this.particleSystem.mesh.updateVerticesData(BABYLON.VertexBuffer.ColorKind, this.particleSystem.colors);
        };
    }

    createTrailSystem() {
        this.trailLinePoints = [];
        const initialLines = [];

        for (let t = 0; t < this.trailParticleIndices.length; t++) {
            const i = this.trailParticleIndices[t];
            const particle = this.particles[i];
            const line = [];
            for (let j = 0; j < this.maxTrailLength; j++) {
                line.push(new BABYLON.Vector3(
                    particle.position.x,
                    particle.position.y,
                    particle.position.z
                ));
            }
            initialLines.push(line);
            this.trailLinePoints.push(line);
        }

        this.trailMesh = BABYLON.MeshBuilder.CreateLineSystem(
            'waterTrails',
            {
                lines: initialLines,
                updatable: true
            },
            this.scene
        );

        const trailMaterial = new BABYLON.StandardMaterial('trailMat', this.scene);
        trailMaterial.emissiveColor = new BABYLON.Color3(0.2, 0.5, 0.9);
        trailMaterial.disableLighting = true;
        trailMaterial.alpha = 0.4;
        this.trailMesh.material = trailMaterial;
    }

    async initGPUCompute() {
        if (!this.engine.isWebGPU) {
            this.useGPUCompute = false;
            return;
        }

        try {
            const computeCode = `
                struct Particle {
                    posX: f32,
                    posY: f32,
                    posZ: f32,
                    velX: f32,
                    velY: f32,
                    velZ: f32,
                    life: f32,
                    age: f32,
                    active: f32,
                }

                struct Params {
                    particleCount: f32,
                    deltaTime: f32,
                    speed: f32,
                    slopeInfluence: f32,
                    evaporation: f32,
                    gravity: f32,
                    viscosity: f32,
                    terrainSize: f32,
                    resolution: f32,
                }

                @group(0) @binding(0) var<storage, read_write> particles: array<Particle>;
                @group(0) @binding(1) var<storage, read> heightMap: array<f32>;
                @group(0) @binding(2) var<uniform> params: Params;

                fn getHeight(worldX: f32, worldZ: f32) -> f32 {
                    let j = f32(u32((worldX / params.terrainSize + 0.5) * params.resolution));
                    let i = f32(u32((worldZ / params.terrainSize + 0.5) * params.resolution));

                    let clampedJ = clamp(j, 0.0, params.resolution - 1.0);
                    let clampedI = clamp(i, 0.0, params.resolution - 1.0);

                    let fj = fract(j);
                    let fi = fract(i);

                    let res = u32(params.resolution);
                    let x0 = u32(clampedJ);
                    let z0 = u32(clampedI);
                    let x1 = min(x0 + 1u, res - 1u);
                    let z1 = min(z0 + 1u, res - 1u);

                    let h00 = heightMap[z0 * res + x0];
                    let h10 = heightMap[z0 * res + x1];
                    let h01 = heightMap[z1 * res + x0];
                    let h11 = heightMap[z1 * res + x1];

                    let h0 = h00 * (1.0 - fj) + h10 * fj;
                    let h1 = h01 * (1.0 - fj) + h11 * fj;

                    return h0 * (1.0 - fi) + h1 * fi;
                }

                fn getSlopeDirection(worldX: f32, worldZ: f32) -> vec2<f32> {
                    let eps = 0.1;
                    let hL = getHeight(worldX - eps, worldZ);
                    let hR = getHeight(worldX + eps, worldZ);
                    let hD = getHeight(worldX, worldZ - eps);
                    let hU = getHeight(worldX, worldZ + eps);

                    let dx = (hR - hL) / (2.0 * eps);
                    let dz = (hU - hD) / (2.0 * eps);

                    let dir = vec2<f32>(dx, dz);
                    let len = length(dir);

                    if (len < 0.001) {
                        return vec2<f32>(0.0, 0.0);
                    }

                    return normalize(dir);
                }

                fn respawn(idx: u32, p: ptr<function, Particle>) {
                    let gridDim = u32(ceil(sqrt(params.particleCount)));
                    let gx = f32(idx % gridDim) / f32(gridDim) - 0.5;
                    let gz = f32((idx / gridDim) % gridDim) / f32(gridDim) - 0.5;
                    (*p).posX = gx * params.terrainSize * 0.8;
                    (*p).posZ = gz * params.terrainSize * 0.8;
                    (*p).posY = getHeight((*p).posX, (*p).posZ) + 1.0 + f32(idx % 10u) * 0.3;
                    (*p).velX = 0.0;
                    (*p).velY = 0.0;
                    (*p).velZ = 0.0;
                    (*p).life = 1.0;
                }

                @compute @workgroup_size(64)
                fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
                    let idx = global_id.x;
                    let count = u32(params.particleCount);

                    if (idx >= count) {
                        return;
                    }

                    var p = particles[idx];

                    if (p.active < 0.5) {
                        return;
                    }

                    let terrainHeight = getHeight(p.posX, p.posZ);
                    let slopeDir = getSlopeDirection(p.posX, p.posZ);

                    let heightAboveGround = p.posY - terrainHeight;

                    var gravityForce = vec3<f32>(0.0, -params.gravity, 0.0);

                    var slopeForce = vec3<f32>(
                        slopeDir.x * params.gravity * params.slopeInfluence,
                        0.0,
                        slopeDir.y * params.gravity * params.slopeInfluence
                    );

                    var viscousForce = vec3<f32>(
                        -p.velX * params.viscosity,
                        -p.velY * params.viscosity,
                        -p.velZ * params.viscosity
                    );

                    if (heightAboveGround < 0.3) {
                        let bounce = 1.0 - heightAboveGround / 0.3;
                        gravityForce.y += bounce * params.gravity * 2.0;
                        slopeForce *= 1.0 + bounce * 2.0;

                        let downwardVel = max(0.0, -p.velY);
                        p.velY = max(p.velY, 0.0) + downwardVel * 0.3;
                    }

                    let totalForce = gravityForce + slopeForce + viscousForce;

                    p.velX += totalForce.x * params.deltaTime;
                    p.velY += totalForce.y * params.deltaTime;
                    p.velZ += totalForce.z * params.deltaTime;

                    let maxVel = 10.0 * params.speed;
                    let velLen = sqrt(p.velX * p.velX + p.velY * p.velY + p.velZ * p.velZ);
                    if (velLen > maxVel) {
                        p.velX = p.velX / velLen * maxVel;
                        p.velY = p.velY / velLen * maxVel;
                        p.velZ = p.velZ / velLen * maxVel;
                    }

                    p.posX += p.velX * params.deltaTime * params.speed;
                    p.posY += p.velY * params.deltaTime * params.speed;
                    p.posZ += p.velZ * params.deltaTime * params.speed;

                    let halfSize = params.terrainSize * 0.4;
                    if (p.posX < -halfSize || p.posX > halfSize ||
                        p.posZ < -halfSize || p.posZ > halfSize) {
                        respawn(idx, &p);
                    }

                    let newHeight = getHeight(p.posX, p.posZ);
                    if (p.posY < newHeight) {
                        p.posY = newHeight + 0.01;
                        p.velY = max(p.velY * 0.3, 0.0);
                    }

                    p.life -= params.evaporation * params.deltaTime;
                    p.age += params.deltaTime;

                    if (p.life <= 0.0) {
                        respawn(idx, &p);
                    }

                    particles[idx] = p;
                }
            `;

            this.computeShader = new BABYLON.ComputeShader(
                'waterCompute',
                this.engine,
                { computeSource: computeCode },
                { bindingsMapping: {
                    'particles': { group: 0, binding: 0 },
                    'heightMap': { group: 0, binding: 1 },
                    'params': { group: 0, binding: 2 }
                }}
            );

            const particleStride = 9 * 4;
            this.particleBuffer = new BABYLON.StorageBuffer(
                this.engine,
                this.particleCount * particleStride,
                BABYLON.Constants.BUFFER_CREATIONFLAG_STORAGE | BABYLON.Constants.BUFFER_CREATIONFLAG_READWRITE
            );

            this.updateParticleBuffer();

            this.paramsBuffer = new BABYLON.UniformBuffer(this.engine);
            this.paramsBuffer.addUniform('particleCount', 1);
            this.paramsBuffer.addUniform('deltaTime', 1);
            this.paramsBuffer.addUniform('speed', 1);
            this.paramsBuffer.addUniform('slopeInfluence', 1);
            this.paramsBuffer.addUniform('evaporation', 1);
            this.paramsBuffer.addUniform('gravity', 1);
            this.paramsBuffer.addUniform('viscosity', 1);
            this.paramsBuffer.addUniform('terrainSize', 1);
            this.paramsBuffer.addUniform('resolution', 1);
            this.paramsBuffer.create();

            this.useGPUCompute = true;
        } catch (e) {
            this.useGPUCompute = false;
        }
    }

    updateParticleBuffer() {
        if (!this.particleBuffer) return;

        const data = new Float32Array(this.particleCount * 9);

        for (let i = 0; i < this.particleCount; i++) {
            const p = this.particles[i];
            data[i * 9] = p.position.x;
            data[i * 9 + 1] = p.position.y;
            data[i * 9 + 2] = p.position.z;
            data[i * 9 + 3] = p.velocity.x;
            data[i * 9 + 4] = p.velocity.y;
            data[i * 9 + 5] = p.velocity.z;
            data[i * 9 + 6] = p.life;
            data[i * 9 + 7] = p.age;
            data[i * 9 + 8] = p.active ? 1 : 0;
        }

        this.particleBuffer.update(data);
    }

    update(deltaTime) {
        if (!this.enabled) return;

        const clampedDelta = Math.min(deltaTime, 0.05);

        if (this.useGPUCompute && this.computeShader && this.terrainSystem.heightBuffer) {
            this.updateGPU(clampedDelta);
        } else {
            this.updateCPU(clampedDelta);
        }

        this.updateParticleSystem();

        this._trailUpdateCounter++;
        if (this._trailUpdateCounter % 3 === 0) {
            this.updateTrails();
        }
    }

    updateGPU(deltaTime) {
        this.paramsBuffer.updateFloat('particleCount', this.particleCount);
        this.paramsBuffer.updateFloat('deltaTime', deltaTime);
        this.paramsBuffer.updateFloat('speed', this.speed);
        this.paramsBuffer.updateFloat('slopeInfluence', this.slopeInfluence);
        this.paramsBuffer.updateFloat('evaporation', this.evaporation);
        this.paramsBuffer.updateFloat('gravity', this.gravity);
        this.paramsBuffer.updateFloat('viscosity', this.viscosity);
        this.paramsBuffer.updateFloat('terrainSize', this.terrainSystem.size);
        this.paramsBuffer.updateFloat('resolution', this.terrainSystem.resolution);
        this.paramsBuffer.update();

        this.computeShader.setStorageBuffer('particles', this.particleBuffer);
        this.computeShader.setStorageBuffer('heightMap', this.terrainSystem.heightBuffer);
        this.computeShader.setUniformBuffer('params', this.paramsBuffer);

        this.computeShader.dispatch(Math.ceil(this.particleCount / 64), 1, 1);

        this.particleBuffer.read().then((data) => {
            const floatData = new Float32Array(data);

            for (let i = 0; i < this.particleCount; i++) {
                const base = i * 9;
                this.particles[i].position.x = floatData[base];
                this.particles[i].position.y = floatData[base + 1];
                this.particles[i].position.z = floatData[base + 2];
                this.particles[i].velocity.x = floatData[base + 3];
                this.particles[i].velocity.y = floatData[base + 4];
                this.particles[i].velocity.z = floatData[base + 5];
                this.particles[i].life = floatData[base + 6];
                this.particles[i].age = floatData[base + 7];
                this.particles[i].active = floatData[base + 8] > 0.5;
            }
        });
    }

    updateCPU(deltaTime) {
        const size = this.terrainSystem.size;
        const halfSize = size * 0.4;
        const cameraPosition = this.scene.activeCamera ? this.scene.activeCamera.position : null;
        const cullDistance = size * 1.5;
        const minVelocity = 0.001;

        for (let i = 0; i < this.particleCount; i++) {
            const p = this.particles[i];
            if (!p.active) continue;

            if (cameraPosition) {
                const dx = p.position.x - cameraPosition.x;
                const dy = p.position.y - cameraPosition.y;
                const dz = p.position.z - cameraPosition.z;
                const distSq = dx * dx + dy * dy + dz * dz;
                if (distSq > cullDistance * cullDistance) continue;
            }

            if (p.velocity.lengthSquared() < minVelocity * minVelocity && p.age > 1.0) continue;

            const terrainHeight = this.terrainSystem.getHeightAt(p.position.x, p.position.z);
            const slopeDir = this.terrainSystem.getSlopeDirection(p.position.x, p.position.z);

            const heightAboveGround = p.position.y - terrainHeight;

            const gravityForce = new BABYLON.Vector3(0, -this.gravity, 0);

            const slopeForce = new BABYLON.Vector3(
                slopeDir.x * this.gravity * this.slopeInfluence,
                0,
                slopeDir.z * this.gravity * this.slopeInfluence
            );

            const viscousForce = p.velocity.clone().scale(-this.viscosity);

            if (heightAboveGround < 0.3) {
                const bounce = 1 - heightAboveGround / 0.3;
                gravityForce.y += bounce * this.gravity * 2;
                slopeForce.scaleInPlace(1 + bounce * 2);

                const downwardVel = Math.max(0, -p.velocity.y);
                p.velocity.y = Math.max(p.velocity.y, 0) + downwardVel * 0.3;
            }

            const totalForce = gravityForce.add(slopeForce).add(viscousForce);

            p.velocity.addInPlace(totalForce.scale(deltaTime));

            const maxVel = 10 * this.speed;
            if (p.velocity.length() > maxVel) {
                p.velocity.normalize().scaleInPlace(maxVel);
            }

            p.position.addInPlace(p.velocity.clone().scale(deltaTime * this.speed));

            if (p.position.x < -halfSize || p.position.x > halfSize ||
                p.position.z < -halfSize || p.position.z > halfSize) {
                this.resetParticle(i);
                continue;
            }

            const newHeight = this.terrainSystem.getHeightAt(p.position.x, p.position.z);
            if (p.position.y < newHeight) {
                p.position.y = newHeight + 0.01;
                p.velocity.y = Math.max(p.velocity.y * 0.3, 0);
            }

            p.life -= this.evaporation * deltaTime;
            p.age += deltaTime;

            if (p.life <= 0) {
                this.resetParticle(i);
            }

            if (i % this.trailInterval === 0) {
                this.updateTrail(i);
            }
        }
    }

    updateTrail(index) {
        const p = this.particles[index];
        const trail = this.trails[index];

        trail.push(p.position.clone());

        if (trail.length > this.maxTrailLength) {
            trail.shift();
        }
    }

    resetParticle(index) {
        const size = this.terrainSystem.size;
        const p = this.particles[index];

        p.position.x = (Math.random() - 0.5) * size * 0.8;
        p.position.z = (Math.random() - 0.5) * size * 0.8;
        p.position.y = this.terrainSystem.getHeightAt(p.position.x, p.position.z) + 1 + Math.random() * 3;

        p.velocity.set(0, 0, 0);
        p.life = 1;
        p.age = 0;
        p.active = true;

        this.trails[index] = [];
    }

    addWater(count = 500) {
        const size = this.terrainSystem.size;
        const centerX = (Math.random() - 0.5) * size * 0.3;
        const centerZ = (Math.random() - 0.5) * size * 0.3;

        for (let i = 0; i < Math.min(count, this.particleCount); i++) {
            const idx = Math.floor(Math.random() * this.particleCount);
            const p = this.particles[idx];

            const angle = Math.random() * Math.PI * 2;
            const radius = Math.random() * 5;

            p.position.x = centerX + Math.cos(angle) * radius;
            p.position.z = centerZ + Math.sin(angle) * radius;
            p.position.y = this.terrainSystem.getHeightAt(p.position.x, p.position.z) + 2 + Math.random() * 5;

            p.velocity.set(
                (Math.random() - 0.5) * 2,
                Math.random() * 3,
                (Math.random() - 0.5) * 2
            );

            p.life = 1;
            p.age = 0;
            p.active = true;

            this.trails[idx] = [];
        }

        if (this.useGPUCompute) {
            this.updateParticleBuffer();
        }
    }

    clearWater() {
        for (let i = 0; i < this.particleCount; i++) {
            this.particles[i].active = false;
            this.trails[i] = [];
        }

        if (this.useGPUCompute) {
            this.updateParticleBuffer();
        }
    }

    updateParticleSystem() {
        if (!this.particleSystem) return;

        const positions = this.particleSystem.positions;
        const colors = this.particleSystem.colors;

        for (let i = 0; i < this.particleCount; i++) {
            const p = this.particles[i];
            const base = i * 3;
            positions[base] = p.position.x;
            positions[base + 1] = p.position.y;
            positions[base + 2] = p.position.z;

            const colorBase = i * 4;
            const alpha = p.active ? p.life * 0.8 : 0;
            colors[colorBase] = 0.2 + p.velocity.length() * 0.05;
            colors[colorBase + 1] = 0.5 + p.velocity.length() * 0.03;
            colors[colorBase + 2] = 1.0;
            colors[colorBase + 3] = alpha;
        }

        this.particleSystem.updateMesh();
    }

    updateTrails() {
        if (!this.trailMesh) return;

        for (let t = 0; t < this.trailParticleIndices.length; t++) {
            const particleIdx = this.trailParticleIndices[t];
            const trail = this.trails[particleIdx];
            const line = this.trailLinePoints[t];

            if (trail.length < 2) {
                if (this.particles[particleIdx]) {
                    const pos = this.particles[particleIdx].position;
                    for (let j = 0; j < this.maxTrailLength; j++) {
                        line[j].copyFrom(pos);
                    }
                }
                continue;
            }

            const trailLen = trail.length;
            for (let j = 0; j < this.maxTrailLength; j += 3) {
                const srcIdx = Math.min(j, trailLen - 1);
                line[j].copyFrom(trail[srcIdx]);
            }
            for (let j = 1; j < this.maxTrailLength; j += 3) {
                const srcIdx = Math.min(j, trailLen - 1);
                line[j].copyFrom(trail[srcIdx]);
            }
        }

        BABYLON.MeshBuilder.CreateLineSystem(
            '',
            { lines: this.trailLinePoints, instance: this.trailMesh }
        );
    }

    setParticleCount(count) {
        this.particleCount = Math.min(count, this.maxParticles);
        this.createParticles();

        if (this.particleSystem) {
            this.particleSystem.mesh.dispose();
            this.particleSystem = null;
        }
        this.createParticleSystem();

        if (this.trailMesh) {
            this.trailMesh.dispose();
            this.trailMesh = null;
        }
        this.createTrailSystem();

        if (this.useGPUCompute) {
            this.particleBuffer.dispose();
            const particleStride = 9 * 4;
            this.particleBuffer = new BABYLON.StorageBuffer(
                this.engine,
                this.particleCount * particleStride,
                BABYLON.Constants.BUFFER_CREATIONFLAG_STORAGE | BABYLON.Constants.BUFFER_CREATIONFLAG_READWRITE
            );
            this.updateParticleBuffer();
        }
    }

    getTrailDataForCSV() {
        const records = [];
        const sampleInterval = Math.max(1, Math.floor(this.particleCount / 100));

        for (let i = 0; i < this.particleCount; i += sampleInterval) {
            const trail = this.trails[i];
            for (let j = 0; j < trail.length; j++) {
                const pos = trail[j];
                records.push({
                    particleId: i,
                    time: j * 0.016,
                    x: pos.x.toFixed(4),
                    y: pos.y.toFixed(4),
                    z: pos.z.toFixed(4)
                });
            }
        }

        return records;
    }

    getActiveParticleCount() {
        return this.particles.filter(p => p.active).length;
    }
}
