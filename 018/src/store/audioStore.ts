import { create } from 'zustand';

type InputMode = 'file' | 'mic';

interface AudioState {
  inputMode: InputMode;
  file: File | null;
  isLoading: boolean;
  audioBuffer: AudioBuffer | null;
  waveformData: number[];
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  pitch: number;
  speed: number;
  loopStart: number | null;
  loopEnd: number | null;
  isLooping: boolean;
  audioContext: AudioContext | null;
  sourceNode: AudioBufferSourceNode | null;
  workletNode: AudioWorkletNode | null;
  gainNode: GainNode | null;

  micStream: MediaStream | null;
  micSource: MediaStreamAudioSourceNode | null;
  isMicActive: boolean;
  micVolume: number;
  echoCancellation: boolean;
  noiseSuppression: boolean;
  autoGain: boolean;
  monitoring: boolean;
  monitorVolume: number;

  setInputMode: (mode: InputMode) => void;
  setFile: (file: File | null) => void;
  setLoading: (loading: boolean) => void;
  setAudioBuffer: (buffer: AudioBuffer | null) => void;
  setWaveformData: (data: number[]) => void;
  setPlaying: (playing: boolean) => void;
  setCurrentTime: (time: number) => void;
  setDuration: (duration: number) => void;
  setPitch: (pitch: number) => void;
  setSpeed: (speed: number) => void;
  setLoopPoint: (point: 'A' | 'B', time: number | null) => void;
  setLooping: (looping: boolean) => void;
  setAudioContext: (ctx: AudioContext | null) => void;
  setSourceNode: (node: AudioBufferSourceNode | null) => void;
  setWorkletNode: (node: AudioWorkletNode | null) => void;
  setGainNode: (node: GainNode | null) => void;

  setMicStream: (stream: MediaStream | null) => void;
  setMicSource: (source: MediaStreamAudioSourceNode | null) => void;
  setMicActive: (active: boolean) => void;
  setMicVolume: (volume: number) => void;
  setEchoCancellation: (enabled: boolean) => void;
  setNoiseSuppression: (enabled: boolean) => void;
  setAutoGain: (enabled: boolean) => void;
  setMonitoring: (enabled: boolean) => void;
  setMonitorVolume: (volume: number) => void;

  resetAudio: () => void;
  resetMic: () => void;
}

export const useAudioStore = create<AudioState>((set) => ({
  inputMode: 'file',
  file: null,
  isLoading: false,
  audioBuffer: null,
  waveformData: [],
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  pitch: 0,
  speed: 1,
  loopStart: null,
  loopEnd: null,
  isLooping: false,
  audioContext: null,
  sourceNode: null,
  workletNode: null,
  gainNode: null,

  micStream: null,
  micSource: null,
  isMicActive: false,
  micVolume: 1,
  echoCancellation: true,
  noiseSuppression: true,
  autoGain: true,
  monitoring: true,
  monitorVolume: 0.7,

  setInputMode: (inputMode) => set({ inputMode }),
  setFile: (file) => set({ file }),
  setLoading: (isLoading) => set({ isLoading }),
  setAudioBuffer: (audioBuffer) => set({ audioBuffer }),
  setWaveformData: (waveformData) => set({ waveformData }),
  setPlaying: (isPlaying) => set({ isPlaying }),
  setCurrentTime: (currentTime) => set({ currentTime }),
  setDuration: (duration) => set({ duration }),
  setPitch: (pitch) => set({ pitch }),
  setSpeed: (speed) => set({ speed }),
  setLoopPoint: (point, time) =>
    set((state) => {
      if (point === 'A') {
        return { loopStart: time };
      }
      return { loopEnd: time };
    }),
  setLooping: (isLooping) => set({ isLooping }),
  setAudioContext: (audioContext) => set({ audioContext }),
  setSourceNode: (sourceNode) => set({ sourceNode }),
  setWorkletNode: (workletNode) => set({ workletNode }),
  setGainNode: (gainNode) => set({ gainNode }),

  setMicStream: (micStream) => set({ micStream }),
  setMicSource: (micSource) => set({ micSource }),
  setMicActive: (isMicActive) => set({ isMicActive }),
  setMicVolume: (micVolume) => set({ micVolume }),
  setEchoCancellation: (echoCancellation) => set({ echoCancellation }),
  setNoiseSuppression: (noiseSuppression) => set({ noiseSuppression }),
  setAutoGain: (autoGain) => set({ autoGain }),
  setMonitoring: (monitoring) => set({ monitoring }),
  setMonitorVolume: (monitorVolume) => set({ monitorVolume }),

  resetAudio: () =>
    set({
      file: null,
      audioBuffer: null,
      waveformData: [],
      isPlaying: false,
      currentTime: 0,
      duration: 0,
      loopStart: null,
      loopEnd: null,
      isLooping: false,
    }),

  resetMic: () =>
    set({
      micStream: null,
      micSource: null,
      isMicActive: false,
    }),
}));
