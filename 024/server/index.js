import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import crypto from 'crypto';
import { database } from './database.js';
import { createRelayServer, getRelayStats } from './relay.js';

const app = express();
app.use(cors());
app.use(express.json());

const server = createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  },
  path: '/socket.io/'
});

const rooms = new Map();
const tracker = new Map();
const bitfieldTracker = new Map();

function hashUrl(url) {
  return crypto.createHash('sha256').update(url).digest('hex').substring(0, 16);
}

function getRoomInfo(roomId) {
  const room = rooms.get(roomId);
  if (!room) return null;
  return {
    id: roomId,
    resourceUrl: room.resourceUrl,
    peers: Array.from(room.peers.values()).map(p => ({
      id: p.id,
      hasResource: p.hasResource
    }))
  };
}

function getBitfieldStats(resourceUrl) {
  const stats = bitfieldTracker.get(resourceUrl);
  if (!stats) return null;
  
  const blockCounts = new Map();
  for (const [peerId, bitfield] of stats.peers.entries()) {
    for (let i = 0; i < bitfield.length; i++) {
      if (bitfield[i]) {
        blockCounts.set(i, (blockCounts.get(i) || 0) + 1);
      }
    }
  }
  
  return {
    totalPeers: stats.peers.size,
    blockCount: stats.blockCount,
    blockAvailability: Array.from(blockCounts.entries()).map(([index, count]) => ({
      blockIndex: index,
      peerCount: count,
      rarity: count / stats.peers.size
    })).sort((a, b) => a.peerCount - b.peerCount)
  };
}

function updateTracker(resourceUrl, peerId, hasResource, bitfield = null, blockCount = null) {
  if (!tracker.has(resourceUrl)) {
    tracker.set(resourceUrl, new Map());
  }
  
  const resourcePeers = tracker.get(resourceUrl);
  
  if (hasResource === null) {
    resourcePeers.delete(peerId);
    if (resourcePeers.size === 0) {
      tracker.delete(resourceUrl);
    }
    
    if (bitfieldTracker.has(resourceUrl)) {
      const bfStats = bitfieldTracker.get(resourceUrl);
      bfStats.peers.delete(peerId);
      if (bfStats.peers.size === 0) {
        bitfieldTracker.delete(resourceUrl);
      }
    }
  } else {
    resourcePeers.set(peerId, {
      id: peerId,
      hasResource,
      joinedAt: resourcePeers.get(peerId)?.joinedAt || Date.now()
    });
    
    if (bitfield && blockCount) {
      if (!bitfieldTracker.has(resourceUrl)) {
        bitfieldTracker.set(resourceUrl, {
          blockCount,
          peers: new Map()
        });
      }
      bitfieldTracker.get(resourceUrl).peers.set(peerId, bitfield);
    }
  }
}

function getTrackerPeers(resourceUrl) {
  const resourcePeers = tracker.get(resourceUrl);
  if (!resourcePeers) return [];
  
  return Array.from(resourcePeers.values())
    .filter(p => p.hasResource)
    .map(p => ({ id: p.id, joinedAt: p.joinedAt }));
}

