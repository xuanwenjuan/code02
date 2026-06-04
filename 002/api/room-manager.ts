import { WebSocket } from 'ws'
import { v4 as uuid } from 'uuid'
import type { Annotation, OnlineUser, WSMessage, BatchPayload } from '../../shared/types.js'
import * as db from './db.js'

const BATCH_WINDOW_MS = 16
const CURSOR_MERGE_MS = 33
const MAX_BATCH_SIZE = 50

interface QueuedMessage {
  msg: WSMessage
  priority: number
  excludeUserId?: string
}

interface Room {
  id: string
  name: string
  modelUrl: string
  users: Map<string, { ws: WebSocket; user: OnlineUser; cursorBuffer?: { x: number; y: number; pending: boolean } }>
  messageQueue: QueuedMessage[]
  batchTimer: ReturnType<typeof setTimeout> | null
  cursorTimer: ReturnType<typeof setTimeout> | null
  lastCursorSent: number
}

const rooms = new Map<string, Room>()
let globalSeq = 0
let batchIdCounter = 0

function getPriority(type: string): number {
  switch (type) {
    case 'annotation_add':
    case 'annotation_delete':
      return 0
    case 'user_join':
    case 'user_leave':
      return 1
    case 'cursor_move':
      return 2
    case 'sync_state':
    case 'pong':
      return 3
    default:
      return 4
  }
}

function nextSeq(): number {
  return ++globalSeq
}

function getOrCreateRoom(roomId: string): Room {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, {
      id: roomId,
      name: roomId,
      modelUrl: '/models/demo.glb',
      users: new Map(),
      messageQueue: [],
      batchTimer: null,
      cursorTimer: null,
      lastCursorSent: 0,
    })
  }
  return rooms.get(roomId)!
}

function flushBatch(room: Room) {
  room.batchTimer = null

  if (room.messageQueue.length === 0) return

  room.messageQueue.sort((a, b) => a.priority - b.priority)

  const messagesToSend: WSMessage[] = []
  const excludedUsersMap = new Map<string, Set<string>>()

  for (const qm of room.messageQueue) {
    messagesToSend.push(qm.msg)

    if (qm.excludeUserId) {
      for (const uid of room.users.keys()) {
        if (uid !== qm.excludeUserId) {
          if (!excludedUsersMap.has(uid)) {
            excludedUsersMap.set(uid, new Set())
          }
          excludedUsersMap.get(uid)!.add(qm.msg.id!)
        }
      }
    }

    if (messagesToSend.length >= MAX_BATCH_SIZE) break
  }

  room.messageQueue = room.messageQueue.slice(messagesToSend.length)

  if (messagesToSend.length === 1) {
    const msg = messagesToSend[0]
    const data = JSON.stringify(msg)
    const excludeId = excludedUsersMap.size > 0
      ? Array.from(excludedUsersMap.keys()).find((uid) => excludedUsersMap.get(uid)!.has(msg.id!))
      : undefined

    for (const [uid, { ws }] of room.users) {
      if (uid === excludeId) continue
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(data)
      }
    }
  } else {
    const batchMsg: WSMessage = {
      type: 'batch',
      payload: {
        messages: messagesToSend,
        batchId: ++batchIdCounter,
      } as BatchPayload,
      timestamp: Date.now(),
      userId: 'server',
      seq: nextSeq(),
    }

    const fullData = JSON.stringify(batchMsg)

    for (const [uid, { ws }] of room.users) {
      if (ws.readyState === WebSocket.OPEN) {
        const excluded = excludedUsersMap.get(uid)
        if (excluded && excluded.size > 0) {
          const filtered = {
            ...batchMsg,
            payload: {
              ...(batchMsg.payload as BatchPayload),
              messages: messagesToSend.filter((m) => !excluded.has(m.id!)),
            },
          }
          ws.send(JSON.stringify(filtered))
        } else {
          ws.send(fullData)
        }
      }
    }
  }

  if (room.messageQueue.length > 0) {
    scheduleBatch(room)
  }
}

function scheduleBatch(room: Room) {
  if (room.batchTimer) return
  room.batchTimer = setTimeout(() => flushBatch(room), BATCH_WINDOW_MS)
}

function enqueueMessage(room: Room, message: WSMessage, excludeUserId?: string) {
  message.seq = nextSeq()
  message.id = message.id || uuid()

  room.messageQueue.push({
    msg: message,
    priority: getPriority(message.type),
    excludeUserId,
  })

  scheduleBatch(room)
}

