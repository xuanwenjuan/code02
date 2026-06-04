import { useCanvasStore } from '@/store/useCanvasStore';
import { Brush, Eraser } from 'lucide-react';

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  unit?: string;
}

const Slider = ({ label, value, min, max, step, onChange, unit = '' }: SliderProps) => {
  const percentage = ((value - min) / (max - min)) * 100;
  
  return (
    <div className="space-y-2">
      <div className="flex justify-between items-center">
        <label className="text-xs text-white/70">{label}</label>
        <span className="text-xs text-cyan-400 font-mono">
          {value.toFixed(1)}{unit}
        </span>
      </div>
      <div className="relative h-2">
        <div className="absolute inset-0 bg-white/10 rounded-full" />
        <div 
          className="absolute inset-y-0 left-0 bg-gradient-to-r from-cyan-500 to-cyan-300 rounded-full transition-all duration-150"
          style={{ width: `${percentage}%` }}
        />
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        />
        <div 
          className="absolute top-1/2 -translate-y-1/2 w-4 h-4 bg-white rounded-full shadow-lg pointer-events-none transition-all duration-150"
          style={{ left: `calc(${percentage}% - 8px)` }}
        />
      </div>
    </div>
  );
};

export const BrushSettings = () => {
  const { brush, setBrushSize, setFlowRate, setTool } = useCanvasStore();

  return (
    <div className="space-y-5">
      <h3 className="text-sm font-medium text-white/90 tracking-wide">笔刷设置</h3>
      
      <div className="flex gap-2">
        <button
          onClick={() => setTool('brush')}
          className={`
            flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl
            transition-all duration-200
            ${brush.tool === 'brush' 
              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/30' 
              : 'bg-white/5 text-white/60 border border-white/10 hover:bg-white/10'}
          `}
        >
          <Brush size={16} />
          <span className="text-sm">画笔</span>
        </button>
        <button
          onClick={() => setTool('eraser')}
          className={`
            flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl
            transition-all duration-200
            ${brush.tool === 'eraser' 
              ? 'bg-orange-500/20 text-orange-300 border border-orange-400/30' 
              : 'bg-white/5 text-white/60 border border-white/10 hover:bg-white/10'}
          `}
        >
          <Eraser size={16} />
          <span className="text-sm">橡皮擦</span>
        </button>
      </div>

      <Slider
        label="笔刷大小"
        value={brush.size}
        min={0.1}
        max={3}
        step={0.1}
        onChange={setBrushSize}
        unit="x"
      />

      <Slider
        label="颜料流速"
        value={brush.flowRate}
        min={0.1}
        max={2}
        step={0.1}
        onChange={setFlowRate}
      />

      <div className="pt-2 p-4 bg-white/5 rounded-xl border border-white/10">
        <h4 className="text-xs text-white/50 mb-3">笔刷预览</h4>
        <div className="flex items-center justify-center h-20 bg-white/5 rounded-lg">
          <div 
            className="rounded-full transition-all duration-200"
            style={{
              width: `${brush.size * 20 + 10}px`,
              height: `${brush.size * 20 + 10}px`,
              backgroundColor: `rgba(${brush.color[0]}, ${brush.color[1]}, ${brush.color[2]}, ${brush.flowRate * 0.5})`,
              boxShadow: `0 0 ${brush.size * 10}px rgba(${brush.color[0]}, ${brush.color[1]}, ${brush.color[2]}, 0.5)`
            }}
          />
        </div>
      </div>
    </div>
  );
};
