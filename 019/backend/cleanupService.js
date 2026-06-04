const redis = require('./redisConfig');
const FrameBuffer = require('./frameBuffer');

const CLEANUP_INTERVAL = 60 * 60 * 1000;
const TTL_DAYS = 7;
const TTL_MS = TTL_DAYS * 24 * 60 * 60 * 1000;

class CleanupService {
  constructor() {
    this.timer = null;
    this.isRunning = false;
    this.stats = {
      lastCleanup: null,
      roomsScanned: 0,
      roomsCleaned: 0,
      totalFramesCleared: 0,
      totalMemorySaved: 0
    };
  }

  start() {
    if (this.isRunning) return;

    this.isRunning = true;
    console.log('[CleanupService] 启动自动清理服务');
    console.log(`[CleanupService] 清理周期: ${CLEANUP_INTERVAL / 1000 / 60} 分钟`);
    console.log(`[CleanupService] TTL: ${TTL_DAYS} 天`);

    this.runCleanup();

    this.timer = setInterval(() => {
      this.runCleanup();
    }, CLEANUP_INTERVAL);
  }

  stop() {
    this.isRunning = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    console.log('[CleanupService] 停止自动清理服务');
  }

  async runCleanup() {
    console.log('[CleanupService] 开始执行清理任务...');
    const startTime = Date.now();

    try {
      const roomIds = await redis.smembers('rooms:active');
      this.stats.roomsScanned = roomIds.length;
      this.stats.roomsCleaned = 0;
      this.stats.totalFramesCleared = 0;
      this.stats.totalMemorySaved = 0;

      for (const roomId of roomIds) {
        await this.checkAndCleanRoom(roomId);
      }

      await this.cleanupOrphanedFrames();

      this.stats.lastCleanup = Date.now();
      const duration = Date.now() - startTime;

      console.log(`[CleanupService] 清理完成`);
      console.log(`  - 扫描房间: ${this.stats.roomsScanned}`);
      console.log(`  - 清理房间: ${this.stats.roomsCleaned}`);
      console.log(`  - 清理帧数: ${this.stats.totalFramesCleared}`);
      console.log(`  - 节省内存: ~${Math.round(this.stats.totalMemorySaved / 1024)} KB`);
      console.log(`  - 耗时: ${duration}ms`);

    } catch (err) {
      console.error('[CleanupService] 清理任务出错:', err);
    }
  }

  async checkAndCleanRoom(roomId) {
    const metaKey = `room:${roomId}:meta`;
    const accessKey = `access:${roomId}`;

    const metaData = await redis.hgetall(metaKey);
    if (Object.keys(metaData).length === 0) {
      await redis.srem('rooms:active', roomId);
      return;
    }

    if (metaData.status === 'playing') {
      return;
    }

    const lastAccessStr = await redis.get(accessKey);
    const lastAccess = lastAccessStr ? parseInt(lastAccessStr, 10) : 0;

    const createdTime = metaData.createdAt ? parseInt(metaData.createdAt, 10) : 0;
    const effectiveTime = Math.max(lastAccess, createdTime);
    const age = Date.now() - effectiveTime;

    if (age > TTL_MS) {
      await this.cleanRoomFrames(roomId, metaData);
    }
  }

  async cleanRoomFrames(roomId, metaData) {
    const frameBuffer = new FrameBuffer(roomId);

    const memoryInfo = await frameBuffer.estimateMemoryUsage();

    if (memoryInfo.frameCount > 0) {
      await frameBuffer.clearFrameData(true);

      this.stats.roomsCleaned++;
      this.stats.totalFramesCleared += memoryInfo.frameCount;
      this.stats.totalMemorySaved += memoryInfo.estimatedBytes;

      console.log(`[CleanupService] 清理房间 ${roomId}:`);
      console.log(`  - 名称: ${metaData.name || '未知'}`);
      console.log(`  - 清理帧数: ${memoryInfo.frameCount}`);
      console.log(`  - 快照数: ${memoryInfo.snapshotCount}`);
      console.log(`  - 节省内存: ~${Math.round(memoryInfo.estimatedBytes / 1024)} KB`);
    }
  }

