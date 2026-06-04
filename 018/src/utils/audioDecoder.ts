import type { AudioFileFormat, DecodedAudio } from '../types/audio';

export function detectFileFormat(filename: string): AudioFileFormat {
  const ext = filename.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'mp3':
      return 'mp3';
    case 'aac':
    case 'm4a':
    case 'mp4':
      return 'aac';
    case 'wav':
      return 'wav';
    default:
      return 'unknown';
  }
}

export async function decodeAudioFile(file: File): Promise<AudioBuffer> {
  const format = detectFileFormat(file.name);

  try {
    return await decodeWithWebAudio(file);
  } catch (error) {
    console.warn('Web Audio decode failed, trying alternative method:', error);
    throw error;
  }
}

async function decodeWithWebAudio(file: File): Promise<AudioBuffer> {
  const arrayBuffer = await file.arrayBuffer();
  const audioContext = new AudioContext();
  try {
    const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
    return audioBuffer;
  } finally {
    audioContext.close();
  }
}

export async function decodeWithWebCodecs(
  file: File,
  format: AudioFileFormat
): Promise<DecodedAudio> {
  const arrayBuffer = await file.arrayBuffer();

  if (format === 'wav') {
    return decodeWav(arrayBuffer);
  }

  if (format === 'mp3') {
    throw new Error('MP3 decoding via WebCodecs requires demuxing, use Web Audio API instead');
  }

  throw new Error(`Unsupported format for WebCodecs: ${format}`);
}

function decodeWav(arrayBuffer: ArrayBuffer): DecodedAudio {
  const view = new DataView(arrayBuffer);
  let offset = 0;

  const chunkId = readString(view, offset, 4);
  offset += 4;

  if (chunkId !== 'RIFF') {
    throw new Error('Invalid WAV file');
  }

  offset += 4;

  const format = readString(view, offset, 4);
  offset += 4;

  if (format !== 'WAVE') {
    throw new Error('Invalid WAV format');
  }

  let sampleRate = 44100;
  let numChannels = 2;
  let bitsPerSample = 16;
  let dataOffset = 0;
  let dataLength = 0;

  while (offset < view.byteLength) {
    const subChunkId = readString(view, offset, 4);
    offset += 4;

    const subChunkSize = view.getUint32(offset, true);
    offset += 4;

    if (subChunkId === 'fmt ') {
      const audioFormat = view.getUint16(offset, true);
      offset += 2;

      if (audioFormat !== 1) {
        throw new Error('Only PCM WAV is supported');
      }

      numChannels = view.getUint16(offset, true);
      offset += 2;

      sampleRate = view.getUint32(offset, true);
      offset += 4;

      offset += 6;

      bitsPerSample = view.getUint16(offset, true);
      offset += 2;

      offset += subChunkSize - 16;
    } else if (subChunkId === 'data') {
      dataOffset = offset;
      dataLength = subChunkSize;
      break;
    } else {
      offset += subChunkSize;
    }
  }

  if (dataLength === 0) {
    throw new Error('No data chunk found in WAV file');
  }

  const bytesPerSample = bitsPerSample / 8;
  const numSamples = dataLength / (numChannels * bytesPerSample);
  const channelData: Float32Array[] = [];

  for (let ch = 0; ch < numChannels; ch++) {
    channelData[ch] = new Float32Array(numSamples);
  }

  for (let i = 0; i < numSamples; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sampleOffset = dataOffset + (i * numChannels + ch) * bytesPerSample;
      let sample = 0;

      if (bitsPerSample === 16) {
        sample = view.getInt16(sampleOffset, true) / 32768;
      } else if (bitsPerSample === 24) {
        sample = (view.getInt8(sampleOffset + 2) << 16 |
          view.getUint8(sampleOffset + 1) << 8 |
          view.getUint8(sampleOffset)) / 8388608;
      } else if (bitsPerSample === 32) {
        sample = view.getInt32(sampleOffset, true) / 2147483648;
      }

      channelData[ch][i] = Math.max(-1, Math.min(1, sample));
    }
  }

  return {
    channelData,
    sampleRate,
    duration: numSamples / sampleRate,
  };
}

function readString(view: DataView, offset: number, length: number): string {
  let str = '';
  for (let i = 0; i < length; i++) {
    str += String.fromCharCode(view.getUint8(offset + i));
  }
  return str;
}

export async function convertToAudioBuffer(
  decodedAudio: DecodedAudio,
  audioContext: AudioContext
): Promise<AudioBuffer> {
  const audioBuffer = audioContext.createBuffer(
    decodedAudio.channelData.length,
    decodedAudio.channelData[0].length,
    decodedAudio.sampleRate
  );

  for (let ch = 0; ch < decodedAudio.channelData.length; ch++) {
    audioBuffer.getChannelData(ch).set(decodedAudio.channelData[ch]);
  }

  return audioBuffer;
}
