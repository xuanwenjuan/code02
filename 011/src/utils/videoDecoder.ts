import MP4Box from 'mp4box';
import type { FrameInfo } from '../../shared/types';

interface DecodeResult {
  frames: FrameInfo[];
  keyFrameIndices: number[];
  width: number;
  height: number;
  frameRate: number;
  duration: number;
  totalFrames: number;
  codec: string;
}

interface DecodeCallbacks {
  onFrame: (frame: VideoFrame, frameInfo: FrameInfo) => void;
  onProgress: (progress: number) => void;
  onComplete: (result: DecodeResult) => void;
  onError: (error: Error) => void;
}

export class VideoDecoderService {
  private file: File;
  private callbacks: DecodeCallbacks;
  private decoder: VideoDecoder | null = null;
  private mp4boxFile: any = null;
  private frameIndex = 0;
  private frames: FrameInfo[] = [];
  private keyFrameIndices: number[] = [];
  private width = 0;
  private height = 0;
  private frameRate = 0;
  private duration = 0;
  private totalSamples = 0;
  private processedSamples = 0;
  private codecConfig: VideoDecoderConfig | null = null;
  private isAborted = false;
  private codec = '';
  private maxQueueSize = 5;
  private pendingOutputCount = 0;
  private outputResumeResolver: (() => void) | null = null;

  constructor(file: File, callbacks: DecodeCallbacks) {
    this.file = file;
    this.callbacks = callbacks;
  }

  async start(): Promise<void> {
    try {
      this.isAborted = false;
      await this.initializeDecoder();
      await this.demuxAndDecode();
    } catch (error) {
      this.callbacks.onError(error as Error);
    }
  }

  abort(): void {
    this.isAborted = true;
    if (this.decoder) {
      this.decoder.close();
      this.decoder = null;
    }
  }

  private async initializeDecoder(): Promise<void> {
    const arrayBuffer = await this.readFilePartially();
    this.mp4boxFile = MP4Box.createFile();
    
    this.mp4boxFile.onReady = (info: any) => {
      const videoTrack = info.videoTracks[0];
      if (!videoTrack) {
        throw new Error('No video track found');
      }

      this.width = videoTrack.track_width;
      this.height = videoTrack.track_height;
      this.duration = info.duration / info.timescale;
      this.frameRate = videoTrack.nb_samples / this.duration;
      this.totalSamples = videoTrack.nb_samples;
      this.codec = videoTrack.codec;

      const avccBox = videoTrack.mdia.minf.stbl.stsd.entries[0].avcC;
      const description = this.createAvcDecoderConfig(avccBox);

      this.codecConfig = {
        codec: videoTrack.codec,
        codedWidth: this.width,
        codedHeight: this.height,
        description,
      };

      this.setupDecoder();
      this.mp4boxFile.setExtractionOptions(videoTrack.id, null, {
        nbSamples: Infinity,
      });
      this.mp4boxFile.start();
    };

    this.mp4boxFile.onSamples = (
      _trackId: number,
      _user: any,
      samples: any[]
    ) => {
      for (const sample of samples) {
        if (this.isAborted) return;
        
        const chunk = new EncodedVideoChunk({
          type: sample.is_sync ? 'key' : 'delta',
          timestamp: (sample.cts * 1000000) / sample.timescale,
          duration: (sample.duration * 1000000) / sample.timescale,
          data: sample.data,
        });

        try {
          this.pendingOutputCount++;
          this.frameIndex++;
          this.decoder?.decode(chunk);
        } catch (e) {
          console.error('Decode error:', e);
          this.pendingOutputCount--;
        }
      }
    };

    const buffer = arrayBuffer as any;
    buffer.fileStart = 0;
    this.mp4boxFile.appendBuffer(buffer);
    this.mp4boxFile.flush();
  }

  private createAvcDecoderConfig(avcC: any): ArrayBuffer {
    const sps = avcC.SPS[0];
    const pps = avcC.PPS[0];
    
    const spsLength = sps.length;
    const ppsLength = pps.length;
    
    const buffer = new ArrayBuffer(spsLength + ppsLength + 8);
    const view = new DataView(buffer);
    
    let offset = 0;
    view.setUint32(offset, spsLength);
    offset += 4;
    new Uint8Array(buffer, offset, spsLength).set(sps);
    offset += spsLength;
    view.setUint32(offset, ppsLength);
    offset += 4;
    new Uint8Array(buffer, offset, ppsLength).set(pps);
    
    return buffer;
  }

