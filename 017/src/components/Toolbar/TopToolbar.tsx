import { useState } from 'react';
import { 
  Undo2, Redo2, Trash2, Download, 
  Layers, Palette, Settings, Info,
  ChevronDown
} from 'lucide-react';
import { useCanvasStore } from '@/store/useCanvasStore';

interface TopToolbarProps {
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
  onExport: () => void;
}

export const TopToolbar = ({ onUndo, onRedo, onClear, onExport }: TopToolbarProps) => {
  const { 
    canvas: canvasState, 
    setCurrentLayer, 
    toggleLayerVisibility,
    canUndo, 
    canRedo,
    houdiniSupported
  } = useCanvasStore();
  
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showInfo, setShowInfo] = useState(false);

  const handleExportPNG = () => {
    onExport();
    setShowExportMenu(false);
  };

  return (
    <>
      <div className="absolute top-0 left-0 right-0 h-14 z-50 flex items-center justify-between px-4 bg-[#1a1a2e]/80 backdrop-blur-xl border-b border-white/10">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 mr-4">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-400 to-purple-500 flex items-center justify-center">
              <Palette size={18} className="text-white" />
            </div>
            <div>
              <h1 className="text-sm font-semibold text-white tracking-wide">流体颜料画布</h1>
              <p className="text-[10px] text-white/50">CSS Houdini × LBM Fluid</p>
            </div>
          </div>

          <div className="h-6 w-px bg-white/10 mx-2" />

          <div className="flex items-center gap-1">
            <button
              onClick={onUndo}
              disabled={!canUndo()}
              className={`
                p-2 rounded-lg transition-all duration-200
                ${canUndo() 
                  ? 'text-white/80 hover:bg-white/10 hover:text-white' 
                  : 'text-white/20 cursor-not-allowed'}
              `}
              title="撤销 (Ctrl+Z)"
            >
              <Undo2 size={18} />
            </button>
            <button
              onClick={onRedo}
              disabled={!canRedo()}
              className={`
                p-2 rounded-lg transition-all duration-200
                ${canRedo() 
                  ? 'text-white/80 hover:bg-white/10 hover:text-white' 
                  : 'text-white/20 cursor-not-allowed'}
              `}
              title="重做 (Ctrl+Y)"
            >
              <Redo2 size={18} />
            </button>
          </div>

          <div className="h-6 w-px bg-white/10 mx-2" />

          <button
            onClick={onClear}
            className="p-2 rounded-lg text-white/80 hover:bg-orange-500/20 hover:text-orange-300 transition-all duration-200"
            title="清除画布"
          >
            <Trash2 size={18} />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 px-2 py-1 bg-white/5 rounded-lg border border-white/10">
            <button
              onClick={() => setCurrentLayer('paint')}
              className={`
                flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs transition-all duration-200
                ${canvasState.currentLayer === 'paint'
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-white/60 hover:text-white/90'}
              `}
            >
              <Palette size={14} />
              颜料层
            </button>
            <button
              onClick={() => setCurrentLayer('sketch')}
              className={`
                flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs transition-all duration-200
                ${canvasState.currentLayer === 'sketch'
                  ? 'bg-purple-500/20 text-purple-300'
                  : 'text-white/60 hover:text-white/90'}
              `}
            >
              <Layers size={14} />
              线稿层
            </button>
          </div>

          <button
            onClick={() => toggleLayerVisibility('paint')}
            className={`
              p-2 rounded-lg transition-all duration-200
              ${canvasState.paintLayerVisible
                ? 'text-cyan-400 bg-cyan-500/10'
                : 'text-white/30 hover:text-white/60'}
            `}
            title="切换颜料层可见性"
          >
            <Palette size={16} />
          </button>
          <button
            onClick={() => toggleLayerVisibility('sketch')}
            className={`
              p-2 rounded-lg transition-all duration-200
              ${canvasState.sketchLayerVisible
                ? 'text-purple-400 bg-purple-500/10'
                : 'text-white/30 hover:text-white/60'}
            `}
            title="切换线稿层可见性"
          >
            <Layers size={16} />
          </button>

          <div className="h-6 w-px bg-white/10 mx-2" />

          <div className="relative">
            <button
              onClick={() => setShowExportMenu(!showExportMenu)}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-cyan-500/20 to-purple-500/20 border border-cyan-400/30 text-cyan-300 hover:from-cyan-500/30 hover:to-purple-500/30 transition-all duration-200"
            >
              <Download size={16} />
              <span className="text-sm">导出</span>
              <ChevronDown size={14} className={`transition-transform duration-200 ${showExportMenu ? 'rotate-180' : ''}`} />
            </button>

            {showExportMenu && (
              <div className="absolute right-0 top-full mt-2 w-48 bg-[#1a1a2e]/95 backdrop-blur-xl rounded-xl border border-white/10 shadow-2xl overflow-hidden z-50">
                <button
                  onClick={handleExportPNG}
                  className="w-full flex items-center gap-2 px-4 py-3 text-sm text-white/80 hover:bg-white/10 transition-colors"
                >
                  <Download size={16} />
                  导出为 PNG
                </button>
              </div>
            )}
          </div>

          <button
            onClick={() => setShowInfo(true)}
            className="p-2 rounded-lg text-white/60 hover:text-white hover:bg-white/10 transition-all duration-200"
            title="关于"
          >
            <Info size={18} />
          </button>
        </div>
      </div>

      {showInfo && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="bg-[#1a1a2e] border border-white/10 rounded-2xl p-6 max-w-md w-full mx-4 shadow-2xl">
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-cyan-400 to-purple-500 flex items-center justify-center">
                  <Palette size={24} className="text-white" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-white">流体颜料画布</h2>
                  <p className="text-xs text-white/50">v1.0.0</p>
                </div>
              </div>
              <button
                onClick={() => setShowInfo(false)}
                className="text-white/50 hover:text-white transition-colors"
              >
                ✕
              </button>
            </div>
            
            <div className="space-y-4 text-sm text-white/70">
              <p>
                基于 <span className="text-cyan-400 font-medium">CSS Houdini Paint API</span> 和 
                <span className="text-purple-400 font-medium"> Web Worker</span> 构建的实时流体颜料扩散画布。
              </p>
              
              <div className="p-3 bg-white/5 rounded-xl border border-white/10 space-y-2">
                <p className="text-xs text-white/50">技术亮点</p>
                <ul className="space-y-1 text-xs">
                  <li className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
                    Lattice Boltzmann Method (LBM) 流体模拟
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-purple-400" />
                    CSS Houdini 自定义画笔渲染
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-green-400" />
                    Web Worker 后台计算，不阻塞主线程
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-orange-400" />
                    颜料层与线稿层分离架构
                  </li>
                </ul>
              </div>

              {!houdiniSupported && (
                <div className="p-3 bg-orange-500/10 border border-orange-400/30 rounded-xl">
                  <p className="text-xs text-orange-300">
                    ⚠️ 当前浏览器不支持 CSS Houdini Paint API，已降级为 Canvas 2D 渲染。
                    建议使用 Chrome/Edge 浏览器获得最佳体验。
                  </p>
                </div>
              )}

              <div className="text-xs text-white/40">
                快捷键：Ctrl+Z 撤销 | Ctrl+Y 重做
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
