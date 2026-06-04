import { useCallback } from 'react';
import { useAudioStore } from '../store/audioStore';
import { decodeAudioFile } from '../utils/audioDecoder';
import { computeWaveformPeaks } from '../utils/waveform';

export function useAudioFile() {
  const {
    setFile,
    setLoading,
    setAudioBuffer,
    setWaveformData,
    setDuration,
    setCurrentTime,
    setLoopPoint,
    setLooping,
    setPlaying,
    resetAudio,
  } = useAudioStore();

  const loadFile = useCallback(async (file: File) => {
    setLoading(true);
    setFile(file);
    setPlaying(false);
    setCurrentTime(0);
    setLoopPoint('A', null);
    setLoopPoint('B', null);
    setLooping(false);

    try {
      const audioBuffer = await decodeAudioFile(file);

      setAudioBuffer(audioBuffer);
      setDuration(audioBuffer.duration);

      const waveformData = computeWaveformPeaks(audioBuffer, 1000);
      setWaveformData(waveformData);
    } catch (error) {
      console.error('Failed to load audio file:', error);
      resetAudio();
      throw error;
    } finally {
      setLoading(false);
    }
  }, [
    setFile,
    setLoading,
    setAudioBuffer,
    setWaveformData,
    setDuration,
    setCurrentTime,
    setLoopPoint,
    setLooping,
    setPlaying,
    resetAudio,
  ]);

  return { loadFile };
}
