export interface DecodedAudio {
  channelData: Float32Array[];
  sampleRate: number;
  duration: number;
}

export interface WaveformData {
  peaks: number[];
  sampleRate: number;
  duration: number;
}

export interface LoopRegion {
  start: number;
  end: number;
}

export interface AudioProcessorParams {
  pitchShift: number;
  timeStretch: number;
}

export type AudioFileFormat = 'mp3' | 'aac' | 'wav' | 'unknown';
