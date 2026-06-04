import { useEffect, useRef, useCallback } from 'react';
import type { WorkerMessage, WorkerResponse, FluidParams, RGB, PaintMode, PaperModel, PigmentProps } from '@/types';

interface UseFluidWorkerOptions {
  onFrame: (density: Float32Array, color: Uint8ClampedArray, gridW: number, gridH: number) => void;
  onState?: (density: Float32Array, color: Uint8ClampedArray) => void;
}

export const useFluidWorker = ({ onFrame, onState }: UseFluidWorkerOptions) => {
  const workerRef = useRef<Worker | null>(null);
  const initializedRef = useRef(false);

  useEffect(() => {
    const worker = new Worker(
      new URL('../workers/fluid.worker.ts', import.meta.url),
      { type: 'module' }
    );

    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data;
      if (msg.type === 'FRAME') {
        onFrame(msg.density, msg.color, msg.gridW, msg.gridH);
      } else if (msg.type === 'STATE' && onState) {
        onState(msg.density, msg.color);
      }
    };

    worker.onerror = (error) => {
      console.error('Fluid Worker error:', error);
    };

    workerRef.current = worker;

    return () => {
      worker.terminate();
      workerRef.current = null;
      initializedRef.current = false;
    };
  }, [onFrame, onState]);

  const postMessage = useCallback((msg: WorkerMessage) => {
    if (workerRef.current) {
      workerRef.current.postMessage(msg);
    }
  }, []);

  const init = useCallback((width: number, height: number) => {
    postMessage({ type: 'INIT', width, height });
    initializedRef.current = true;
  }, [postMessage]);

  const injectPaint = useCallback((
    x: number, y: number,
    color: RGB,
    size: number,
    flow: number,
    dx: number, dy: number,
    paintMode: PaintMode,
    pigment: PigmentProps
  ) => {
    if (!initializedRef.current) return;
    postMessage({
      type: 'INJECT',
      x, y, color, size, flow, dx, dy,
      paintMode, pigment
    });
  }, [postMessage]);

  const updateParams = useCallback((params: FluidParams, paintMode: PaintMode, paper: PaperModel) => {
    postMessage({ type: 'STEP', params, paintMode, paper });
  }, [postMessage]);

  const getState = useCallback(() => {
    postMessage({ type: 'GET_STATE' });
  }, [postMessage]);

  const setState = useCallback((density: Float32Array, color: Uint8ClampedArray) => {
    postMessage({ type: 'SET_STATE', density, color });
  }, [postMessage]);

  const reset = useCallback(() => {
    postMessage({ type: 'RESET' });
  }, [postMessage]);

  return {
    init,
    injectPaint,
    updateParams,
    getState,
    setState,
    reset,
    isInitialized: initializedRef.current
  };
};
