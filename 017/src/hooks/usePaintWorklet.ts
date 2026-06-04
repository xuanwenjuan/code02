import { useEffect, useRef, useState, useCallback } from 'react';

export const usePaintWorklet = () => {
  const [isSupported, setIsSupported] = useState(false);
  const [isRegistered, setIsRegistered] = useState(false);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const dataUrlRef = useRef<string>('none');

  useEffect(() => {
    const cssWithPaint = CSS as unknown as { paintWorklet?: { addModule: (url: string) => Promise<void> } };
    const supported = 'paintWorklet' in cssWithPaint;
    setIsSupported(supported);

    if (supported && cssWithPaint.paintWorklet) {
      cssWithPaint.paintWorklet.addModule('/paint-worklet.js')
        .then(() => {
          setIsRegistered(true);
        })
        .catch((err) => {
          console.warn('Failed to register Paint Worklet:', err);
          setIsSupported(false);
        });
    }
  }, []);

  const updatePaintData = useCallback((colorData: Uint8ClampedArray) => {
    if (!canvasRef.current) return;
    
    try {
      let binary = '';
      const bytes = new Uint8Array(colorData.buffer);
      const len = bytes.byteLength;
      
      const chunkSize = 8192;
      for (let i = 0; i < len; i += chunkSize) {
        const chunk = bytes.subarray(i, i + chunkSize);
        binary += String.fromCharCode.apply(null, chunk as unknown as number[]);
      }
      
      const base64 = btoa(binary);
      const dataUrl = `data:application/octet-stream;base64,${base64}`;
      dataUrlRef.current = dataUrl;
      
      canvasRef.current.style.setProperty('--paint-data', `url("${dataUrl}")`);
      canvasRef.current.style.backgroundImage = 'paint(fluid-paint)';
    } catch (e) {
      console.warn('Failed to encode paint data:', e);
    }
  }, []);

  const setCanvasRef = useCallback((ref: HTMLDivElement | null) => {
    canvasRef.current = ref;
    if (ref && dataUrlRef.current !== 'none') {
      ref.style.setProperty('--paint-data', `url("${dataUrlRef.current}")`);
      ref.style.backgroundImage = 'paint(fluid-paint)';
    }
  }, []);

  return {
    isSupported,
    isRegistered,
    setCanvasRef,
    updatePaintData
  };
};
