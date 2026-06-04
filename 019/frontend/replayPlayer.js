class ReplayPlayer {
  constructor(renderer) {
    this.renderer = renderer;
    this.frames = [];
    this.frameCache = new Map();
    this.cacheSize = 100;
    this.currentFrameIndex = 0;
    this.snapshotBaseFrame = 0;
    this.totalFrames = 0;
    this.isPlaying = false;
    this.isPaused = false;
    this.playbackSpeed = 1;
    this.frameInterval = 500;
    this.timer = null;
    this.roomId = null;
    this.recordId = null;
    this.replayInfo = null;
    this.gameState = this.createInitialGameState();
    this.eventListeners = {};
    this.clientId = this.generateClientId();
    this.ws = null;
    this.wsConnected = false;
    this.repairQueue = new Map();
    this.hashMismatchCount = 0;
    this.maxHashMismatchRetries = 3;
    this.useOptimizedLoad = true;
    this.useSnapshotJump = true;
    this.snapshotInterval = 20;
    this.loadingStats = {
      mode: 'full',
      skippedFrames: 0,
      loadedFrames: 0,
      loadTimeMs: 0
    };
    this.stats = {
      hashChecks: 0,
      hashMatches: 0,
      hashMismatches: 0,
      repairsReceived: 0,
      snapshotJumps: 0,
      cacheHits: 0,
      cacheMisses: 0
    };
    this.lastTickTime = 0;
    this.timerId = 0;
  }

  generateClientId() {
    return 'client_' + Math.random().toString(36).substr(2, 9) + '_' + Date.now();
  }

  createInitialGameState() {
    return {
      player1: {
        id: 'player_1',
        name: '玩家1',
        hp: 100,
        maxHp: 100,
        attack: 10,
        isAttacking: false,
        isDefending: false,
        color: '#4fc3f7',
        darkColor: '#0288d1'
      },
      player2: {
        id: 'player_2',
        name: '玩家2',
        hp: 100,
        maxHp: 100,
        attack: 10,
        isAttacking: false,
        isDefending: false,
        color: '#ef5350',
        darkColor: '#c62828'
      },
      frameInfo: {
        current: 0,
        total: 0,
        timestamp: Date.now()
      },
      actionText: null
    };
  }

  calculateFrameHash(frameData) {
    const hashInput = JSON.stringify({
      frame: frameData.frame,
      timestamp: frameData.timestamp,
      inputs: frameData.inputs
    });

    let hash = 0;
    for (let i = 0; i < hashInput.length; i++) {
      const char = hashInput.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    return Math.abs(hash).toString(16).padStart(16, '0');
  }

  verifyFrameHash(frame) {
    if (!frame || !frame.hash) return true;

    this.stats.hashChecks++;
    const calculatedHash = this.calculateFrameHash(frame);
    const isValid = calculatedHash === frame.hash;

    if (isValid) {
      this.stats.hashMatches++;
    } else {
      this.stats.hashMismatches++;
      console.warn(`[ReplayPlayer] 帧 ${frame.frame} 哈希校验失败`);
      console.warn(`  服务端哈希: ${frame.hash}`);
      console.warn(`  客户端哈希: ${calculatedHash}`);
    }

    return isValid;
  }

  async connectWebSocket() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return true;
    }

    return new Promise((resolve, reject) => {
      try {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.host}`;
        this.ws = new WebSocket(wsUrl);

        this.ws.onopen = () => {
          console.log('[ReplayPlayer] WebSocket 连接成功');
          this.wsConnected = true;

          if (this.roomId) {
            this.ws.send(JSON.stringify({
              type: 'join',
              roomId: this.roomId,
              playerId: this.clientId,
              clientId: this.clientId
            }));
          }

          resolve(true);
        };

        this.ws.onmessage = (event) => {
          try {
            const message = JSON.parse(event.data);
            this.handleWebSocketMessage(message);
          } catch (err) {
            console.error('[ReplayPlayer] WebSocket 消息解析错误:', err);
          }
        };

        this.ws.onclose = () => {
          console.log('[ReplayPlayer] WebSocket 连接关闭');
          this.wsConnected = false;
        };

        this.ws.onerror = (err) => {
          console.error('[ReplayPlayer] WebSocket 错误:', err);
          reject(err);
        };
      } catch (err) {
        console.error('[ReplayPlayer] WebSocket 连接失败:', err);
        reject(err);
      }
    });
  }

  handleWebSocketMessage(message) {
    const { type, data } = message;

    switch (type) {
      case 'frame_repair':
        this.handleRepairFrame(data);
        break;
      case 'frame':
        break;
      case 'joined':
        console.log('[ReplayPlayer] WebSocket 加入房间成功');
        break;
      case 'error':
        console.error('[ReplayPlayer] WebSocket 错误:', message.message);
        break;
    }
  }

  async requestRepairFrame(frameNum) {
    console.log(`[ReplayPlayer] 请求修复帧 ${frameNum}`);

    if (this.wsConnected && this.ws) {
      this.ws.send(JSON.stringify({
        type: 'repair_request',
        roomId: this.roomId,
        frameNum: frameNum,
        clientId: this.clientId
      }));
    } else {
      try {
        const response = await fetch(`/api/replay/rooms/${this.roomId}/frames/${frameNum}/repair`);
        const result = await response.json();

        if (result.success) {
          this.handleRepairFrame(result.data);
        }
      } catch (err) {
        console.error('[ReplayPlayer] HTTP 请求修复帧失败:', err);
      }
    }
  }

  async reportHashMismatch(frameNum, clientHash) {
    console.log(`[ReplayPlayer] 上报帧 ${frameNum} 哈希校验失败`);

    if (this.wsConnected && this.ws) {
      this.ws.send(JSON.stringify({
        type: 'hash_mismatch',
        roomId: this.roomId,
        frameNum: frameNum,
        hash: clientHash,
        clientId: this.clientId
      }));
    }

    const retryKey = `frame_${frameNum}`;
    const retryCount = this.repairQueue.get(retryKey) || 0;

    if (retryCount < this.maxHashMismatchRetries) {
      this.repairQueue.set(retryKey, retryCount + 1);
      await this.requestRepairFrame(frameNum);
    } else {
      console.error(`[ReplayPlayer] 帧 ${frameNum} 修复重试次数超限`);
    }
  }

  handleRepairFrame(repairData) {
    if (!repairData || !repairData.isRepair) return;

    console.log(`[ReplayPlayer] 收到修复包: 帧 ${repairData.frame}`);
    this.stats.repairsReceived++;

    if (repairData.frame >= this.snapshotBaseFrame) {
      const index = repairData.frame - this.snapshotBaseFrame - 1;
      if (index >= 0 && index < this.frames.length) {
        this.frames[index] = {
          ...this.frames[index],
          ...repairData,
          inputs: repairData.inputs
        };
      }
    }

    this.frameCache.set(repairData.frame, repairData);

    if (repairData.frame <= this.currentFrameIndex + this.snapshotBaseFrame) {
      this.refreshFromFrame(repairData.frame);
    }

    this.repairQueue.delete(`frame_${repairData.frame}`);
    this.emit('repaired', { frame: repairData.frame });
  }

  async getFrameFromCacheOrFetch(frameNum) {
    if (this.frameCache.has(frameNum)) {
      this.stats.cacheHits++;
      return this.frameCache.get(frameNum);
    }

    this.stats.cacheMisses++;

    try {
      const response = await fetch(`/api/replay/rooms/${this.roomId}/frames/${frameNum}`);
      const result = await response.json();

      if (result.success && result.data) {
        if (this.frameCache.size >= this.cacheSize) {
          const firstKey = this.frameCache.keys().next().value;
          this.frameCache.delete(firstKey);
        }

        this.frameCache.set(frameNum, result.data);
        return result.data;
      }
    } catch (err) {
      console.error(`[ReplayPlayer] 获取帧 ${frameNum} 失败:`, err);
    }

    return null;
  }

  async refreshFromFrame(fromFrame) {
    const targetAbsoluteFrame = this.currentFrameIndex + this.snapshotBaseFrame;

    if (fromFrame <= this.snapshotBaseFrame) {
      await this.seekToWithSnapshot(targetAbsoluteFrame - 1);
      return;
    }

    const startIndex = Math.max(0, fromFrame - this.snapshotBaseFrame - 1);

    for (let i = startIndex; i <= this.currentFrameIndex; i++) {
      if (this.frames[i]) {
        this.processFrame(this.frames[i], false);
      }
    }

    this.render();
  }

  on(event, callback) {
    if (!this.eventListeners[event]) {
      this.eventListeners[event] = [];
    }
    this.eventListeners[event].push(callback);
  }

  off(event, callback) {
    if (this.eventListeners[event]) {
      this.eventListeners[event] = this.eventListeners[event].filter(cb => cb !== callback);
    }
  }

  emit(event, data) {
    if (this.eventListeners[event]) {
      this.eventListeners[event].forEach(callback => callback(data));
    }
  }

  async loadRoomReplay(roomId) {
    this.roomId = roomId;
    this.recordId = null;

    const startTime = Date.now();

    try {
      this.connectWebSocket().catch(err => {
        console.log('[ReplayPlayer] WebSocket 连接失败，使用 HTTP 模式');
      });

      const infoResponse = await fetch(`/api/replay/rooms/${roomId}`);
      const infoData = await infoResponse.json();

      if (!infoData.success) {
        throw new Error(infoData.error || '获取回放信息失败');
      }

      this.replayInfo = infoData.data;
      this.frameInterval = this.replayInfo.frameInterval;

      if (this.replayInfo.players && this.replayInfo.players.length > 0) {
        if (this.replayInfo.players[0]) {
          Object.assign(this.gameState.player1, this.replayInfo.players[0]);
        }
        if (this.replayInfo.players[1]) {
          Object.assign(this.gameState.player2, this.replayInfo.players[1]);
        }
      }

      let framesData;
      if (this.useOptimizedLoad) {
        framesData = await this.loadFramesOptimized(roomId);
      } else {
        framesData = await this.loadFramesFull(roomId);
      }

      this.gameState.frameInfo.total = this.totalFrames;

      this.resetStats();
      this.loadingStats.loadTimeMs = Date.now() - startTime;

      console.log(`[ReplayPlayer] 回放加载完成:`);
      console.log(`  - 模式: ${this.loadingStats.mode}`);
      console.log(`  - 跳过帧数: ${this.loadingStats.skippedFrames}`);
      console.log(`  - 加载帧数: ${this.loadingStats.loadedFrames}`);
      console.log(`  - 总帧数: ${this.totalFrames}`);
      console.log(`  - 耗时: ${this.loadingStats.loadTimeMs}ms`);

      this.emit('loaded', {
        replayInfo: this.replayInfo,
        totalFrames: this.totalFrames,
        loadingStats: { ...this.loadingStats }
      });

      this.render();
      return true;
    } catch (err) {
      console.error('加载房间回放失败:', err);
      this.emit('error', err.message);
      return false;
    }
  }

  async loadFramesOptimized(roomId) {
    console.log('[ReplayPlayer] 使用优化模式加载回放...');

    try {
      const response = await fetch(`/api/replay/rooms/${roomId}/frames/optimized`);
      const result = await response.json();

      if (result.success && result.data.useSnapshot) {
        const { snapshot, frames, totalFrames, startFrame, skippedFrames } = result.data;

        if (snapshot && snapshot.state) {
          this.gameState.player1.hp = snapshot.state.player1.hp;
          this.gameState.player2.hp = snapshot.state.player2.hp;
        }

        this.frames = frames;
        this.snapshotBaseFrame = startFrame - 1;
        this.totalFrames = totalFrames;
        this.currentFrameIndex = 0;

        this.loadingStats.mode = 'optimized';
        this.loadingStats.skippedFrames = skippedFrames;
        this.loadingStats.loadedFrames = frames.length;

        return frames;
      }
    } catch (err) {
      console.warn('[ReplayPlayer] 优化加载失败，回退到完整加载:', err);
    }

    return this.loadFramesFull(roomId);
  }

  async loadFramesFull(roomId) {
    console.log('[ReplayPlayer] 使用完整模式加载回放...');

    const response = await fetch(`/api/replay/rooms/${roomId}/frames`);
    const result = await response.json();

    if (!result.success) {
      throw new Error(result.error || '获取帧数据失败');
    }

    this.frames = result.data;
    this.snapshotBaseFrame = 0;
    this.totalFrames = result.data.length;
    this.currentFrameIndex = 0;

    this.loadingStats.mode = 'full';
    this.loadingStats.skippedFrames = 0;
    this.loadingStats.loadedFrames = result.data.length;

    return result.data;
  }

  async loadRecordReplay(recordId) {
    this.recordId = recordId;
    this.roomId = null;
    this.wsConnected = false;

    const startTime = Date.now();

    try {
      const recordResponse = await fetch(`/api/replay/records/${recordId}`);
      const recordData = await recordResponse.json();

      if (!recordData.success) {
        throw new Error(recordData.error || '获取回放记录失败');
      }

      this.replayInfo = recordData.data;
      this.frameInterval = 1000 / (this.replayInfo.frameRate || 2);

      if (this.replayInfo.players && this.replayInfo.players.length > 0) {
        if (this.replayInfo.players[0]) {
          Object.assign(this.gameState.player1, this.replayInfo.players[0]);
        }
        if (this.replayInfo.players[1]) {
          Object.assign(this.gameState.player2, this.replayInfo.players[1]);
        }
      }

      const framesResponse = await fetch(`/api/replay/records/${recordId}/frames`);
      const framesData = await framesResponse.json();

      if (!framesData.success) {
        throw new Error(framesData.error || '获取帧数据失败');
      }

      this.frames = framesData.data;
      this.snapshotBaseFrame = 0;
      this.totalFrames = framesData.data.length;
      this.currentFrameIndex = 0;
      this.gameState.frameInfo.total = this.totalFrames;

      this.resetStats();
      this.loadingStats = {
        mode: 'record',
        skippedFrames: 0,
        loadedFrames: framesData.data.length,
        loadTimeMs: Date.now() - startTime
      };

      this.emit('loaded', {
        replayInfo: this.replayInfo,
        totalFrames: this.totalFrames,
        loadingStats: { ...this.loadingStats }
      });

      this.render();
      return true;
    } catch (err) {
      console.error('加载回放记录失败:', err);
      this.emit('error', err.message);
      return false;
    }
  }

  resetStats() {
    this.stats = {
      hashChecks: 0,
      hashMatches: 0,
      hashMismatches: 0,
      repairsReceived: 0,
      snapshotJumps: 0,
      cacheHits: 0,
      cacheMisses: 0
    };
  }

  async seekToWithSnapshot(frameIndex) {
    const absoluteFrame = frameIndex + 1;

    if (absoluteFrame < this.snapshotBaseFrame + 1 ||
        absoluteFrame > this.snapshotBaseFrame + this.frames.length) {
      console.log(`[ReplayPlayer] 帧 ${absoluteFrame} 超出当前范围，重新加载...`);

      try {
        const response = await fetch(`/api/replay/rooms/${this.roomId}/jump/${absoluteFrame}`);
        const result = await response.json();

        if (result.success && result.data.snapshot) {
          const { snapshot, frames, startFrame } = result.data;

          this.stopTimer();

          this.gameState.player1.isAttacking = false;
          this.gameState.player1.isDefending = false;
          this.gameState.player2.isAttacking = false;
          this.gameState.player2.isDefending = false;

          if (snapshot && snapshot.state) {
            this.gameState.player1.hp = snapshot.state.player1.hp;
            this.gameState.player2.hp = snapshot.state.player2.hp;
            console.log(`[ReplayPlayer] 应用快照状态: P1=${snapshot.state.player1.hp}, P2=${snapshot.state.player2.hp}`);
          }

          this.frames = frames;
          this.snapshotBaseFrame = startFrame - 1;
          this.currentFrameIndex = 0;

          const targetIndex = absoluteFrame - this.snapshotBaseFrame - 1;
          console.log(`[ReplayPlayer] 快照跳转: 绝对帧=${absoluteFrame}, 基准帧=${this.snapshotBaseFrame}, 目标索引=${targetIndex}`);

          for (let i = 0; i <= targetIndex && i < this.frames.length; i++) {
            this.processFrame(this.frames[i], false);
          }

          this.currentFrameIndex = Math.min(targetIndex, this.frames.length - 1);
          this.stats.snapshotJumps++;

          console.log(`[ReplayPlayer] 跳转完成: P1=${this.gameState.player1.hp}, P2=${this.gameState.player2.hp}`);

          this.emit('seek', { currentFrame: absoluteFrame, usedSnapshot: true });
          this.render();

          if (this.isPlaying && !this.isPaused) {
            this.startTimer();
          }
          return;
        }
      } catch (err) {
        console.warn('[ReplayPlayer] 快照跳转失败，使用普通跳转:', err);
      }
    }

    const localIndex = absoluteFrame - this.snapshotBaseFrame - 1;
    this.seekTo(localIndex);
  }

  applySnapshotJump(jumpData) {
    const { snapshot, frames, startFrame } = jumpData;

    if (snapshot && snapshot.state) {
      this.gameState.player1.hp = snapshot.state.player1.hp;
      this.gameState.player2.hp = snapshot.state.player2.hp;
    }

    const targetFrame = this.currentFrameIndex + this.snapshotBaseFrame + 1;
    for (const frame of frames) {
      if (frame.frame <= targetFrame) {
        this.processFrame(frame, false);
      }
    }

    this.emit('seek', { currentFrame: targetFrame, usedSnapshot: true });
    this.render();
  }

  play() {
    if (this.isPlaying && !this.isPaused) return;
    if (this.frames.length === 0) return;

    this.isPlaying = true;
    this.isPaused = false;

    this.emit('play', { currentFrame: this.getAbsoluteFrame() });

    this.startTimer();
  }

  pause() {
    if (!this.isPlaying) return;

    this.isPaused = true;
    this.stopTimer();

    this.emit('pause', { currentFrame: this.getAbsoluteFrame() });
  }

  resume() {
    if (!this.isPaused) return;

    this.isPaused = false;
    this.startTimer();

    this.emit('resume', { currentFrame: this.getAbsoluteFrame() });
  }

  stop() {
    this.isPlaying = false;
    this.isPaused = false;
    this.stopTimer();
    this.currentFrameIndex = 0;
    this.snapshotBaseFrame = 0;
    this.gameState.player1.hp = this.gameState.player1.maxHp;
    this.gameState.player2.hp = this.gameState.player2.maxHp;
    this.gameState.player1.isAttacking = false;
    this.gameState.player1.isDefending = false;
    this.gameState.player2.isAttacking = false;
    this.gameState.player2.isDefending = false;
    this.gameState.actionText = null;

    this.emit('stop');

    this.render();
  }

  seekTo(frameIndex) {
    if (frameIndex < 0 || frameIndex >= this.frames.length) return;

    this.stopTimer();

    this.gameState.player1.isAttacking = false;
    this.gameState.player1.isDefending = false;
    this.gameState.player2.isAttacking = false;
    this.gameState.player2.isDefending = false;

    if (this.snapshotBaseFrame === 0) {
      this.gameState.player1.hp = this.gameState.player1.maxHp;
      this.gameState.player2.hp = this.gameState.player2.maxHp;
      console.log(`[ReplayPlayer] seekTo: 无快照基准，重置血量为满值`);
    } else {
      const nearestSnapshotFrame = Math.floor((this.snapshotBaseFrame + 1) / 20) * 20;
      console.log(`[ReplayPlayer] seekTo: 使用快照基准帧=${nearestSnapshotFrame}, 不从0开始计算`);
    }

    for (let i = 0; i <= frameIndex; i++) {
      this.processFrame(this.frames[i], false);
    }

    this.currentFrameIndex = frameIndex;

    this.emit('seek', { currentFrame: this.getAbsoluteFrame(), usedSnapshot: this.snapshotBaseFrame > 0 });

    this.render();

    if (this.isPlaying && !this.isPaused) {
      this.startTimer();
    }
  }

  getAbsoluteFrame() {
    return this.currentFrameIndex + this.snapshotBaseFrame + 1;
  }

  nextFrame() {
    if (this.currentFrameIndex >= this.frames.length - 1) return;

    this.stopTimer();
    this.currentFrameIndex++;
    const frame = this.frames[this.currentFrameIndex];

    this.processFrame(frame, true);

    if (!this.verifyFrameHash(frame)) {
      const clientHash = this.calculateFrameHash(frame);
      this.reportHashMismatch(frame.frame, clientHash);
    }

    this.emit('nextFrame', { currentFrame: this.getAbsoluteFrame() });

    this.render();
  }

  prevFrame() {
    if (this.currentFrameIndex <= 0) return;

    this.seekTo(this.currentFrameIndex - 1);
  }

  setSpeed(speed) {
    const validSpeeds = [0.5, 1, 2];
    if (!validSpeeds.includes(speed)) return;

    this.playbackSpeed = speed;

    if (this.isPlaying && !this.isPaused) {
      this.stopTimer();
      this.startTimer();
    }

    this.emit('speedChange', { speed });
  }

  startTimer() {
    this.stopTimer();

    const interval = this.frameInterval / this.playbackSpeed;
    this.timerId++;
    const currentTimerId = this.timerId;

    this.lastTickTime = Date.now();
    this.timer = setInterval(() => {
      if (this.timerId !== currentTimerId) {
        return;
      }
      this.tick();
    }, interval);
  }

  stopTimer() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.timerId++;
  }

  tick() {
    if (this.isPaused || !this.isPlaying) {
      this.stopTimer();
      return;
    }

    if (this.currentFrameIndex >= this.frames.length - 1) {
      this.stop();
      this.emit('end');
      return;
    }

    this.currentFrameIndex++;
    const frame = this.frames[this.currentFrameIndex];

    if (!this.verifyFrameHash(frame)) {
      const clientHash = this.calculateFrameHash(frame);
      this.reportHashMismatch(frame.frame, clientHash);
    }

    this.processFrame(frame, true);

    this.emit('frame', {
      currentFrame: this.getAbsoluteFrame(),
      totalFrames: this.totalFrames,
      stats: { ...this.stats }
    });

    this.render();
  }

  processFrame(frame, showEffects) {
    if (!frame || !frame.inputs) return;

    this.gameState.frameInfo.current = frame.frame;
    this.gameState.frameInfo.timestamp = frame.timestamp;

    this.gameState.player1.isAttacking = false;
    this.gameState.player1.isDefending = false;
    this.gameState.player2.isAttacking = false;
    this.gameState.player2.isDefending = false;

    for (const input of frame.inputs) {
      this.processInput(input, showEffects);
    }
  }

  processInput(input, showEffects) {
    const { playerId, action, data } = input;
    const attacker = playerId === 'player_1' ? this.gameState.player1 : this.gameState.player2;
    const defender = playerId === 'player_1' ? this.gameState.player2 : this.gameState.player1;

    const actionNames = {
      attack: '攻击',
      defend: '防御',
      skill: '技能'
    };

    const actionColors = {
      attack: '#ef5350',
      defend: '#4fc3f7',
      skill: '#ab47bc'
    };

    if (action === 'attack') {
      attacker.isAttacking = true;

      let damage = data?.damage || attacker.attack;
      if (defender.isDefending) {
        damage = Math.floor(damage * 0.3);
      }

      defender.hp = Math.max(0, defender.hp - damage);

      if (showEffects) {
        const defenderX = defender === this.gameState.player1 ? 150 : 650;
        this.renderer.drawDamageNumber(damage, defenderX, 180, damage > 15);
        this.renderer.drawActionEffect('attack', defenderX, 200);
      }

      if (showEffects) {
        this.gameState.actionText = {
          text: `${attacker.name} ${actionNames[action]}! 造成 ${damage} 点伤害`,
          color: actionColors[action]
        };
        setTimeout(() => {
          this.gameState.actionText = null;
        }, 500);
      }
    } else if (action === 'defend') {
      attacker.isDefending = true;

      if (showEffects) {
        const attackerX = attacker === this.gameState.player1 ? 150 : 650;
        this.renderer.drawActionEffect('defend', attackerX, 200);

        this.gameState.actionText = {
          text: `${attacker.name} 进入防御姿态!`,
          color: actionColors[action]
        };
        setTimeout(() => {
          this.gameState.actionText = null;
        }, 500);
      }
    } else if (action === 'skill') {
      attacker.isAttacking = true;

      let damage = (data?.damage || attacker.attack) * 2;
      if (defender.isDefending) {
        damage = Math.floor(damage * 0.3);
      }

      defender.hp = Math.max(0, defender.hp - damage);

      if (showEffects) {
        const defenderX = defender === this.gameState.player1 ? 150 : 650;
        this.renderer.drawDamageNumber(damage, defenderX, 180, true);
        this.renderer.drawActionEffect('skill', defenderX, 200);

        this.gameState.actionText = {
          text: `${attacker.name} 释放${actionNames[action]}! 造成 ${damage} 点伤害!`,
          color: actionColors[action]
        };
        setTimeout(() => {
          this.gameState.actionText = null;
        }, 500);
      }
    }
  }

  render() {
    this.renderer.render(this.gameState);
  }

  getCurrentFrame() {
    return this.getAbsoluteFrame();
  }

  getTotalFrames() {
    return this.totalFrames;
  }

  getPlaybackSpeed() {
    return this.playbackSpeed;
  }

  isCurrentlyPlaying() {
    return this.isPlaying && !this.isPaused;
  }

  isCurrentlyPaused() {
    return this.isPaused;
  }

  getStats() {
    return { ...this.stats };
  }

  getLoadingStats() {
    return { ...this.loadingStats };
  }

  getMemoryUsage() {
    return {
      framesLoaded: this.frames.length,
      cacheSize: this.frameCache.size,
      estimatedMB: Math.round((this.frames.length * 500 + this.frameCache.size * 500) / 1024 / 1024 * 100) / 100
    };
  }

  destroy() {
    this.stopTimer();
    this.frames = [];
    this.frameCache.clear();
    this.eventListeners = {};

    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}

window.ReplayPlayer = ReplayPlayer;
