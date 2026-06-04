declare module '@ffmpeg/ffmpeg' {
  export class FFmpeg {
    constructor();
    load(options?: { coreURL?: string; wasmURL?: string }): Promise<void>;
    exec(args: string[]): Promise<void>;
    readFile(path: string): Promise<Uint8Array>;
    writeFile(path: string, data: Uint8Array | string): Promise<void>;
    deleteFile(path: string): Promise<void>;
    terminate(): void;
    on(event: string, callback: (data: any) => void): void;
  }
}

declare module '@ffmpeg/util' {
  export function fetchFile(
    data: File | Blob | string
  ): Promise<Uint8Array>;
  export function toBlobURL(url: string, mimeType: string): Promise<string>;
}

declare module 'mp4box' {
  interface MP4BoxFile {
    onReady: (info: any) => void;
    onSamples: (
      trackId: number,
      user: any,
      samples: any[]
    ) => void;
    setExtractionOptions(
      trackId: number,
      user: any,
      options?: { nbSamples?: number }
    ): void;
    appendBuffer(buffer: ArrayBuffer & { fileStart?: number }): void;
    start(): void;
    flush(): void;
  }

  function createFile(): MP4BoxFile;

  export default { createFile };
}
