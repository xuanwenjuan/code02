import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { v4 as uuid } from 'uuid'
import { Box, ArrowRight, Zap } from 'lucide-react'
import { useCollabStore } from '../stores/collab-store'

export default function Lobby() {
  const navigate = useNavigate()
  const [roomId, setRoomId] = useState('')
  const [userName, setUserName] = useState('')

  const setRoom = useCollabStore((s) => s.setRoom)

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault()
    if (!roomId.trim() || !userName.trim()) return

    const userId = uuid()
    setRoom(roomId.trim(), userId, userName.trim())
    navigate(`/room/${roomId.trim()}`)
  }

  const handleQuickJoin = () => {
    const quickName = `User-${Math.floor(Math.random() * 9000 + 1000)}`
    const quickRoom = 'demo-room'
    const userId = uuid()
    setRoom(quickRoom, userId, quickName)
    navigate(`/room/${quickRoom}`)
  }

  return (
    <div className="min-h-screen bg-hud-dark flex items-center justify-center relative overflow-hidden">
      <div className="absolute inset-0 bg-gradient-radial from-hud-cyan/5 via-transparent to-transparent" />
      <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-hud-cyan/5 rounded-full blur-[120px] animate-glow-pulse" />
      <div className="absolute bottom-1/4 right-1/4 w-64 h-64 bg-hud-orange/5 rounded-full blur-[100px]" />

      <div className="relative z-10 w-full max-w-md px-6">
        <div className="bg-hud-surface/60 backdrop-blur-xl border border-hud-border rounded-2xl p-8 shadow-2xl shadow-black/40">
          <div className="flex items-center gap-3 mb-8">
            <div className="w-12 h-12 rounded-xl bg-hud-cyan/10 border border-hud-cyan/30 flex items-center justify-center">
              <Box size={24} className="text-hud-cyan" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-hud-white tracking-tight">
                3D 协同审查
              </h1>
              <p className="text-xs text-hud-white/40 font-mono">
                WebTransport + QUIC
              </p>
            </div>
          </div>

          <form onSubmit={handleJoin} className="space-y-4">
            <div>
              <label className="block text-xs text-hud-white/50 mb-1.5 font-mono">
                房间号
              </label>
              <input
                type="text"
                value={roomId}
                onChange={(e) => setRoomId(e.target.value)}
                placeholder="输入房间号或使用默认房间"
                className="w-full bg-hud-dark/80 border border-hud-border rounded-lg px-4 py-2.5 text-sm text-hud-white placeholder:text-hud-white/20 outline-none focus:border-hud-cyan/50 focus:shadow-[0_0_12px_#00E5FF22] transition-all font-mono"
              />
            </div>

            <div>
              <label className="block text-xs text-hud-white/50 mb-1.5 font-mono">
                用户名
              </label>
              <input
                type="text"
                value={userName}
                onChange={(e) => setUserName(e.target.value)}
                placeholder="输入你的名字"
                className="w-full bg-hud-dark/80 border border-hud-border rounded-lg px-4 py-2.5 text-sm text-hud-white placeholder:text-hud-white/20 outline-none focus:border-hud-cyan/50 focus:shadow-[0_0_12px_#00E5FF22] transition-all"
              />
            </div>

            <button
              type="submit"
              disabled={!roomId.trim() || !userName.trim()}
              className="w-full bg-hud-cyan/15 border border-hud-cyan/40 text-hud-cyan rounded-lg py-2.5 text-sm font-medium hover:bg-hud-cyan/25 hover:shadow-[0_0_16px_#00E5FF33] transition-all disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              加入房间
              <ArrowRight size={16} />
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-hud-border/50">
            <button
              onClick={handleQuickJoin}
              className="w-full flex items-center justify-center gap-2 text-xs text-hud-white/40 hover:text-hud-white/70 transition-colors py-2"
            >
              <Zap size={14} />
              快速加入演示房间
            </button>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-center gap-6 text-[10px] text-hud-white/20 font-mono">
          <span>Three.js</span>
          <span className="w-1 h-1 rounded-full bg-hud-white/20" />
          <span>WebTransport</span>
          <span className="w-1 h-1 rounded-full bg-hud-white/20" />
          <span>QUIC</span>
          <span className="w-1 h-1 rounded-full bg-hud-white/20" />
          <span>实时同步</span>
        </div>
      </div>
    </div>
  )
}
