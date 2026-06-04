const { v4: uuidv4 } = require('uuid');
const redis = require('./redisConfig');
const FrameBuffer = require('./frameBuffer');

class RoomManager {
  constructor() {
    this.rooms = new Map();
  }

  async createRoom(roomName = '默认房间') {
    const roomId = uuidv4();
    const metaKey = `room:${roomId}:meta`;

    const roomMeta = {
      id: roomId,
      name: roomName,
      createdAt: Date.now(),
      status: 'waiting',
      players: [],
      maxPlayers: 2,
      frameRate: 2,
      lastFrame: 0
    };

    await redis.hset(metaKey, {
      id: roomMeta.id,
      name: roomMeta.name,
      createdAt: roomMeta.createdAt,
      status: roomMeta.status,
      maxPlayers: roomMeta.maxPlayers,
      frameRate: roomMeta.frameRate,
      lastFrame: roomMeta.lastFrame
    });

    await redis.sadd('rooms:active', roomId);

    const frameBuffer = new FrameBuffer(roomId);
    await frameBuffer.init();

    this.rooms.set(roomId, {
      meta: roomMeta,
      frameBuffer,
      clients: new Set()
    });

    console.log(`[RoomManager] 创建房间: ${roomId} (${roomName})`);
    return roomMeta;
  }

  async getRoom(roomId) {
    let room = this.rooms.get(roomId);
    if (!room) {
      const metaKey = `room:${roomId}:meta`;
      const metaData = await redis.hgetall(metaKey);
      if (Object.keys(metaData).length === 0) return null;

      const frameBuffer = new FrameBuffer(roomId);
      await frameBuffer.init();

      room = {
        meta: {
          id: metaData.id,
          name: metaData.name,
          createdAt: parseInt(metaData.createdAt, 10),
          status: metaData.status,
          players: [],
          maxPlayers: parseInt(metaData.maxPlayers, 10),
          frameRate: parseInt(metaData.frameRate, 10),
          lastFrame: parseInt(metaData.lastFrame, 10)
        },
        frameBuffer,
        clients: new Set()
      };

      this.rooms.set(roomId, room);
    }
    return room;
  }

  async joinRoom(roomId, playerId, playerName) {
    const room = await this.getRoom(roomId);
    if (!room) throw new Error('房间不存在');
    if (room.meta.players.length >= room.meta.maxPlayers) throw new Error('房间已满');
    if (room.meta.players.find(p => p.id === playerId)) throw new Error('玩家已在房间中');

    const player = {
      id: playerId,
      name: playerName,
      hp: 100,
      maxHp: 100,
      attack: 10,
      joinedAt: Date.now()
    };

    room.meta.players.push(player);

    const metaKey = `room:${roomId}:meta`;
    await redis.hset(metaKey, 'players', JSON.stringify(room.meta.players));

    if (room.meta.players.length >= room.meta.maxPlayers) {
      await this.startRoom(roomId);
    }

    console.log(`[RoomManager] 玩家 ${playerName}(${playerId}) 加入房间 ${roomId}`);
    return room.meta;
  }

  async startRoom(roomId) {
    const room = await this.getRoom(roomId);
    if (!room) throw new Error('房间不存在');

    room.meta.status = 'playing';
    const metaKey = `room:${roomId}:meta`;
    await redis.hset(metaKey, 'status', 'playing');

    await room.frameBuffer.clear();
    await room.frameBuffer.start();

    this.broadcast(roomId, {
      type: 'game_start',
      room: room.meta,
      timestamp: Date.now()
    });

    console.log(`[RoomManager] 房间 ${roomId} 开始战斗`);
    return room.meta;
  }

  async leaveRoom(roomId, playerId) {
    const room = await this.getRoom(roomId);
    if (!room) return;

    room.meta.players = room.meta.players.filter(p => p.id !== playerId);

    const metaKey = `room:${roomId}:meta`;
    await redis.hset(metaKey, 'players', JSON.stringify(room.meta.players));

    if (room.meta.players.length === 0) {
      await this.destroyRoom(roomId);
    }

    console.log(`[RoomManager] 玩家 ${playerId} 离开房间 ${roomId}`);
  }

