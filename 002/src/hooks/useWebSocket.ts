import { useRef, useEffect, useCallback } from 'react'
import { useCollabStore } from '../stores/collab-store'
import type { WSMessage, Annotation, BatchPayload } from '../../../shared/types'

const JITTER_BUFFER_MS = 32
const CURSOR_SEND_MS = 33
const MAX_BUFFER_SIZE = 100
const SEQ_GAP_THRESHOLD = 5

export function useWebSocket(roomId: string, userId: string, userName: string) {
  const wsRef = useRef<WebSocket | null>(null)
  const pingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const reconnectAttemptsRef = useRef(0)

  const messageBuffer = useRef<Map<number, WSMessage>>(new Map())
  const processedIds = useRef<Set<string>>(new Set())
  const lastProcessedSeq = useRef<number>(0)
  const jitterTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const startSeq = useRef<number>(0)

  const cursorBuffer = useRef<{ x: number; y: number; pending: boolean } | null>(null)
  const cursorSendTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const processMessage = useCallback((msg: WSMessage) => {
    if (msg.id && processedIds.current.has(msg.id)) {
      return
    }
    if (msg.id) {
      processedIds.current.add(msg.id)
      if (processedIds.current.size > 1000) {
        processedIds.current.clear()
      }
    }

    if (msg.seq !== undefined && msg.seq > lastProcessedSeq.current) {
      lastProcessedSeq.current = msg.seq
    }

    if (msg.type === 'batch') {
      const payload = msg.payload as BatchPayload
      for (const subMsg of payload.messages) {
        processMessage(subMsg)
      }
      return
    }

    if (msg.type === 'pong') {
      const { sendTime } = msg.payload as { sendTime: number }
      useCollabStore.getState().setLatency(Date.now() - sendTime)
      return
    }

    useCollabStore.getState().handleWSMessage(msg)
  }, [])

  const flushBuffer = useCallback(() => {
    jitterTimer.current = null

    const buffered = Array.from(messageBuffer.current.entries())
    buffered.sort((a, b) => a[0] - b[0])

    for (const [seq, msg] of buffered) {
      if (seq <= lastProcessedSeq.current + SEQ_GAP_THRESHOLD) {
        processMessage(msg)
        messageBuffer.current.delete(seq)
      } else {
        break
      }
    }

    if (messageBuffer.current.size > MAX_BUFFER_SIZE) {
      const remaining = Array.from(messageBuffer.current.entries())
      remaining.sort((a, b) => a[0] - b[0])
      const toProcess = remaining.slice(0, remaining.length - MAX_BUFFER_SIZE)
      for (const [seq, msg] of toProcess) {
        processMessage(msg)
        messageBuffer.current.delete(seq)
      }
    }
  }, [processMessage])

  const scheduleFlush = useCallback(() => {
    if (jitterTimer.current) return
    jitterTimer.current = setTimeout(flushBuffer, JITTER_BUFFER_MS)
  }, [flushBuffer])

  const enqueueMessage = useCallback((msg: WSMessage) => {
    if (msg.seq !== undefined) {
      if (msg.seq <= lastProcessedSeq.current) {
        processMessage(msg)
        return
      }

      if (msg.seq === lastProcessedSeq.current + 1) {
        processMessage(msg)
        let nextSeq = msg.seq + 1
        while (messageBuffer.current.has(nextSeq)) {
          const nextMsg = messageBuffer.current.get(nextSeq)!
          messageBuffer.current.delete(nextSeq)
          processMessage(nextMsg)
          nextSeq++
        }
      } else {
        messageBuffer.current.set(msg.seq, msg)
        scheduleFlush()
      }
    } else {
      processMessage(msg)
    }
  }, [processMessage, scheduleFlush])

  const sendCursorNow = useCallback(() => {
    cursorSendTimer.current = null
    if (!cursorBuffer.current?.pending) return
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return

    const { x, y } = cursorBuffer.current
    cursorBuffer.current.pending = false

    wsRef.current.send(JSON.stringify({
      type: 'cursor_move',
      payload: { userId, x, y },
      timestamp: Date.now(),
      userId,
    }))
  }, [userId])

  const scheduleCursorSend = useCallback(() => {
    if (cursorSendTimer.current) return
    cursorSendTimer.current = setTimeout(sendCursorNow, CURSOR_SEND_MS)
  }, [sendCursorNow])

  const connect = useCallback(() => {
    if (!roomId || !userId) return

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const host = window.location.hostname
    const port = '3001'
    const url = `${protocol}//${host}:${port}/ws?roomId=${encodeURIComponent(roomId)}&userId=${encodeURIComponent(userId)}&userName=${encodeURIComponent(userName)}`

    const ws = new WebSocket(url)
    wsRef.current = ws

    ws.onopen = () => {
      useCollabStore.getState().setConnected(true)
      reconnectAttemptsRef.current = 0

      pingIntervalRef.current = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          const sendTime = Date.now()
          ws.send(JSON.stringify({
            type: 'ping',
            payload: { sendTime },
            timestamp: sendTime,
            userId,
          }))
        }
      }, 5000)
    }

    ws.onmessage = (event) => {
      try {
        const msg: WSMessage = JSON.parse(event.data)

        if (msg.type === 'sync_state') {
          const payload = msg.payload as { startSeq?: number }
          if (payload.startSeq !== undefined) {
            startSeq.current = payload.startSeq
            lastProcessedSeq.current = payload.startSeq
            messageBuffer.current.clear()
          }
        }

        enqueueMessage(msg)
      } catch (err) {
        console.error('WS parse error:', err)
      }
    }

    ws.onclose = () => {
      useCollabStore.getState().setConnected(false)
      if (pingIntervalRef.current) clearInterval(pingIntervalRef.current)
      if (jitterTimer.current) clearTimeout(jitterTimer.current)
      if (cursorSendTimer.current) clearTimeout(cursorSendTimer.current)

      const delay = Math.min(1000 * Math.pow(2, reconnectAttemptsRef.current), 30000)
      reconnectAttemptsRef.current++
      reconnectTimeoutRef.current = setTimeout(connect, delay)
    }

    ws.onerror = () => {
      ws.close()
    }
  }, [roomId, userId, userName, enqueueMessage])

  const disconnect = useCallback(() => {
    if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current)
    if (pingIntervalRef.current) clearInterval(pingIntervalRef.current)
    if (jitterTimer.current) clearTimeout(jitterTimer.current)
    if (cursorSendTimer.current) clearTimeout(cursorSendTimer.current)
    if (wsRef.current) {
      wsRef.current.onclose = null
      wsRef.current.close()
    }
    useCollabStore.getState().setConnected(false)
  }, [])

  const send = useCallback((msg: WSMessage) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg))
    }
  }, [])

  const sendAnnotation = useCallback((annotation: Annotation) => {
    send({
      type: 'annotation_add',
      payload: annotation,
      timestamp: Date.now(),
      userId,
    })
    useCollabStore.getState().addAnnotation(annotation)
  }, [send, userId])

  const deleteAnnotationById = useCallback((id: string) => {
    send({
      type: 'annotation_delete',
      payload: { id },
      timestamp: Date.now(),
      userId,
    })
    useCollabStore.getState().deleteAnnotation(id)
  }, [send, userId])

  const sendCursorMove = useCallback((x: number, y: number) => {
    if (!cursorBuffer.current) {
      cursorBuffer.current = { x, y, pending: true }
    } else {
      cursorBuffer.current.x = x
      cursorBuffer.current.y = y
      cursorBuffer.current.pending = true
    }
    scheduleCursorSend()
  }, [scheduleCursorSend])

  useEffect(() => {
    connect()
    return () => disconnect()
  }, [connect, disconnect])

  return { send, sendAnnotation, deleteAnnotation: deleteAnnotationById, sendCursorMove, disconnect }
}
