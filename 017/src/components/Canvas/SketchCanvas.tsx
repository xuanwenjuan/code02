import { useEffect, useRef, useCallback } from 'react';
import { useCanvasStore } from '@/store/useCanvasStore';
import type { HistoryState } from '@/types';

interface SketchCanvasProps {
  width: number;
  height: number;
  onHistorySave?: () => void;
}

export const SketchCanvas = ({ width, height, onHistorySave }: SketchCanvasProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const paintEndTimerRef = useRef<number | null>(null);

  const {
    brush,
    canvas: canvasState,
    isPainting,
    lastMousePos,
    setIsPainting,
    setLastMousePos
  } = useCanvasStore();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctxRef.current = ctx;
    }
  }, [width, height]);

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
      x: (clientX - rect.left) * (canvas.width / rect.width),
      y: (clientY - rect.top) * (canvas.height / rect.height)
    };
  }, []);

  const drawLine = useCallback((from: { x: number; y: number }, to: { x: number; y: number }) => {
    const ctx = ctxRef.current;
    if (!ctx) return;

    const lineWidth = brush.size * 3;

    if (brush.tool === 'eraser') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.lineWidth = lineWidth * 4;
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.lineWidth = lineWidth;
      ctx.strokeStyle = `rgb(${brush.color[0]}, ${brush.color[1]}, ${brush.color[2]})`;
    }

    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  }, [brush]);

  const handlePointerDown = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    if (canvasState.currentLayer !== 'sketch') return;
    
    e.preventDefault();
    setIsPainting(true);
    
    const pos = getCanvasCoords(e);
    setLastMousePos({ x: pos.x / width, y: pos.y / height });
    
    drawLine(pos, pos);
    
    if (paintEndTimerRef.current) {
      window.clearTimeout(paintEndTimerRef.current);
    }
  }, [canvasState.currentLayer, getCanvasCoords, drawLine, setIsPainting, setLastMousePos, width, height]);

  const handlePointerMove = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    if (!isPainting || canvasState.currentLayer !== 'sketch') return;
    
    e.preventDefault();
    const pos = getCanvasCoords(e);
    const normalizedPos = { x: pos.x / width, y: pos.y / height };
    
    if (lastMousePos) {
      const from = {
        x: lastMousePos.x * width,
        y: lastMousePos.y * height
      };
      drawLine(from, pos);
    }
    
    setLastMousePos(normalizedPos);
  }, [isPainting, canvasState.currentLayer, lastMousePos, getCanvasCoords, drawLine, setLastMousePos, width, height]);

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

  const getImageData = useCallback((): ImageData | null => {
    const canvas = canvasRef.current;
    const ctx = ctxRef.current;
    if (!canvas || !ctx) return null;
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  }, []);

  const restoreState = useCallback((state: HistoryState) => {
    const canvas = canvasRef.current;
    const ctx = ctxRef.current;
    if (!canvas || !ctx || !state.sketchData) return;
    
    canvas.width = state.sketchData.width;
    canvas.height = state.sketchData.height;
    ctx.putImageData(state.sketchData, 0, 0);
  }, []);

  const clear = useCallback(() => {
    const ctx = ctxRef.current;
    const canvas = canvasRef.current;
    if (!ctx || !canvas) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }, []);

  useEffect(() => {
    (window as any).__sketchCanvas = { getImageData, restoreState, clear };
  }, [getImageData, restoreState, clear]);

  return (
    <div className={`absolute inset-0 ${canvasState.sketchLayerVisible ? 'block' : 'hidden'}`}>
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
        style={{ cursor: canvasState.currentLayer === 'sketch' ? 'crosshair' : 'default' }}
      />
    </div>
  );
};
