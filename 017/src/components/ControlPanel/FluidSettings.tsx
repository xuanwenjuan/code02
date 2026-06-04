import { useCanvasStore } from '@/store/useCanvasStore';
import { Droplets, Waves, Wind, Timer } from 'lucide-react';

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  icon: React.ReactNode;
}

const Slider = ({ label, value, min, max, step, onChange, icon }: SliderProps) => {
  const percentage = ((value - min) / (max - min)) * 100;
  
  return (
    <div className="space-y-2">
      <div className="flex justify-between items-center">
        <label className="text-xs text-white/70 flex items-center gap-1.5">
          {icon}
          {label}
        </label>
        <span className="text-xs text-cyan-400 font-mono">
          {value.toFixed(2)}
        </span>
      </div>
      <div className="relative h-2">
        <div className="absolute inset-0 bg-white/10 rounded-full" />
        <div 
          className="absolute inset-y-0 left-0 bg-gradient-to-r from-purple-500 to-cyan-400 rounded-full transition-all duration-150"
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

export const FluidSettings = () => {
  const { fluid, setFluidParams } = useCanvasStore();

  const handleReset = () => {
    setFluidParams({
      viscosity: 0.1,
      diffusion: 0.5,
      advection: 1.0,
      damping: 0.5
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium text-white/90 tracking-wide">流体参数</h3>
        <button
          onClick={handleReset}
          className="text-xs text-white/50 hover:text-cyan-400 transition-colors"
        >
          重置默认
        </button>
      </div>
      
      <Slider
        label="粘度"
        value={fluid.viscosity}
        min={0.01}
        max={1}
        step={0.01}
        onChange={(v) => setFluidParams({ viscosity: v })}
        icon={<Droplets size={12} className="text-cyan-400" />}
      />

      <Slider
        label="扩散系数"
        value={fluid.diffusion}
        min={0}
        max={2}
        step={0.01}
        onChange={(v) => setFluidParams({ diffusion: v })}
        icon={<Waves size={12} className="text-purple-400" />}
      />

      <Slider
        label="平流强度"
        value={fluid.advection}
        min={0}
        max={3}
        step={0.1}
        onChange={(v) => setFluidParams({ advection: v })}
        icon={<Wind size={12} className="text-green-400" />}
      />

      <Slider
        label="速度衰减"
        value={fluid.damping}
        min={0}
        max={2}
        step={0.01}
        onChange={(v) => setFluidParams({ damping: v })}
        icon={<Timer size={12} className="text-orange-400" />}
      />

      <div className="pt-2 p-3 bg-gradient-to-br from-cyan-500/10 to-purple-500/10 rounded-xl border border-cyan-400/20">
        <p className="text-xs text-white/60 leading-relaxed">
          <span className="text-cyan-400 font-medium">提示：</span>
          调整流体参数可以获得不同的颜料扩散效果。高粘度颜料更浓稠，高扩散系数颜料会更快向周围扩散。
        </p>
      </div>
    </div>
  );
};
