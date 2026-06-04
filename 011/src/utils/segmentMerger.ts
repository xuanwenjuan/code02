import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';
import type { ClipSegment } from '../../shared/types';
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import type { MergeProgressMessage, MessageType } from '../../shared/types';

export class SegmentMerger {
  private ffmpeg: FFmpeg | null = null;
  private isLoaded = false;

  constructor() {}

  async load(onProgress?: (p: number, stage: string) => void): Promise<void> {
    if (this.isLoaded) return;

    this.ffmpeg = new FFmpeg();

    onProgress?.(0.1, 'loading');

    const baseURL = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd';
    await this.ffmpeg.load({
      coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript'),
      wasmURL: await toBlobURL(
        `${baseURL}/ffmpeg-core.wasm`,
        'application/wasm'
      ),
    });

    onProgress?.(1, 'loading');
    this.isLoaded = true;
  }

  async mergeSegments(
    segments: Array<{ segment: ClipSegment; data: ArrayBuffer }>,
    segmentOrder: string[],
    outputFormat: 'mp4' | 'webm' | 'mkv',
    quality: 'lossless' | 'high' | 'medium',
    onProgress: (
      stage: 'preparing' | 'encoding' | 'concatenating' | 'muxing',
      progress: number,
      currentSegment: string,
      totalSegments: number
    ) => void
  ): Promise<ArrayBuffer> {
    if (!this.ffmpeg || !this.isLoaded) {
      await this.load((p) => onProgress('preparing', p * 0.3, '', segmentOrder.length));
    }

    if (!this.ffmpeg) {
      throw new Error('FFmpeg not initialized');
    }

    const tempFiles: string[] = [];
    const outputFile = `output.${outputFormat}`;
    const totalSegments = segmentOrder.length;

    try {
      onProgress('preparing', 0.3, '', totalSegments);

      const segmentMap = new Map(
        segments.map((s) => [s.segment.id, s])
      );

      const orderedSegments = segmentOrder
        .map((id) => segmentMap.get(id))
        .filter((s): s is { segment: ClipSegment; data: ArrayBuffer } => s !== undefined);

      if (orderedSegments.length !== segmentOrder.length) {
        throw new Error('Some segments not found in the provided data');
      }

      for (let i = 0; i < orderedSegments.length; i++) {
        const { segment, data } = orderedSegments[i];
        const ext = this.getExtension(outputFormat);
        const fileName = `segment_${String(i).padStart(6, '0')}.${ext}`;

        onProgress(
          'preparing',
          0.3 + (i / orderedSegments.length) * 0.3,
          segment.name,
          totalSegments
        );

        const fileData = await fetchFile(new Blob([data]));
        await this.ffmpeg.writeFile(fileName, fileData);
        tempFiles.push(fileName);
      }

      const concatListContent = tempFiles
        .map((file) => `file '${file}'`)
        .join('\n');

      await this.ffmpeg.writeFile(
        'concat_list.txt',
        new TextEncoder().encode(concatListContent)
      );
      tempFiles.push('concat_list.txt');

      onProgress('concatenating', 0.6, '', totalSegments);

      this.ffmpeg.on('progress', ({ progress }) => {
        onProgress(
          'concatenating',
          0.6 + progress * 0.3,
          '',
          totalSegments
        );
      });

      if (quality === 'lossless') {
        await this.ffmpeg.exec([
          '-f', 'concat',
          '-safe', '0',
          '-i', 'concat_list.txt',
          '-c', 'copy',
          outputFile,
        ]);
      } else {
        const codec = this.getCodec(outputFormat);
        const qualityFlags = this.getQualityFlags(quality);

        await this.ffmpeg.exec([
          '-f', 'concat',
          '-safe', '0',
          '-i', 'concat_list.txt',
          '-c:v', codec,
          ...qualityFlags,
          '-pix_fmt', 'yuv420p',
          outputFile,
        ]);
      }

      onProgress('muxing', 0.95, '', totalSegments);

      const outputData = await this.ffmpeg.readFile(outputFile);
      let arrayBuffer: ArrayBuffer;

      if (typeof outputData === 'string') {
        const encoder = new TextEncoder();
        const uint8Array = encoder.encode(outputData);
        arrayBuffer = uint8Array.buffer.slice(
          uint8Array.byteOffset,
          uint8Array.byteOffset + uint8Array.byteLength
        );
      } else {
        arrayBuffer = outputData.buffer.slice(
          outputData.byteOffset,
          outputData.byteOffset + outputData.byteLength
        );
      }

      onProgress('muxing', 1, '', totalSegments);

      return arrayBuffer;
    } catch (error) {
      console.error('Merge error:', error);
      throw error;
    } finally {
      await this.cleanup(tempFiles, outputFile);
    }
  }

  private getExtension(format: string): string {
    switch (format) {
      case 'mp4':
        return 'mp4';
      case 'webm':
        return 'webm';
      case 'mkv':
        return 'mkv';
      default:
        return 'mp4';
    }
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

  private async cleanup(tempFiles: string[], outputFile: string): Promise<void> {
    if (!this.ffmpeg) return;

    try {
      for (const file of tempFiles) {
        try {
          await this.ffmpeg.deleteFile(file);
        } catch (e) {
          console.warn(`Failed to delete temp file ${file}:`, e);
        }
      }
      try {
        await this.ffmpeg.deleteFile(outputFile);
      } catch (e) {
        console.warn(`Failed to delete output file ${outputFile}:`, e);
      }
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

export const segmentMerger = new SegmentMerger();
