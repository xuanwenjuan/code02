/// <reference types="vite/client" />

declare module '*.worker.ts' {
  class WebWorker extends Worker {
    constructor();
  }
  export default WebWorker;
}

interface CSSPaintWorklet {
  addModule(url: string): Promise<void>;
}

interface CSS {
  paintWorklet: CSSPaintWorklet;
}

declare var CSS: CSS;

interface Window {
  __sketchCanvas: {
    getImageData: () => ImageData | null;
    restoreState: (state: any) => void;
    clear: () => void;
  };
}
