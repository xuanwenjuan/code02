import React from 'react';
import { Play, Pause, SkipBack, SkipForward, RotateCcw, AArrowDown, Repeat, CircleDot } from 'lucide-react';
import { useAudioStore } from '../store/audioStore';
import { useAudioProcessor } from '../hooks/useAudioProcessor';
import { formatTime } from '../utils/waveform';

export const PlaybackControls: React.FC = () => {
  const {
    audioBuffer,
    isPlaying,
    currentTime,
    duration,
    loopStart,
    loopEnd,
    isLooping,
    setLooping,
    setLoopPoint,
    setPitch,
    setSpeed,
  } = useAudioStore();
  const { play, pause, seek } = useAudioProcessor();

  const handlePlayPause = () => {
    if (isPlaying) {
      pause();
    } else {
      play(currentTime);
    }
  };

  const handleSkipBack = () => {
    const newTime = Math.max(0, currentTime - 5);
    seek(newTime);
  };

  const handleSkipForward = () => {
    const newTime = Math.min(duration, currentTime + 5);
    seek(newTime);
  };

  const handleReset = () => {
    seek(0);
  };

  const handleSetLoopA = () => {
    setLoopPoint('A', currentTime);
  };

  const handleSetLoopB = () => {
    setLoopPoint('B', currentTime);
  };

  const handleToggleLoop = () => {
    if (loopStart !== null && loopEnd !== null) {
      setLooping(!isLooping);
    }
  };

  const handleProgressClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!audioBuffer) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const percentage = x / rect.width;
    seek(percentage * duration);
  };

  return (
    <div className="bg-slate-800/50 backdrop-blur-sm rounded-xl p-6 border border-slate-700">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-4">
          <span className="font-mono text-sm text-slate-400">
            {formatTime(currentTime)}
          </span>
          <span className="text-slate-600">/</span>
          <span className="font-mono text-sm text-slate-400">
            {formatTime(duration)}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleSetLoopA}
            className={`p-2 rounded-lg transition-all duration-200 ${
              loopStart !== null
                ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                : 'bg-slate-700/50 text-slate-400 hover:bg-slate-700 hover:text-slate-300'
            }`}
            title="设置循环A点"
          >
            <AArrowDown className="w-4 h-4" />
          </button>
          <button
            onClick={handleSetLoopB}
            className={`p-2 rounded-lg transition-all duration-200 ${
              loopEnd !== null
                ? 'bg-red-500/20 text-red-400 border border-red-500/30'
                : 'bg-slate-700/50 text-slate-400 hover:bg-slate-700 hover:text-slate-300'
            }`}
            title="设置循环B点"
          >
            <CircleDot className="w-4 h-4" />
          </button>
          <button
            onClick={handleToggleLoop}
            disabled={loopStart === null || loopEnd === null}
            className={`p-2 rounded-lg transition-all duration-200 ${
              isLooping
                ? 'bg-green-500/20 text-green-400 border border-green-500/30'
                : 'bg-slate-700/50 text-slate-400 hover:bg-slate-700 hover:text-slate-300 disabled:opacity-50 disabled:cursor-not-allowed'
            }`}
            title="AB循环播放"
          >
            <Repeat className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        className="h-2 bg-slate-700 rounded-full cursor-pointer mb-6 group relative"
        onClick={handleProgressClick}
      >
        {isLooping && loopStart !== null && loopEnd !== null && (
          <div
            className="absolute h-full bg-amber-500/30 rounded-full"
            style={{
              left: `${(loopStart / duration) * 100}%`,
              width: `${((loopEnd - loopStart) / duration) * 100}%`,
            }}
          />
        )}
        <div
          className="h-full bg-gradient-to-r from-blue-500 to-blue-400 rounded-full transition-all duration-100"
          style={{ width: `${(currentTime / duration) * 100}%` }}
        />
        <div
          className="absolute top-1/2 -translate-y-1/2 w-4 h-4 bg-white rounded-full shadow-lg opacity-0 group-hover:opacity-100 transition-opacity"
          style={{ left: `calc(${(currentTime / duration) * 100}% - 8px)` }}
        />
      </div>

      <div className="flex items-center justify-center gap-4">
        <button
          onClick={handleReset}
          disabled={!audioBuffer}
          className="p-3 rounded-lg bg-slate-700/50 text-slate-400 hover:bg-slate-700 hover:text-slate-300 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <RotateCcw className="w-5 h-5" />
        </button>
        <button
          onClick={handleSkipBack}
          disabled={!audioBuffer}
          className="p-3 rounded-lg bg-slate-700/50 text-slate-400 hover:bg-slate-700 hover:text-slate-300 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <SkipBack className="w-5 h-5" />
        </button>
        <button
          onClick={handlePlayPause}
          disabled={!audioBuffer}
          className={`p-4 rounded-full transition-all duration-300 transform hover:scale-105 ${
            isPlaying
              ? 'bg-amber-500 text-white shadow-lg shadow-amber-500/30'
              : 'bg-gradient-to-r from-blue-500 to-blue-600 text-white shadow-lg shadow-blue-500/30'
          } disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100`}
        >
          {isPlaying ? (
            <Pause className="w-6 h-6" />
          ) : (
            <Play className="w-6 h-6 ml-1" />
          )}
        </button>
        <button
          onClick={handleSkipForward}
          disabled={!audioBuffer}
          className="p-3 rounded-lg bg-slate-700/50 text-slate-400 hover:bg-slate-700 hover:text-slate-300 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <SkipForward className="w-5 h-5" />
        </button>
        <button
          onClick={() => {
            setPitch(0);
            setSpeed(1);
          }}
          disabled={!audioBuffer}
          className="p-3 rounded-lg bg-slate-700/50 text-slate-400 hover:bg-slate-700 hover:text-slate-300 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
          title="重置参数"
        >
          <svg
            className="w-5 h-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
            />
          </svg>
        </button>
      </div>
    </div>
  );
};
