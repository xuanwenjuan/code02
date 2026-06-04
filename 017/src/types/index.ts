export type RGB = [number, number, number];

export type PaintMode = 'watercolor' | 'oil';

export interface PaperModel {
  texture: number;
  absorption: number;
  roughness: number;
  grainScale: number;
}

export interface PigmentProps {
  opacity: number;
  granulation: number;
  stackingWeight: number;
}

export interface CanvasState {
  width: number;
  height: number;
  scale: number;
  currentLayer: 'paint' | 'sketch';
  paintLayerVisible: boolean;
  sketchLayerVisible: boolean;
  paintMode: PaintMode;
}

export interface BrushState {
  color: RGB;
  size: number;
  flowRate: number;
  pressure: number;
  tool: 'brush' | 'eraser';
}

export interface FluidParams {
  viscosity: number;
  diffusion: number;
  advection: number;
  damping: number;
}

export interface HistoryState {
  paintDensity: Float32Array;
  paintColor: Uint8ClampedArray;
  sketchData: ImageData | null;
}

export type WorkerMessage =
  | { type: 'INIT'; width: number; height: number }
  | { type: 'INJECT'; x: number; y: number; color: RGB; size: number; flow: number; dx: number; dy: number; paintMode: PaintMode; pigment: PigmentProps }
  | { type: 'STEP'; params: FluidParams; paintMode: PaintMode; paper: PaperModel }
  | { type: 'GET_STATE' }
  | { type: 'SET_STATE'; density: Float32Array; color: Uint8ClampedArray }
  | { type: 'RESET' };

export type WorkerResponse =
  | { type: 'STATE'; density: Float32Array; color: Uint8ClampedArray }
  | { type: 'FRAME'; density: Float32Array; color: Uint8ClampedArray; gridW: number; gridH: number };

export interface Point {
  x: number;
  y: number;
}

export interface PresetColor {
  name: string;
  color: RGB;
}

export const PRESET_COLORS: PresetColor[] = [
  { name: '朱砂红', color: [227, 66, 52] },
  { name: '珊瑚橙', color: [255, 107, 53] },
  { name: '琥珀黄', color: [255, 193, 7] },
  { name: '翡翠绿', color: [46, 204, 113] },
  { name: '天青蓝', color: [0, 212, 255] },
  { name: '深海蓝', color: [41, 128, 185] },
  { name: '紫罗兰', color: [155, 89, 182] },
  { name: '玫瑰粉', color: [255, 150, 200] },
  { name: '象牙白', color: [245, 240, 230] },
  { name: '墨玉黑', color: [30, 30, 40] },
  { name: '青灰', color: [100, 115, 130] },
  { name: '赭石', color: [150, 90, 60] },
];
