const redis = require('./redisConfig');
const crypto = require('crypto');

const FRAME_RATE = 2;
const FRAME_INTERVAL = 1000 / FRAME_RATE;
const SNAPSHOT_INTERVAL = 20;
const TTL_DAYS = 7;
const TTL_SECONDS = TTL_DAYS * 24 * 60 * 60;

class FrameBuffer {
  constructor(roomId) {
    this.roomId = roomId;
    this.currentFrame = 0;
    this.frameKey = `frames:${roomId}`;
    this.hashKey = `frames:${roomId}:hashes`;
    this.snapshotKey = `frames:${roomId}:snapshots`;
    this.accessKey = `access:${roomId}`;
    this.ttlKey = `ttl:${roomId}`;
    this.metaKey = `room:${roomId}:meta`;
    this.pendingInputs = [];
    this.frameTimer = null;
    this.isRunning = false;
    this.currentState = {
      player1: { hp: 100, maxHp: 100 },
      player2: { hp: 100, maxHp: 100 }
    };
  }

  async init() {
    const lastFrame = await redis.hget(this.metaKey, 'lastFrame');
    this.currentFrame = lastFrame ? parseInt(lastFrame, 10) : 0;

    const latestSnapshot = await this.getLatestSnapshot();
    if (latestSnapshot) {
      this.currentState = latestSnapshot.state;
    }

    await this.updateAccessTime();

    console.log(`[FrameBuffer:${this.roomId}] 初始化，当前帧: ${this.currentFrame}`);
  }

  async updateAccessTime() {
    const now = Date.now();
    await redis.set(this.accessKey, now);
    await redis.expire(this.accessKey, TTL_SECONDS);
    await this.updateFrameTTL();
  }

  async updateFrameTTL() {
    await redis.set(this.ttlKey, 'active');
    await redis.expire(this.ttlKey, TTL_SECONDS);
  }

  async getLastAccessTime() {
    const time = await redis.get(this.accessKey);
    return time ? parseInt(time, 10) : 0;
  }

  async isExpired() {
    const lastAccess = await this.getLastAccessTime();
    const expireTime = lastAccess + (TTL_DAYS * 24 * 60 * 60 * 1000);
    return Date.now() > expireTime;
  }

  async getTTLRemaining() {
    const ttl = await redis.ttl(this.accessKey);
    return ttl;
  }

  calculateFrameHash(frameData) {
    const hashInput = JSON.stringify({
      frame: frameData.frame,
      timestamp: frameData.timestamp,
      inputs: frameData.inputs
    });
    return crypto.createHash('sha256').update(hashInput).digest('hex');
  }

  addInput(playerId, action, data = {}) {
    this.pendingInputs.push({
      playerId,
      action,
      data,
      timestamp: Date.now()
    });
  }

  async start() {
    if (this.isRunning) return;
    this.isRunning = true;
    console.log(`[FrameBuffer:${this.roomId}] 开始帧同步，帧率: ${FRAME_RATE}fps`);

    this.frameTimer = setInterval(async () => {
      await this.processFrame();
    }, FRAME_INTERVAL);
  }

  async stop() {
    this.isRunning = false;
    if (this.frameTimer) {
      clearInterval(this.frameTimer);
      this.frameTimer = null;
    }
    await this.updateAccessTime();
    console.log(`[FrameBuffer:${this.roomId}] 停止帧同步`);
  }

  simulateFrameState(frameData, currentState) {
    const newState = JSON.parse(JSON.stringify(currentState));

    for (const input of frameData.inputs) {
      const { playerId, action, data } = input;
      const attacker = playerId === 'player_1' ? newState.player1 : newState.player2;
      const defender = playerId === 'player_1' ? newState.player2 : newState.player1;

      if (action === 'attack') {
        let damage = data?.damage || 10;
        defender.hp = Math.max(0, defender.hp - damage);
      } else if (action === 'skill') {
        let damage = (data?.damage || 10) * 2;
        defender.hp = Math.max(0, defender.hp - damage);
      }
    }

    return newState;
  }

