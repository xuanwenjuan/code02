import React, { useRef, useEffect } from 'react';
import { Download, Play, Pause, RotateCcw, FileVideo } from 'lucide-react';
import { useVideoStore } from '@/store/videoStore';
import { formatSize, formatTime } from '@/utils/clipUtils';

interface ResultPreviewProps {
  onReset: () => void;
}

export const ResultPreview: React.FC<ResultPreviewProps> = ({ onReset }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = React.useState(false);
  const [currentTime, setCurrentTime] = React.useState(0);
  const [duration, setDuration] = React.useState(0);

  const { clipSession, project } = useVideoStore();
  const { resultUrl, resultBlob } = clipSession;

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const handleTimeUpdate = () => setCurrentTime(video.currentTime);
    const handleLoadedMetadata = () => setDuration(video.duration);
    const handleEnded = () => setIsPlaying(false);

    video.addEventListener('timeupdate', handleTimeUpdate);
    video.addEventListener('loadedmetadata', handleLoadedMetadata);
    video.addEventListener('ended', handleEnded);

    return () => {
      video.removeEventListener('timeupdate', handleTimeUpdate);
      video.removeEventListener('loadedmetadata', handleLoadedMetadata);
      video.removeEventListener('ended', handleEnded);
    };
  }, [resultUrl]);

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;

    if (isPlaying) {
      video.pause();
    } else {
      video.play();
    }
    setIsPlaying(!isPlaying);
  };

  const handleDownload = () => {
    if (!resultUrl) return;

    const a = document.createElement('a');
    a.href = resultUrl;
    a.download = `clip_${project.fileName.replace(/\.[^/.]+$/, '')}_${Date.now()}.mp4`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  if (!resultUrl) {
    return null;
  }

  return (
    <div className="flex flex-col w-full bg-base-900 rounded-xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 bg-base-850 border-b border-base-700">
        <div className="flex items-center gap-2">
          <FileVideo className="w-4 h-4 text-accent-cyan" />
          <h3 className="font-medium text-gray-100">剪辑结果</h3>
        </div>
        <button
          onClick={onReset}
          className="flex items-center gap-1 px-2 py-1 text-xs text-gray-400 hover:text-gray-200 transition-colors"
        >
          <RotateCcw className="w-3 h-3" />
          <span>重新剪辑</span>
        </button>
      </div>

      <div className="p-4 space-y-4">
        <div className="relative w-full rounded-lg overflow-hidden bg-black" style={{ aspectRatio: '16/9' }}>
          <video
            ref={videoRef}
            src={resultUrl}
            className="w-full h-full object-contain"
            onClick={togglePlay}
          />

          {!isPlaying && (
            <div
              className="absolute inset-0 flex items-center justify-center bg-black/30 cursor-pointer"
              onClick={togglePlay}
            >
              <div className="w-16 h-16 rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center">
                <Play className="w-8 h-8 text-white ml-1" />
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between">
          <div className="text-xs font-mono text-gray-400">
            {formatTime(currentTime)} / {formatTime(duration)}
          </div>
          <div className="flex items-center gap-2">
            {resultBlob && (
              <span className="text-xs text-gray-500">
                {formatSize(resultBlob.size)}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={togglePlay}
            className="flex-1 flex items-center justify-center gap-2 py-2 bg-base-800 hover:bg-base-700 rounded-lg text-gray-200 transition-colors"
          >
            {isPlaying ? (
              <>
                <Pause className="w-4 h-4" />
                <span>暂停</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4" />
                <span>播放</span>
              </>
            )}
          </button>

          <button
            onClick={handleDownload}
            className="flex items-center justify-center gap-2 px-6 py-2 bg-accent-cyan/20 hover:bg-accent-cyan/30 border border-accent-cyan/30 rounded-lg text-accent-cyan transition-colors"
          >
            <Download className="w-4 h-4" />
            <span>下载</span>
          </button>
        </div>
      </div>
    </div>
  );
};