io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);

  let currentRoomId = null;
  let currentResourceUrl = null;

  socket.on('join-room', ({ resourceUrl, hasResource, bitfield, blockCount }, callback) => {
    const roomId = hashUrl(resourceUrl);
    
    if (!rooms.has(roomId)) {
      rooms.set(roomId, {
        id: roomId,
        resourceUrl,
        peers: new Map()
      });
    }

    const room = rooms.get(roomId);
    
    if (currentRoomId && currentRoomId !== roomId) {
      const oldRoom = rooms.get(currentRoomId);
      if (oldRoom) {
        oldRoom.peers.delete(socket.id);
        socket.leave(currentRoomId);
        updateTracker(currentResourceUrl, socket.id, null);
        if (oldRoom.peers.size === 0) {
          rooms.delete(currentRoomId);
        } else {
          io.to(currentRoomId).emit('peer-left', { peerId: socket.id, roomInfo: getRoomInfo(currentRoomId) });
        }
      }
    }

    room.peers.set(socket.id, {
      id: socket.id,
      hasResource
    });

    socket.join(roomId);
    currentRoomId = roomId;
    currentResourceUrl = resourceUrl;
    updateTracker(resourceUrl, socket.id, hasResource, bitfield, blockCount);

    const roomInfo = getRoomInfo(roomId);
    const otherPeers = roomInfo.peers.filter(p => p.id !== socket.id);
    const trackerPeers = getTrackerPeers(resourceUrl);
    const bitfieldStats = getBitfieldStats(resourceUrl);

    console.log(`Peer ${socket.id} joined room ${roomId} for resource: ${resourceUrl}`);
    console.log(`Room peers: ${roomInfo.peers.map(p => p.id).join(', ')}`);
    console.log(`Tracker peers with resource: ${trackerPeers.length}`);

    if (callback) {
      callback({
        success: true,
        roomId,
        roomInfo,
        otherPeers,
        trackerPeers,
        bitfieldStats
      });
    }

    socket.to(roomId).emit('peer-joined', {
      peerId: socket.id,
      hasResource,
      roomInfo,
      bitfield
    });
  });

  socket.on('update-bitfield', ({ bitfield, blockCount }) => {
    if (!currentResourceUrl) return;
    updateTracker(currentResourceUrl, socket.id, true, bitfield, blockCount);
    
    const stats = getBitfieldStats(currentResourceUrl);
    socket.to(currentRoomId).emit('bitfield-updated', {
      peerId: socket.id,
      bitfield,
      stats
    });
  });

  socket.on('have-block', ({ blockIndex }) => {
    if (!currentResourceUrl) return;
    
    const stats = bitfieldTracker.get(currentResourceUrl);
    if (stats && stats.peers.has(socket.id)) {
      const bitfield = stats.peers.get(socket.id);
      bitfield[blockIndex] = true;
    }
    
    socket.to(currentRoomId).emit('have-block', {
      peerId: socket.id,
      blockIndex
    });
  });

  socket.on('update-resource-status', ({ hasResource }) => {
    if (!currentRoomId || !currentResourceUrl) return;
    const room = rooms.get(currentRoomId);
    if (!room) return;
    
    const peer = room.peers.get(socket.id);
    if (peer) {
      peer.hasResource = hasResource;
      updateTracker(currentResourceUrl, socket.id, hasResource);
      const roomInfo = getRoomInfo(currentRoomId);
      socket.to(currentRoomId).emit('peer-status-updated', {
        peerId: socket.id,
        hasResource,
        roomInfo
      });
    }
  });

  socket.on('signal', ({ toPeerId, signalData }) => {
    if (!currentRoomId) return;
    console.log(`Relaying signal from ${socket.id} to ${toPeerId}`);
    socket.to(toPeerId).emit('signal', {
      fromPeerId: socket.id,
      signalData
    });
  });

  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
    
    if (currentRoomId && currentResourceUrl) {
      const room = rooms.get(currentRoomId);
      if (room) {
        room.peers.delete(socket.id);
        socket.leave(currentRoomId);
        updateTracker(currentResourceUrl, socket.id, null);
        
        if (room.peers.size === 0) {
          rooms.delete(currentRoomId);
          console.log(`Room ${currentRoomId} deleted (empty)`);
        } else {
          const roomInfo = getRoomInfo(currentRoomId);
          socket.to(currentRoomId).emit('peer-left', {
            peerId: socket.id,
            roomInfo
          });
        }
      }
    }
  });
});

