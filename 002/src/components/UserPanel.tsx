import { Users, Wifi, WifiOff } from 'lucide-react'
import { useCollabStore } from '../stores/collab-store'

export default function UserPanel() {
  const onlineUsers = useCollabStore((s) => s.onlineUsers)
  const connected = useCollabStore((s) => s.connected)

  return (
    <div className="absolute top-4 right-4 z-20 w-56">
      <div className="bg-hud-surface/80 backdrop-blur-md border border-hud-border rounded-xl overflow-hidden shadow-lg shadow-black/30">
        <div className="flex items-center gap-2 px-3 py-2 border-b border-hud-border">
          <Users size={14} className="text-hud-cyan" />
          <span className="text-xs text-hud-white/70 font-mono">
            在线用户 ({onlineUsers.length})
          </span>
          {connected ? (
            <Wifi size={12} className="ml-auto text-green-400" />
          ) : (
            <WifiOff size={12} className="ml-auto text-red-400" />
          )}
        </div>
        <div className="max-h-48 overflow-y-auto">
          {onlineUsers.map((user) => (
            <div
              key={user.id}
              className="flex items-center gap-2 px-3 py-1.5 hover:bg-hud-border/30 transition-colors"
            >
              <div className="w-6 h-6 rounded-full bg-hud-cyan/20 flex items-center justify-center text-[10px] text-hud-cyan font-mono font-bold">
                {user.name.charAt(0).toUpperCase()}
              </div>
              <span className="text-xs text-hud-white/80 truncate">
                {user.name}
              </span>
              <div className="ml-auto w-1.5 h-1.5 rounded-full bg-green-400" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
