const redis = require('./redisConfig');
const FrameBuffer = require('./frameBuffer');

class ReplayService {
  async getReplayInfo(roomId) {
    const metaKey = `room:${roomId}:meta`;
    const metaData = await redis.hgetall(metaKey);

    if (Object.keys(metaData).length === 0) {
      return null;
    }

    const frameBuffer = new FrameBuffer(roomId);
    const totalFrames = await frameBuffer.getLastFrame();
    const players = metaData.players ? JSON.parse(metaData.players) : [];

    return {
      roomId,
      roomName: metaData.name,
      createdAt: parseInt(metaData.createdAt, 10),
      totalFrames,
      frameRate: parseInt(metaData.frameRate, 10) || 2,
      frameInterval: 1000 / (parseInt(metaData.frameRate, 10) || 2),
      players,
      status: metaData.status
    };
  }

  async getFrame(roomId, frameNum) {
    const frameBuffer = new FrameBuffer(roomId);
    return frameBuffer.getFrame(frameNum);
  }

  async getFrameRange(roomId, startFrame, endFrame) {
    const frameBuffer = new FrameBuffer(roomId);
    const end = Math.min(endFrame, await frameBuffer.getLastFrame());
    const frames = [];

    for (let i = startFrame; i <= end; i++) {
      const frame = await frameBuffer.getFrame(i);
      if (frame) frames.push(frame);
    }

    return frames;
  }

  async getAllFrames(roomId) {
    const frameBuffer = new FrameBuffer(roomId);
    return frameBuffer.getAllFrames();
  }

  async getLatestFrame(roomId) {
    const frameBuffer = new FrameBuffer(roomId);
    const lastFrame = await frameBuffer.getLastFrame();
    if (lastFrame === 0) return null;
    return frameBuffer.getFrame(lastFrame);
  }

  async saveReplayRecord(roomId, recordName) {
    const replayInfo = await this.getReplayInfo(roomId);
    if (!replayInfo) return null;

    const recordId = `replay:${Date.now()}`;
    const recordKey = `replay:record:${recordId}`;

    await redis.hset(recordKey, {
      id: recordId,
      name: recordName,
      roomId,
      createdAt: Date.now(),
      totalFrames: replayInfo.totalFrames,
      players: JSON.stringify(replayInfo.players),
      frameRate: replayInfo.frameRate
    });

    const frameBuffer = new FrameBuffer(roomId);
    const frames = await frameBuffer.getAllFrames();

    for (const frame of frames) {
      await redis.hset(`replay:frames:${recordId}`, frame.frame, JSON.stringify(frame));
    }

    await redis.sadd('replays:all', recordId);

    console.log(`[ReplayService] 保存回放记录: ${recordId} (${recordName})`);
    return {
      id: recordId,
      name: recordName,
      roomId,
      totalFrames: replayInfo.totalFrames,
      createdAt: Date.now()
    };
  }

  async getReplayRecord(recordId) {
    const recordKey = `replay:record:${recordId}`;
    const recordData = await redis.hgetall(recordKey);

    if (Object.keys(recordData).length === 0) return null;

    return {
      id: recordData.id,
      name: recordData.name,
      roomId: recordData.roomId,
      createdAt: parseInt(recordData.createdAt, 10),
      totalFrames: parseInt(recordData.totalFrames, 10),
      players: JSON.parse(recordData.players),
      frameRate: parseInt(recordData.frameRate, 10)
    };
  }

  async getReplayFrames(recordId, startFrame = 1, endFrame = null) {
    const record = await this.getReplayRecord(recordId);
    if (!record) return [];

    const end = endFrame || record.totalFrames;
    const frames = [];

    for (let i = startFrame; i <= end; i++) {
      const frameData = await redis.hget(`replay:frames:${recordId}`, i);
      if (frameData) frames.push(JSON.parse(frameData));
    }

    return frames;
  }

  async listReplayRecords() {
    const recordIds = await redis.smembers('replays:all');
    const records = [];

    for (const recordId of recordIds) {
      const record = await this.getReplayRecord(recordId);
      if (record) {
        records.push({
          id: record.id,
          name: record.name,
          roomId: record.roomId,
          totalFrames: record.totalFrames,
          playerCount: record.players.length,
          createdAt: record.createdAt
        });
      }
    }

    return records.sort((a, b) => b.createdAt - a.createdAt);
  }

  async deleteReplayRecord(recordId) {
    await redis.del(`replay:record:${recordId}`);
    await redis.del(`replay:frames:${recordId}`);
    await redis.srem('replays:all', recordId);
    console.log(`[ReplayService] 删除回放记录: ${recordId}`);
  }

  simulateGamePlay(roomId, durationMs = 10000) {
    return new Promise(async (resolve) => {
      const frameBuffer = new FrameBuffer(roomId);
      await frameBuffer.clear();
      await frameBuffer.start();

      const player1 = 'player_1';
      const player2 = 'player_2';
      const actions = ['attack', 'defend', 'skill'];

      const simulateInput = () => {
        const action1 = actions[Math.floor(Math.random() * actions.length)];
        const action2 = actions[Math.floor(Math.random() * actions.length)];

        frameBuffer.addInput(player1, action1, { target: player2, damage: 10 + Math.floor(Math.random() * 10) });
        frameBuffer.addInput(player2, action2, { target: player1, damage: 8 + Math.floor(Math.random() * 8) });
      };

      const inputInterval = setInterval(simulateInput, 1500);

      setTimeout(async () => {
        clearInterval(inputInterval);
        await frameBuffer.stop();
        const totalFrames = await frameBuffer.getLastFrame();
        console.log(`[ReplayService] 模拟战斗结束，共 ${totalFrames} 帧`);
        resolve(totalFrames);
      }, durationMs);
    });
  }
}

module.exports = new ReplayService();
