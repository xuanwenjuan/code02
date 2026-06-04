import { useCanvasStore } from '@/store/useCanvasStore';
import { Droplet, PaintBucket, FileText, Gem } from 'lucide-react';
import type { PaintMode } from '@/types';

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

const MODE_OPTIONS: { value: PaintMode; label: string; icon: React.ReactNode }[] = [
  { value: 'watercolor', label: '水彩', icon: <Droplet size={14} /> },
  { value: 'oil', label: '油画', icon: <PaintBucket size={14} /> },
];

export const PaintModeSettings = () => {
  const { canvas, paperModel, pigmentProps, setPaintMode, setPaperModel, setPigmentProps } = useCanvasStore();

  const handleResetPaper = () => {
    setPaperModel({ texture: 0.5, absorption: 0.5, roughness: 0.5, grainScale: 0.5 });
  };

  const handleResetPigment = () => {
    setPigmentProps({ opacity: 0.8, granulation: 0.3, stackingWeight: 0.5 });
  };

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-sm font-medium text-white/90 tracking-wide mb-3">绘画模式</h3>
        <div className="flex gap-2">
          {MODE_OPTIONS.map(({ value, label, icon }) => (
            <button
              key={value}
              onClick={() => setPaintMode(value)}
              className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-medium transition-all duration-200 border ${
                canvas.paintMode === value
                  ? 'bg-gradient-to-r from-purple-500/30 to-cyan-400/30 border-cyan-400/50 text-white shadow-lg shadow-cyan-400/10'
                  : 'bg-white/5 border-white/10 text-white/50 hover:bg-white/10 hover:text-white/70'
              }`}
            >
              {icon}
              {label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-medium text-white/90 tracking-wide flex items-center gap-1.5">
            <FileText size={14} className="text-amber-400" />
            纸张模型
          </h3>
          <button
            onClick={handleResetPaper}
            className="text-xs text-white/50 hover:text-cyan-400 transition-colors"
          >
            重置默认
          </button>
        </div>
        <div className="space-y-4">
          <Slider
            label="纹理强度"
            value={paperModel.texture}
            min={0}
            max={1}
            step={0.01}
            onChange={(v) => setPaperModel({ texture: v })}
            icon={<FileText size={12} className="text-amber-400" />}
          />
          <Slider
            label="吸收率"
            value={paperModel.absorption}
            min={0}
            max={1}
            step={0.01}
            onChange={(v) => setPaperModel({ absorption: v })}
            icon={<FileText size={12} className="text-blue-400" />}
          />
          <Slider
            label="粗糙度"
            value={paperModel.roughness}
            min={0}
            max={1}
            step={0.01}
            onChange={(v) => setPaperModel({ roughness: v })}
            icon={<FileText size={12} className="text-orange-400" />}
          />
          <Slider
            label="颗粒度"
            value={paperModel.grainScale}
            min={0}
            max={1}
            step={0.01}
            onChange={(v) => setPaperModel({ grainScale: v })}
            icon={<FileText size={12} className="text-green-400" />}
          />
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-medium text-white/90 tracking-wide flex items-center gap-1.5">
            <Gem size={14} className="text-purple-400" />
            颜料属性
          </h3>
          <button
            onClick={handleResetPigment}
            className="text-xs text-white/50 hover:text-cyan-400 transition-colors"
          >
            重置默认
          </button>
        </div>
        <div className="space-y-4">
          <Slider
            label="不透明度"
            value={pigmentProps.opacity}
            min={0}
            max={1}
            step={0.01}
            onChange={(v) => setPigmentProps({ opacity: v })}
            icon={<Gem size={12} className="text-cyan-400" />}
          />
          <Slider
            label="颗粒化"
            value={pigmentProps.granulation}
            min={0}
            max={1}
            step={0.01}
            onChange={(v) => setPigmentProps({ granulation: v })}
            icon={<Gem size={12} className="text-pink-400" />}
          />
          <Slider
            label="堆叠权重"
            value={pigmentProps.stackingWeight}
            min={0}
            max={1}
            step={0.01}
            onChange={(v) => setPigmentProps({ stackingWeight: v })}
            icon={<Gem size={12} className="text-yellow-400" />}
          />
        </div>
      </div>

      <div className="pt-2 p-3 bg-gradient-to-br from-cyan-500/10 to-purple-500/10 rounded-xl border border-cyan-400/20">
        <p className="text-xs text-white/60 leading-relaxed">
          <span className="text-cyan-400 font-medium">提示：</span>
          水彩模式模拟颜料在纸上的扩散与吸收；油画模式模拟浓稠颜料的堆叠与混合。调整纸张模型和颜料属性可获得更真实的物理效果。
        </p>
      </div>
    </div>
  );
};
