import { useState, useCallback, useRef, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { v4 as uuid } from 'uuid'
import { History } from 'lucide-react'
import Scene from '../components/Scene'
import AnnotationLayer from '../components/AnnotationLayer'
import Toolbar from '../components/Toolbar'
import UserPanel from '../components/UserPanel'
import StatusBar from '../components/StatusBar'
import { useCollabStore } from '../stores/collab-store'
import { useWebSocket } from '../hooks/useWebSocket'
import type { Annotation } from '../../../shared/types'

export default function ReviewRoom() {
  const { roomId: urlRoomId } = useParams<{ roomId: string }>()
  const navigate = useNavigate()
  const roomId = useCollabStore((s) => s.roomId) || urlRoomId || ''
  const userId = useCollabStore((s) => s.userId)
  const userName = useCollabStore((s) => s.userName)
  const activeTool = useCollabStore((s) => s.activeTool)
  const annotations = useCollabStore((s) => s.annotations)

  const { sendAnnotation, deleteAnnotation, sendCursorMove } = useWebSocket(
    roomId,
    userId,
    userName
  )

  const [drawing, setDrawing] = useState(false)
  const [drawStart, setDrawStart] = useState<{ x: number; y: number } | null>(null)
  const [drawEnd, setDrawEnd] = useState<{ x: number; y: number } | null>(null)
  const [textInput, setTextInput] = useState<{
    x: number
    y: number
    visible: boolean
  }>({ x: 0, y: 0, visible: false })
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (textInput.visible && inputRef.current) {
      inputRef.current.focus()
    }
  }, [textInput.visible])

  const getScreenPos = useCallback((e: React.MouseEvent) => {
    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect) return { x: 0, y: 0 }
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }, [])

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (activeTool === 'select') return

      const pos = getScreenPos(e)

      if (activeTool === 'delete') {
        const clicked = annotations.find((a) => {
          if (a.deletedAt) return false
          const ax = a.position.x
          const ay = a.position.y
          const dist = Math.sqrt((ax - pos.x) ** 2 + (ay - pos.y) ** 2)
          return dist < 30
        })
        if (clicked) {
          deleteAnnotation(clicked.id)
        }
        return
      }

      if (activeTool === 'text') {
        setTextInput({ x: pos.x, y: pos.y, visible: true })
        return
      }

      setDrawing(true)
      setDrawStart(pos)
      setDrawEnd(pos)
    },
    [activeTool, annotations, deleteAnnotation, getScreenPos]
  )

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      sendCursorMove(e.clientX, e.clientY)
      if (drawing && drawStart) {
        setDrawEnd(getScreenPos(e))
      }
    },
    [drawing, drawStart, getScreenPos, sendCursorMove]
  )

  const handleMouseUp = useCallback(() => {
    if (!drawing || !drawStart || !drawEnd) {
      setDrawing(false)
      return
    }

    const dx = drawEnd.x - drawStart.x
    const dy = drawEnd.y - drawStart.y
    const dist = Math.sqrt(dx * dx + dy * dy)

    if (dist < 5) {
      setDrawing(false)
      setDrawStart(null)
      setDrawEnd(null)
      return
    }

    const annotation: Annotation = {
      id: uuid(),
      type: activeTool as 'arrow' | 'rect',
      roomId,
      userId,
      userName,
      position: { x: drawStart.x, y: drawStart.y, z: 0 },
      endPosition: { x: drawEnd.x, y: drawEnd.y, z: 0 },
      color: activeTool === 'arrow' ? '#00E5FF' : '#FF6B35',
      createdAt: Date.now(),
    }

    sendAnnotation(annotation)
    setDrawing(false)
    setDrawStart(null)
    setDrawEnd(null)
  }, [drawing, drawStart, drawEnd, activeTool, roomId, userId, userName, sendAnnotation])

  const handleTextSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault()
      if (!textInput.visible) return
      const input = inputRef.current
      if (!input || !input.value.trim()) {
        setTextInput({ x: 0, y: 0, visible: false })
        return
      }

      const annotation: Annotation = {
        id: uuid(),
        type: 'text',
        roomId,
        userId,
        userName,
        position: { x: textInput.x, y: textInput.y, z: 0 },
        text: input.value.trim(),
        color: '#E8ECF1',
        createdAt: Date.now(),
      }

      sendAnnotation(annotation)
      input.value = ''
      setTextInput({ x: 0, y: 0, visible: false })
    },
    [textInput, roomId, userId, userName, sendAnnotation]
  )

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full overflow-hidden bg-hud-dark"
      style={{ cursor: activeTool === 'select' ? 'default' : 'crosshair' }}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
    >
      <Scene />

      <AnnotationLayer />

      {drawing && drawStart && drawEnd && (
        <svg className="absolute inset-0 w-full h-full pointer-events-none" style={{ zIndex: 11 }}>
          {activeTool === 'arrow' && (
            <line
              x1={drawStart.x}
              y1={drawStart.y}
              x2={drawEnd.x}
              y2={drawEnd.y}
              stroke="#00E5FF"
              strokeWidth={3}
              strokeDasharray="6 3"
              opacity={0.7}
            />
          )}
          {activeTool === 'rect' && (
            <rect
              x={Math.min(drawStart.x, drawEnd.x)}
              y={Math.min(drawStart.y, drawEnd.y)}
              width={Math.abs(drawEnd.x - drawStart.x)}
              height={Math.abs(drawEnd.y - drawStart.y)}
              fill="#FF6B3515"
              stroke="#FF6B35"
              strokeWidth={2}
              strokeDasharray="6 3"
              rx={4}
              opacity={0.7}
            />
          )}
        </svg>
      )}

      {textInput.visible && (
        <form
          onSubmit={handleTextSubmit}
          className="absolute z-30"
          style={{ left: textInput.x, top: textInput.y - 16 }}
        >
          <input
            ref={inputRef}
            type="text"
            placeholder="输入标注文字..."
            className="bg-hud-dark border border-hud-cyan rounded px-2 py-1 text-xs text-hud-white outline-none focus:shadow-[0_0_8px_#00E5FF44] font-sans w-48"
            onBlur={() => setTextInput({ x: 0, y: 0, visible: false })}
          />
        </form>
      )}

      <Toolbar />
      <UserPanel />
      <StatusBar />

      <div className="absolute top-4 left-20 z-20">
        <button
          onClick={() => navigate(`/room/${roomId}/replay`)}
          className="flex items-center gap-2 px-3 py-1.5 bg-hud-surface/80 backdrop-blur-md border border-hud-border rounded-lg text-xs text-hud-white/60 hover:text-hud-cyan hover:border-hud-cyan/30 transition-all"
        >
          <History size={14} />
          时间轴回放
        </button>
      </div>
    </div>
  )
}
