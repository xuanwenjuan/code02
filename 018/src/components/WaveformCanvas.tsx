import React, { useRef, useEffect, useCallback } from 'react';
import { useAudioStore } from '../store/audioStore';
import { formatTime } from '../utils/waveform';
import { useAudioProcessor } from '../hooks/useAudioProcessor';

interface WaveformCanvasProps {
  width?: number;
  height?: number;
}

export const WaveformCanvas: React.FC<WaveformCanvasProps> = ({
  width = 800,
  height = 200,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const {
    audioBuffer,
    waveformData,
    currentTime,
    duration,
    loopStart,
    loopEnd,
    isLooping,
    setLoopPoint,
  } = useAudioStore();
  const { seek } = useAudioProcessor();

  const handleCanvasClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (!audioBuffer || duration === 0) return;

      const canvas = canvasRef.current;
      if (!canvas) return;

      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const clickTime = (x / canvas.width) * duration;

      if (e.shiftKey && e.altKey) {
        setLoopPoint('B', clickTime);
      } else if (e.shiftKey) {
        setLoopPoint('A', clickTime);
      } else {
        seek(clickTime);
      }
    },
    [audioBuffer, duration, seek, setLoopPoint]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, width, height);

    if (waveformData.length === 0 || duration === 0) {
      ctx.fillStyle = '#334155';
      ctx.font = '14px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('上传音频文件以显示波形', width / 2, height / 2);
      return;
    }

    const barWidth = width / waveformData.length;
    const centerY = height / 2;

    if (isLooping && loopStart !== null && loopEnd !== null) {
      const startX = (loopStart / duration) * width;
      const endX = (loopEnd / duration) * width;
      ctx.fillStyle = 'rgba(251, 146, 60, 0.15)';
      ctx.fillRect(startX, 0, endX - startX, height);
    }

    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, '#3b82f6');
    gradient.addColorStop(0.5, '#60a5fa');
    gradient.addColorStop(1, '#3b82f6');

    ctx.fillStyle = gradient;
    for (let i = 0; i < waveformData.length; i++) {
      const x = i * barWidth;
      const barHeight = waveformData[i] * (height * 0.8);
      const y = centerY - barHeight / 2;

      ctx.fillRect(x, y, Math.max(barWidth - 1, 1), barHeight);
    }

    if (loopStart !== null) {
      const startX = (loopStart / duration) * width;
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(startX - 2, 0, 4, height);
      ctx.font = 'bold 12px JetBrains Mono, monospace';
      ctx.fillStyle = '#f59e0b';
      ctx.textAlign = 'left';
      ctx.fillText(`A: ${formatTime(loopStart)}`, startX + 6, 16);
    }

    if (loopEnd !== null) {
      const endX = (loopEnd / duration) * width;
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(endX - 2, 0, 4, height);
      ctx.font = 'bold 12px JetBrains Mono, monospace';
      ctx.fillStyle = '#ef4444';
      ctx.textAlign = 'right';
      ctx.fillText(`B: ${formatTime(loopEnd)}`, endX - 6, 16);
    }

    const playheadX = (currentTime / duration) * width;
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(playheadX, 0);
    ctx.lineTo(playheadX, height);
    ctx.stroke();

    ctx.shadowColor = '#10b981';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(playheadX, 0);
    ctx.lineTo(playheadX, height);
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#94a3b8';
    ctx.font = '11px JetBrains Mono, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(formatTime(currentTime), 8, height - 8);
    ctx.textAlign = 'right';
    ctx.fillText(formatTime(duration), width - 8, height - 8);

    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    ctx.strokeRect(0, 0, width, height);
  }, [waveformData, currentTime, duration, loopStart, loopEnd, isLooping, width, height]);

  return (
    <div className="relative group">
      <canvas
        ref={canvasRef}
        width={width}
        height={height}
        onClick={handleCanvasClick}
        className="rounded-lg cursor-pointer border border-slate-700 transition-all duration-200 group-hover:border-slate-600"
      />
      <div className="absolute bottom-full left-0 mb-2 hidden group-hover:block text-xs text-slate-400 bg-slate-800 px-2 py-1 rounded">
        点击跳转 | Shift+点击设置A点 | Shift+Alt+点击设置B点
      </div>
    </div>
  );
};
