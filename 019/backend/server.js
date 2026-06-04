const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const cors = require('cors');
const { v4: uuidv4 } = require('uuid');

const roomManager = require('./roomManager');
const replayService = require('./replayService');
const cleanupService = require('./cleanupService');
const FrameBuffer = require('./frameBuffer');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const PORT = process.env.PORT || 3000;
const ENABLE_AUTO_CLEANUP = true;

app.use(cors());
app.use(express.json());
app.use(express.static('../frontend'));

app.get('/api/rooms', async (req, res) => {
  try {
    const rooms = await roomManager.listRooms();
    res.json({ success: true, data: rooms });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/rooms', async (req, res) => {
  try {
    const { name } = req.body;
    const room = await roomManager.createRoom(name || '默认房间');
    res.json({ success: true, data: room });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/rooms/:roomId', async (req, res) => {
  try {
    const room = await roomManager.getRoomInfo(req.params.roomId);
    if (!room) {
      return res.status(404).json({ success: false, error: '房间不存在' });
    }
    res.json({ success: true, data: room });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/rooms/:roomId/join', async (req, res) => {
  try {
    const { playerId, playerName } = req.body;
    const pid = playerId || uuidv4();
    const room = await roomManager.joinRoom(req.params.roomId, pid, playerName || '玩家');
    res.json({ success: true, data: { room, playerId: pid } });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post('/api/rooms/:roomId/start', async (req, res) => {
  try {
    const room = await roomManager.startRoom(req.params.roomId);
    res.json({ success: true, data: room });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.delete('/api/rooms/:roomId', async (req, res) => {
  try {
    await roomManager.destroyRoom(req.params.roomId);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/replay/rooms/:roomId', async (req, res) => {
  try {
    const info = await replayService.getReplayInfo(req.params.roomId);
    if (!info) {
      return res.status(404).json({ success: false, error: '房间不存在' });
    }
    res.json({ success: true, data: info });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/replay/rooms/:roomId/frames', async (req, res) => {
  try {
    const { start, end } = req.query;
    let frames;
    if (start && end) {
      frames = await replayService.getFrameRange(req.params.roomId, parseInt(start), parseInt(end));
    } else {
      frames = await replayService.getAllFrames(req.params.roomId);
    }
    res.json({ success: true, data: frames });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/replay/rooms/:roomId/frames/:frameNum', async (req, res) => {
  try {
    const frame = await replayService.getFrame(req.params.roomId, parseInt(req.params.frameNum));
    if (!frame) {
      return res.status(404).json({ success: false, error: '帧不存在' });
    }
    res.json({ success: true, data: frame });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/replay/rooms/:roomId/frames/optimized', async (req, res) => {
  try {
    const { startFrame } = req.query;
    const frameBuffer = new FrameBuffer(req.params.roomId);
    const result = await frameBuffer.getFramesForReplayOptimized(startFrame ? parseInt(startFrame) : 0);

    res.json({
      success: true,
      data: {
        ...result,
        useSnapshot: !!result.snapshot
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/replay/save/:roomId', async (req, res) => {
  try {
    const { name } = req.body;
    const record = await replayService.saveReplayRecord(req.params.roomId, name || '未命名回放');
    res.json({ success: true, data: record });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/replay/records', async (req, res) => {
  try {
    const records = await replayService.listReplayRecords();
    res.json({ success: true, data: records });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/replay/records/:recordId', async (req, res) => {
  try {
    const record = await replayService.getReplayRecord(req.params.recordId);
    if (!record) {
      return res.status(404).json({ success: false, error: '回放记录不存在' });
    }
    res.json({ success: true, data: record });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/replay/records/:recordId/frames', async (req, res) => {
  try {
    const { start, end } = req.query;
    const frames = await replayService.getReplayFrames(
      req.params.recordId,
      start ? parseInt(start) : 1,
      end ? parseInt(end) : null
    );
    res.json({ success: true, data: frames });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete('/api/replay/records/:recordId', async (req, res) => {
  try {
    await replayService.deleteReplayRecord(req.params.recordId);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/simulate/:roomId', async (req, res) => {
  try {
    const { duration } = req.body;
    const totalFrames = await replayService.simulateGamePlay(
      req.params.roomId,
      duration || 10000
    );
    res.json({ success: true, data: { totalFrames } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/replay/rooms/:roomId/jump/:targetFrame', async (req, res) => {
  try {
    const { roomId, targetFrame } = req.params;
    const jumpData = await roomManager.getFramesForJump(roomId, parseInt(targetFrame));

    if (!jumpData) {
      return res.status(404).json({ success: false, error: '房间不存在' });
    }

    res.json({ success: true, data: jumpData });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/replay/rooms/:roomId/frames/:frameNum/repair', async (req, res) => {
  try {
    const { roomId, frameNum } = req.params;
    const repairFrame = await roomManager.requestRepairFrame(roomId, parseInt(frameNum));

    if (!repairFrame) {
      return res.status(404).json({ success: false, error: '修复帧不存在' });
    }

    res.json({ success: true, data: repairFrame });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/replay/rooms/:roomId/snapshots', async (req, res) => {
  try {
    const snapshotInfo = await roomManager.getSnapshotInfo(req.params.roomId);

    if (!snapshotInfo) {
      return res.status(404).json({ success: false, error: '房间不存在' });
    }

    res.json({ success: true, data: snapshotInfo });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

wss.on('connection', (ws) => {
  console.log('[WebSocket] 新客户端连接');

  ws.on('message', async (message) => {
    try {
      const data = JSON.parse(message.toString());
      handleWebSocketMessage(ws, data);
    } catch (err) {
      console.error('[WebSocket] 消息解析错误:', err);
      ws.send(JSON.stringify({ type: 'error', message: '无效的消息格式' }));
    }
  });

  ws.on('close', () => {
    console.log('[WebSocket] 客户端断开连接');
    roomManager.removeClient(ws);
  });

  ws.on('error', (err) => {
    console.error('[WebSocket] 错误:', err);
  });
});

async function handleWebSocketMessage(ws, data) {
  const { type, roomId, playerId, action, payload, frameNum, hash, clientId } = data;

  switch (type) {
    case 'join':
      try {
        roomManager.addClient(roomId, ws);
        ws.playerId = playerId;
        ws.clientId = clientId || playerId;
        const room = await roomManager.getRoomInfo(roomId);
        ws.send(JSON.stringify({
          type: 'joined',
          room,
          playerId,
          clientId: ws.clientId
        }));
      } catch (err) {
        ws.send(JSON.stringify({ type: 'error', message: err.message }));
      }
      break;

    case 'input':
      if (ws.playerId && roomId) {
        await roomManager.handleInput(roomId, ws.playerId, action, payload);
      }
      break;

    case 'frame_request':
      if (roomId) {
        const frame = await replayService.getLatestFrame(roomId);
        if (frame) {
          ws.send(JSON.stringify({
            type: 'frame',
            data: frame
          }));
        }
      }
      break;

    case 'hash_mismatch':
      if (roomId && frameNum !== undefined && hash) {
        await roomManager.handleHashMismatch(
          roomId,
          frameNum,
          hash,
          ws.clientId || ws.playerId || 'unknown'
        );
      }
      break;

    case 'repair_request':
      if (roomId && frameNum !== undefined) {
        const repairFrame = await roomManager.requestRepairFrame(roomId, frameNum);
        if (repairFrame) {
          ws.send(JSON.stringify({
            type: 'frame_repair',
            data: repairFrame
          }));
        }
      }
      break;

    case 'ping':
      ws.send(JSON.stringify({ type: 'pong', timestamp: Date.now() }));
      break;

    default:
      console.log('[WebSocket] 未知消息类型:', type);
  }
}

setInterval(async () => {
  const rooms = await roomManager.listRooms();
  for (const room of rooms) {
    if (room.status === 'playing') {
      const latestFrame = await replayService.getLatestFrame(room.id);
      if (latestFrame) {
        roomManager.broadcast(room.id, {
          type: 'frame',
          data: latestFrame
        });
      }
    }
  }
}, 500);

app.get('/api/cleanup/stats', async (req, res) => {
  try {
    const stats = cleanupService.getStats();
    const memoryStats = await cleanupService.getSystemMemoryStats();
    res.json({
      success: true,
      data: {
        cleanupStats: stats,
        memoryStats
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/cleanup/expiring', async (req, res) => {
  try {
    const { days } = req.query;
    const expiring = await cleanupService.getExpiringRooms(days ? parseInt(days) : 1);
    res.json({ success: true, data: expiring });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/cleanup/run', async (req, res) => {
  try {
    await cleanupService.runCleanup();
    const stats = cleanupService.getStats();
    res.json({ success: true, data: stats });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/cleanup/room/:roomId', async (req, res) => {
  try {
    const result = await cleanupService.forceCleanRoom(req.params.roomId);
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/rooms/:roomId/ttl', async (req, res) => {
  try {
    const frameBuffer = new FrameBuffer(req.params.roomId);
    const lastAccess = await frameBuffer.getLastAccessTime();
    const ttlRemaining = await frameBuffer.getTTLRemaining();
    const isExpired = await frameBuffer.isExpired();
    const hasFrameData = await frameBuffer.hasFrameData();
    const ttlConfig = frameBuffer.getTTLConfig();

    res.json({
      success: true,
      data: {
        lastAccess,
        ttlRemaining,
        isExpired,
        hasFrameData,
        ttlConfig
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

server.listen(PORT, () => {
  console.log(`[Server] 服务器启动于 http://localhost:${PORT}`);
  console.log(`[Server] WebSocket 服务运行于 ws://localhost:${PORT}`);

  if (ENABLE_AUTO_CLEANUP) {
    cleanupService.start();
    console.log(`[Server] 自动清理服务已启动 (TTL: 7天)`);
  }
});