  async processFrame() {
    const frameNum = ++this.currentFrame;
    const frameData = {
      frame: frameNum,
      timestamp: Date.now(),
      inputs: [...this.pendingInputs]
    };

    this.pendingInputs = [];

    const frameHash = this.calculateFrameHash(frameData);
    frameData.hash = frameHash;

    this.currentState = this.simulateFrameState(frameData, this.currentState);

    await redis.hset(this.frameKey, frameNum, JSON.stringify(frameData));
    await redis.hset(this.hashKey, frameNum, frameHash);
    await redis.hset(this.metaKey, 'lastFrame', frameNum);

    if (frameNum % SNAPSHOT_INTERVAL === 0) {
      await this.createSnapshot(frameNum);
    }

    await this.updateAccessTime();

    return frameData;
  }

  async createSnapshot(frameNum) {
    const snapshot = {
      frame: frameNum,
      timestamp: Date.now(),
      state: JSON.parse(JSON.stringify(this.currentState)),
      hash: this.calculateFrameHash({ frame: frameNum, inputs: [] })
    };

    await redis.hset(this.snapshotKey, frameNum, JSON.stringify(snapshot));
    await redis.hset(this.metaKey, 'lastSnapshot', frameNum);

    console.log(`[FrameBuffer:${this.roomId}] 生成快照: 帧 ${frameNum}`);
    return snapshot;
  }

  async getSnapshot(frameNum) {
    await this.updateAccessTime();
    const snapshotFrame = Math.floor(frameNum / SNAPSHOT_INTERVAL) * SNAPSHOT_INTERVAL;
    if (snapshotFrame === 0) return null;

    const data = await redis.hget(this.snapshotKey, snapshotFrame);
    return data ? JSON.parse(data) : null;
  }

  async getLatestSnapshot() {
    const lastSnapshot = await redis.hget(this.metaKey, 'lastSnapshot');
    if (!lastSnapshot) return null;
    return this.getSnapshot(parseInt(lastSnapshot, 10));
  }

  async getNearestSnapshot(frameNum) {
    await this.updateAccessTime();
    const snapshotFrame = Math.floor(frameNum / SNAPSHOT_INTERVAL) * SNAPSHOT_INTERVAL;
    if (snapshotFrame === 0) return null;

    const data = await redis.hget(this.snapshotKey, snapshotFrame);
    return data ? JSON.parse(data) : null;
  }

  async getFrame(frameNum) {
    await this.updateAccessTime();
    const data = await redis.hget(this.frameKey, frameNum);
    return data ? JSON.parse(data) : null;
  }

  async getFrameHash(frameNum) {
    await this.updateAccessTime();
    return await redis.hget(this.hashKey, frameNum);
  }

  async verifyFrameHash(frameNum, clientHash) {
    const serverHash = await this.getFrameHash(frameNum);
    return serverHash === clientHash;
  }

  async getRepairFrame(frameNum) {
    const frame = await this.getFrame(frameNum);
    if (!frame) return null;

    return {
      frame: frameNum,
      inputs: frame.inputs,
      timestamp: frame.timestamp,
      hash: frame.hash,
      isRepair: true
    };
  }

  async getFrameRange(startFrame, endFrame) {
    await this.updateAccessTime();
    const frames = [];
    for (let i = startFrame; i <= endFrame; i++) {
      const frame = await redis.hget(this.frameKey, i);
      if (frame) frames.push(JSON.parse(frame));
    }
    return frames;
  }

  async getFramesForJump(targetFrame, useSnapshot = true) {
    await this.updateAccessTime();

    if (!useSnapshot) {
      const frames = await this.getFrameRange(1, targetFrame);
      return {
        snapshot: null,
        baseState: null,
        frames,
        startFrame: 1,
        useSnapshot: false
      };
    }

    const snapshot = await this.getNearestSnapshot(targetFrame);
    let startFrame = 1;
    let baseState = null;

    if (snapshot) {
      startFrame = snapshot.frame + 1;
      baseState = snapshot.state;
    }

    const frames = await this.getFrameRange(startFrame, targetFrame);

    return {
      snapshot,
      baseState,
      frames,
      startFrame,
      useSnapshot: !!snapshot
    };
  }

