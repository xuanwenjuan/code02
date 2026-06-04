import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';

interface FrameData {
  index: number;
  type: 'key' | 'delta';
  timestamp: number;
  duration: number;
  data: Buffer;
}

interface EncodeOptions {
  width: number;
  height: number;
  frameRate: number;
  quality: 'lossless' | 'high' | 'medium';
  outputFormat: 'mp4' | 'webm' | 'mkv';
  codec: string;
  startFrame: number;
  endFrame: number;
}

interface EncodeCallbacks {
  onProgress: (progress: number, stage: 'receiving' | 'encoding' | 'muxing') => void;
}

export class FFmpegEncoder {
  private ffmpeg: FFmpeg | null = null;
  private isLoaded = false;

  async load(): Promise<void> {
    if (this.isLoaded) return;

    this.ffmpeg = new FFmpeg();

    const baseURL = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd';
    await this.ffmpeg.load({
      coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript'),
      wasmURL: await toBlobURL(
        `${baseURL}/ffmpeg-core.wasm`,
        'application/wasm'
      ),
    });

    this.isLoaded = true;
  }

  async encodeFrames(
    frames: Map<number, FrameData>,
    options: EncodeOptions,
    callbacks: EncodeCallbacks
  ): Promise<Uint8Array> {
    if (!this.ffmpeg || !this.isLoaded) {
      throw new Error('FFmpeg not loaded');
    }

    const {
      width,
      height,
      frameRate,
      quality,
      outputFormat,
      startFrame,
      endFrame,
    } = options;

    const sortedFrames = Array.from(frames.entries())
      .sort(([a], [b]) => a - b)
      .map(([, frame]) => frame);

    const totalFrames = sortedFrames.length;

    for (let i = 0; i < sortedFrames.length; i++) {
      const frame = sortedFrames[i];
      const fileName = `frame_${String(i).padStart(6, '0')}.rgb`;
      await this.ffmpeg.writeFile(fileName, frame.data);
      callbacks.onProgress((i + 1) / (totalFrames * 2), 'receiving');
    }

    const codec = this.getCodec(outputFormat);
    const qualityFlags = this.getQualityFlags(quality);

    const inputArgs = [
      '-f', 'rawvideo',
      '-vcodec', 'rawvideo',
      '-s', `${width}x${height}`,
      '-pix_fmt', 'rgb24',
      '-r', frameRate.toString(),
      '-i', 'frame_%06d.rgb',
    ];

    const outputArgs = [
      '-c:v', codec,
      ...qualityFlags,
      '-pix_fmt', 'yuv420p',
      '-r', frameRate.toString(),
    ];

    const outputFile = `output.${outputFormat}`;

    this.ffmpeg.on('progress', ({ progress }) => {
      callbacks.onProgress(0.5 + progress * 0.5, 'encoding');
    });

    await this.ffmpeg.exec([
      ...inputArgs,
      ...outputArgs,
      outputFile,
    ]);

    const outputData = await this.ffmpeg.readFile(outputFile);

    await this.cleanup(sortedFrames.length, outputFile);

    return outputData as Uint8Array;
  }

  private getCodec(format: string): string {
    switch (format) {
      case 'mp4':
        return 'libx264';
      case 'webm':
        return 'libvpx-vp9';
      case 'mkv':
        return 'libx264';
      default:
        return 'libx264';
    }
  }

  private getQualityFlags(quality: string): string[] {
    switch (quality) {
      case 'lossless':
        return ['-preset', 'ultrafast', '-crf', '0'];
      case 'high':
        return ['-preset', 'medium', '-crf', '18'];
      case 'medium':
        return ['-preset', 'medium', '-crf', '23'];
      default:
        return ['-preset', 'medium', '-crf', '18'];
    }
  }

  private async cleanup(frameCount: number, outputFile: string): Promise<void> {
    if (!this.ffmpeg) return;

    try {
      for (let i = 0; i < frameCount; i++) {
        const fileName = `frame_${String(i).padStart(6, '0')}.rgb`;
        await this.ffmpeg.deleteFile(fileName);
      }
      await this.ffmpeg.deleteFile(outputFile);
    } catch (e) {
      console.warn('Cleanup warning:', e);
    }
  }

  async terminate(): Promise<void> {
    if (this.ffmpeg) {
      this.ffmpeg.terminate();
      this.ffmpeg = null;
      this.isLoaded = false;
    }
  }
}
