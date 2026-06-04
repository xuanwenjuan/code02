import React, { useRef, useEffect, useCallback } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  StepBack,
  StepForward,
} from 'lucide-react';
import { useVideoStore } from '@/store/videoStore';
import { formatTime, frameToTime, getFrameTypeLabel } from '@/utils/clipUtils';

interface VideoPreviewProps {
  width?: number;
  height?: number;
}

export const VideoPreview: React.FC<VideoPreviewProps> = ({
  width = 800,
  height = 450,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef<number>();
  const lastFrameTime = useRef<number>(0);
  const pendingRenderRef = useRef<number | null>(null);
  const renderRafRef = useRef<number>();

  const {
    project,
    currentFrameIndex,
    isPlaying,
    frameDataCache,
    setCurrentFrameIndex,
    setIsPlaying,
  } = useVideoStore();

  const renderFrame = useCallback(
    (frameIndex: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const imageBitmap = frameDataCache.get(frameIndex);
      
      ctx.fillStyle = '#0D0F12';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      if (imageBitmap) {
        const scale = Math.min(
          canvas.width / imageBitmap.width,
          canvas.height / imageBitmap.height
        );
        const scaledWidth = imageBitmap.width * scale;
        const scaledHeight = imageBitmap.height * scale;
        const offsetX = (canvas.width - scaledWidth) / 2;
        const offsetY = (canvas.height - scaledHeight) / 2;

        ctx.drawImage(
          imageBitmap,
          offsetX,
          offsetY,
          scaledWidth,
          scaledHeight
        );
      } else {
        ctx.fillStyle = '#1A1E26';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#4B5563';
        ctx.font = '16px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Frame not available', canvas.width / 2, canvas.height / 2);
      }
    },
    [frameDataCache]
  );

  useEffect(() => {
    pendingRenderRef.current = currentFrameIndex;

    if (!renderRafRef.current) {
      renderRafRef.current = requestAnimationFrame(() => {
        renderRafRef.current = undefined;
        const frameToRender = pendingRenderRef.current;
        if (frameToRender !== null) {
          renderFrame(frameToRender);
        }
      });
    }

    return () => {
      if (renderRafRef.current) {
        cancelAnimationFrame(renderRafRef.current);
        renderRafRef.current = undefined;
      }
    };
  }, [currentFrameIndex, renderFrame]);

  useEffect(() => {
    if (!isPlaying || project.totalFrames === 0) {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
      return;
    }

    const frameInterval = 1000 / project.frameRate;

    const animate = (timestamp: number) => {
      if (timestamp - lastFrameTime.current >= frameInterval) {
        lastFrameTime.current = timestamp;
        setCurrentFrameIndex(
          currentFrameIndex >= project.totalFrames - 1 ? 0 : currentFrameIndex + 1
        );
      }
      animationRef.current = requestAnimationFrame(animate);
    };

    animationRef.current = requestAnimationFrame(animate);

    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, [isPlaying, project.frameRate, project.totalFrames, currentFrameIndex, setCurrentFrameIndex]);

  const togglePlay = () => {
    setIsPlaying(!isPlaying);
  };

  const goToPreviousFrame = () => {
    setIsPlaying(false);
    setCurrentFrameIndex(Math.max(0, currentFrameIndex - 1));
  };

  const goToNextFrame = () => {
    setIsPlaying(false);
    setCurrentFrameIndex(Math.min(project.totalFrames - 1, currentFrameIndex + 1));
  };

  const goToPreviousKeyFrame = () => {
    setIsPlaying(false);
    const keyFrames = project.keyFrameIndices;
    const prevKeyFrame = keyFrames.filter((kf) => kf < currentFrameIndex).pop();
    setCurrentFrameIndex(prevKeyFrame ?? 0);
  };

  const goToNextKeyFrame = () => {
    setIsPlaying(false);
    const keyFrames = project.keyFrameIndices;
    const nextKeyFrame = keyFrames.find((kf) => kf > currentFrameIndex);
    setCurrentFrameIndex(nextKeyFrame ?? project.totalFrames - 1);
  };

  const currentFrame = project.frames[currentFrameIndex];
  const currentTime = frameToTime(currentFrameIndex, project.frameRate);

  return (
    <div className="flex flex-col w-full bg-base-900 rounded-xl overflow-hidden">
      <div className="relative w-full" style={{ aspectRatio: '16/9' }}>
        <canvas
          ref={canvasRef}
          width={width}
          height={height}
          className="w-full h-full object-contain bg-base-950"
        />

        {currentFrame && (
          <div className="absolute top-3 left-3 px-3 py-1.5 bg-black/60 backdrop-blur-sm rounded-lg text-xs font-mono">
            <span className="text-gray-300">帧 {currentFrameIndex + 1}</span>
            <span className="mx-2 text-gray-500">|</span>
            <span className={
              currentFrame.type === 'key' ? 'text-frame-key' : 'text-frame-p'
            }>
              {getFrameTypeLabel(currentFrame.type)}
            </span>
            <span className="mx-2 text-gray-500">|</span>
            <span className="text-gray-300">{formatTime(currentTime)}</span>
          </div>
        )}

        <div className="absolute top-3 right-3 px-3 py-1.5 bg-black/60 backdrop-blur-sm rounded-lg text-xs font-mono text-gray-300">
          {project.width} × {project.height}
        </div>
      </div>

      <div className="flex items-center justify-between px-4 py-3 bg-base-850 border-t border-base-700">
        <div className="flex items-center gap-2">
          <button
            onClick={goToPreviousKeyFrame}
            className="p-2 rounded-lg bg-base-800 hover:bg-base-700 transition-colors text-gray-300"
            title="上一个关键帧"
          >
            <SkipBack className="w-4 h-4" />
          </button>
          <button
            onClick={goToPreviousFrame}
            className="p-2 rounded-lg bg-base-800 hover:bg-base-700 transition-colors text-gray-300"
            title="上一帧"
          >
            <StepBack className="w-4 h-4" />
          </button>
          <button
            onClick={togglePlay}
            className="p-3 rounded-lg bg-accent-cyan/20 hover:bg-accent-cyan/30 transition-colors text-accent-cyan"
          >
            {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
          </button>
          <button
            onClick={goToNextFrame}
            className="p-2 rounded-lg bg-base-800 hover:bg-base-700 transition-colors text-gray-300"
            title="下一帧"
          >
            <StepForward className="w-4 h-4" />
          </button>
          <button
            onClick={goToNextKeyFrame}
            className="p-2 rounded-lg bg-base-800 hover:bg-base-700 transition-colors text-gray-300"
            title="下一个关键帧"
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>

        <div className="text-sm font-mono text-gray-400">
          <span className="text-gray-200">{formatTime(currentTime)}</span>
          <span className="mx-2">/</span>
          <span>{formatTime(project.duration)}</span>
        </div>

        <div className="text-xs font-mono text-gray-500">
          {project.frameRate.toFixed(1)} fps
        </div>
      </div>
    </div>
  );
};