app.post('/api/share/publish', async (req, res) => {
  try {
    const { resourceUrl, resourceName, resourceSize, resourceHash, peerId } = req.body;
    
    if (!resourceUrl || !peerId) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const code = await database.createShareCode(
      resourceUrl,
      resourceName,
      resourceSize,
      resourceHash,
      peerId
    );

    console.log(`Share code created: ${code} for ${resourceUrl}`);
    res.json({ success: true, code });
  } catch (error) {
    console.error('Error creating share code:', error);
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/share/resolve/:code', async (req, res) => {
  try {
    const { code } = req.params;
    const shareCode = await database.getShareCode(code);
    
    if (!shareCode) {
      return res.status(404).json({ error: 'Share code not found' });
    }

    const trackerPeers = getTrackerPeers(shareCode.resourceUrl);
    const bitfieldStats = getBitfieldStats(shareCode.resourceUrl);
    
    res.json({
      success: true,
      shareCode: shareCode.code,
      resourceUrl: shareCode.resourceUrl,
      resourceName: shareCode.resourceName,
      resourceSize: shareCode.resourceSize,
      resourceHash: shareCode.resourceHash,
      onlinePeers: trackerPeers.length,
      peers: trackerPeers,
      bitfieldStats
    });
  } catch (error) {
    console.error('Error resolving share code:', error);
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/share/mine/:peerId', async (req, res) => {
  try {
    const { peerId } = req.params;
    const codes = await database.getShareCodesByPeer(peerId);
    res.json({ success: true, codes });
  } catch (error) {
    console.error('Error getting share codes:', error);
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/share/:code', async (req, res) => {
  try {
    const { code } = req.params;
    const { peerId } = req.body;
    
    if (!peerId) {
      return res.status(400).json({ error: 'Peer ID required' });
    }

    const deleted = await database.deleteShareCode(code, peerId);
    
    if (deleted) {
      res.json({ success: true });
    } else {
      res.status(404).json({ error: 'Share code not found or not owned by peer' });
    }
  } catch (error) {
    console.error('Error deleting share code:', error);
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/share/list', async (req, res) => {
  try {
    const { limit = 50 } = req.query;
    const codes = await database.getAllShareCodes(parseInt(limit));
    res.json({ success: true, codes });
  } catch (error) {
    console.error('Error listing share codes:', error);
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/tracker/:resourceHash', (req, res) => {
  try {
    const { resourceHash } = req.params;
    let foundPeers = [];
    let foundStats = null;
    
    for (const [resourceUrl, peers] of tracker.entries()) {
      const hash = crypto.createHash('sha256').update(resourceUrl).digest('hex');
      if (hash.includes(resourceHash) || resourceUrl.includes(resourceHash)) {
        foundPeers = Array.from(peers.values())
          .filter(p => p.hasResource)
          .map(p => ({ id: p.id, joinedAt: p.joinedAt }));
        foundStats = getBitfieldStats(resourceUrl);
        break;
      }
    }

    res.json({
      success: true,
      resourceHash,
      peerCount: foundPeers.length,
      peers: foundPeers,
      bitfieldStats: foundStats
    });
  } catch (error) {
    console.error('Error querying tracker:', error);
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/tracker', (req, res) => {
  try {
    const resources = [];
    for (const [resourceUrl, peers] of tracker.entries()) {
      const peersWithResource = Array.from(peers.values()).filter(p => p.hasResource);
      if (peersWithResource.length > 0) {
        const stats = getBitfieldStats(resourceUrl);
        resources.push({
          resourceUrl,
          resourceHash: hashUrl(resourceUrl),
          peerCount: peersWithResource.length,
          peers: peersWithResource.map(p => ({ id: p.id, joinedAt: p.joinedAt })),
          bitfieldStats: stats
        });
      }
    }
    
    res.json({ success: true, resources, totalResources: resources.length });
  } catch (error) {
    console.error('Error getting tracker info:', error);
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/rooms', (req, res) => {
  const roomList = [];
  for (const [roomId, room] of rooms.entries()) {
    roomList.push({
      id: roomId,
      resourceUrl: room.resourceUrl,
      peerCount: room.peers.size,
      peers: Array.from(room.peers.values()).map(p => ({ id: p.id, hasResource: p.hasResource }))
    });
  }
  res.json({ rooms: roomList });
});

app.get('/api/rooms/:roomId', (req, res) => {
  const roomInfo = getRoomInfo(req.params.roomId);
  if (roomInfo) {
    res.json({ room: roomInfo });
  } else {
    res.status(404).json({ error: 'Room not found' });
  }
});

app.get('/api/stats', (req, res) => {
  const relayStats = getRelayStats();
  res.json({
    success: true,
    rooms: rooms.size,
    activeResources: tracker.size,
    totalConnections: io.engine.clientsCount,
    relay: relayStats
  });
});

app.get('/api/relay/stats', (req, res) => {
  res.json({
    success: true,
    ...getRelayStats()
  });
});

createRelayServer(server);

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`\n========================================`);
  console.log(`  WebRTC 信令服务器已启动`);
  console.log(`  端口: ${PORT}`);
  console.log(`  房间列表: http://localhost:${PORT}/api/rooms`);
  console.log(`  Tracker: http://localhost:${PORT}/api/tracker`);
  console.log(`  分享列表: http://localhost:${PORT}/api/share/list`);
  console.log(`  统计信息: http://localhost:${PORT}/api/stats`);
  console.log(`  中继服务: ws://localhost:${PORT}/relay`);
  console.log(`========================================\n`);
});
