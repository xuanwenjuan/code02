document.addEventListener('DOMContentLoaded', () => {
  console.log('[App] 初始化帧同步战斗回放系统');

  const renderer = new CanvasRenderer('gameCanvas');
  const player = new ReplayPlayer(renderer);
  const controlPanel = new ControlPanel(player, {
    playBtn: 'playBtn',
    pauseBtn: 'pauseBtn',
    stopBtn: 'stopBtn',
    prevFrameBtn: 'prevFrameBtn',
    nextFrameBtn: 'nextFrameBtn',
    speed05Btn: 'speed05Btn',
    speed1Btn: 'speed1Btn',
    speed2Btn: 'speed2Btn',
    frameSlider: 'frameSlider',
    frameInfo: 'frameInfo',
    speedInfo: 'speedInfo',
    statusInfo: 'statusInfo',
    roomList: 'roomList',
    recordList: 'recordList',
    loadRoomBtn: 'loadRoomBtn',
    loadRecordBtn: 'loadRecordBtn',
    createRoomBtn: 'createRoomBtn',
    simulateBtn: 'simulateBtn',
    saveReplayBtn: 'saveReplayBtn',
    roomNameInput: 'roomNameInput',
    simulateDurationInput: 'simulateDurationInput',
    replayNameInput: 'replayNameInput'
  });

  renderer.render({
    player1: {
      name: '玩家1',
      hp: 100,
      maxHp: 100,
      isAttacking: false,
      isDefending: false
    },
    player2: {
      name: '玩家2',
      hp: 100,
      maxHp: 100,
      isAttacking: false,
      isDefending: false
    },
    frameInfo: {
      current: 0,
      total: 0,
      timestamp: Date.now()
    },
    actionText: {
      text: '请创建房间并模拟战斗',
      color: '#4fc3f7'
    }
  });

  window.renderer = renderer;
  window.player = player;
  window.controlPanel = controlPanel;

  console.log('[App] 初始化完成');
});
