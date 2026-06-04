import { create } from 'zustand';
import type { CanvasState, BrushState, FluidParams, HistoryState, RGB, PaintMode, PaperModel, PigmentProps } from '@/types';
import { PRESET_COLORS } from '@/types';

interface CanvasStore {
  canvas: CanvasState;
  brush: BrushState;
  fluid: FluidParams;
  history: HistoryState[];
  historyIndex: number;
  maxHistory: number;
  isPainting: boolean;
  lastMousePos: { x: number; y: number } | null;
  houdiniSupported: boolean;
  paperModel: PaperModel;
  pigmentProps: PigmentProps;

  setCanvasSize: (width: number, height: number) => void;
  setCurrentLayer: (layer: 'paint' | 'sketch') => void;
  toggleLayerVisibility: (layer: 'paint' | 'sketch') => void;
  
  setBrushColor: (color: RGB) => void;
  setBrushSize: (size: number) => void;
  setFlowRate: (rate: number) => void;
  setTool: (tool: 'brush' | 'eraser') => void;
  
  setFluidParams: (params: Partial<FluidParams>) => void;
  
  pushHistory: (state: HistoryState) => void;
  undo: () => HistoryState | null;
  redo: () => HistoryState | null;
  canUndo: () => boolean;
  canRedo: () => boolean;
  clearHistory: () => void;
  
  setIsPainting: (painting: boolean) => void;
  setLastMousePos: (pos: { x: number; y: number } | null) => void;
  
  setPaintMode: (mode: PaintMode) => void;
  setPaperModel: (params: Partial<PaperModel>) => void;
  setPigmentProps: (params: Partial<PigmentProps>) => void;

  setHoudiniSupported: (supported: boolean) => void;
  resetAll: () => void;
}

export const useCanvasStore = create<CanvasStore>((set, get) => ({
  canvas: {
    width: 800,
    height: 600,
    scale: 1,
    currentLayer: 'paint',
    paintLayerVisible: true,
    sketchLayerVisible: true,
    paintMode: 'watercolor' as PaintMode,
  },
  
  brush: {
    color: PRESET_COLORS[0].color,
    size: 1.0,
    flowRate: 0.8,
    pressure: 1.0,
    tool: 'brush',
  },
  
  fluid: {
    viscosity: 0.1,
    diffusion: 0.5,
    advection: 1.0,
    damping: 0.5,
  },
  
  history: [],
  historyIndex: -1,
  maxHistory: 50,
  isPainting: false,
  lastMousePos: null,
  houdiniSupported: false,
  paperModel: {
    texture: 0.5,
    absorption: 0.5,
    roughness: 0.5,
    grainScale: 0.5,
  },
  pigmentProps: {
    opacity: 0.8,
    granulation: 0.3,
    stackingWeight: 0.5,
  },
  
  setCanvasSize: (width, height) =>
    set((state) => ({
      canvas: { ...state.canvas, width, height },
    })),
  
  setCurrentLayer: (layer) =>
    set((state) => ({
      canvas: { ...state.canvas, currentLayer: layer },
    })),
  
  toggleLayerVisibility: (layer) =>
    set((state) => ({
      canvas: {
        ...state.canvas,
        [layer === 'paint' ? 'paintLayerVisible' : 'sketchLayerVisible']:
          !state.canvas[layer === 'paint' ? 'paintLayerVisible' : 'sketchLayerVisible'],
      },
    })),
  
  setBrushColor: (color) =>
    set((state) => ({
      brush: { ...state.brush, color },
    })),
  
  setBrushSize: (size) =>
    set((state) => ({
      brush: { ...state.brush, size: Math.max(0.1, Math.min(3, size)) },
    })),
  
  setFlowRate: (flowRate) =>
    set((state) => ({
      brush: { ...state.brush, flowRate: Math.max(0.1, Math.min(2, flowRate)) },
    })),
  
  setTool: (tool) =>
    set((state) => ({
      brush: { ...state.brush, tool },
    })),
  
  setFluidParams: (params) =>
    set((state) => ({
      fluid: { ...state.fluid, ...params },
    })),
  
  pushHistory: (state) => {
    const { history, historyIndex, maxHistory } = get();
    const newHistory = history.slice(0, historyIndex + 1);
    newHistory.push(state);
    if (newHistory.length > maxHistory) {
      newHistory.shift();
    }
    set({
      history: newHistory,
      historyIndex: newHistory.length - 1,
    });
  },
  
  undo: () => {
    const { history, historyIndex } = get();
    if (historyIndex > 0) {
      const newIndex = historyIndex - 1;
      set({ historyIndex: newIndex });
      return history[newIndex];
    }
    return null;
  },
  
  redo: () => {
    const { history, historyIndex } = get();
    if (historyIndex < history.length - 1) {
      const newIndex = historyIndex + 1;
      set({ historyIndex: newIndex });
      return history[newIndex];
    }
    return null;
  },
  
  canUndo: () => get().historyIndex > 0,
  canRedo: () => get().historyIndex < get().history.length - 1,
  
  clearHistory: () =>
    set({
      history: [],
      historyIndex: -1,
    }),
  
  setIsPainting: (painting) => set({ isPainting: painting }),
  setLastMousePos: (pos) => set({ lastMousePos: pos }),
  
  setHoudiniSupported: (supported) => set({ houdiniSupported: supported }),
  
  setPaintMode: (mode) =>
    set((state) => ({
      canvas: { ...state.canvas, paintMode: mode },
    })),
  
  setPaperModel: (params) =>
    set((state) => ({
      paperModel: { ...state.paperModel, ...params },
    })),
  
  setPigmentProps: (params) =>
    set((state) => ({
      pigmentProps: { ...state.pigmentProps, ...params },
    })),
  
  resetAll: () =>
    set({
      canvas: {
        width: 800,
        height: 600,
        scale: 1,
        currentLayer: 'paint',
        paintLayerVisible: true,
        sketchLayerVisible: true,
        paintMode: 'watercolor',
      },
      brush: {
        color: PRESET_COLORS[0].color,
        size: 1.0,
        flowRate: 0.8,
        pressure: 1.0,
        tool: 'brush',
      },
      fluid: {
        viscosity: 0.1,
        diffusion: 0.5,
        advection: 1.0,
        damping: 0.5,
      },
      paperModel: {
        texture: 0.5,
        absorption: 0.5,
        roughness: 0.5,
        grainScale: 0.5,
      },
      pigmentProps: {
        opacity: 0.8,
        granulation: 0.3,
        stackingWeight: 0.5,
      },
      history: [],
      historyIndex: -1,
      isPainting: false,
      lastMousePos: null,
    }),
}));
