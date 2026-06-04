import { useMemo } from 'react';
import { useCanvasStore } from '@/store/useCanvasStore';
import { PRESET_COLORS } from '@/types';
import { rgbToHex, hexToRgb } from '@/utils/color';
import type { RGB } from '@/types';

export const ColorPicker = () => {
  const { brush, setBrushColor } = useCanvasStore();

  const currentHex = useMemo(() => rgbToHex(brush.color), [brush.color]);

  const handleColorChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const hex = e.target.value;
    setBrushColor(hexToRgb(hex));
  };

  const handlePresetClick = (color: RGB) => {
    setBrushColor(color);
  };

  return (
    <div className="space-y-4">
      <h3 className="text-sm font-medium text-white/90 tracking-wide">颜色选择</h3>
      
      <div className="relative">
        <div className="flex items-center gap-4">
          <div className="relative">
            <input
              type="color"
              value={currentHex}
              onChange={handleColorChange}
              className="w-16 h-16 rounded-xl cursor-pointer border-2 border-white/20 bg-transparent overflow-hidden"
              style={{ WebkitAppearance: 'none' }}
            />
            <div 
              className="absolute inset-0 rounded-xl pointer-events-none shadow-inner"
              style={{ 
                background: `linear-gradient(135deg, rgba(255,255,255,0.2) 0%, transparent 50%, rgba(0,0,0,0.2) 100%)`,
              }}
            />
          </div>
          
          <div className="flex-1 space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-xs text-white/60">HEX</span>
              <input
                type="text"
                value={currentHex.toUpperCase()}
                onChange={(e) => {
                  const val = e.target.value;
                  if (/^#[0-9A-Fa-f]{6}$/.test(val)) {
                    setBrushColor(hexToRgb(val));
                  }
                }}
                className="flex-1 px-3 py-1.5 bg-white/5 border border-white/10 rounded-lg text-sm text-white/90 font-mono focus:outline-none focus:border-cyan-400/50 transition-colors"
              />
            </div>
            
            <div className="flex items-center gap-2 text-xs text-white/50">
              <span>RGB</span>
              <span>{Math.round(brush.color[0])}, {Math.round(brush.color[1])}, {Math.round(brush.color[2])}</span>
            </div>
          </div>
        </div>
      </div>

      <div>
        <h4 className="text-xs text-white/50 mb-2">预设颜色</h4>
        <div className="grid grid-cols-6 gap-2">
          {PRESET_COLORS.map((preset, index) => (
            <button
              key={index}
              onClick={() => handlePresetClick(preset.color)}
              className={`
                w-full aspect-square rounded-lg transition-all duration-200
                hover:scale-110 hover:z-10
                ${rgbToHex(brush.color) === rgbToHex(preset.color) 
                  ? 'ring-2 ring-cyan-400 ring-offset-2 ring-offset-[#1a1a2e] scale-110' 
                  : 'hover:ring-2 hover:ring-white/30'}
              `}
              style={{ 
                backgroundColor: `rgb(${preset.color[0]}, ${preset.color[1]}, ${preset.color[2]})`,
                boxShadow: `0 4px 12px rgba(${preset.color[0]}, ${preset.color[1]}, ${preset.color[2]}, 0.3)`
              }}
              title={preset.name}
            />
          ))}
        </div>
      </div>
    </div>
  );
};
