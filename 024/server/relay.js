import { WebSocketServer } from 'ws';
import crypto from 'crypto';

const relayConnections = new Map();
const peerSessions = new Map();

function generateSessionId() {
  return crypto.randomBytes(8).toString('hex');
}

function createRelayServer(httpServer) {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    
    if (pathname === '/relay') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', (ws) => {
    const sessionId = generateSessionId();
    const connection = {
      id: sessionId,
      ws,
      peerId: null,
      targetPeerId: null,
      connectedAt: Date.now()
    };
    
    relayConnections.set(sessionId, connection);

    console.log(`[Relay] New connection: ${sessionId}`);

    ws.on('message', (data) => {
      try {
        const message = JSON.parse(data.toString());
        handleRelayMessage(connection, message);
      } catch (error) {
        console.error('[Relay] Failed to parse message:', error);
      }
    });

    ws.on('close', () => {
      console.log(`[Relay] Connection closed: ${sessionId}, peerId: ${connection.peerId}`);
      
      if (connection.peerId && peerSessions.has(connection.peerId)) {
        const sessions = peerSessions.get(connection.peerId);
        const idx = sessions.indexOf(sessionId);
        if (idx > -1) sessions.splice(idx, 1);
        if (sessions.length === 0) peerSessions.delete(connection.peerId);
      }
      
      relayConnections.delete(sessionId);
    });

    ws.on('error', (error) => {
      console.error(`[Relay] Connection error ${sessionId}:`, error);
    });
  });

  console.log('[Relay] WebSocket relay server started on /relay');
  return wss;
}

function handleRelayMessage(connection, message) {
  const { type, peerId, targetPeerId, payload } = message;

  switch (type) {
    case 'register':
      connection.peerId = peerId;
      if (!peerSessions.has(peerId)) {
        peerSessions.set(peerId, []);
      }
      peerSessions.get(peerId).push(connection.id);
      console.log(`[Relay] Peer registered: ${peerId}`);
      sendToConnection(connection, { type: 'registered', peerId });
      break;

    case 'relay':
      if (!connection.peerId) {
        sendToConnection(connection, { type: 'error', message: 'Not registered' });
        return;
      }
      
      const targetSessions = peerSessions.get(targetPeerId);
      if (!targetSessions || targetSessions.length === 0) {
        sendToConnection(connection, { 
          type: 'relay-failed', 
          targetPeerId, 
          reason: 'peer-not-found' 
        });
        return;
      }

      connection.targetPeerId = targetPeerId;

      for (const targetSessionId of targetSessions) {
        const targetConnection = relayConnections.get(targetSessionId);
        if (targetConnection && targetConnection.ws.readyState === 1) {
          sendToConnection(targetConnection, {
            type: 'relay-message',
            fromPeerId: connection.peerId,
            payload
          });
        }
      }

      sendToConnection(connection, { type: 'relay-sent', targetPeerId });
      break;

    case 'ping':
      sendToConnection(connection, { type: 'pong', timestamp: Date.now() });
      break;

    default:
      console.log(`[Relay] Unknown message type: ${type}`);
  }
}

function sendToConnection(connection, message) {
  if (connection.ws.readyState === 1) {
    connection.ws.send(JSON.stringify(message));
  }
}

function getRelayStats() {
  return {
    activeConnections: relayConnections.size,
    registeredPeers: peerSessions.size,
    peerSessions: Array.from(peerSessions.entries()).map(([peerId, sessions]) => ({
      peerId,
      sessionCount: sessions.length
    }))
  };
}

export { createRelayServer, getRelayStats };
