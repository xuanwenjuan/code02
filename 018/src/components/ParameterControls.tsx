import React, { useCallback } from 'react';
import { Music, Gauge, Minus, Plus } from 'lucide-react';
import { useAudioStore } from '../store/audioStore';
import { useAudioProcessor } from '../hooks/useAudioProcessor';

export const ParameterControls: React.FC = () => {
  const { pitch, speed, audioBuffer, setPitch, setSpeed } = useAudioStore();
  const { updatePitch, updateSpeed } = useAudioProcessor();

  const handlePitchChange = useCallback(
    (newPitch: number) => {
      const clampedPitch = Math.max(-12, Math.min(12, newPitch));
      setPitch(clampedPitch);
      updatePitch(clampedPitch);
    },
    [setPitch, updatePitch]
  );

  const handleSpeedChange = useCallback(
    (newSpeed: number) => {
      const clampedSpeed = Math.max(0.5, Math.min(2, newSpeed));
      setSpeed(clampedSpeed);
      updateSpeed(clampedSpeed);
    },
    [setSpeed, updateSpeed]
  );

  const getPitchLabel = (value: number): string => {
    if (value === 0) return '原调';
    const sign = value > 0 ? '+' : '';
    return `${sign}${value} 半音`;
  };

  const getSpeedLabel = (value: number): string => {
    return `${value.toFixed(2)}x`;
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      <div className="bg-slate-800/50 backdrop-blur-sm rounded-xl p-6 border border-slate-700">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 bg-gradient-to-br from-blue-500 to-blue-600 rounded-lg flex items-center justify-center">
            <Music className="w-5 h-5 text-white" />
          </div>
          <div>
            <h3 className="font-semibold text-slate-200">音调调整</h3>
            <p className="text-sm text-slate-400">变调不变速</p>
          </div>
        </div>

        <div className="mb-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm text-slate-400">音高偏移</span>
            <span className="font-mono text-lg font-bold text-blue-400">
              {getPitchLabel(pitch)}
            </span>
          </div>

          <div className="flex items-center gap-4">
            <button
              onClick={() => handlePitchChange(pitch - 1)}
              disabled={!audioBuffer || pitch <= -12}
              className="p-2 rounded-lg bg-slate-700/50 text-slate-400 hover:bg-slate-700 hover:text-slate-300 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Minus className="w-4 h-4" />
            </button>

            <div className="flex-1 relative">
              <input
                type="range"
                min="-12"
                max="12"
                step="1"
                value={pitch}
                onChange={(e) => handlePitchChange(Number(e.target.value))}
                disabled={!audioBuffer}
                className="w-full h-2 bg-slate-700 rounded-full appearance-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed
                  [&::-webkit-slider-thumb]:appearance-none
                  [&::-webkit-slider-thumb]:w-5
                  [&::-webkit-slider-thumb]:h-5
                  [&::-webkit-slider-thumb]:rounded-full
                  [&::-webkit-slider-thumb]:bg-blue-500
                  [&::-webkit-slider-thumb]:shadow-lg
                  [&::-webkit-slider-thumb]:shadow-blue-500/50
                  [&::-webkit-slider-thumb]:cursor-pointer
                  [&::-webkit-slider-thumb]:transition-transform
                  [&::-webkit-slider-thumb]:hover:scale-110"
              />
              <div className="flex justify-between text-xs text-slate-500 mt-2">
                <span>-12</span>
                <span>0</span>
                <span>+12</span>
              </div>
            </div>

            <button
              onClick={() => handlePitchChange(pitch + 1)}
              disabled={!audioBuffer || pitch >= 12}
              className="p-2 rounded-lg bg-slate-700/50 text-slate-400 hover:bg-slate-700 hover:text-slate-300 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {[-12, -6, -3, 0, 3, 6, 12].map((preset) => (
            <button
              key={preset}
              onClick={() => handlePitchChange(preset)}
              disabled={!audioBuffer}
              className={`px-3 py-1.5 text-sm rounded-lg transition-all duration-200 ${
                pitch === preset
                  ? 'bg-blue-500 text-white'
                  : 'bg-slate-700/50 text-slate-400 hover:bg-slate-700 hover:text-slate-300'
              } disabled:opacity-50 disabled:cursor-not-allowed`}
            >
              {preset === 0 ? '0' : preset > 0 ? `+${preset}` : preset}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-slate-800/50 backdrop-blur-sm rounded-xl p-6 border border-slate-700">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 bg-gradient-to-br from-green-500 to-green-600 rounded-lg flex items-center justify-center">
            <Gauge className="w-5 h-5 text-white" />
          </div>
          <div>
            <h3 className="font-semibold text-slate-200">速度调整</h3>
            <p className="text-sm text-slate-400">变速不变调</p>
          </div>
        </div>

        <div className="mb-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm text-slate-400">播放速度</span>
            <span className="font-mono text-lg font-bold text-green-400">
              {getSpeedLabel(speed)}
            </span>
          </div>

          <div className="flex items-center gap-4">
            <button
              onClick={() => handleSpeedChange(Math.max(0.5, speed - 0.1))}
              disabled={!audioBuffer || speed <= 0.5}
              className="p-2 rounded-lg bg-slate-700/50 text-slate-400 hover:bg-slate-700 hover:text-slate-300 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Minus className="w-4 h-4" />
            </button>

            <div className="flex-1 relative">
              <input
                type="range"
                min="0.5"
                max="2"
                step="0.05"
                value={speed}
                onChange={(e) => handleSpeedChange(Number(e.target.value))}
                disabled={!audioBuffer}
                className="w-full h-2 bg-slate-700 rounded-full appearance-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed
                  [&::-webkit-slider-thumb]:appearance-none
                  [&::-webkit-slider-thumb]:w-5
                  [&::-webkit-slider-thumb]:h-5
                  [&::-webkit-slider-thumb]:rounded-full
                  [&::-webkit-slider-thumb]:bg-green-500
                  [&::-webkit-slider-thumb]:shadow-lg
                  [&::-webkit-slider-thumb]:shadow-green-500/50
                  [&::-webkit-slider-thumb]:cursor-pointer
                  [&::-webkit-slider-thumb]:transition-transform
                  [&::-webkit-slider-thumb]:hover:scale-110"
              />
              <div className="flex justify-between text-xs text-slate-500 mt-2">
                <span>0.5x</span>
                <span>1x</span>
                <span>2x</span>
              </div>
            </div>

            <button
              onClick={() => handleSpeedChange(Math.min(2, speed + 0.1))}
              disabled={!audioBuffer || speed >= 2}
              className="p-2 rounded-lg bg-slate-700/50 text-slate-400 hover:bg-slate-700 hover:text-slate-300 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {[0.5, 0.75, 1, 1.25, 1.5, 2].map((preset) => (
            <button
              key={preset}
              onClick={() => handleSpeedChange(preset)}
              disabled={!audioBuffer}
              className={`px-3 py-1.5 text-sm rounded-lg transition-all duration-200 ${
                Math.abs(speed - preset) < 0.01
                  ? 'bg-green-500 text-white'
                  : 'bg-slate-700/50 text-slate-400 hover:bg-slate-700 hover:text-slate-300'
              } disabled:opacity-50 disabled:cursor-not-allowed`}
            >
              {preset}x
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
