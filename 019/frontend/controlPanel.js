class ControlPanel {
  constructor(player, elements) {
    this.player = player;
    this.elements = {
      playBtn: document.getElementById(elements.playBtn),
      pauseBtn: document.getElementById(elements.pauseBtn),
      stopBtn: document.getElementById(elements.stopBtn),
      prevFrameBtn: document.getElementById(elements.prevFrameBtn),
      nextFrameBtn: document.getElementById(elements.nextFrameBtn),
      speed05Btn: document.getElementById(elements.speed05Btn),
      speed1Btn: document.getElementById(elements.speed1Btn),
      speed2Btn: document.getElementById(elements.speed2Btn),
      frameSlider: document.getElementById(elements.frameSlider),
      frameInfo: document.getElementById(elements.frameInfo),
      speedInfo: document.getElementById(elements.speedInfo),
      statusInfo: document.getElementById(elements.statusInfo),
      roomList: document.getElementById(elements.roomList),
      recordList: document.getElementById(elements.recordList),
      loadRoomBtn: document.getElementById(elements.loadRoomBtn),
      loadRecordBtn: document.getElementById(elements.loadRecordBtn),
      createRoomBtn: document.getElementById(elements.createRoomBtn),
      simulateBtn: document.getElementById(elements.simulateBtn),
      saveReplayBtn: document.getElementById(elements.saveReplayBtn),
      roomNameInput: document.getElementById(elements.roomNameInput),
      simulateDurationInput: document.getElementById(elements.simulateDurationInput),
      replayNameInput: document.getElementById(elements.replayNameInput)
    };

    this.currentRoomId = null;
    this.currentRecordId = null;

    this.bindEvents();
    this.setupPlayerListeners();
    this.updateSpeedButtons(1);
    this.updatePlayButtons();
    this.loadRoomList();
    this.loadRecordList();
  }

  bindEvents() {
    if (this.elements.playBtn) {
      this.elements.playBtn.addEventListener('click', () => {
        if (this.player.isCurrentlyPaused()) {
          this.player.resume();
        } else {
          this.player.play();
        }
      });
    }

    if (this.elements.pauseBtn) {
      this.elements.pauseBtn.addEventListener('click', () => {
        this.player.pause();
      });
    }

    if (this.elements.stopBtn) {
      this.elements.stopBtn.addEventListener('click', () => {
        this.player.stop();
      });
    }

    if (this.elements.prevFrameBtn) {
      this.elements.prevFrameBtn.addEventListener('click', () => {
        this.player.prevFrame();
      });
    }

    if (this.elements.nextFrameBtn) {
      this.elements.nextFrameBtn.addEventListener('click', () => {
        this.player.nextFrame();
      });
    }

    if (this.elements.speed05Btn) {
      this.elements.speed05Btn.addEventListener('click', () => {
        this.player.setSpeed(0.5);
      });
    }

    if (this.elements.speed1Btn) {
      this.elements.speed1Btn.addEventListener('click', () => {
        this.player.setSpeed(1);
      });
    }

    if (this.elements.speed2Btn) {
      this.elements.speed2Btn.addEventListener('click', () => {
        this.player.setSpeed(2);
      });
    }

    if (this.elements.frameSlider) {
      this.elements.frameSlider.addEventListener('input', (e) => {
        const frameIndex = parseInt(e.target.value, 10) - 1;
        this.player.seekToWithSnapshot(frameIndex);
      });
    }

    if (this.elements.loadRoomBtn) {
      this.elements.loadRoomBtn.addEventListener('click', () => {
        const roomId = this.elements.roomList?.value;
        if (roomId) {
          this.loadRoomReplay(roomId);
        } else {
          alert('请选择一个房间');
        }
      });
    }

    if (this.elements.loadRecordBtn) {
      this.elements.loadRecordBtn.addEventListener('click', () => {
        const recordId = this.elements.recordList?.value;
        if (recordId) {
          this.loadRecordReplay(recordId);
        } else {
          alert('请选择一个回放记录');
        }
      });
    }

    if (this.elements.createRoomBtn) {
      this.elements.createRoomBtn.addEventListener('click', () => {
        this.createRoom();
      });
    }

    if (this.elements.simulateBtn) {
      this.elements.simulateBtn.addEventListener('click', () => {
        this.simulateBattle();
      });
    }

    if (this.elements.saveReplayBtn) {
      this.elements.saveReplayBtn.addEventListener('click', () => {
        this.saveReplay();
      });
    }

    document.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') return;

      switch (e.key) {
        case ' ':
          e.preventDefault();
          if (this.player.isCurrentlyPlaying()) {
            this.player.pause();
          } else {
            this.player.play();
          }
          break;
        case 'ArrowLeft':
          e.preventDefault();
          this.player.prevFrame();
          break;
        case 'ArrowRight':
          e.preventDefault();
          this.player.nextFrame();
          break;
        case '1':
          e.preventDefault();
          this.player.setSpeed(0.5);
          break;
        case '2':
          e.preventDefault();
          this.player.setSpeed(1);
          break;
        case '3':
          e.preventDefault();
          this.player.setSpeed(2);
          break;
      }
    });
  }

  setupPlayerListeners() {
    this.player.on('loaded', (data) => {
      this.updateFrameInfo(1, data.totalFrames);
      this.updateSlider(data.totalFrames);
      this.setStatus('已加载');
      if (this.elements.frameInfo) {
        this.elements.frameInfo.textContent = `帧: 1 / ${data.totalFrames}`;
      }
    });

    this.player.on('play', (data) => {
      this.updatePlayButtons();
      this.setStatus('播放中');
    });

    this.player.on('pause', (data) => {
      this.updatePlayButtons();
      this.setStatus('已暂停');
    });

    this.player.on('resume', (data) => {
      this.updatePlayButtons();
      this.setStatus('播放中');
    });

    this.player.on('stop', () => {
      this.updatePlayButtons();
      this.updateFrameInfo(1, this.player.getTotalFrames());
      this.setStatus('已停止');
      if (this.elements.frameSlider) {
        this.elements.frameSlider.value = 1;
      }
      if (this.elements.frameInfo) {
        this.elements.frameInfo.textContent = `帧: 1 / ${this.player.getTotalFrames()}`;
      }
    });

    this.player.on('frame', (data) => {
      this.updateFrameInfo(data.currentFrame, data.totalFrames);
      if (this.elements.frameSlider && !this.elements.frameSlider.matches(':active')) {
        this.elements.frameSlider.value = data.currentFrame;
      }
      if (this.elements.frameInfo) {
        this.elements.frameInfo.textContent = `帧: ${data.currentFrame} / ${data.totalFrames}`;
      }
    });

    this.player.on('seek', (data) => {
      this.updateFrameInfo(data.currentFrame, this.player.getTotalFrames());
      if (this.elements.frameSlider) {
        this.elements.frameSlider.value = data.currentFrame;
      }
      if (this.elements.frameInfo) {
        this.elements.frameInfo.textContent = `帧: ${data.currentFrame} / ${this.player.getTotalFrames()}`;
      }
    });

    this.player.on('nextFrame', (data) => {
      this.updateFrameInfo(data.currentFrame, this.player.getTotalFrames());
      if (this.elements.frameSlider) {
        this.elements.frameSlider.value = data.currentFrame;
      }
      if (this.elements.frameInfo) {
        this.elements.frameInfo.textContent = `帧: ${data.currentFrame} / ${this.player.getTotalFrames()}`;
      }
    });

    this.player.on('speedChange', (data) => {
      this.updateSpeedButtons(data.speed);
      if (this.elements.speedInfo) {
        this.elements.speedInfo.textContent = `速度: ${data.speed}x`;
      }
    });

    this.player.on('end', () => {
      this.updatePlayButtons();
      this.setStatus('播放结束');
    });

    this.player.on('error', (error) => {
      this.setStatus(`错误: ${error}`, true);
      alert(`加载失败: ${error}`);
    });

    this.player.on('repaired', (data) => {
      this.setStatus(`帧 ${data.frame} 已修复`);
      console.log(`[ControlPanel] 帧 ${data.frame} 修复完成`);
    });

    this.player.on('seek', (data) => {
      if (data.usedSnapshot) {
        this.setStatus(`快照跳转: 帧 ${data.currentFrame}`);
        console.log(`[ControlPanel] 使用快照跳转到帧 ${data.currentFrame}`);
      }

      if (this.elements.frameSlider && !this.elements.frameSlider.matches(':active')) {
        this.elements.frameSlider.value = data.currentFrame;
      }
      if (this.elements.frameInfo) {
        this.elements.frameInfo.textContent = `帧: ${data.currentFrame} / ${this.player.getTotalFrames()}`;
      }

      this.updatePlayButtons();
    });

    this.player.on('frame', (data) => {
      if (data.stats && this.updateStatsDisplay) {
        this.updateStatsDisplay(data.stats);
      }
    });
  }

  updateStatsDisplay(stats) {
    console.log('[Stats]', stats);
  }

  updatePlayButtons() {
    const isPlaying = this.player.isCurrentlyPlaying();
    const isPaused = this.player.isCurrentlyPaused();
    const isActive = isPlaying || isPaused;

    if (this.elements.playBtn) {
      this.elements.playBtn.disabled = isPlaying && !isPaused;
      this.elements.playBtn.textContent = isPaused ? '继续' : '播放';
    }

    if (this.elements.pauseBtn) {
      this.elements.pauseBtn.disabled = !isPlaying || isPaused;
    }

    if (this.elements.stopBtn) {
      this.elements.stopBtn.disabled = !isActive;
    }
  }

  updateSpeedButtons(currentSpeed) {
    const buttons = [
      { btn: this.elements.speed05Btn, speed: 0.5 },
      { btn: this.elements.speed1Btn, speed: 1 },
      { btn: this.elements.speed2Btn, speed: 2 }
    ];

    buttons.forEach(({ btn, speed }) => {
      if (btn) {
        btn.classList.toggle('active', speed === currentSpeed);
      }
    });
  }

  updateFrameInfo(current, total) {
    if (this.elements.frameInfo) {
      this.elements.frameInfo.textContent = `帧: ${current} / ${total}`;
    }
  }

  updateSlider(total) {
    if (this.elements.frameSlider) {
      this.elements.frameSlider.min = 1;
      this.elements.frameSlider.max = total;
      this.elements.frameSlider.value = 1;
      this.elements.frameSlider.disabled = total === 0;
    }
  }

  setStatus(text, isError = false) {
    if (this.elements.statusInfo) {
      this.elements.statusInfo.textContent = `状态: ${text}`;
      this.elements.statusInfo.style.color = isError ? '#f44336' : '#4caf50';
    }
  }

  async loadRoomList() {
    try {
      const response = await fetch('/api/rooms');
      const data = await response.json();

      if (data.success && this.elements.roomList) {
        this.elements.roomList.innerHTML = '';

        if (data.data.length === 0) {
          const option = document.createElement('option');
          option.value = '';
          option.textContent = '暂无房间，请先创建';
          this.elements.roomList.appendChild(option);
        } else {
          data.data.forEach(room => {
            const option = document.createElement('option');
            option.value = room.id;
            option.textContent = `${room.name} (${room.status} - ${room.playerCount}/${room.maxPlayers}人)`;
            this.elements.roomList.appendChild(option);
          });
        }
      }
    } catch (err) {
      console.error('加载房间列表失败:', err);
    }
  }

  async loadRecordList() {
    try {
      const response = await fetch('/api/replay/records');
      const data = await response.json();

      if (data.success && this.elements.recordList) {
        this.elements.recordList.innerHTML = '';

        if (data.data.length === 0) {
          const option = document.createElement('option');
          option.value = '';
          option.textContent = '暂无回放记录';
          this.elements.recordList.appendChild(option);
        } else {
          data.data.forEach(record => {
            const option = document.createElement('option');
            option.value = record.id;
            const date = new Date(record.createdAt).toLocaleString();
            option.textContent = `${record.name} (${record.totalFrames}帧 - ${date})`;
            this.elements.recordList.appendChild(option);
          });
        }
      }
    } catch (err) {
      console.error('加载回放列表失败:', err);
    }
  }

  async loadRoomReplay(roomId) {
    this.setStatus('加载中...');
    this.currentRoomId = roomId;
    this.currentRecordId = null;
    const success = await this.player.loadRoomReplay(roomId);
    if (success) {
      this.setStatus('房间回放加载成功');
    }
  }

  async loadRecordReplay(recordId) {
    this.setStatus('加载中...');
    this.currentRecordId = recordId;
    this.currentRoomId = null;
    const success = await this.player.loadRecordReplay(recordId);
    if (success) {
      this.setStatus('回放记录加载成功');
    }
  }

  async createRoom() {
    const roomName = this.elements.roomNameInput?.value || '默认房间';

    try {
      const response = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: roomName })
      });

      const data = await response.json();

      if (data.success) {
        alert(`房间创建成功!\n房间ID: ${data.data.id}`);
        this.currentRoomId = data.data.id;
        await this.loadRoomList();
        if (this.elements.roomList) {
          this.elements.roomList.value = data.data.id;
        }
      } else {
        alert(`创建失败: ${data.error}`);
      }
    } catch (err) {
      console.error('创建房间失败:', err);
      alert('创建房间失败');
    }
  }

  async simulateBattle() {
    const roomId = this.elements.roomList?.value;
    if (!roomId) {
      alert('请先选择或创建一个房间');
      return;
    }

    const duration = parseInt(this.elements.simulateDurationInput?.value || 10, 10) * 1000;

    try {
      this.setStatus('模拟战斗中...');
      this.player.stop();

      const response = await fetch(`/api/simulate/${roomId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ duration })
      });

      const data = await response.json();

      if (data.success) {
        alert(`模拟战斗完成! 共 ${data.data.totalFrames} 帧`);
        await this.loadRoomReplay(roomId);
      } else {
        alert(`模拟失败: ${data.error}`);
        this.setStatus('模拟失败');
      }
    } catch (err) {
      console.error('模拟战斗失败:', err);
      alert('模拟战斗失败');
      this.setStatus('模拟失败');
    }
  }

  async saveReplay() {
    const roomId = this.currentRoomId || this.elements.roomList?.value;
    if (!roomId) {
      alert('请先加载一个房间回放');
      return;
    }

    const replayName = this.elements.replayNameInput?.value || `回放_${new Date().toLocaleString()}`;

    try {
      this.setStatus('保存中...');

      const response = await fetch(`/api/replay/save/${roomId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: replayName })
      });

      const data = await response.json();

      if (data.success) {
        alert(`回放保存成功!\n记录ID: ${data.data.id}`);
        await this.loadRecordList();
        this.setStatus('保存成功');
      } else {
        alert(`保存失败: ${data.error}`);
        this.setStatus('保存失败');
      }
    } catch (err) {
      console.error('保存回放失败:', err);
      alert('保存回放失败');
      this.setStatus('保存失败');
    }
  }

  refresh() {
    this.loadRoomList();
    this.loadRecordList();
  }
}

window.ControlPanel = ControlPanel;