function flushCursorBuffer(room: Room) {
  room.cursorTimer = null
  const now = Date.now()
  if (now - room.lastCursorSent < CURSOR_MERGE_MS) {
    scheduleCursorFlush(room)
    return
  }
  room.lastCursorSent = now

  const toSend: { userId: string; x: number; y: number }[] = []
  for (const [uid, userState] of room.users) {
    if (userState.cursorBuffer?.pending) {
      toSend.push({
        userId: uid,
        x: userState.cursorBuffer.x,
        y: userState.cursorBuffer.y,
      })
      userState.cursorBuffer.pending = false
    }
  }

  for (const cursor of toSend) {
    for (const [uid, { ws }] of room.users) {
      if (uid === cursor.userId) continue
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'cursor_move',
            payload: cursor,
            timestamp: Date.now(),
            userId: cursor.userId,
            seq: nextSeq(),
            id: uuid(),
          })
        )
      }
    }
  }

  let hasPending = false
  for (const userState of room.users.values()) {
    if (userState.cursorBuffer?.pending) {
      hasPending = true
      break
    }
  }
  if (hasPending) {
    scheduleCursorFlush(room)
  }
}

function scheduleCursorFlush(room: Room) {
  if (room.cursorTimer) return
  room.cursorTimer = setTimeout(() => flushCursorBuffer(room), CURSOR_MERGE_MS)
}

function broadcastCursor(room: Room, userId: string, x: number, y: number) {
  const userState = room.users.get(userId)
  if (!userState) return

  if (!userState.cursorBuffer) {
    userState.cursorBuffer = { x, y, pending: true }
  } else {
    userState.cursorBuffer.x = x
    userState.cursorBuffer.y = y
    userState.cursorBuffer.pending = true
  }

  scheduleCursorFlush(room)
}

export function handleConnection(ws: WebSocket, roomId: string, userId: string, userName: string) {
  const room = getOrCreateRoom(roomId)
  const onlineUser: OnlineUser = { id: userId, name: userName }

  room.users.set(userId, { ws, user: onlineUser })

  const existingAnnotations = db.getAnnotationsByRoom(roomId)
  const syncMsg: WSMessage = {
    type: 'sync_state',
    payload: {
      roomId,
      roomName: room.name,
      modelUrl: room.modelUrl,
      annotations: existingAnnotations,
      users: Array.from(room.users.values()).map((u) => u.user),
      startSeq: globalSeq,
    },
    timestamp: Date.now(),
    userId: 'server',
    seq: nextSeq(),
    id: uuid(),
  }
  ws.send(JSON.stringify(syncMsg))

  const joinMsg: WSMessage = {
    type: 'user_join',
    payload: onlineUser,
    timestamp: Date.now(),
    userId,
    id: uuid(),
  }
  enqueueMessage(room, joinMsg, userId)

  ws.on('message', (raw) => {
    try {
      const msg: WSMessage = JSON.parse(raw.toString())

      switch (msg.type) {
        case 'annotation_add': {
          const annotation = msg.payload as Annotation
          annotation.roomId = roomId
          annotation.userId = userId
          annotation.userName = userName
          annotation.createdAt = Date.now()
          db.addAnnotation(annotation)
          enqueueMessage(
            room,
            {
              type: 'annotation_add',
              payload: annotation,
              timestamp: Date.now(),
              userId,
              id: annotation.id,
            },
            userId
          )
          break
        }
        case 'annotation_delete': {
          const { id } = msg.payload as { id: string }
          const deleted = db.deleteAnnotation(id)
          if (deleted) {
            enqueueMessage(
              room,
              {
                type: 'annotation_delete',
                payload: { id, deletedAt: deleted.deletedAt },
                timestamp: Date.now(),
                userId,
                id: uuid(),
              }
            )
          }
          break
        }
        case 'cursor_move': {
          const { x, y } = msg.payload as { x: number; y: number }
          broadcastCursor(room, userId, x, y)
          break
        }
        case 'ping': {
          const pongMsg: WSMessage = {
            type: 'pong',
            payload: { serverTime: Date.now(), ...(msg.payload as object) },
            timestamp: Date.now(),
            userId: 'server',
            seq: nextSeq(),
            id: uuid(),
          }
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(pongMsg))
          }
          break
        }
      }
    } catch (err) {
      console.error('Failed to handle message:', err)
    }
  })

  ws.on('close', () => {
    room.users.delete(userId)
    enqueueMessage(room, {
      type: 'user_leave',
      payload: { id: userId },
      timestamp: Date.now(),
      userId,
      id: uuid(),
    })
    if (room.users.size === 0) {
      if (room.batchTimer) clearTimeout(room.batchTimer)
      if (room.cursorTimer) clearTimeout(room.cursorTimer)
      rooms.delete(roomId)
    }
  })

  ws.on('error', (err) => {
    console.error('WebSocket error:', err)
    room.users.delete(userId)
  })
}

export function getRoomUsers(roomId: string): OnlineUser[] {
  const room = rooms.get(roomId)
  if (!room) return []
  return Array.from(room.users.values()).map((u) => u.user)
}

export { uuid }
