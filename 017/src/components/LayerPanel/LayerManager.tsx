import { Layers, Palette, Eye, EyeOff, ChevronUp, ChevronDown } from 'lucide-react';
import { useCanvasStore } from '@/store/useCanvasStore';

export const LayerManager = () => {
  const { canvas, setCurrentLayer, toggleLayerVisibility } = useCanvasStore();

  const layers = [
    {
      id: 'sketch' as const,
      name: '线稿层',
      icon: Layers,
      color: 'purple',
      visible: canvas.sketchLayerVisible,
      active: canvas.currentLayer === 'sketch'
    },
    {
      id: 'paint' as const,
      name: '颜料层',
      icon: Palette,
      color: 'cyan',
      visible: canvas.paintLayerVisible,
      active: canvas.currentLayer === 'paint'
    }
  ];

  const colorClasses = {
    purple: {
      active: 'bg-purple-500/20 border-purple-400/40 text-purple-300',
      icon: 'text-purple-400',
      glow: 'shadow-[0_0_20px_rgba(168,85,247,0.3)]'
    },
    cyan: {
      active: 'bg-cyan-500/20 border-cyan-400/40 text-cyan-300',
      icon: 'text-cyan-400',
      glow: 'shadow-[0_0_20px_rgba(34,211,238,0.3)]'
    }
  };

  return (
    <div className="space-y-4">
      <h3 className="text-sm font-medium text-white/90 tracking-wide flex items-center gap-2">
        <Layers size={16} className="text-white/60" />
        图层管理
      </h3>

      <div className="space-y-2">
        {layers.slice().reverse().map((layer, index) => {
          const Icon = layer.icon;
          const colors = colorClasses[layer.color as keyof typeof colorClasses];
          
          return (
            <div
              key={layer.id}
              onClick={() => setCurrentLayer(layer.id)}
              className={`
                relative p-3 rounded-xl border cursor-pointer
                transition-all duration-300 group
                ${layer.active 
                  ? `${colors.active} ${colors.glow}` 
                  : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10'}
              `}
            >
              <div className="flex items-center gap-3">
                <div className={`
                  w-10 h-10 rounded-lg flex items-center justify-center
                  ${layer.active ? 'bg-white/10' : 'bg-white/5'}
                `}>
                  <Icon size={20} className={layer.active ? colors.icon : 'text-white/40'} />
                </div>
                
                <div className="flex-1">
                  <p className="text-sm font-medium">{layer.name}</p>
                  <p className="text-[10px] text-white/40">
                    {layer.id === 'paint' ? '流体颜料层' : '普通绘图层'}
                  </p>
                </div>

                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleLayerVisibility(layer.id);
                  }}
                  className={`
                    p-2 rounded-lg transition-all duration-200
                    ${layer.visible 
                      ? 'text-white/80 hover:bg-white/10' 
                      : 'text-white/20 hover:text-white/40 hover:bg-white/5'}
                  `}
                >
                  {layer.visible ? <Eye size={16} /> : <EyeOff size={16} />}
                </button>
              </div>

              {layer.active && (
                <div className={`
                  absolute left-0 top-1/2 -translate-y-1/2 w-1 h-8 rounded-r-full
                  ${layer.color === 'purple' ? 'bg-purple-400' : 'bg-cyan-400'}
                `} />
              )}
            </div>
          );
        })}
      </div>

      <div className="p-3 bg-white/5 rounded-xl border border-white/10">
        <h4 className="text-xs text-white/50 mb-2">图层顺序</h4>
        <div className="space-y-1">
          {layers.slice().reverse().map((layer, index) => (
            <div key={layer.id} className="flex items-center gap-2 text-xs text-white/40">
              <span className="w-4">{index === 0 ? <ChevronUp size={12} /> : <ChevronDown size={12} />}</span>
              <span>{layer.name}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
