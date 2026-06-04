import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';

interface EncodeOptions {
  width: number;
  height: number;
  frameRate: number;
  quality: 'lossless' | 'high' | 'medium';
  outputFormat: 'mp4' | 'webm' | 'mkv';
}

interface EncodeCallbacks {
  onProgress: (progress: number, stage: 'receiving' | 'encoding' | 'muxing') => void;
}

export class LocalFFmpegEncoder {
  private ffmpeg: FFmpeg | null = null;
  private isLoaded = false;

  async load(callbacks?: EncodeCallbacks): Promise<void> {
    if (this.isLoaded) return;

    this.ffmpeg = new FFmpeg();

    callbacks?.onProgress(0.1, 'receiving');

    const baseURL = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd';
    await this.ffmpeg.load({
      coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript'),
      wasmURL: await toBlobURL(
        `${baseURL}/ffmpeg-core.wasm`,
        'application/wasm'
      ),
    });

    callbacks?.onProgress(1, 'receiving');
    this.isLoaded = true;
  }

  async encodeFromCanvas(
    frames: Map<number, ImageBitmap>,
    frameOrder: number[],
    options: EncodeOptions,
    callbacks: EncodeCallbacks
  ): Promise<Blob> {
    if (!this.ffmpeg || !this.isLoaded) {
      await this.load(callbacks);
    }

    const { width, height, frameRate, quality, outputFormat } = options;

    callbacks.onProgress(0, 'encoding');

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');

    if (!ctx) {
      throw new Error('Failed to get canvas context');
    }

    const totalFrames = frameOrder.length;

    for (let i = 0; i < totalFrames; i++) {
      const frameIndex = frameOrder[i];
      const imageBitmap = frames.get(frameIndex);

      if (imageBitmap) {
        ctx.drawImage(imageBitmap, 0, 0, width, height);

        const blob = await new Promise<Blob>((resolve) => {
          canvas.toBlob((b) => resolve(b!), 'image/png', 1.0);
        });

        const fileName = `frame_${String(i).padStart(6, '0')}.png`;
        const data = await fetchFile(blob);
        await this.ffmpeg.writeFile(fileName, data);
      }

      callbacks.onProgress((i + 1) / (totalFrames * 2), 'encoding');
    }

    const codec = this.getCodec(outputFormat);
    const qualityFlags = this.getQualityFlags(quality);

    this.ffmpeg.on('progress', ({ progress }) => {
      const encodeProgress = 0.5 + progress * 0.5;
      callbacks.onProgress(encodeProgress, 'encoding');
    });

    const outputFile = `output.${outputFormat}`;

    await this.ffmpeg.exec([
      '-framerate', frameRate.toString(),
      '-i', 'frame_%06d.png',
      '-c:v', codec,
      ...qualityFlags,
      '-pix_fmt', 'yuv420p',
      '-r', frameRate.toString(),
      outputFile,
    ]);

    callbacks.onProgress(1, 'muxing');

    const outputData = await this.ffmpeg.readFile(outputFile);
    const blob = new Blob([outputData], { type: `video/${outputFormat}` });

    await this.cleanup(totalFrames, outputFile);

    return blob;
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
        const fileName = `frame_${String(i).padStart(6, '0')}.png`;
        await this.ffmpeg.deleteFile(fileName);
      }
      await this.ffmpeg.deleteFile(outputFile);
    } catch (e) {
      console.warn('Cleanup warning:', e);
    }
  }

  terminate(): void {
    if (this.ffmpeg) {
      this.ffmpeg.terminate();
      this.ffmpeg = null;
      this.isLoaded = false;
    }
  }
}