  private setupDecoder(): void {
    if (!this.codecConfig) {
      throw new Error('Codec config not initialized');
    }

    this.decoder = new VideoDecoder({
      output: (frame) => {
        if (this.isAborted) {
          frame.close();
          this.pendingOutputCount--;
          this.tryResumeInput();
          return;
        }

        const frameInfo: FrameInfo = {
          index: this.frameIndex,
          pts: frame.timestamp,
          dts: frame.timestamp,
          duration: frame.duration || 0,
          type: this.isKeyFrame(this.frameIndex) ? 'key' : 'delta',
          size: frame.allocationSize(),
        };

        if (frameInfo.type === 'key') {
          this.keyFrameIndices.push(this.frameIndex);
        }

        this.frames.push(frameInfo);
        this.callbacks.onFrame(frame, frameInfo);
        
        this.processedSamples++;
        this.pendingOutputCount--;
        this.tryResumeInput();
        this.updateProgress();
      },
      error: (error) => {
        console.error('VideoDecoder error:', error);
        this.pendingOutputCount--;
        this.tryResumeInput();
      },
    });

    this.decoder.configure(this.codecConfig);
  }

  private tryResumeInput(): void {
    if (this.outputResumeResolver && this.pendingOutputCount < this.maxQueueSize) {
      const resolve = this.outputResumeResolver;
      this.outputResumeResolver = null;
      resolve();
    }
  }

  private async waitForOutputDrain(): Promise<void> {
    if (this.pendingOutputCount < this.maxQueueSize || this.isAborted) return;
    return new Promise<void>((resolve) => {
      this.outputResumeResolver = resolve;
    });
  }

  private isKeyFrame(frameIndex: number): boolean {
    return this.keyFrameIndices.includes(frameIndex);
  }

  private async readFilePartially(): Promise<ArrayBuffer> {
    const reader = new FileReader();
    const blob = this.file.slice(0, 10 * 1024 * 1024);
    
    return new Promise((resolve, reject) => {
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = reject;
      reader.readAsArrayBuffer(blob);
    });
  }

  private async demuxAndDecode(): Promise<void> {
    const reader = this.file.stream().getReader();
    let fileOffset = 0;

    while (true) {
      if (this.isAborted) return;

      const { done, value } = await reader.read();
      if (done) break;

      const buffer = value.buffer as any;
      buffer.fileStart = fileOffset;
      this.mp4boxFile.appendBuffer(buffer);
      fileOffset += value.length;

      await this.waitForDecoderQueue();
      await this.waitForOutputDrain();
    }

    await this.decoder?.flush();
    this.complete();
  }

  private async waitForDecoderQueue(): Promise<void> {
    while (this.decoder && this.decoder.decodeQueueSize > this.maxQueueSize) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      if (this.isAborted) return;
    }
  }

  private updateProgress(): void {
    const progress = this.totalSamples > 0 
      ? this.processedSamples / this.totalSamples 
      : 0;
    this.callbacks.onProgress(Math.min(progress, 1));
  }

  private complete(): void {
    this.decoder?.close();
    
    const result: DecodeResult = {
      frames: this.frames,
      keyFrameIndices: this.keyFrameIndices,
      width: this.width,
      height: this.height,
      frameRate: this.frameRate,
      duration: this.duration,
      totalFrames: this.frames.length,
      codec: this.codec,
    };

    this.callbacks.onComplete(result);
  }
}

export async function checkWebCodecsSupport(): Promise<boolean> {
  try {
    if (!('VideoDecoder' in window)) {
      return false;
    }
    
    const result = await VideoDecoder.isConfigSupported({
      codec: 'avc1.42001E',
      codedWidth: 1280,
      codedHeight: 720,
    });
    
    return result.supported;
  } catch {
    return false;
  }
}

export async function checkWebTransportSupport(): Promise<boolean> {
  return 'WebTransport' in window;
}
