import { FFmpegEncoder } from '../encoder/ffmpegEncoder.js';
import { ProtocolParser } from '../protocol/parser.js';

interface FrameData {
  index: number;
  type: 'key' | 'delta';
  timestamp: number;
  duration: number;
  data: Buffer;
}

interface Session {
  id: string;
  width: number;
  height: number;
  frameRate: number;
  totalFrames: number;
  codec: string;
  frames: Map<number, FrameData>;
  encodeOptions: {
    startFrame: number;
    endFrame: number;
    quality: 'lossless' | 'high' | 'medium';
    outputFormat: 'mp4' | 'webm' | 'mkv';
  } | null;
  status: 'idle' | 'receiving' | 'encoding' | 'done' | 'error';
}

interface SessionCallbacks {
  onProgress: (sessionId: string, currentFrame: number, totalFrames: number, stage: 'receiving' | 'encoding' | 'muxing') => void;
  onResult: (sessionId: string, data: Uint8Array) => void;
  onError: (sessionId: string, message: string) => void;
}

export class ClipSessionManager {
  private sessions: Map<string, Session> = new Map();
  private encoder: FFmpegEncoder;
  private callbacks: SessionCallbacks;

  constructor(callbacks: SessionCallbacks) {
    this.encoder = new FFmpegEncoder();
    this.callbacks = callbacks;
  }

  async init(): Promise<void> {
    await this.encoder.load();
  }

  createSession(
    id: string,
    width: number,
    height: number,
    frameRate: number,
    totalFrames: number,
    codec: string
  ): Session {
    const session: Session = {
      id,
      width,
      height,
      frameRate,
      totalFrames,
      codec,
      frames: new Map(),
      encodeOptions: null,
      status: 'receiving',
    };

    this.sessions.set(id, session);
    return session;
  }

  addFrame(
    sessionId: string,
    frameIndex: number,
    frameType: 'key' | 'delta',
    timestamp: number,
    duration: number,
    data: Buffer
  ): void {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new Error(`Session not found: ${sessionId}`);
    }

    session.frames.set(frameIndex, {
      index: frameIndex,
      type: frameType,
      timestamp,
      duration,
      data,
    });

    const receivedFrames = session.frames.size;
    this.callbacks.onProgress(
      sessionId,
      receivedFrames,
      session.totalFrames,
      'receiving'
    );
  }

  setEncodeOptions(
    sessionId: string,
    startFrame: number,
    endFrame: number,
    quality: 'lossless' | 'high' | 'medium',
    outputFormat: 'mp4' | 'webm' | 'mkv',
    codec: string
  ): void {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new Error(`Session not found: ${sessionId}`);
    }

    session.encodeOptions = {
      startFrame,
      endFrame,
      quality,
      outputFormat,
    };
    session.status = 'encoding';
  }

  async startEncoding(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session || !session.encodeOptions) {
      throw new Error(`Session not ready: ${sessionId}`);
    }

    try {
      this.callbacks.onProgress(
        sessionId,
        0,
        100,
        'encoding'
      );

      const result = await this.encoder.encodeFrames(
        session.frames,
        {
          width: session.width,
          height: session.height,
          frameRate: session.frameRate,
          quality: session.encodeOptions.quality,
          outputFormat: session.encodeOptions.outputFormat,
          codec: session.codec,
          startFrame: session.encodeOptions.startFrame,
          endFrame: session.encodeOptions.endFrame,
        },
        {
          onProgress: (progress: number, stage: 'receiving' | 'encoding' | 'muxing') => {
            this.callbacks.onProgress(
              sessionId,
              Math.floor(progress * 100),
              100,
              stage
            );
          },
        }
      );

      this.callbacks.onProgress(
        sessionId,
        100,
        100,
        'muxing'
      );

      this.callbacks.onResult(sessionId, result);
      session.status = 'done';
    } catch (error) {
      session.status = 'error';
      this.callbacks.onError(
        sessionId,
        `Encoding failed: ${(error as Error).message}`
      );
    }
  }

  getSession(sessionId: string): Session | undefined {
    return this.sessions.get(sessionId);
  }

  removeSession(sessionId: string): void {
    this.sessions.delete(sessionId);
  }

  async cleanup(): Promise<void> {
    await this.encoder.terminate();
    this.sessions.clear();
  }
}
