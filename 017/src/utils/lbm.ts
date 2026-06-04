import type { RGB, FluidParams, PaintMode, PigmentProps } from '@/types';
import { PaperTexture } from './paper';
import { mixPaint } from './pigment';

const D2Q9_WEIGHTS = [4/9, 1/9, 1/9, 1/9, 1/9, 1/36, 1/36, 1/36, 1/36];
const D2Q9_VELOCITIES = [
  [0, 0],
  [1, 0], [0, 1], [-1, 0], [0, -1],
  [1, 1], [-1, 1], [-1, -1], [1, -1]
];

export class LatticeBoltzmann {
  private width: number;
  private height: number;
  private size: number;
  
  private f0: Float32Array;
  private f1: Float32Array;
  private f2: Float32Array;
  private f3: Float32Array;
  private f4: Float32Array;
  private f5: Float32Array;
  private f6: Float32Array;
  private f7: Float32Array;
  private f8: Float32Array;
  
  private tmp0: Float32Array;
  private tmp1: Float32Array;
  private tmp2: Float32Array;
  private tmp3: Float32Array;
  private tmp4: Float32Array;
  private tmp5: Float32Array;
  private tmp6: Float32Array;
  private tmp7: Float32Array;
  private tmp8: Float32Array;
  
  private ux: Float32Array;
  private uy: Float32Array;
  private rho: Float32Array;
  
  public density: Float32Array;
  public colorR: Float32Array;
  public colorG: Float32Array;
  public colorB: Float32Array;
  
  public wetness: Float32Array;
  public thickness: Float32Array;
  
  private tmpDensity: Float32Array;
  private tmpColorR: Float32Array;
  private tmpColorG: Float32Array;
  private tmpColorB: Float32Array;
  private tmpWetness: Float32Array;
  private tmpThickness: Float32Array;
  
  public paper: PaperTexture;
  
  private currentMode: PaintMode = 'watercolor';

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.size = width * height;
    
    this.f0 = new Float32Array(this.size);
    this.f1 = new Float32Array(this.size);
    this.f2 = new Float32Array(this.size);
    this.f3 = new Float32Array(this.size);
    this.f4 = new Float32Array(this.size);
    this.f5 = new Float32Array(this.size);
    this.f6 = new Float32Array(this.size);
    this.f7 = new Float32Array(this.size);
    this.f8 = new Float32Array(this.size);
    
    this.tmp0 = new Float32Array(this.size);
    this.tmp1 = new Float32Array(this.size);
    this.tmp2 = new Float32Array(this.size);
    this.tmp3 = new Float32Array(this.size);
    this.tmp4 = new Float32Array(this.size);
    this.tmp5 = new Float32Array(this.size);
    this.tmp6 = new Float32Array(this.size);
    this.tmp7 = new Float32Array(this.size);
    this.tmp8 = new Float32Array(this.size);
    
    this.ux = new Float32Array(this.size);
    this.uy = new Float32Array(this.size);
    this.rho = new Float32Array(this.size);
    
    this.density = new Float32Array(this.size);
    this.colorR = new Float32Array(this.size);
    this.colorG = new Float32Array(this.size);
    this.colorB = new Float32Array(this.size);
    
    this.wetness = new Float32Array(this.size);
    this.thickness = new Float32Array(this.size);
    
    this.tmpDensity = new Float32Array(this.size);
    this.tmpColorR = new Float32Array(this.size);
    this.tmpColorG = new Float32Array(this.size);
    this.tmpColorB = new Float32Array(this.size);
    this.tmpWetness = new Float32Array(this.size);
    this.tmpThickness = new Float32Array(this.size);
    
    this.paper = new PaperTexture(width, height);
    
