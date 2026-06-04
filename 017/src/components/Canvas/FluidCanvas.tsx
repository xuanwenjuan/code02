import { useEffect, useRef, useCallback, useState, forwardRef, useImperativeHandle } from 'react';
import { useCanvasStore } from '@/store/useCanvasStore';
import { useFluidWorker } from '@/hooks/useFluidWorker';
import { usePaintWorklet } from '@/hooks/usePaintWorklet';
import type { HistoryState } from '@/types';

interface FluidCanvasProps {
  width: number;
  height: number;
  onStateChange?: (density: Float32Array, color: Uint8ClampedArray, gridW: number, gridH: number) => void;
  onHistorySave?: () => void;
}

export interface FluidCanvasRef {
  restoreState: (state: HistoryState) => void;
  reset: () => void;
}

export const FluidCanvas = forwardRef<FluidCanvasRef, FluidCanvasProps>(
  ({ width, height, onStateChange, onHistorySave }, ref) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const offscreenCanvasRef = useRef<OffscreenCanvas | null>(null);
  const currentDensityRef = useRef<Float32Array | null>(null);
  const currentColorRef = useRef<Uint8ClampedArray | null>(null);
  const [gridSize, setGridSize] = useState({ w: 0, h: 0 });
  const paintEndTimerRef = useRef<number | null>(null);

  const {
    brush,
    fluid,
    canvas: canvasState,
    paperModel,
    pigmentProps,
    isPainting,
    lastMousePos,
    setIsPainting,
    setLastMousePos,
    setHoudiniSupported
  } = useCanvasStore();

  const { isSupported: houdiniSupported, setCanvasRef, updatePaintData } = usePaintWorklet();

  useEffect(() => {
    setHoudiniSupported(houdiniSupported);
  }, [houdiniSupported, setHoudiniSupported]);

  const handleFrame = useCallback((density: Float32Array, color: Uint8ClampedArray, gridW: number, gridH: number) => {
    currentDensityRef.current = density;
    currentColorRef.current = color;
    
    setGridSize({ w: gridW, h: gridH });
    
    renderToCanvas(density, color, gridW, gridH);
    
    if (houdiniSupported && containerRef.current) {
      updatePaintData(color);
    }
    
    if (onStateChange) {
      onStateChange(density, color, gridW, gridH);
    }
  }, [width, height, houdiniSupported, updatePaintData, onStateChange]);

  const { init, injectPaint, updateParams, setState, reset } = useFluidWorker({
    onFrame: handleFrame
  });

  const renderToCanvas = useCallback((
    density: Float32Array,
    color: Uint8ClampedArray,
    gridW: number,
    gridH: number
  ) => {
    const canvas = canvasRef.current;
    if (!canvas || gridW === 0 || gridH === 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!offscreenCanvasRef.current || 
        offscreenCanvasRef.current.width !== gridW || 
        offscreenCanvasRef.current.height !== gridH) {
      offscreenCanvasRef.current = new OffscreenCanvas(gridW, gridH);
    }

    const offscreen = offscreenCanvasRef.current;
    const offCtx = offscreen.getContext('2d');
    if (!offCtx) return;

    const imageData = offCtx.createImageData(gridW, gridH);
    imageData.data.set(color);
    offCtx.putImageData(imageData, 0, 0);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(offscreen, 0, 0, gridW, gridH, 0, 0, canvas.width, canvas.height);
  }, []);

  useEffect(() => {
    if (width > 0 && height > 0) {
      init(width, height);
    }
  }, [width, height, init]);

  useEffect(() => {
    updateParams(fluid, canvasState.paintMode, paperModel);
  }, [fluid, canvasState.paintMode, paperModel, updateParams]);

  const getCanvasCoords = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };

    const rect = canvas.getBoundingClientRect();
    let clientX, clientY;

    if ('touches' in e) {
      clientX = e.touches[0].clientX;
      clientY = e.touches[0].clientY;
    } else {
      clientX = e.clientX;
      clientY = e.clientY;
    }

    return {
      x: (clientX - rect.left) / rect.width,
      y: (clientY - rect.top) / rect.height
    };
  }, []);

  const handlePointerDown = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    if (canvasState.currentLayer !== 'paint') return;
    
    e.preventDefault();
    setIsPainting(true);
    
    const pos = getCanvasCoords(e);
    setLastMousePos(pos);
    
    if (brush.tool === 'eraser') {
      // Eraser will be handled differently
    } else {
      injectPaint(
        pos.x, pos.y,
        brush.color,
        brush.size,
        brush.flowRate * brush.pressure,
        0, 0,
        canvasState.paintMode,
        pigmentProps
      );
    }
    
    if (paintEndTimerRef.current) {
      window.clearTimeout(paintEndTimerRef.current);
    }
  }, [canvasState.currentLayer, brush, getCanvasCoords, injectPaint, setIsPainting, setLastMousePos]);

  const handlePointerMove = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    if (!isPainting || canvasState.currentLayer !== 'paint') return;
    
    e.preventDefault();
    const pos = getCanvasCoords(e);
    
    let dx = 0, dy = 0;
    if (lastMousePos) {
      dx = pos.x - lastMousePos.x;
      dy = pos.y - lastMousePos.y;
      
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > 0.001) {
        const steps = Math.max(1, Math.ceil(dist / 0.02));
        for (let i = 0; i < steps; i++) {
          const t = i / steps;
          const ix = lastMousePos.x + dx * t;
          const iy = lastMousePos.y + dy * t;
          
          if (brush.tool === 'brush') {
            injectPaint(
              ix, iy,
              brush.color,
              brush.size,
              brush.flowRate * brush.pressure * (0.5 + 0.5 * dist / 0.05),
              dx * 10, dy * 10,
              canvasState.paintMode,
              pigmentProps
            );
          }
        }
      }
    }
    
    setLastMousePos(pos);
  }, [isPainting, canvasState.currentLayer, lastMousePos, brush, getCanvasCoords, injectPaint, setLastMousePos]);

  const handlePointerUp = useCallback(() => {
    if (!isPainting) return;
    
    setIsPainting(false);
    setLastMousePos(null);
    
    paintEndTimerRef.current = window.setTimeout(() => {
      if (onHistorySave) {
        onHistorySave();
      }
    }, 300);
  }, [isPainting, setIsPainting, setLastMousePos, onHistorySave]);

  useEffect(() => {
    return () => {
      if (paintEndTimerRef.current) {
        window.clearTimeout(paintEndTimerRef.current);
      }
    };
  }, []);

  const restoreState = useCallback((state: HistoryState) => {
    if (state.paintDensity && state.paintColor) {
      setState(state.paintDensity, state.paintColor);
      currentDensityRef.current = state.paintDensity;
      currentColorRef.current = state.paintColor;
      
      const totalPixels = state.paintColor.length / 4;
      const w = Math.round(Math.sqrt(totalPixels * (width / height)));
      const h = Math.round(totalPixels / w);
      renderToCanvas(state.paintDensity, state.paintColor, w, h);
    }
  }, [width, height, setState, renderToCanvas]);

  useImperativeHandle(ref, () => ({
    restoreState,
    reset: () => {
      reset();
      currentDensityRef.current = null;
      currentColorRef.current = null;
      if (canvasRef.current) {
        const ctx = canvasRef.current.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
        }
      }
    }
  }), [restoreState, reset]);

  useEffect(() => {
    if (containerRef.current) {
      setCanvasRef(containerRef.current);
    }
  }, [setCanvasRef]);

  return (
    <div 
      ref={containerRef}
      className={`absolute inset-0 ${canvasState.paintLayerVisible ? 'block' : 'hidden'}`}
      style={{
        '--paint-width': width,
        '--paint-height': height,
        '--paint-data': 'none',
      } as React.CSSProperties}
    >
      <canvas
        ref={canvasRef}
        width={width}
        height={height}
        className="absolute inset-0 w-full h-full touch-none"
        onMouseDown={handlePointerDown}
        onMouseMove={handlePointerMove}
        onMouseUp={handlePointerUp}
        onMouseLeave={handlePointerUp}
        onTouchStart={handlePointerDown}
        onTouchMove={handlePointerMove}
        onTouchEnd={handlePointerUp}
        style={{ cursor: canvasState.currentLayer === 'paint' ? 'crosshair' : 'default' }}
      />
    </div>
  );
});
FluidCanvas.displayName = 'FluidCanvas';
