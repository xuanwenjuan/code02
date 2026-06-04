import { LatticeBoltzmann } from '../utils/lbm';
import type { WorkerMessage, WorkerResponse, FluidParams, PaintMode, PaperModel, PigmentProps } from '../types';

let lbm: LatticeBoltzmann | null = null;
let animationId: number | null = null;
let frameCount = 0;
let isRunning = false;
let currentParams: FluidParams = {
  viscosity: 0.1,
  diffusion: 0.5,
  advection: 1.0,
  damping: 0.5
};
let currentPaintMode: PaintMode = 'watercolor';
let currentPaper: PaperModel = {
  texture: 0.5,
  absorption: 0.5,
  roughness: 0.5,
  grainScale: 1.0
};

const MAX_GRID_SIZE = 192;

const computeGridSize = (width: number, height: number): { w: number; h: number } => {
  const maxDim = Math.max(width, height);
  const scale = Math.min(1, MAX_GRID_SIZE / maxDim);
  return {
    w: Math.max(32, Math.floor(width * scale)),
    h: Math.max(32, Math.floor(height * scale))
  };
};

const sendFrame = () => {
  if (!lbm) return;
  
  frameCount++;
  if (frameCount % 3 === 0) {
    const response: WorkerResponse = {
      type: 'FRAME',
      density: lbm.getDensityArray(),
      color: lbm.getColorArray(),
      gridW: lbm.getWidth(),
      gridH: lbm.getHeight()
    };
    (self as unknown as Worker).postMessage(
      response, 
      [response.density.buffer, response.color.buffer] as Transferable[]
    );
  }
};

const simulationLoop = () => {
  if (!isRunning || !lbm) return;
  
  lbm.step(currentParams, currentPaintMode, currentPaper);
  
  sendFrame();
  animationId = self.requestAnimationFrame(simulationLoop);
};

const startSimulation = () => {
  if (!isRunning && lbm) {
    isRunning = true;
    simulationLoop();
  }
};

const stopSimulation = () => {
  isRunning = false;
  if (animationId !== null) {
    self.cancelAnimationFrame(animationId);
    animationId = null;
  }
};

const handleMessage = (e: MessageEvent<WorkerMessage>) => {
  const msg = e.data;
  
  switch (msg.type) {
    case 'INIT': {
      stopSimulation();
      const { w, h } = computeGridSize(msg.width, msg.height);
      lbm = new LatticeBoltzmann(w, h);
      frameCount = 0;
      startSimulation();
      break;
    }
    
    case 'INJECT': {
      if (!lbm) break;
      lbm.injectPaint(
        msg.x, msg.y,
        msg.color,
        msg.size,
        msg.flow,
        msg.dx, msg.dy,
        msg.paintMode,
        msg.pigment
      );
      break;
    }
    
    case 'STEP': {
      currentParams = msg.params;
      currentPaintMode = msg.paintMode;
      currentPaper = msg.paper;
      break;
    }
    
    case 'GET_STATE': {
      if (!lbm) break;
      const response: WorkerResponse = {
        type: 'STATE',
        density: lbm.getDensityArray(),
        color: lbm.getColorArray()
      };
      self.postMessage(response);
      break;
    }
    
    case 'SET_STATE': {
      if (!lbm) break;
      lbm.setState(msg.density, msg.color);
      break;
    }
    
    case 'RESET': {
      if (!lbm) break;
      lbm.reset();
      break;
    }
  }
};

self.addEventListener('message', handleMessage);

self.addEventListener('error', (e) => {
  console.error('Fluid Worker Error:', e.error);
});

self.addEventListener('close', () => {
  stopSimulation();
});
