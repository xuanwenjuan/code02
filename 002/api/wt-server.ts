import { WebSocketServer } from 'ws'
import type { Server } from 'http'
import { handleConnection } from './room-manager.js'

export function setupWebSocket(server: Server) {
  const wss = new WebSocketServer({ server, path: '/ws' })

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '', `http://${req.headers.host}`)
    const roomId = url.searchParams.get('roomId') || 'demo-room'
    const userId = url.searchParams.get('userId') || 'unknown'
    const userName = url.searchParams.get('userName') || 'Anonymous'

    handleConnection(ws, roomId, userId, userName)
  })

  console.log('WebSocket server ready on /ws')
}
