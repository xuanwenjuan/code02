import React, { useState, useEffect, useRef } from 'react';
import {
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Headphones,
  Settings,
  Waves,
} from 'lucide-react';
import { useAudioStore } from '../store/audioStore';
import { useMicrophone } from '../hooks/useMicrophone';

export const MicrophoneControls: React.FC = () => {
  const {
    isMicActive,
    micVolume,
    echoCancellation,
    noiseSuppression,
    autoGain,
    monitoring,
    monitorVolume,
    pitch,
    speed,
    setMicVolume,
    setEchoCancellation,
    setNoiseSuppression,
    setAutoGain,
    setMonitoring,
    setMonitorVolume,
    setPitch,
    setSpeed,
  } = useAudioStore();

  const {
    toggleMicrophone,
    updateMicVolume,
    updateMonitorVolume,
    toggleMonitoring,
    updatePitch,
    updateSpeed,
    getAudioLevel,
  } = useMicrophone();

  const [showSettings, setShowSettings] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const animationRef = useRef<number>();
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!isMicActive) {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
      setAudioLevel(0);
      return;
    }

    const updateLevel = () => {
      const level = getAudioLevel();
      setAudioLevel(level);

      if (canvasRef.current) {
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const width = canvas.width;
          const height = canvas.height;

          ctx.fillStyle = '#0f172a';
          ctx.fillRect(0, 0, width, height);

          const barCount = 64;
          const barWidth = width / barCount - 1;

          for (let i = 0; i < barCount; i++) {
            const barHeight = Math.random() * level * height * 0.8 + level * height * 0.2;
            const hue = (i / barCount) * 60 + 200;
            ctx.fillStyle = `hsla(${hue}, 80%, 60%, 0.8)`;
            ctx.fillRect(
              i * (barWidth + 1),
              height - barHeight,
              barWidth,
              barHeight
            );
          }
        }
      }

      animationRef.current = requestAnimationFrame(updateLevel);
    };

    animationRef.current = requestAnimationFrame(updateLevel);

    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, [isMicActive, getAudioLevel]);

  const handleMicToggle = async () => {
    try {
      await toggleMicrophone();
    } catch (error) {
      console.error('Failed to toggle microphone:', error);
    }
  };

  const handlePitchChange = (newPitch: number) => {
    const clamped = Math.max(-12, Math.min(12, newPitch));
    setPitch(clamped);
    updatePitch(clamped);
  };

  const handleSpeedChange = (newSpeed: number) => {
    const clamped = Math.max(0.5, Math.min(2, newSpeed));
    setSpeed(clamped);
    updateSpeed(clamped);
  };

  const handleMicVolumeChange = (volume: number) => {
    setMicVolume(volume);
    updateMicVolume(volume);
  };

  const handleMonitorVolumeChange = (volume: number) => {
    setMonitorVolume(volume);
    updateMonitorVolume(volume);
  };

  const handleMonitoringToggle = (enabled: boolean) => {
    setMonitoring(enabled);
    toggleMonitoring(enabled);
  };

  const getLevelColor = () => {
    if (audioLevel < 0.05) return 'text-slate-500';
    if (audioLevel < 0.3) return 'text-green-400';
    if (audioLevel < 0.7) return 'text-yellow-400';
    return 'text-red-400';
  };

  const getLevelBgColor = () => {
    if (audioLevel < 0.05) return 'bg-slate-700';
    if (audioLevel < 0.3) return 'bg-green-500';
    if (audioLevel < 0.7) return 'bg-yellow-500';
    return 'bg-red-500';
  };

  return (
    <div className="bg-slate-800/50 backdrop-blur-sm rounded-2xl p-6 border border-slate-700">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center ${
              isMicActive
                ? 'bg-gradient-to-br from-green-500 to-green-600'
                : 'bg-slate-700'
            }`}
          >
            {isMicActive ? (
              <Mic className="w-5 h-5 text-white" />
            ) : (
              <MicOff className="w-5 h-5 text-slate-400" />
            )}
          </div>
          <div>
            <h3 className="font-semibold text-slate-200">麦克风变调</h3>
            <p className="text-sm text-slate-400">
              {isMicActive ? '正在处理麦克风输入' : '点击开启麦克风'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowSettings(!showSettings)}
            className={`p-2 rounded-lg transition-all duration-200 ${
              showSettings
                ? 'bg-blue-500/20 text-blue-400'
                : 'text-slate-400 hover:bg-slate-700 hover:text-slate-300'
            }`}
          >
            <Settings className="w-5 h-5" />
          </button>
          <button
            onClick={handleMicToggle}
            className={`px-6 py-2.5 rounded-xl font-medium transition-all duration-300 transform hover:scale-105 ${
              isMicActive
                ? 'bg-red-500 text-white shadow-lg shadow-red-500/30 hover:bg-red-600'
                : 'bg-gradient-to-r from-green-500 to-green-600 text-white shadow-lg shadow-green-500/30 hover:from-green-600 hover:to-green-700'
            }`}
          >
            {isMicActive ? '关闭麦克风' : '开启麦克风'}
          </button>
        </div>
      </div>

      {isMicActive && (
        <div className="mb-6">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Waves className={`w-4 h-4 ${getLevelColor()}`} />
              <span className="text-sm text-slate-400">输入电平</span>
            </div>
            <span className={`font-mono text-sm ${getLevelColor()}`}>
              {Math.round(audioLevel * 100)}%
            </span>
          </div>
          <div className="h-2 bg-slate-700 rounded-full overflow-hidden mb-4">
            <div
              className={`h-full ${getLevelBgColor()} transition-all duration-75 rounded-full`}
              style={{ width: `${Math.min(100, audioLevel * 100)}%` }}
            />
          </div>
          <canvas
            ref={canvasRef}
            width={800}
            height={60}
            className="w-full rounded-lg bg-slate-900"
          />
        </div>
      )}

      {showSettings && (
        <div className="mb-6 p-4 bg-slate-900/50 rounded-xl border border-slate-700">
          <h4 className="text-sm font-semibold text-slate-300 mb-4">音频处理设置</h4>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={echoCancellation}
                onChange={(e) => setEchoCancellation(e.target.checked)}
                className="w-4 h-4 rounded text-blue-500 bg-slate-700 border-slate-600 focus:ring-blue-500"
              />
              <span className="text-sm text-slate-300">回声消除 (AEC)</span>
            </label>
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={noiseSuppression}
                onChange={(e) => setNoiseSuppression(e.target.checked)}
                className="w-4 h-4 rounded text-blue-500 bg-slate-700 border-slate-600 focus:ring-blue-500"
              />
              <span className="text-sm text-slate-300">噪声抑制</span>
            </label>
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={autoGain}
                onChange={(e) => setAutoGain(e.target.checked)}
                className="w-4 h-4 rounded text-blue-500 bg-slate-700 border-slate-600 focus:ring-blue-500"
              />
              <span className="text-sm text-slate-300">自动增益</span>
            </label>
          </div>
        </div>
      )}

      <div className="space-y-6">
        <div>
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-blue-400" />
              <span className="text-sm text-slate-400">麦克风音量</span>
            </div>
            <span className="font-mono text-sm text-blue-400">
              {Math.round(micVolume * 100)}%
            </span>
          </div>
          <input
            type="range"
            min="0"
            max="2"
            step="0.01"
            value={micVolume}
            onChange={(e) => handleMicVolumeChange(Number(e.target.value))}
            disabled={!isMicActive}
            className="w-full h-2 bg-slate-700 rounded-full appearance-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed
              [&::-webkit-slider-thumb]:appearance-none
              [&::-webkit-slider-thumb]:w-4
              [&::-webkit-slider-thumb]:h-4
              [&::-webkit-slider-thumb]:rounded-full
              [&::-webkit-slider-thumb]:bg-blue-500
              [&::-webkit-slider-thumb]:shadow-lg
              [&::-webkit-slider-thumb]:shadow-blue-500/50"
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Headphones className="w-4 h-4 text-green-400" />
              <span className="text-sm text-slate-400">监听音量</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => handleMonitoringToggle(!monitoring)}
                className={`p-1 rounded transition-colors ${
                  monitoring ? 'text-green-400' : 'text-slate-500'
                }`}
              >
                {monitoring ? (
                  <Volume2 className="w-4 h-4" />
                ) : (
                  <VolumeX className="w-4 h-4" />
                )}
              </button>
              <span className="font-mono text-sm text-green-400">
                {Math.round(monitorVolume * 100)}%
              </span>
            </div>
          </div>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={monitorVolume}
            onChange={(e) => handleMonitorVolumeChange(Number(e.target.value))}
            disabled={!isMicActive || !monitoring}
            className="w-full h-2 bg-slate-700 rounded-full appearance-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed
              [&::-webkit-slider-thumb]:appearance-none
              [&::-webkit-slider-thumb]:w-4
              [&::-webkit-slider-thumb]:h-4
              [&::-webkit-slider-thumb]:rounded-full
              [&::-webkit-slider-thumb]:bg-green-500
              [&::-webkit-slider-thumb]:shadow-lg
              [&::-webkit-slider-thumb]:shadow-green-500/50"
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <span className="text-sm text-slate-400">音调偏移</span>
            </div>
            <span className="font-mono text-sm text-blue-400">
              {pitch === 0 ? '原调' : `${pitch > 0 ? '+' : ''}${pitch} 半音`}
            </span>
          </div>
          <input
            type="range"
            min="-12"
            max="12"
            step="1"
            value={pitch}
            onChange={(e) => handlePitchChange(Number(e.target.value))}
            disabled={!isMicActive}
            className="w-full h-2 bg-slate-700 rounded-full appearance-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed
              [&::-webkit-slider-thumb]:appearance-none
              [&::-webkit-slider-thumb]:w-4
              [&::-webkit-slider-thumb]:h-4
              [&::-webkit-slider-thumb]:rounded-full
              [&::-webkit-slider-thumb]:bg-blue-500
              [&::-webkit-slider-thumb]:shadow-lg
              [&::-webkit-slider-thumb]:shadow-blue-500/50"
          />
          <div className="flex justify-between text-xs text-slate-500 mt-1">
            <span>-12</span>
            <span>0</span>
            <span>+12</span>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <span className="text-sm text-slate-400">播放速度</span>
            </div>
            <span className="font-mono text-sm text-green-400">
              {speed.toFixed(2)}x
            </span>
          </div>
          <input
            type="range"
            min="0.5"
            max="2"
            step="0.05"
            value={speed}
            onChange={(e) => handleSpeedChange(Number(e.target.value))}
            disabled={!isMicActive}
            className="w-full h-2 bg-slate-700 rounded-full appearance-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed
              [&::-webkit-slider-thumb]:appearance-none
              [&::-webkit-slider-thumb]:w-4
              [&::-webkit-slider-thumb]:h-4
              [&::-webkit-slider-thumb]:rounded-full
              [&::-webkit-slider-thumb]:bg-green-500
              [&::-webkit-slider-thumb]:shadow-lg
              [&::-webkit-slider-thumb]:shadow-green-500/50"
          />
          <div className="flex justify-between text-xs text-slate-500 mt-1">
            <span>0.5x</span>
            <span>1x</span>
            <span>2x</span>
          </div>
        </div>
      </div>

      {!isMicActive && (
        <div className="mt-6 p-4 bg-blue-500/10 border border-blue-500/30 rounded-xl">
          <p className="text-sm text-blue-300">
            💡 提示：开启麦克风后，您的声音将经过实时变调处理。建议使用耳机以避免回声。
          </p>
        </div>
      )}

      {isMicActive && (
        <div className="mt-6 p-4 bg-green-500/10 border border-green-500/30 rounded-xl">
          <p className="text-sm text-green-300">
            🎤 麦克风已激活，正在进行 {pitch === 0 ? '原调' : `${pitch > 0 ? '+' : ''}${pitch} 半音`} 变调处理，{speed.toFixed(1)}x 速度。
          </p>
        </div>
      )}
    </div>
  );
};
