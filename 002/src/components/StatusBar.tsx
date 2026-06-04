import { Wifi, WifiOff, Clock, Radio } from 'lucide-react'
import { useCollabStore } from '../stores/collab-store'

export default function StatusBar() {
  const connected = useCollabStore((s) => s.connected)
  const latency = useCollabStore((s) => s.latency)
  const roomId = useCollabStore((s) => s.roomId)
  const onlineUsers = useCollabStore((s) => s.onlineUsers)

  return (
    <div className="absolute bottom-0 left-0 right-0 z-20 h-8 bg-hud-dark/90 backdrop-blur-sm border-t border-hud-border flex items-center px-4 gap-6">
      <div className="flex items-center gap-1.5">
        {connected ? (
          <Wifi size={12} className="text-green-400" />
        ) : (
          <WifiOff size={12} className="text-red-400" />
        )}
        <span className="text-[10px] text-hud-white/50 font-mono">
          {connected ? 'QUIC Connected' : 'Disconnected'}
        </span>
      </div>

      <div className="flex items-center gap-1.5">
        <Clock size={12} className="text-hud-cyan/60" />
        <span className="text-[10px] text-hud-white/50 font-mono">
          {latency}ms
        </span>
      </div>

      <div className="flex items-center gap-1.5">
        <Radio size={12} className="text-hud-cyan/60" />
        <span className="text-[10px] text-hud-white/50 font-mono">
          WebTransport/QUIC
        </span>
      </div>

      <div className="ml-auto flex items-center gap-1.5">
        <span className="text-[10px] text-hud-white/30 font-mono">
          Room: {roomId}
        </span>
        <span className="text-[10px] text-hud-white/30 font-mono">
          Users: {onlineUsers.length}
        </span>
      </div>
    </div>
  )
}