  async getFramesForReplayOptimized(startFrame = 0) {
    await this.updateAccessTime();

    const lastFrame = await this.getLastFrame();
    if (lastFrame === 0) {
      return {
        snapshot: null,
        frames: [],
        totalFrames: 0,
        startFrame: 0
      };
    }

    const targetStartFrame = startFrame > 0 ? startFrame : Math.floor(lastFrame / SNAPSHOT_INTERVAL) * SNAPSHOT_INTERVAL;
    const snapshot = await this.getNearestSnapshot(Math.max(targetStartFrame, SNAPSHOT_INTERVAL));

    let actualStartFrame = 1;
    let baseState = null;

    if (snapshot && snapshot.frame <= lastFrame) {
      actualStartFrame = snapshot.frame + 1;
      baseState = snapshot.state;
    }

    const frames = await this.getFrameRange(actualStartFrame, lastFrame);

    console.log(`[FrameBuffer:${this.roomId}] 优化加载: 快照帧=${snapshot?.frame || 0}, 加载帧数=${frames.length}, 总帧数=${lastFrame}`);

    return {
      snapshot,
      baseState,
      frames,
      totalFrames: lastFrame,
      startFrame: actualStartFrame,
      skippedFrames: actualStartFrame - 1
    };
  }

  async getAllFrames() {
    const lastFrame = await this.getLastFrame();
    return this.getFrameRange(1, lastFrame);
  }

  async getLastFrame() {
    await this.updateAccessTime();
    const lastFrame = await redis.hget(this.metaKey, 'lastFrame');
    return lastFrame ? parseInt(lastFrame, 10) : 0;
  }

  async estimateMemoryUsage() {
    const frameCount = await redis.hlen(this.frameKey);
    const hashCount = await redis.hlen(this.hashKey);
    const snapshotCount = await redis.hlen(this.snapshotKey);

    return {
      frameCount,
      hashCount,
      snapshotCount,
      estimatedBytes: (frameCount + hashCount) * 500 + snapshotCount * 300
    };
  }

  async clearFrameData(keepMeta = true) {
    await redis.del(this.frameKey);
    await redis.del(this.hashKey);
    await redis.del(this.snapshotKey);
    await redis.del(this.accessKey);
    await redis.del(this.ttlKey);

    if (keepMeta) {
      await redis.hset(this.metaKey, 'frameDataCleared', Date.now());
      await redis.hdel(this.metaKey, 'lastFrame');
      await redis.hdel(this.metaKey, 'lastSnapshot');
    }

    this.currentFrame = 0;
    this.pendingInputs = [];
    this.currentState = {
      player1: { hp: 100, maxHp: 100 },
      player2: { hp: 100, maxHp: 100 }
    };

    console.log(`[FrameBuffer:${this.roomId}] 帧数据已清除${keepMeta ? '（保留元信息）' : ''}`);
  }

  async hasFrameData() {
    const frameCount = await redis.hlen(this.frameKey);
    return frameCount > 0;
  }

  async clear() {
    await this.clearFrameData(false);
    await redis.hset(this.metaKey, 'lastFrame', 0);
    console.log(`[FrameBuffer:${this.roomId}] 清空所有数据`);
  }

  getFrameRate() {
    return FRAME_RATE;
  }

  getFrameInterval() {
    return FRAME_INTERVAL;
  }

  getSnapshotInterval() {
    return SNAPSHOT_INTERVAL;
  }

  getTTLConfig() {
    return {
      days: TTL_DAYS,
      seconds: TTL_SECONDS
    };
  }
}

module.exports = FrameBuffer;
