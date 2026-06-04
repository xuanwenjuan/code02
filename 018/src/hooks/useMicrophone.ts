import { useCallback, useRef, useEffect } from 'react';
import { useAudioStore } from '../store/audioStore';

export function useMicrophone() {
  const {
    audioContext,
    workletNode,
    micStream,
    micSource,
    isMicActive,
    micVolume,
    echoCancellation,
    noiseSuppression,
    autoGain,
    monitoring,
    monitorVolume,
    pitch,
    speed,
    setMicStream,
    setMicSource,
    setMicActive,
    setAudioContext,
    setWorkletNode,
    setGainNode,
    resetMic,
  } = useAudioStore();

  const micGainRef = useRef<GainNode | null>(null);
  const monitorGainRef = useRef<GainNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);

  const initAudioContext = useCallback(async () => {
    if (audioContext) return audioContext;

    const ctx = new AudioContext({
      sampleRate: 48000,
      latencyHint: 'interactive',
    });

    try {
      await ctx.audioWorklet.addModule('/phase-vocoder-processor.js');
    } catch (error) {
      console.warn('Failed to load AudioWorklet:', error);
    }

    setAudioContext(ctx);
    return ctx;
  }, [audioContext, setAudioContext]);

  const createWorkletNode = useCallback((ctx: AudioContext) => {
    if (workletNode) return workletNode;

    try {
      const node = new AudioWorkletNode(ctx, 'phase-vocoder-processor', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        channelCountMode: 'explicit',
        channelCount: 2,
      });

      const pitchParam = node.parameters.get('pitchShift');
      const speedParam = node.parameters.get('timeStretch');
      if (pitchParam) pitchParam.value = pitch;
      if (speedParam) speedParam.value = speed;

      setWorkletNode(node);
      return node;
    } catch (error) {
      console.warn('Failed to create AudioWorkletNode:', error);
      return null;
    }
  }, [workletNode, pitch, speed, setWorkletNode]);

  const startMicrophone = useCallback(async () => {
    try {
      const constraints: MediaStreamConstraints = {
        audio: {
          echoCancellation: echoCancellation,
          noiseSuppression: noiseSuppression,
          autoGainControl: autoGain,
          sampleRate: 48000,
          channelCount: 1,
        } as MediaTrackConstraints,
        video: false,
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      setMicStream(stream);

      const ctx = await initAudioContext();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const source = ctx.createMediaStreamSource(stream);
      setMicSource(source);

      const micGain = ctx.createGain();
      micGain.gain.value = micVolume;
      micGainRef.current = micGain;

      const worklet = createWorkletNode(ctx);

      const monitorGain = ctx.createGain();
      monitorGain.gain.value = monitoring ? monitorVolume : 0;
      monitorGainRef.current = monitorGain;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.8;
      analyserRef.current = analyser;

      source.connect(micGain);

      if (worklet) {
        micGain.connect(worklet);
        worklet.connect(monitorGain);
      } else {
        micGain.connect(monitorGain);
      }

      monitorGain.connect(ctx.destination);

      if (worklet) {
        worklet.connect(analyser);
      } else {
        micGain.connect(analyser);
      }

      setMicActive(true);

      return stream;
    } catch (error) {
      console.error('Failed to start microphone:', error);
      throw error;
    }
  }, [
    echoCancellation,
    noiseSuppression,
    autoGain,
    micVolume,
    monitoring,
    monitorVolume,
    initAudioContext,
    createWorkletNode,
    setMicStream,
    setMicSource,
    setMicActive,
  ]);

  const stopMicrophone = useCallback(() => {
    if (micStream) {
      micStream.getTracks().forEach((track) => track.stop());
    }

    if (micSource) {
      try {
        micSource.disconnect();
      } catch (e) {}
    }

    if (micGainRef.current) {
      try {
        micGainRef.current.disconnect();
      } catch (e) {}
      micGainRef.current = null;
    }

    if (monitorGainRef.current) {
      try {
        monitorGainRef.current.disconnect();
      } catch (e) {}
      monitorGainRef.current = null;
    }

    if (analyserRef.current) {
      try {
        analyserRef.current.disconnect();
      } catch (e) {}
      analyserRef.current = null;
    }

    resetMic();
  }, [micStream, micSource, resetMic]);

  const toggleMicrophone = useCallback(async () => {
    if (isMicActive) {
      stopMicrophone();
    } else {
      await startMicrophone();
    }
  }, [isMicActive, startMicrophone, stopMicrophone]);

  const updateMicVolume = useCallback((volume: number) => {
    if (micGainRef.current) {
      micGainRef.current.gain.value = volume;
    }
  }, []);

  const updateMonitorVolume = useCallback((volume: number) => {
    if (monitorGainRef.current) {
      monitorGainRef.current.gain.value = monitoring ? volume : 0;
    }
  }, [monitoring]);

  const toggleMonitoring = useCallback((enabled: boolean) => {
    if (monitorGainRef.current) {
      monitorGainRef.current.gain.value = enabled ? monitorVolume : 0;
    }
  }, [monitorVolume]);

  const updatePitch = useCallback((newPitch: number) => {
    if (workletNode) {
      const pitchParam = workletNode.parameters.get('pitchShift');
      if (pitchParam) pitchParam.value = newPitch;
    }
  }, [workletNode]);

  const updateSpeed = useCallback((newSpeed: number) => {
    if (workletNode) {
      const speedParam = workletNode.parameters.get('timeStretch');
      if (speedParam) speedParam.value = newSpeed;
    }
  }, [workletNode]);

  const getAudioLevel = useCallback(() => {
    if (!analyserRef.current) return 0;

    const dataArray = new Uint8Array(analyserRef.current.fftSize);
    analyserRef.current.getByteTimeDomainData(dataArray);

    let sum = 0;
    for (let i = 0; i < dataArray.length; i++) {
      const v = (dataArray[i] - 128) / 128;
      sum += v * v;
    }

    return Math.sqrt(sum / dataArray.length);
  }, []);

  useEffect(() => {
    return () => {
      stopMicrophone();
    };
  }, [stopMicrophone]);

  return {
    startMicrophone,
    stopMicrophone,
    toggleMicrophone,
    updateMicVolume,
    updateMonitorVolume,
    toggleMonitoring,
    updatePitch,
    updateSpeed,
    getAudioLevel,
    analyser: analyserRef.current,
  };
}
