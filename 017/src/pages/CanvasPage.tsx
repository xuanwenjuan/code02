import { useEffect, useRef, useState, useCallback } from 'react';
import { FluidCanvas, type FluidCanvasRef } from '@/components/Canvas/FluidCanvas';
import { SketchCanvas } from '@/components/Canvas/SketchCanvas';
import { TopToolbar } from '@/components/Toolbar/TopToolbar';
import { ColorPicker } from '@/components/ControlPanel/ColorPicker';
import { BrushSettings } from '@/components/ControlPanel/BrushSettings';
import { FluidSettings } from '@/components/ControlPanel/FluidSettings';
import { PaintModeSettings } from '@/components/ControlPanel/PaintModeSettings';
import { LayerManager } from '@/components/LayerPanel/LayerManager';
import { useCanvasStore } from '@/store/useCanvasStore';
import type { HistoryState } from '@/types';

export const CanvasPage = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 800, height: 600 });
  const [gridSize, setGridSize] = useState({ w: 0, h: 0 });
  const currentDensityRef = useRef<Float32Array | null>(null);
  const currentColorRef = useRef<Uint8ClampedArray | null>(null);
  const fluidCanvasRef = useRef<FluidCanvasRef>(null);
  const { pushHistory, clearHistory, setCanvasSize: setStoreCanvasSize } = useCanvasStore();

  useEffect(() => {
    const updateSize = () => {
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        const width = Math.floor(rect.width);
        const height = Math.floor(rect.height);
        setCanvasSize({ width, height });
        setStoreCanvasSize(width, height);
      }
    };

    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, [setStoreCanvasSize]);

  const handleStateChange = useCallback((density: Float32Array, color: Uint8ClampedArray, gridW: number, gridH: number) => {
    currentDensityRef.current = density;
    currentColorRef.current = color;
    setGridSize({ w: gridW, h: gridH });
  }, []);

  const getCurrentState = useCallback(async (): Promise<HistoryState> => {
    const sketchCanvas = (window as any).__sketchCanvas;
    const sketchData = sketchCanvas ? sketchCanvas.getImageData() : null;
    
    return {
      paintDensity: currentDensityRef.current ? new Float32Array(currentDensityRef.current) : new Float32Array(),
      paintColor: currentColorRef.current ? new Uint8ClampedArray(currentColorRef.current) : new Uint8ClampedArray(),
      sketchData: sketchData ? new ImageData(
        new Uint8ClampedArray(sketchData.data),
        sketchData.width,
        sketchData.height
      ) : null
    };
  }, []);

  const handleHistorySave = useCallback(async () => {
    const state = await getCurrentState();
    pushHistory(state);
  }, [getCurrentState, pushHistory]);

  const handleRestoreState = useCallback((state: HistoryState) => {
    const sketchCanvas = (window as any).__sketchCanvas;
    
    if (fluidCanvasRef.current?.restoreState && state.paintDensity && state.paintColor) {
      fluidCanvasRef.current.restoreState(state);
    }
    
    if (sketchCanvas && sketchCanvas.restoreState) {
      sketchCanvas.restoreState(state);
    }
    
    currentDensityRef.current = state.paintDensity;
    currentColorRef.current = state.paintColor;
  }, []);

  const handleUndo = useCallback(() => {
    const { undo, history, historyIndex } = useCanvasStore.getState();
    if (historyIndex > 0) {
      const prevState = history[historyIndex - 1];
      useCanvasStore.setState({ historyIndex: historyIndex - 1 });
      handleRestoreState(prevState);
    }
  }, [handleRestoreState]);

  const handleRedo = useCallback(() => {
    const { redo, history, historyIndex } = useCanvasStore.getState();
    if (historyIndex < history.length - 1) {
      const nextState = history[historyIndex + 1];
      useCanvasStore.setState({ historyIndex: historyIndex + 1 });
      handleRestoreState(nextState);
    }
  }, [handleRestoreState]);

  const handleClear = useCallback(() => {
    const sketchCanvas = (window as any).__sketchCanvas;
    if (sketchCanvas && sketchCanvas.clear) {
      sketchCanvas.clear();
    }
    
    if (fluidCanvasRef.current?.reset) {
      fluidCanvasRef.current.reset();
    }
    
    currentDensityRef.current = null;
    currentColorRef.current = null;
    clearHistory();
  }, [clearHistory]);

  const handleExport = useCallback(() => {
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = canvasSize.width;
    exportCanvas.height = canvasSize.height;
    const ctx = exportCanvas.getContext('2d');
    
    if (!ctx) return;
    
    ctx.fillStyle = '#1a1a2e';
    ctx.fillRect(0, 0, canvasSize.width, canvasSize.height);
    
    const sketchCanvas = document.querySelector('.sketch-layer canvas') as HTMLCanvasElement;
    if (sketchCanvas) {
      ctx.drawImage(sketchCanvas, 0, 0);
    }
    
    const paintCanvas = document.querySelector('.paint-layer canvas') as HTMLCanvasElement;
    if (paintCanvas) {
      ctx.drawImage(paintCanvas, 0, 0);
    }
    
    const link = document.createElement('a');
    link.download = `fluid-painting-${Date.now()}.png`;
    link.href = exportCanvas.toDataURL('image/png');
    link.click();
  }, [canvasSize]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleUndo, handleRedo]);

  useEffect(() => {
    const initState = async () => {
      await new Promise(resolve => setTimeout(resolve, 500));
      const state = await getCurrentState();
      pushHistory(state);
    };
    initState();
  }, []);

  return (
    <div className="fixed inset-0 bg-[#1a1a2e] overflow-hidden">
      <div 
        className="absolute inset-0 opacity-30"
        style={{
          backgroundImage: `
            radial-gradient(circle at 20% 80%, rgba(0, 212, 255, 0.15) 0%, transparent 50%),
            radial-gradient(circle at 80% 20%, rgba(168, 85, 247, 0.15) 0%, transparent 50%),
            repeating-linear-gradient(
              0deg,
              transparent,
              transparent 2px,
              rgba(255, 255, 255, 0.02) 2px,
              rgba(255, 255, 255, 0.02) 4px
            )
          `
        }}
      />

      <TopToolbar
        onUndo={handleUndo}
        onRedo={handleRedo}
        onClear={handleClear}
        onExport={handleExport}
      />

      <div className="absolute top-14 left-0 w-72 bottom-0 p-4 overflow-y-auto scrollbar-thin">
        <div className="space-y-6">
          <ColorPicker />
          
          <div className="h-px bg-white/10" />
          
          <BrushSettings />
          
          <div className="h-px bg-white/10" />
          
          <FluidSettings />
          
          <div className="h-px bg-white/10" />
          
          <PaintModeSettings />
        </div>
      </div>

      <div 
        ref={containerRef}
        className="absolute top-14 left-72 right-72 bottom-0 p-6"
      >
        <div className="relative w-full h-full rounded-2xl overflow-hidden shadow-2xl border border-white/10 bg-gradient-to-br from-[#252545] to-[#1a1a2e]">
          <div 
            className="absolute inset-0 opacity-5"
            style={{
              backgroundImage: `
                repeating-linear-gradient(
                  0deg,
                  transparent,
                  transparent 20px,
                  rgba(255, 255, 255, 0.1) 20px,
                  rgba(255, 255, 255, 0.1) 21px
                ),
                repeating-linear-gradient(
                  90deg,
                  transparent,
                  transparent 20px,
                  rgba(255, 255, 255, 0.1) 20px,
                  rgba(255, 255, 255, 0.1) 21px
                )
              `
            }}
          />
          
          <div className="sketch-layer absolute inset-0 z-10">
            {canvasSize.width > 0 && canvasSize.height > 0 && (
              <SketchCanvas
                width={canvasSize.width}
                height={canvasSize.height}
                onHistorySave={handleHistorySave}
              />
            )}
          </div>
          
          <div className="paint-layer absolute inset-0 z-20">
            {canvasSize.width > 0 && canvasSize.height > 0 && (
              <FluidCanvas
                ref={fluidCanvasRef}
                width={canvasSize.width}
                height={canvasSize.height}
                onStateChange={handleStateChange}
                onHistorySave={handleHistorySave}
              />
            )}
          </div>
        </div>
      </div>

      <div className="absolute top-14 right-0 w-72 bottom-0 p-4 overflow-y-auto scrollbar-thin">
        <div className="space-y-6">
          <LayerManager />
          
          <div className="h-px bg-white/10" />
          
          <div className="p-4 bg-white/5 rounded-xl border border-white/10">
            <h3 className="text-sm font-medium text-white/90 mb-3">使用提示</h3>
            <ul className="space-y-2 text-xs text-white/50">
              <li className="flex items-start gap-2">
                <span className="text-cyan-400 mt-0.5">•</span>
                在画布上拖动鼠标涂抹颜料
              </li>
              <li className="flex items-start gap-2">
                <span className="text-purple-400 mt-0.5">•</span>
                颜料会像液体一样自然扩散混合
              </li>
              <li className="flex items-start gap-2">
                <span className="text-green-400 mt-0.5">•</span>
                切换图层分别绘制线稿和颜料
              </li>
              <li className="flex items-start gap-2">
                <span className="text-orange-400 mt-0.5">•</span>
                调整流体参数获得不同效果
              </li>
            </ul>
          </div>
          
          <div className="p-4 bg-gradient-to-br from-cyan-500/10 to-purple-500/10 rounded-xl border border-cyan-400/20">
            <h3 className="text-sm font-medium text-cyan-300 mb-2">技术信息</h3>
            <div className="space-y-1 text-[10px] text-white/50 font-mono">
              <p>画布: {canvasSize.width} × {canvasSize.height}</p>
              <p>模拟网格: {gridSize.w} × {gridSize.h}</p>
              <p>缩放比例: {((canvasSize.width / gridSize.w) || 1).toFixed(1)}x</p>
              <p>流体引擎: LBM D2Q9</p>
              <p>渲染: {('paintWorklet' in (CSS as unknown as { paintWorklet?: unknown })) ? 'CSS Houdini' : 'Canvas 2D'}</p>
            </div>
          </div>
        </div>
      </div>

      <style>{`
        .scrollbar-thin::-webkit-scrollbar {
          width: 4px;
        }
        .scrollbar-thin::-webkit-scrollbar-track {
          background: transparent;
        }
        .scrollbar-thin::-webkit-scrollbar-thumb {
          background: rgba(255, 255, 255, 0.2);
          border-radius: 2px;
        }
        .scrollbar-thin::-webkit-scrollbar-thumb:hover {
          background: rgba(255, 255, 255, 0.3);
        }
        input[type="color"]::-webkit-color-swatch-wrapper {
          padding: 0;
        }
        input[type="color"]::-webkit-color-swatch {
          border: none;
          border-radius: 12px;
        }
      `}</style>
    </div>
  );
};