    this.initialize();
  }

  private initialize(): void {
    for (let i = 0; i < this.size; i++) {
      this.rho[i] = 1.0;
      this.ux[i] = 0;
      this.uy[i] = 0;
      
      this.setEquilibrium(i);
      
      this.density[i] = 0;
      this.colorR[i] = 0;
      this.colorG[i] = 0;
      this.colorB[i] = 0;
      this.wetness[i] = 0;
      this.thickness[i] = 0;
    }
  }

  public setPaintMode(mode: PaintMode): void {
    this.currentMode = mode;
  }

  private setEquilibrium(idx: number): void {
    const rho = this.rho[idx];
    const ux = this.ux[idx];
    const uy = this.uy[idx];
    
    const uSqr = ux * ux + uy * uy;
    
    for (let k = 0; k < 9; k++) {
      const [cx, cy] = D2Q9_VELOCITIES[k];
      const w = D2Q9_WEIGHTS[k];
      
      const cu = cx * ux + cy * uy;
      const feq = rho * w * (1 + 3 * cu + 4.5 * cu * cu - 1.5 * uSqr);
      
      switch (k) {
        case 0: this.f0[idx] = feq; break;
        case 1: this.f1[idx] = feq; break;
        case 2: this.f2[idx] = feq; break;
        case 3: this.f3[idx] = feq; break;
        case 4: this.f4[idx] = feq; break;
        case 5: this.f5[idx] = feq; break;
        case 6: this.f6[idx] = feq; break;
        case 7: this.f7[idx] = feq; break;
        case 8: this.f8[idx] = feq; break;
      }
    }
  }

  public injectPaint(x: number, y: number, color: RGB, size: number, flow: number, dx: number, dy: number, mode: PaintMode, pigment: PigmentProps): void {
    const fx = x * this.width;
    const fy = y * this.height;
    const radius = size * Math.min(this.width, this.height) * 0.05;
    const radiusSq = radius * radius;
    
    const minX = Math.max(0, Math.floor(fx - radius));
    const maxX = Math.min(this.width - 1, Math.ceil(fx + radius));
    const minY = Math.max(0, Math.floor(fy - radius));
    const maxY = Math.min(this.height - 1, Math.ceil(fy + radius));
    
    const flowAmount = flow * 0.1;
    const velScale = flow * 2;
    
    for (let j = minY; j <= maxY; j++) {
      for (let i = minX; i <= maxX; i++) {
        const dx2 = i - fx;
        const dy2 = j - fy;
        const distSq = dx2 * dx2 + dy2 * dy2;
        
        if (distSq < radiusSq) {
          const falloff = 1 - distSq / radiusSq;
          const gaussian = falloff * falloff;
          const idx = j * this.width + i;
          
          const amount = flowAmount * gaussian;
          
          const paperAbs = this.paper.getAbsorptionAt(idx);
          const paperRough = this.paper.getRoughnessAt(idx);
          
          const mixed = mixPaint(
            this.colorR[idx], this.colorG[idx], this.colorB[idx], this.density[idx],
            color, amount,
            mode, pigment,
            paperAbs, paperRough
          );
          
          this.density[idx] = mixed.d;
          this.colorR[idx] = mixed.r;
          this.colorG[idx] = mixed.g;
          this.colorB[idx] = mixed.b;
          
          if (mode === 'watercolor') {
            this.wetness[idx] = Math.min(1, this.wetness[idx] + amount * 0.8);
            this.thickness[idx] = Math.min(1, this.thickness[idx] + amount * 0.1);
          } else {
            this.wetness[idx] = Math.min(1, this.wetness[idx] + amount * 0.3);
            this.thickness[idx] = Math.min(1, this.thickness[idx] + amount * pigment.stackingWeight);
          }
          
          this.ux[idx] += dx * velScale * gaussian;
          this.uy[idx] += dy * velScale * gaussian;
          
          this.rho[idx] = Math.min(2, this.rho[idx] + amount * 0.1);
        }
      }
    }
  }

  public step(params: FluidParams, mode: PaintMode, paperModel: import('@/types').PaperModel): void {
    const { viscosity, diffusion, advection, damping } = params;
    
    this.currentMode = mode;
    
    const tau = viscosity * 3 + 0.5;
    const omega = 1 / tau;
    
    this.collide(omega);
    this.stream();
    this.applyBounceBack();
    this.computeMacroscopic();
    this.advectDye(advection, diffusion, mode);
    this.simulateWetness(mode);
    this.simulatePaperInteraction(paperModel);
    this.dampVelocity(damping);
  }

  private collide(omega: number): void {
    const omegaMinus = 1 - omega;
    
    for (let idx = 0; idx < this.size; idx++) {
      const rho = this.rho[idx];
      const ux = this.ux[idx];
      const uy = this.uy[idx];
      const uSqr = ux * ux + uy * uy;
      
      const feq0 = rho * D2Q9_WEIGHTS[0] * (1 - 1.5 * uSqr);
      this.f0[idx] = this.f0[idx] * omegaMinus + feq0 * omega;
      
      const c1u = ux;
      const feq1 = rho * D2Q9_WEIGHTS[1] * (1 + 3 * c1u + 4.5 * c1u * c1u - 1.5 * uSqr);
      this.f1[idx] = this.f1[idx] * omegaMinus + feq1 * omega;
      
      const c2u = uy;
      const feq2 = rho * D2Q9_WEIGHTS[2] * (1 + 3 * c2u + 4.5 * c2u * c2u - 1.5 * uSqr);
      this.f2[idx] = this.f2[idx] * omegaMinus + feq2 * omega;
      
      const c3u = -ux;
      const feq3 = rho * D2Q9_WEIGHTS[3] * (1 + 3 * c3u + 4.5 * c3u * c3u - 1.5 * uSqr);
      this.f3[idx] = this.f3[idx] * omegaMinus + feq3 * omega;
      
      const c4u = -uy;
      const feq4 = rho * D2Q9_WEIGHTS[4] * (1 + 3 * c4u + 4.5 * c4u * c4u - 1.5 * uSqr);
      this.f4[idx] = this.f4[idx] * omegaMinus + feq4 * omega;
      
      const c5u = ux + uy;
      const feq5 = rho * D2Q9_WEIGHTS[5] * (1 + 3 * c5u + 4.5 * c5u * c5u - 1.5 * uSqr);
      this.f5[idx] = this.f5[idx] * omegaMinus + feq5 * omega;
      
      const c6u = -ux + uy;
      const feq6 = rho * D2Q9_WEIGHTS[6] * (1 + 3 * c6u + 4.5 * c6u * c6u - 1.5 * uSqr);
      this.f6[idx] = this.f6[idx] * omegaMinus + feq6 * omega;
      
      const c7u = -ux - uy;
      const feq7 = rho * D2Q9_WEIGHTS[7] * (1 + 3 * c7u + 4.5 * c7u * c7u - 1.5 * uSqr);
      this.f7[idx] = this.f7[idx] * omegaMinus + feq7 * omega;
      
      const c8u = ux - uy;
      const feq8 = rho * D2Q9_WEIGHTS[8] * (1 + 3 * c8u + 4.5 * c8u * c8u - 1.5 * uSqr);
      this.f8[idx] = this.f8[idx] * omegaMinus + feq8 * omega;
    }
  }

  private stream(): void {
    const w = this.width;
    const h = this.height;
    
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const idx = j * w + i;
        
        this.tmp0[idx] = this.f0[idx];
        
        const im1 = i > 0 ? idx - 1 : idx;
        const ip1 = i < w - 1 ? idx + 1 : idx;
        const jm1 = j > 0 ? idx - w : idx;
        const jp1 = j < h - 1 ? idx + w : idx;
        
        const im1jp1 = (i > 0 && j < h - 1) ? idx - 1 + w : idx;
        const ip1jp1 = (i < w - 1 && j < h - 1) ? idx + 1 + w : idx;
        const im1jm1 = (i > 0 && j > 0) ? idx - 1 - w : idx;
        const ip1jm1 = (i < w - 1 && j > 0) ? idx + 1 - w : idx;
        
        this.tmp1[idx] = this.f1[im1];
        this.tmp2[idx] = this.f2[jm1];
        this.tmp3[idx] = this.f3[ip1];
        this.tmp4[idx] = this.f4[jp1];
        this.tmp5[idx] = this.f5[im1jm1];
        this.tmp6[idx] = this.f6[ip1jm1];
        this.tmp7[idx] = this.f7[ip1jp1];
        this.tmp8[idx] = this.f8[im1jp1];
      }
    }
    
    [this.f0, this.tmp0] = [this.tmp0, this.f0];
    [this.f1, this.tmp1] = [this.tmp1, this.f1];
    [this.f2, this.tmp2] = [this.tmp2, this.f2];
    [this.f3, this.tmp3] = [this.tmp3, this.f3];
    [this.f4, this.tmp4] = [this.tmp4, this.f4];
    [this.f5, this.tmp5] = [this.tmp5, this.f5];
    [this.f6, this.tmp6] = [this.tmp6, this.f6];
    [this.f7, this.tmp7] = [this.tmp7, this.f7];
    [this.f8, this.tmp8] = [this.tmp8, this.f8];
  }

  private applyBounceBack(): void {
    const w = this.width;
    const h = this.height;
    
    for (let i = 0; i < w; i++) {
      const idxTop = i;
      const idxBot = (h - 1) * w + i;
      
      [this.f2[idxTop], this.f4[idxTop]] = [this.f4[idxTop], this.f2[idxTop]];
      [this.f5[idxTop], this.f7[idxTop]] = [this.f7[idxTop], this.f5[idxTop]];
      [this.f6[idxTop], this.f8[idxTop]] = [this.f8[idxTop], this.f6[idxTop]];
      
      [this.f2[idxBot], this.f4[idxBot]] = [this.f4[idxBot], this.f2[idxBot]];
      [this.f5[idxBot], this.f7[idxBot]] = [this.f7[idxBot], this.f5[idxBot]];
      [this.f6[idxBot], this.f8[idxBot]] = [this.f8[idxBot], this.f6[idxBot]];
    }
    
    for (let j = 0; j < h; j++) {
      const idxLeft = j * w;
      const idxRight = j * w + (w - 1);
      
      [this.f1[idxLeft], this.f3[idxLeft]] = [this.f3[idxLeft], this.f1[idxLeft]];
      [this.f5[idxLeft], this.f7[idxLeft]] = [this.f7[idxLeft], this.f5[idxLeft]];
      [this.f8[idxLeft], this.f6[idxLeft]] = [this.f6[idxLeft], this.f8[idxLeft]];
      
      [this.f1[idxRight], this.f3[idxRight]] = [this.f3[idxRight], this.f1[idxRight]];
      [this.f5[idxRight], this.f7[idxRight]] = [this.f7[idxRight], this.f5[idxRight]];
      [this.f8[idxRight], this.f6[idxRight]] = [this.f6[idxRight], this.f8[idxRight]];
    }
  }

  private computeMacroscopic(): void {
    for (let idx = 0; idx < this.size; idx++) {
      const f0 = this.f0[idx];
      const f1 = this.f1[idx];
      const f2 = this.f2[idx];
      const f3 = this.f3[idx];
      const f4 = this.f4[idx];
      const f5 = this.f5[idx];
      const f6 = this.f6[idx];
      const f7 = this.f7[idx];
      const f8 = this.f8[idx];
      
      const rho = f0 + f1 + f2 + f3 + f4 + f5 + f6 + f7 + f8;
      this.rho[idx] = rho;
      
      const ux = (f1 + f5 + f8 - f3 - f6 - f7) / rho;
      const uy = (f2 + f5 + f6 - f4 - f7 - f8) / rho;
      
      this.ux[idx] = ux;
      this.uy[idx] = uy;
    }
  }

  private advectDye(advection: number, diffusion: number, mode: PaintMode): void {
    const w = this.width;
    const h = this.height;
    
    this.tmpDensity.set(this.density);
    this.tmpColorR.set(this.colorR);
    this.tmpColorG.set(this.colorG);
    this.tmpColorB.set(this.colorB);
    this.tmpWetness.set(this.wetness);
    this.tmpThickness.set(this.thickness);
    
    const isWatercolor = mode === 'watercolor';
    const diffRate = isWatercolor ? diffusion * 0.08 : diffusion * 0.03;
    const wetSpread = isWatercolor ? 0.15 : 0.02;
    
    for (let j = 1; j < h - 1; j++) {
      let idx = j * w + 1;
      for (let i = 1; i < w - 1; i++, idx++) {
        const ux = this.ux[idx] * advection;
        const uy = this.uy[idx] * advection;
        
        let x = i - ux;
        let y = j - uy;
        
        x = Math.max(0.5, Math.min(w - 1.5, x));
        y = Math.max(0.5, Math.min(h - 1.5, y));
        
        const i0 = x | 0;
        const j0 = y | 0;
        const i1 = i0 + 1;
        const j1 = j0 + 1;
        
        const s1 = x - i0;
        const s0 = 1 - s1;
        const t1 = y - j0;
        const t0 = 1 - t1;
        
        const idx00 = j0 * w + i0;
        const idx10 = idx00 + 1;
        const idx01 = idx00 + w;
        const idx11 = idx01 + 1;
        
        const d = s0 * (t0 * this.tmpDensity[idx00] + t1 * this.tmpDensity[idx01]) + s1 * (t0 * this.tmpDensity[idx10] + t1 * this.tmpDensity[idx11]);
        const r = s0 * (t0 * this.tmpColorR[idx00] + t1 * this.tmpColorR[idx01]) + s1 * (t0 * this.tmpColorR[idx10] + t1 * this.tmpColorR[idx11]);
        const g = s0 * (t0 * this.tmpColorG[idx00] + t1 * this.tmpColorG[idx01]) + s1 * (t0 * this.tmpColorG[idx10] + t1 * this.tmpColorG[idx11]);
        const b = s0 * (t0 * this.tmpColorB[idx00] + t1 * this.tmpColorB[idx01]) + s1 * (t0 * this.tmpColorB[idx10] + t1 * this.tmpColorB[idx11]);
        const wt = s0 * (t0 * this.tmpWetness[idx00] + t1 * this.tmpWetness[idx01]) + s1 * (t0 * this.tmpWetness[idx10] + t1 * this.tmpWetness[idx11]);
        const th = s0 * (t0 * this.tmpThickness[idx00] + t1 * this.tmpThickness[idx01]) + s1 * (t0 * this.tmpThickness[idx10] + t1 * this.tmpThickness[idx11]);
        
        const lapL = idx - 1;
        const lapR = idx + 1;
        const lapU = idx - w;
        const lapDn = idx + w;
        
        const lapD = this.tmpDensity[lapL] + this.tmpDensity[lapR] + this.tmpDensity[lapU] + this.tmpDensity[lapDn] - 4 * this.tmpDensity[idx];
        
        const localWet = this.tmpWetness[idx];
        const effectiveDiff = diffRate * (1 + localWet * wetSpread);
        
        let newD = d + lapD * effectiveDiff;
        newD = newD > 1 ? 1 : newD < 0 ? 0 : newD;
        
        this.density[idx] = newD;
        this.colorR[idx] = r < 0 ? 0 : r > 255 ? 255 : r;
        this.colorG[idx] = g < 0 ? 0 : g > 255 ? 255 : g;
        this.colorB[idx] = b < 0 ? 0 : b > 255 ? 255 : b;
        this.wetness[idx] = wt < 0 ? 0 : wt > 1 ? 1 : wt;
        this.thickness[idx] = th < 0 ? 0 : th > 1 ? 1 : th;
      }
    }
  }

  private simulateWetness(mode: PaintMode): void {
    const evapRate = mode === 'watercolor' ? 0.008 : 0.003;
    const w = this.width;
    const h = this.height;
    
    for (let j = 1; j < h - 1; j++) {
      let idx = j * w + 1;
      for (let i = 1; i < w - 1; i++, idx++) {
        this.wetness[idx] = Math.max(0, this.wetness[idx] - evapRate);
        
        if (this.wetness[idx] > 0.01) {
          const capWet = this.wetness[idx] * 0.05;
          const neighborWet = (
            this.wetness[idx - 1] + this.wetness[idx + 1] +
            this.wetness[idx - w] + this.wetness[idx + w]
          ) * 0.25;
          
          if (neighborWet < this.wetness[idx]) {
            const spread = capWet * this.wetness[idx];
            const perNeighbor = spread * 0.25;
            this.wetness[idx - 1] = Math.min(1, this.wetness[idx - 1] + perNeighbor);
            this.wetness[idx + 1] = Math.min(1, this.wetness[idx + 1] + perNeighbor);
            this.wetness[idx - w] = Math.min(1, this.wetness[idx - w] + perNeighbor);
            this.wetness[idx + w] = Math.min(1, this.wetness[idx + w] + perNeighbor);
            this.wetness[idx] = Math.max(0, this.wetness[idx] - spread);
          }
        }
      }
    }
  }

  private simulatePaperInteraction(paperModel: import('@/types').PaperModel): void {
    if (this.currentMode !== 'watercolor') return;
    
    const grainRate = paperModel.grainScale * 0.02;
    const w = this.width;
    
    for (let idx = 0; idx < this.size; idx++) {
      if (this.wetness[idx] < 0.01 || this.density[idx] < 0.01) continue;
      
      const paperH = this.paper.getHeightAt(idx);
      const roughness = this.paper.getRoughnessAt(idx);
      
      const granDeposit = grainRate * roughness * this.wetness[idx] * (1 - paperH);
      this.density[idx] = Math.min(1, this.density[idx] + granDeposit);
      
      const seepAmount = paperModel.absorption * 0.005 * this.wetness[idx] * paperH;
      this.wetness[idx] = Math.max(0, this.wetness[idx] - seepAmount);
      
      if (roughness > 0.6 && this.wetness[idx] > 0.05) {
        const capFlow = 0.01 * roughness * this.wetness[idx];
        const i = idx % w;
        if (i > 0 && i < w - 1) {
          const flowDir = this.paper.getHeightAt(idx - 1) > this.paper.getHeightAt(idx + 1) ? 1 : -1;
          this.wetness[idx + flowDir] = Math.min(1, this.wetness[idx + flowDir] + capFlow * 0.5);
          this.wetness[idx] = Math.max(0, this.wetness[idx] - capFlow * 0.5);
        }
      }
    }
  }

  private dampVelocity(damping: number): void {
    const damp = 1 - damping * 0.01;
    for (let idx = 0; idx < this.size; idx++) {
      this.ux[idx] *= damp;
      this.uy[idx] *= damp;
      this.rho[idx] = 0.995 * this.rho[idx] + 0.005;
    }
  }

  public getColorArray(): Uint8ClampedArray {
    const result = new Uint8ClampedArray(this.size * 4);
    for (let idx = 0; idx < this.size; idx++) {
      const i = idx * 4;
      const d = this.density[idx];
      const w = this.wetness[idx];
      const t = this.thickness[idx];
      
      let r = this.colorR[idx];
      let g = this.colorG[idx];
      let b = this.colorB[idx];
      
      if (this.currentMode === 'watercolor' && w > 0.01) {
        const wetLighten = w * 0.15;
        r = Math.min(255, r + (255 - r) * wetLighten);
        g = Math.min(255, g + (255 - g) * wetLighten);
        b = Math.min(255, b + (255 - b) * wetLighten);
      }
      
      if (this.currentMode === 'oil' && t > 0.01) {
        const shade = 1 - t * 0.2;
        r = r * shade;
        g = g * shade;
        b = b * shade;
      }
      
      result[i] = r;
      result[i + 1] = g;
      result[i + 2] = b;
      result[i + 3] = Math.round(d * 255);
    }
    return result;
  }

  public getDensityArray(): Float32Array {
    return new Float32Array(this.density);
  }

  public setState(density: Float32Array, color: Uint8ClampedArray): void {
    this.density.set(density);
    for (let idx = 0; idx < this.size; idx++) {
      const i = idx * 4;
      this.colorR[idx] = color[i];
      this.colorG[idx] = color[i + 1];
      this.colorB[idx] = color[i + 2];
    }
  }

  public reset(): void {
    this.density.fill(0);
    this.colorR.fill(0);
    this.colorG.fill(0);
    this.colorB.fill(0);
    this.wetness.fill(0);
    this.thickness.fill(0);
    this.ux.fill(0);
    this.uy.fill(0);
    this.rho.fill(1);
    this.initialize();
  }

  public getWidth(): number { return this.width; }
  public getHeight(): number { return this.height; }
}
