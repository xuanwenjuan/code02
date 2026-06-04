import jwt from 'jsonwebtoken'
import { WebSocketServer, WebSocket } from 'ws'
import type { Server } from 'http'

interface ClientInfo {
  ws: WebSocket
  userId: string
}

const JWT_SECRET = process.env.JWT_SECRET || 'opfs-doc-sync-secret-2024'
const clients = new Map<WebSocket, ClientInfo>()

export function initWebSocket(server: Server): void {
  const wss = new WebSocketServer({ server, path: '/ws' })

  wss.on('connection', (ws: WebSocket) => {
    let userId = ''

    ws.on('message', (raw: Buffer) => {
      try {
        const msg = JSON.parse(raw.toString())
        if (msg.type === 'auth' && msg.token) {
          try {
            const payload = jwt.verify(msg.token, JWT_SECRET) as { userId: string; email: string }
            userId = payload.userId
            clients.set(ws, { ws, userId })
            ws.send(JSON.stringify({ type: 'auth_ok' }))
          } catch {
            ws.send(JSON.stringify({ type: 'auth_error', error: '令牌无效' }))
            ws.close()
          }
        } else if (msg.type === 'doc_updated' && userId) {
          const payload = msg.payload || {}
          broadcastToUser(userId, {
            type: 'doc_updated',
            payload: {
              docId: payload.docId,
              version: payload.version,
              fromVersion: payload.fromVersion,
              diff: payload.diff,
              userId,
            },
          }, ws)
        } else if (msg.type === 'doc_delta' && userId) {
          const payload = msg.payload || {}
          broadcastToUser(userId, {
            type: 'doc_delta',
            payload: {
              docId: payload.docId,
              fromVersion: payload.fromVersion,
              toVersion: payload.toVersion,
              diff: payload.diff,
              userId,
            },
          }, ws)
        } else if (msg.type === 'doc_deleted' && userId) {
          broadcastToUser(userId, {
            type: 'doc_deleted',
            payload: { docId: msg.payload.docId, userId },
          }, ws)
        }
      } catch {
        // ignore malformed messages
      }
    })

    ws.on('close', () => {
      clients.delete(ws)
    })
  })
}

function broadcastToUser(userId: string, message: object, excludeWs?: WebSocket): void {
  const data = JSON.stringify(message)
  for (const [ws, info] of clients) {
    if (info.userId === userId && ws !== excludeWs && ws.readyState === WebSocket.OPEN) {
      ws.send(data)
    }
  }
}