  async destroyRoom(roomId) {
    const room = this.rooms.get(roomId);
    if (room) {
      await room.frameBuffer.stop();
      this.rooms.delete(roomId);
    }

    await redis.del(`room:${roomId}:meta`);
    await redis.del(`frames:${roomId}`);
    await redis.srem('rooms:active', roomId);

    console.log(`[RoomManager] 销毁房间: ${roomId}`);
  }

  addClient(roomId, ws) {
    const room = this.rooms.get(roomId);
    if (room) {
      room.clients.add(ws);
      ws.roomId = roomId;
    }
  }

  removeClient(ws) {
    if (ws.roomId) {
      const room = this.rooms.get(ws.roomId);
      if (room) {
        room.clients.delete(ws);
      }
    }
  }

  broadcast(roomId, message) {
    const room = this.rooms.get(roomId);
    if (!room) return;

    const data = JSON.stringify(message);
    room.clients.forEach(client => {
      if (client.readyState === 1) {
        client.send(data);
      }
    });
  }

  async handleInput(roomId, playerId, action, data) {
    const room = await this.getRoom(roomId);
    if (!room || room.meta.status !== 'playing') return;

    room.frameBuffer.addInput(playerId, action, data);
  }

  async listRooms() {
    const roomIds = await redis.smembers('rooms:active');
    const rooms = [];

    for (const roomId of roomIds) {
      const metaKey = `room:${roomId}:meta`;
      const metaData = await redis.hgetall(metaKey);
      if (Object.keys(metaData).length > 0) {
        rooms.push({
          id: metaData.id,
          name: metaData.name,
          status: metaData.status,
          playerCount: metaData.players ? JSON.parse(metaData.players).length : 0,
          maxPlayers: parseInt(metaData.maxPlayers, 10),
          createdAt: parseInt(metaData.createdAt, 10)
        });
      }
    }

    return rooms;
  }

  async getRoomInfo(roomId) {
    const room = await this.getRoom(roomId);
    if (!room) return null;

    const lastFrame = await room.frameBuffer.getLastFrame();
    return {
      ...room.meta,
      lastFrame
    };
  }

  async handleHashMismatch(roomId, frameNum, clientHash, clientId) {
    const room = await this.getRoom(roomId);
    if (!room) {
      console.warn(`[RoomManager] 处理哈希失败时房间不存在: ${roomId}`);
      return;
    }

    console.log(`[RoomManager:${roomId}] 客户端 ${clientId} 报告帧 ${frameNum} 哈希校验失败`);
    console.log(`[RoomManager:${roomId}] 客户端哈希: ${clientHash}`);

    const isVerified = await room.frameBuffer.verifyFrameHash(frameNum, clientHash);
    if (isVerified) {
      console.log(`[RoomManager:${roomId}] 服务端验证哈希匹配，可能是客户端本地问题`);
      return;
    }

    console.log(`[RoomManager:${roomId}] 服务端确认哈希不匹配，准备发送修复包`);

    const repairFrame = await room.frameBuffer.getRepairFrame(frameNum);
    if (!repairFrame) {
      console.warn(`[RoomManager:${roomId}] 无法获取修复帧数据: ${frameNum}`);
      return;
    }

    this.broadcastRepairFrame(roomId, repairFrame);
  }

  broadcastRepairFrame(roomId, repairFrame) {
    console.log(`[RoomManager:${roomId}] 广播修复包: 帧 ${repairFrame.frame}`);

    this.broadcast(roomId, {
      type: 'frame_repair',
      data: repairFrame
    });
  }

  async requestRepairFrame(roomId, frameNum) {
    const room = await this.getRoom(roomId);
    if (!room) return null;

    return await room.frameBuffer.getRepairFrame(frameNum);
  }

  async getFramesForJump(roomId, targetFrame) {
    const room = await this.getRoom(roomId);
    if (!room) return null;

    return await room.frameBuffer.getFramesForJump(targetFrame);
  }

  async getSnapshotInfo(roomId) {
    const room = await this.getRoom(roomId);
    if (!room) return null;

    const lastFrame = await room.frameBuffer.getLastFrame();
    const snapshotInterval = room.frameBuffer.getSnapshotInterval();
    const snapshotCount = Math.floor(lastFrame / snapshotInterval);

    return {
      lastFrame,
      snapshotInterval,
      snapshotCount,
      hasSnapshot: snapshotCount > 0
    };
  }
}

module.exports = new RoomManager();
