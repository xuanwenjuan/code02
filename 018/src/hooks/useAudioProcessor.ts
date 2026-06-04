import { useEffect, useRef, useCallback } from 'react';
import { useAudioStore } from '../store/audioStore';

export function useAudioProcessor() {
  const {
    audioBuffer,
    isPlaying,
    pitch,
    speed,
    loopStart,
    loopEnd,
    isLooping,
    audioContext,
    workletNode,
    gainNode,
    setAudioContext,
    setWorkletNode,
    setGainNode,
    setSourceNode,
    setPlaying,
    setCurrentTime,
  } = useAudioStore();

  const animationRef = useRef<number>();
  const startTimeRef = useRef<number>(0);
  const pauseTimeRef = useRef<number>(0);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);

  const initAudioContext = useCallback(async () => {
    if (audioContext) return audioContext;

    const ctx = new AudioContext({
      sampleRate: 44100,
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
      });

      node.port.onmessage = (event) => {
        console.log('Worklet message:', event.data);
      };

      setWorkletNode(node);
      return node;
    } catch (error) {
      console.warn('Failed to create AudioWorkletNode:', error);
      return null;
    }
  }, [workletNode, setWorkletNode]);

  const play = useCallback(async (startTime: number = 0) => {
    if (!audioBuffer) return;

    const ctx = await initAudioContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    if (sourceRef.current) {
      sourceRef.current.stop();
      sourceRef.current.disconnect();
    }

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    sourceRef.current = source;
    setSourceNode(source);

    const gain = gainNode || ctx.createGain();
    if (!gainNode) setGainNode(gain);

    const worklet = createWorkletNode(ctx);

    if (worklet) {
      const pitchParam = worklet.parameters.get('pitchShift');
      const speedParam = worklet.parameters.get('timeStretch');
      if (pitchParam) pitchParam.value = pitch;
      if (speedParam) speedParam.value = speed;

      source.connect(worklet);
      worklet.connect(gain);
    } else {
      source.connect(gain);
      source.playbackRate.value = speed;
    }

    gain.connect(ctx.destination);

    source.onended = () => {
      if (isLooping && loopStart !== null && loopEnd !== null) {
        setTimeout(() => {
          if (isLooping) {
            play(loopStart);
          }
        }, 0);
      } else if (!isLooping) {
        setPlaying(false);
        pauseTimeRef.current = 0;
      }
    };

    startTimeRef.current = ctx.currentTime - startTime / speed;
    pauseTimeRef.current = startTime;

    const offset = Math.min(startTime, audioBuffer.duration);
    source.start(0, offset);

    setPlaying(true);

    const updateProgress = () => {
      if (!audioBuffer) return;

      const elapsed = (ctx.currentTime - startTimeRef.current) * speed;
      let currentTime = Math.min(elapsed, audioBuffer.duration);

      if (isLooping && loopStart !== null && loopEnd !== null) {
        if (currentTime >= loopEnd) {
          const loopDuration = loopEnd - loopStart;
          const overshoot = currentTime - loopEnd;
          currentTime = loopStart + (overshoot % loopDuration);
          startTimeRef.current = ctx.currentTime - currentTime / speed;
        }
      }

      setCurrentTime(currentTime);

      if (currentTime < audioBuffer.duration) {
        animationRef.current = requestAnimationFrame(updateProgress);
      }
    };

    animationRef.current = requestAnimationFrame(updateProgress);
  }, [
    audioBuffer,
    pitch,
    speed,
    isLooping,
    loopStart,
    loopEnd,
    audioContext,
    gainNode,
    workletNode,
    initAudioContext,
    createWorkletNode,
    setSourceNode,
    setGainNode,
    setWorkletNode,
    setAudioContext,
    setPlaying,
    setCurrentTime,
  ]);

  const pause = useCallback(() => {
    if (sourceRef.current) {
      sourceRef.current.stop();
      sourceRef.current.disconnect();
      sourceRef.current = null;
    }

    if (animationRef.current) {
      cancelAnimationFrame(animationRef.current);
    }

    setPlaying(false);
  }, [setPlaying]);

  const seek = useCallback((time: number) => {
    const wasPlaying = isPlaying;
    if (wasPlaying) {
      pause();
    }

    setCurrentTime(time);
    pauseTimeRef.current = time;

    if (wasPlaying && audioBuffer) {
      setTimeout(() => play(time), 50);
    }
  }, [isPlaying, audioBuffer, pause, play, setCurrentTime]);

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
    } else if (sourceRef.current) {
      sourceRef.current.playbackRate.value = newSpeed;
    }
  }, [workletNode]);

  useEffect(() => {
    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
      if (sourceRef.current) {
        try {
          sourceRef.current.stop();
          sourceRef.current.disconnect();
        } catch (e) {}
      }
    };
  }, []);

  return {
    initAudioContext,
    play,
    pause,
    seek,
    updatePitch,
    updateSpeed,
  };
}
