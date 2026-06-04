import type { PaperModel } from '@/types';

export class PaperTexture {
  private width: number;
  private height: number;
  private size: number;

  public heightMap: Float32Array;
  public roughnessMap: Float32Array;
  public absorptionMap: Float32Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.size = width * height;

    this.heightMap = new Float32Array(this.size);
    this.roughnessMap = new Float32Array(this.size);
    this.absorptionMap = new Float32Array(this.size);

    this.generate();
  }

  private generate(): void {
    const w = this.width;
    const h = this.height;

    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const idx = j * w + i;

        const n1 = Math.sin(i * 0.3) * Math.cos(j * 0.3) * 0.5;
        const n2 = Math.sin(i * 0.7 + 1.3) * Math.cos(j * 0.5 + 0.7) * 0.3;
        const n3 = Math.sin(i * 1.3 + 2.1) * Math.cos(j * 1.1 + 1.3) * 0.2;
        const n4 = Math.sin(i * 2.7 + 0.3) * Math.cos(j * 3.1 + 2.7) * 0.1;

        this.heightMap[idx] = 0.5 + (n1 + n2 + n3 + n4) * 0.5;

        const r1 = Math.sin(i * 0.5 + 3.7) * Math.cos(j * 0.8 + 1.1) * 0.4;
        const r2 = Math.sin(i * 1.2 + 0.3) * Math.cos(j * 0.6 + 2.9) * 0.3;
        this.roughnessMap[idx] = 0.5 + (r1 + r2) * 0.5;

        const a1 = Math.sin(i * 0.4 + 1.7) * Math.cos(j * 0.6 + 3.1) * 0.4;
        const a2 = Math.sin(i * 0.9 + 2.3) * Math.cos(j * 1.3 + 0.7) * 0.3;
        this.absorptionMap[idx] = 0.5 + (a1 + a2) * 0.5;
      }
    }
  }

  public applyModel(paper: PaperModel): void {
    const texScale = paper.texture * 0.5;
    const absScale = paper.absorption;
    const roughScale = paper.roughness;

    for (let idx = 0; idx < this.size; idx++) {
      this.heightMap[idx] = 0.5 + (this.heightMap[idx] - 0.5) * texScale;
      this.absorptionMap[idx] = 0.5 + (this.absorptionMap[idx] - 0.5) * absScale;
      this.roughnessMap[idx] = 0.5 + (this.roughnessMap[idx] - 0.5) * roughScale;
    }
  }

  public getHeightAt(idx: number): number {
    return idx >= 0 && idx < this.size ? this.heightMap[idx] : 0.5;
  }

  public getAbsorptionAt(idx: number): number {
    return idx >= 0 && idx < this.size ? this.absorptionMap[idx] : 0.5;
  }

  public getRoughnessAt(idx: number): number {
    return idx >= 0 && idx < this.size ? this.roughnessMap[idx] : 0.5;
  }
}
