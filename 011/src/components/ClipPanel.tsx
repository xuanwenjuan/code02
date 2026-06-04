import React, { useState, useEffect } from 'react';
import {
  Scissors,
  Download,
  AlertTriangle,
  Info,
  RefreshCw,
  Check,
} from 'lucide-react';
import { useVideoStore } from '@/store/videoStore';
import {
  resolveClipRange,
  formatTime,
  frameToTime,
  calculateClipDuration,
  formatSize,
  calculateEstimatedSize,
} from '@/utils/clipUtils';
import { cn } from '@/lib/utils';

interface ClipPanelProps {
  onStartClip: (options: { quality: 'lossless' | 'high' | 'medium'; format: 'mp4' | 'webm' | 'mkv' }) => void;
}

export const ClipPanel: React.FC<ClipPanelProps> = ({ onStartClip }) => {
  const [quality, setQuality] = useState<'lossless' | 'high' | 'medium'>('lossless');
  const [outputFormat, setOutputFormat] = useState<'mp4' | 'webm' | 'mkv'>('mp4');
  const [inPointInput, setInPointInput] = useState('');
  const [outPointInput, setOutPointInput] = useState('');
  const [inputMode, setInputMode] = useState<'frame' | 'time'>('frame');

  const {
    project,
    clipSession,
    currentFrameIndex,
    setClipRange,
    setResolvedRange,
  } = useVideoStore();

  const { frames, totalFrames, frameRate, fileSize } = project;
  const { inPoint, outPoint, resolvedRange, status, sendProgress, encodeProgress, stage, error } = clipSession;

  useEffect(() => {
    if (inputMode === 'frame') {
      setInPointInput(inPoint.toString());
      setOutPointInput(outPoint.toString());
    } else {
      setInPointInput(formatTime(frameToTime(inPoint, frameRate)));
      setOutPointInput(formatTime(frameToTime(outPoint, frameRate)));
    }
  }, [inPoint, outPoint, frameRate, inputMode]);

  useEffect(() => {
    if (frames.length > 0) {
      const range = resolveClipRange(frames, { inPoint, outPoint });
      setResolvedRange(range);
    }
  }, [inPoint, outPoint, frames, setResolvedRange]);

  const handleSetInPoint = () => {
    setClipRange(currentFrameIndex, Math.max(currentFrameIndex + 1, outPoint));
  };

  const handleSetOutPoint = () => {
    setClipRange(Math.min(currentFrameIndex, outPoint - 1), currentFrameIndex);
  };

  const handleInPointChange = (value: string) => {
    setInPointInput(value);
    if (inputMode === 'frame') {
      const frame = parseInt(value);
      if (!isNaN(frame) && frame >= 0 && frame < outPoint) {
        setClipRange(frame, outPoint);
      }
    }
  };

  const handleOutPointChange = (value: string) => {
    setOutPointInput(value);
    if (inputMode === 'frame') {
      const frame = parseInt(value);
      if (!isNaN(frame) && frame > inPoint && frame < totalFrames) {
        setClipRange(inPoint, frame);
      }
    }
  };

  const needsReferenceFrames = resolvedRange && (
    resolvedRange.actualStartFrame !== resolvedRange.outputStartFrame ||
    resolvedRange.actualEndFrame !== resolvedRange.outputEndFrame
  );

  const clipDuration = calculateClipDuration(inPoint, outPoint, frameRate);
  const estimatedSize = resolvedRange
    ? calculateEstimatedSize(frames, resolvedRange.actualStartFrame, resolvedRange.actualEndFrame)
    : 0;

  const isProcessing = status === 'sending' || status === 'encoding';

  return (
    <div className="flex flex-col w-full bg-base-900 rounded-xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 bg-base-850 border-b border-base-700">
        <div className="flex items-center gap-2">
          <Scissors className="w-4 h-4 text-accent-cyan" />
          <h3 className="font-medium text-gray-100">帧精确剪辑</h3>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setInputMode('frame')}
            className={cn(
              'px-2 py-1 text-xs rounded transition-colors',
              inputMode === 'frame'
                ? 'bg-accent-cyan/20 text-accent-cyan'
                : 'text-gray-400 hover:text-gray-200'
            )}
          >
            帧号
          </button>
          <button
            onClick={() => setInputMode('time')}
            className={cn(
              'px-2 py-1 text-xs rounded transition-colors',
              inputMode === 'time'
                ? 'bg-accent-cyan/20 text-accent-cyan'
                : 'text-gray-400 hover:text-gray-200'
            )}
          >
            时间码
          </button>
        </div>
      </div>

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs text-gray-400">入点 (In)</label>
              <button
                onClick={handleSetInPoint}
                disabled={isProcessing}
                className="px-2 py-0.5 text-xs bg-base-800 hover:bg-base-700 rounded text-gray-300 disabled:opacity-50"
              >
                当前帧
              </button>
            </div>
            <input
              type="text"
              value={inPointInput}
              onChange={(e) => handleInPointChange(e.target.value)}
              disabled={isProcessing}
              className="w-full px-3 py-2 bg-base-800 border border-base-700 rounded-lg text-sm font-mono text-gray-200 focus:border-accent-cyan focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs text-gray-400">出点 (Out)</label>
              <button
                onClick={handleSetOutPoint}
                disabled={isProcessing}
                className="px-2 py-0.5 text-xs bg-base-800 hover:bg-base-700 rounded text-gray-300 disabled:opacity-50"
              >
                当前帧
              </button>
            </div>
            <input
              type="text"
              value={outPointInput}
              onChange={(e) => handleOutPointChange(e.target.value)}
              disabled={isProcessing}
              className="w-full px-3 py-2 bg-base-800 border border-base-700 rounded-lg text-sm font-mono text-gray-200 focus:border-accent-cyan focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 p-3 bg-base-850 rounded-lg">
          <div className="text-center">
            <div className="text-xs text-gray-500">帧范围</div>
            <div className="text-sm font-mono text-gray-200">
              {inPoint + 1} - {outPoint + 1}
            </div>
            <div className="text-xs text-gray-500">
              ({outPoint - inPoint + 1} 帧)
            </div>
          </div>
          <div className="text-center">
            <div className="text-xs text-gray-500">时长</div>
            <div className="text-sm font-mono text-gray-200">
              {formatTime(clipDuration)}
            </div>
          </div>
          <div className="text-center">
            <div className="text-xs text-gray-500">预估大小</div>
            <div className="text-sm font-mono text-gray-200">
              {formatSize(estimatedSize)}
            </div>
          </div>
        </div>

        {needsReferenceFrames && (
          <div className="p-3 bg-accent-orange/10 border border-accent-orange/30 rounded-lg">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-accent-orange flex-shrink-0 mt-0.5" />
              <div className="text-xs text-gray-300 space-y-1">
                <div className="font-medium text-accent-orange">需要参考帧重建</div>
                <div>
                  起始帧或结束帧不是关键帧，系统将自动包含前后参考帧以确保正确解码：
                </div>
                <div className="font-mono text-gray-400">
                  实际发送: 帧 {resolvedRange!.actualStartFrame + 1} - {resolvedRange!.actualEndFrame + 1}
                  <span className="text-gray-500"> ({resolvedRange!.actualEndFrame - resolvedRange!.actualStartFrame + 1} 帧)</span>
                </div>
                <div className="font-mono text-gray-400">
                  最终输出: 帧 {resolvedRange!.outputStartFrame + 1} - {resolvedRange!.outputEndFrame + 1}
                </div>
              </div>
            </div>
          </div>
        )}

        {!needsReferenceFrames && resolvedRange && (
          <div className="p-3 bg-accent-cyan/10 border border-accent-cyan/30 rounded-lg">
            <div className="flex items-center gap-2">
              <Check className="w-4 h-4 text-accent-cyan flex-shrink-0" />
              <div className="text-xs text-gray-300">
                起止帧均为关键帧，可直接精确剪辑
              </div>
            </div>
          </div>
        )}

        <div className="space-y-3">
          <div className="space-y-1.5">
            <label className="text-xs text-gray-400">编码质量</label>
            <div className="grid grid-cols-3 gap-2">
              {(['lossless', 'high', 'medium'] as const).map((q) => (
                <button
                  key={q}
                  onClick={() => setQuality(q)}
                  disabled={isProcessing}
                  className={cn(
                    'px-3 py-2 text-xs rounded-lg transition-colors',
                    quality === q
                      ? 'bg-accent-cyan/20 text-accent-cyan border border-accent-cyan/50'
                      : 'bg-base-800 text-gray-400 border border-transparent hover:text-gray-200'
                  )}
                >
                  {q === 'lossless' ? '无损' : q === 'high' ? '高质量' : '中等'}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs text-gray-400">输出格式</label>
            <div className="grid grid-cols-3 gap-2">
              {(['mp4', 'webm', 'mkv'] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setOutputFormat(f)}
                  disabled={isProcessing}
                  className={cn(
                    'px-3 py-2 text-xs rounded-lg transition-colors uppercase font-mono',
                    outputFormat === f
                      ? 'bg-accent-cyan/20 text-accent-cyan border border-accent-cyan/50'
                      : 'bg-base-800 text-gray-400 border border-transparent hover:text-gray-200'
                  )}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>
        </div>

        {isProcessing && (
          <div className="space-y-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-gray-400">
                  {stage === 'receiving' ? '发送帧数据' : stage === 'encoding' ? '编码处理' : '封装输出'}
                </span>
                <span className="text-gray-300 font-mono">
                  {Math.round((stage === 'receiving' ? sendProgress : encodeProgress) * 100)}%
                </span>
              </div>
              <div className="h-2 bg-base-800 rounded-full overflow-hidden">
                <div
                  className={cn(
                    'h-full rounded-full transition-all duration-300',
                    stage === 'receiving' ? 'bg-accent-cyan' : 'bg-accent-orange'
                  )}
                  style={{
                    width: `${(stage === 'receiving' ? sendProgress : encodeProgress) * 100}%`,
                  }}
                />
              </div>
            </div>
          </div>
        )}

        {error && (
          <div className="p-3 bg-red-900/30 border border-red-500/30 rounded-lg">
            <div className="text-xs text-red-400">{error}</div>
          </div>
        )}

        <button
          onClick={() => onStartClip({ quality, format: outputFormat })}
          disabled={isProcessing || totalFrames === 0}
          className={cn(
            'w-full py-3 rounded-lg font-medium text-sm transition-all',
            isProcessing
              ? 'bg-base-700 text-gray-400 cursor-not-allowed'
              : 'bg-gradient-to-r from-accent-cyan to-accent-orange text-white hover:opacity-90 active:scale-[0.98]'
          )}
        >
          <div className="flex items-center justify-center gap-2">
            {isProcessing ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>处理中...</span>
              </>
            ) : (
              <>
                <Scissors className="w-4 h-4" />
                <span>开始剪辑</span>
              </>
            )}
          </div>
        </button>
      </div>
    </div>
  );
};
