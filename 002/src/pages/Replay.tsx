import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  ChevronLeft,
} from 'lucide-react'
import Scene from '../components/Scene'
import ReplayAnnotationLayer from '../components/ReplayAnnotationLayer'
import type { TimelineEvent, Annotation, ReplaySpeed } from '../../../shared/types'

const SPEEDS: ReplaySpeed[] = [0.5, 1, 2, 4]
const SEEK_THROTTLE_MS = 16

export default function Replay() {
  const { roomId } = useParams<{ roomId: string }>()
  const navigate = useNavigate()

  const [events, setEvents] = useState<TimelineEvent[]>([])
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState<ReplaySpeed>(1)
  const [progress, setProgress] = useState(0)
  const [currentAnnotations, setCurrentAnnotations] = useState<Annotation[]>([])
  const [startTime, setStartTime] = useState(0)
  const [endTime, setEndTime] = useState(0)

  const animFrameRef = useRef<number>(0)
  const lastTickRef = useRef<number>(0)
  const mountedRef = useRef(true)
  const abortRef = useRef<AbortController | null>(null)
  const seekThrottleRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingProgressRef = useRef<number | null>(null)

  const computeAnnotations = useCallback(
    (time: number): Annotation[] => {
      const active: Map<string, Annotation> = new Map()
      for (const ev of events) {
        if (ev.timestamp > time) break
        if (ev.type === 'add') {
          active.set(ev.annotation.id, ev.annotation)
        } else if (ev.type === 'delete') {
          active.delete(ev.annotation.id)
        }
      }
      return Array.from(active.values())
    },
    [events]
  )

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    if (!roomId) return

    if (abortRef.current) {
      abortRef.current.abort()
    }
    const controller = new AbortController()
    abortRef.current = controller

    setEvents([])
    setCurrentAnnotations([])
    setProgress(0)
    setPlaying(false)

    fetch(`/api/rooms/${roomId}/annotations/timeline`, {
      signal: controller.signal,
    })
      .then((r) => r.json())
      .then((data: TimelineEvent[]) => {
        if (!mountedRef.current) return
        setEvents(data)
        if (data.length > 0) {
          const first = data[0].timestamp
          const last = data[data.length - 1].timestamp
          setStartTime(first)
          setEndTime(last || first + 10000)
        }
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          console.error(err)
        }
      })

    return () => {
      controller.abort()
    }
  }, [roomId])

  useEffect(() => {
    if (!playing) {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current)
        animFrameRef.current = 0
      }
      return
    }

    lastTickRef.current = 0

    const loop = (now: number) => {
      if (!mountedRef.current) return

      if (!lastTickRef.current) {
        lastTickRef.current = now
      }
      const delta = (now - lastTickRef.current) * speed
      lastTickRef.current = now

      let shouldStop = false
      setProgress((prev) => {
        const next = prev + delta
        if (next >= endTime - startTime) {
          shouldStop = true
          return endTime - startTime
        }
        return next
      })

      if (shouldStop) {
        setPlaying(false)
        return
      }

      animFrameRef.current = requestAnimationFrame(loop)
    }

    animFrameRef.current = requestAnimationFrame(loop)

    return () => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current)
        animFrameRef.current = 0
      }
    }
  }, [playing, speed, startTime, endTime])

  useEffect(() => {
    if (events.length === 0) return
    const currentTime = startTime + progress
    const annotations = computeAnnotations(currentTime)
    if (mountedRef.current) {
      setCurrentAnnotations(annotations)
    }
  }, [progress, startTime, computeAnnotations, events.length])

  useEffect(() => {
    return () => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current)
        animFrameRef.current = 0
      }
      if (seekThrottleRef.current) {
        clearTimeout(seekThrottleRef.current)
        seekThrottleRef.current = null
      }
      if (abortRef.current) {
        abortRef.current.abort()
        abortRef.current = null
      }
    }
  }, [])

  const handlePlayPause = useCallback(() => {
    if (!playing) {
      lastTickRef.current = 0
      if (progress >= endTime - startTime) {
        setProgress(0)
      }
    }
    setPlaying((p) => !p)
  }, [playing, progress, endTime, startTime])

  const handleSeek = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const val = Number(e.target.value)
      pendingProgressRef.current = val

      if (playing) {
        setPlaying(false)
      }

      if (!seekThrottleRef.current) {
        setProgress(val)
        seekThrottleRef.current = setTimeout(() => {
          seekThrottleRef.current = null
          if (
            pendingProgressRef.current !== null &&
            pendingProgressRef.current !== val
          ) {
            setProgress(pendingProgressRef.current)
            pendingProgressRef.current = null
          }
        }, SEEK_THROTTLE_MS)
      }
    },
    [playing]
  )

  const skipBack = useCallback(
    () => setProgress((p) => Math.max(0, p - 5000)),
    []
  )
  const skipForward = useCallback(
    () => setProgress((p) => Math.min(endTime - startTime, p + 5000)),
    [endTime, startTime]
  )

  const formatTime = useCallback((ms: number) => {
    const s = Math.floor(ms / 1000)
    const m = Math.floor(s / 60)
    const sec = s % 60
    return `${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`
  }, [])

  const duration = endTime - startTime

  const eventList = useMemo(
    () =>
      events.map((ev, i) => ({
        ...ev,
        _key: `${ev.timestamp}-${ev.type}-${ev.annotation.id}-${i}`,
        isAdd: ev.type === 'add',
        relTime: formatTime(ev.timestamp - startTime),
      })),
    [events, startTime, formatTime]
  )

  return (
    <div className="relative w-full h-full overflow-hidden bg-hud-dark">
      <Scene />

      <ReplayAnnotationLayer annotations={currentAnnotations} />

      <div className="absolute top-4 left-4 z-20">
        <button
          onClick={() => navigate(`/room/${roomId}`)}
          className="flex items-center gap-2 px-3 py-1.5 bg-hud-surface/80 backdrop-blur-md border border-hud-border rounded-lg text-xs text-hud-white/70 hover:text-hud-white hover:bg-hud-border/50 transition-all"
        >
          <ChevronLeft size={14} />
          返回审查
        </button>
      </div>

      <div className="absolute bottom-0 left-0 right-0 z-20 bg-hud-dark/95 backdrop-blur-sm border-t border-hud-border">
        <div className="px-6 py-3">
          <div className="flex items-center gap-4 mb-2">
            <span className="text-xs font-mono text-hud-cyan/70">
              {formatTime(progress)}
            </span>
            <input
              type="range"
              min={0}
              max={duration || 1}
              value={progress}
              onChange={handleSeek}
              className="flex-1 h-1 appearance-none bg-hud-border rounded-full outline-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-hud-cyan [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:shadow-[0_0_8px_#00E5FF55]"
            />
            <span className="text-xs font-mono text-hud-white/30">
              {formatTime(duration)}
            </span>
          </div>

          <div className="flex items-center justify-center gap-3">
            <button
              onClick={skipBack}
              className="w-8 h-8 flex items-center justify-center text-hud-white/60 hover:text-hud-white transition-colors"
            >
              <SkipBack size={16} />
            </button>

            <button
              onClick={handlePlayPause}
              className="w-10 h-10 flex items-center justify-center rounded-full bg-hud-cyan/15 border border-hud-cyan/40 text-hud-cyan hover:bg-hud-cyan/25 hover:shadow-[0_0_12px_#00E5FF33] transition-all"
            >
              {playing ? <Pause size={18} /> : <Play size={18} className="ml-0.5" />}
            </button>

            <button
              onClick={skipForward}
              className="w-8 h-8 flex items-center justify-center text-hud-white/60 hover:text-hud-white transition-colors"
            >
              <SkipForward size={16} />
            </button>

            <div className="ml-6 flex items-center gap-1">
              {SPEEDS.map((s) => (
                <button
                  key={s}
                  onClick={() => setSpeed(s)}
                  className={`px-2 py-0.5 text-[10px] font-mono rounded transition-all ${
                    speed === s
                      ? 'bg-hud-cyan/20 text-hud-cyan border border-hud-cyan/40'
                      : 'text-hud-white/30 hover:text-hud-white/60'
                  }`}
                >
                  {s}x
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="px-6 pb-3 max-h-32 overflow-y-auto">
          {eventList.map((ev) => (
            <button
              key={ev._key}
              onClick={() => {
                setProgress(ev.timestamp - startTime)
                setPlaying(false)
              }}
              className="w-full flex items-center gap-3 px-2 py-1 hover:bg-hud-border/30 rounded text-left transition-colors"
            >
              <span className="text-[10px] font-mono text-hud-white/30 w-14 shrink-0">
                {ev.relTime}
              </span>
              <span
                className={`text-[10px] font-mono w-10 shrink-0 ${
                  ev.isAdd ? 'text-green-400' : 'text-red-400'
                }`}
              >
                {ev.isAdd ? '+ADD' : '-DEL'}
              </span>
              <span className="text-[10px] text-hud-white/50 truncate">
                {ev.annotation.userName} · {ev.annotation.type}
                {ev.annotation.text ? ` · "${ev.annotation.text}"` : ''}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
