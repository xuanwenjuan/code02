import {
  MousePointer2,
  MoveUpRight,
  Square,
  Type,
  Trash2,
} from 'lucide-react'
import { useCollabStore } from '../stores/collab-store'
import type { ToolType } from '../../../shared/types'

const tools: { type: ToolType; icon: typeof MousePointer2; label: string }[] = [
  { type: 'select', icon: MousePointer2, label: '选择' },
  { type: 'arrow', icon: MoveUpRight, label: '箭头标注' },
  { type: 'rect', icon: Square, label: '矩形标注' },
  { type: 'text', icon: Type, label: '文字标注' },
  { type: 'delete', icon: Trash2, label: '删除标注' },
]

export default function Toolbar() {
  const activeTool = useCollabStore((s) => s.activeTool)
  const setActiveTool = useCollabStore((s) => s.setActiveTool)

  return (
    <div className="absolute left-4 top-1/2 -translate-y-1/2 z-20 flex flex-col gap-2 bg-hud-surface/80 backdrop-blur-md border border-hud-border rounded-xl p-2 shadow-lg shadow-black/30">
      {tools.map(({ type, icon: Icon, label }) => (
        <button
          key={type}
          onClick={() => setActiveTool(type)}
          className={`relative w-10 h-10 flex items-center justify-center rounded-lg transition-all duration-200 group ${
            activeTool === type
              ? 'bg-hud-cyan/20 text-hud-cyan shadow-[0_0_10px_#00E5FF33]'
              : 'text-hud-white/60 hover:text-hud-white hover:bg-hud-border/50'
          }`}
          title={label}
        >
          <Icon size={18} strokeWidth={1.8} />
          {activeTool === type && (
            <div className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-5 bg-hud-cyan rounded-full" />
          )}
          <div className="absolute left-full ml-3 px-2 py-1 bg-hud-dark border border-hud-border rounded text-xs text-hud-white whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
            {label}
          </div>
        </button>
      ))}
    </div>
  )
}