  async cleanupOrphanedFrames() {
    console.log('[CleanupService] 清理孤立帧数据...');

    const stream = redis.scanStream({
      match: 'frames:*',
      count: 100
    });

    const frameKeys = [];
    for await (const keys of stream) {
      frameKeys.push(...keys);
    }

    const activeRooms = await redis.smembers('rooms:active');
    const activeRoomSet = new Set(activeRooms);

    let orphanedCount = 0;
    for (const key of frameKeys) {
      const match = key.match(/^frames:([^:]+)/);
      if (match && !activeRoomSet.has(match[1])) {
        await redis.del(key);
        orphanedCount++;
      }
    }

    if (orphanedCount > 0) {
      console.log(`[CleanupService] 清理孤立帧 Key: ${orphanedCount}`);
    }
  }

  async forceCleanRoom(roomId) {
    const frameBuffer = new FrameBuffer(roomId);
    const memoryInfo = await frameBuffer.estimateMemoryUsage();

    await frameBuffer.clearFrameData(true);

    console.log(`[CleanupService] 强制清理房间 ${roomId}`);
    console.log(`  - 清理帧数: ${memoryInfo.frameCount}`);
    console.log(`  - 节省内存: ~${Math.round(memoryInfo.estimatedBytes / 1024)} KB`);

    return memoryInfo;
  }

  async getExpiringRooms(days = 1) {
    const roomIds = await redis.smembers('rooms:active');
    const threshold = days * 24 * 60 * 60 * 1000;
    const expiring = [];

    for (const roomId of roomIds) {
      const accessKey = `access:${roomId}`;
      const metaKey = `room:${roomId}:meta`;

      const lastAccessStr = await redis.get(accessKey);
      const lastAccess = lastAccessStr ? parseInt(lastAccessStr, 10) : 0;
      const age = Date.now() - lastAccess;

      if (age > TTL_MS - threshold) {
        const metaData = await redis.hgetall(metaKey);
        const frameBuffer = new FrameBuffer(roomId);
        const memoryInfo = await frameBuffer.estimateMemoryUsage();

        expiring.push({
          roomId,
          name: metaData.name || '未知',
          lastAccess,
          ageDays: Math.round(age / 1000 / 60 / 60 / 24 * 100) / 100,
          ttlRemaining: Math.max(0, TTL_MS - age),
          ttlRemainingDays: Math.round((TTL_MS - age) / 1000 / 60 / 60 / 24 * 100) / 100,
          frameCount: memoryInfo.frameCount,
          estimatedSizeKB: Math.round(memoryInfo.estimatedBytes / 1024)
        });
      }
    }

    return expiring.sort((a, b) => a.ttlRemaining - b.ttlRemaining);
  }

  getStats() {
    return {
      ...this.stats,
      config: {
        ttlDays: TTL_DAYS,
        cleanupIntervalMinutes: CLEANUP_INTERVAL / 1000 / 60
      }
    };
  }

  async getSystemMemoryStats() {
    const stream = redis.scanStream({
      match: 'frames:*',
      count: 100
    });

    let totalFrames = 0;
    let totalSnapshots = 0;
    const roomFrameCounts = new Map();

    for await (const keys of stream) {
      for (const key of keys) {
        const match = key.match(/^frames:([^:]+):?(.*)$/);
        if (match) {
          const roomId = match[1];
          const type = match[2] || 'frames';
          const count = await redis.hlen(key);

          if (!roomFrameCounts.has(roomId)) {
            roomFrameCounts.set(roomId, { frames: 0, snapshots: 0 });
          }

          const roomStats = roomFrameCounts.get(roomId);
          if (type === 'snapshots') {
            roomStats.snapshots = count;
            totalSnapshots += count;
          } else {
            roomStats.frames = count;
            totalFrames += count;
          }
        }
      }
    }

    const activeRooms = await redis.smembers('rooms:active');

    return {
      activeRooms: activeRooms.length,
      totalFrames,
      totalSnapshots,
      estimatedTotalKB: Math.round((totalFrames * 500 + totalSnapshots * 300) / 1024),
      roomBreakdown: Array.from(roomFrameCounts.entries()).map(([roomId, stats]) => ({
        roomId,
        ...stats,
        estimatedKB: Math.round((stats.frames * 500 + stats.snapshots * 300) / 1024)
      })).sort((a, b) => b.estimatedKB - a.estimatedKB)
    };
  }
}

module.exports = new CleanupService();
