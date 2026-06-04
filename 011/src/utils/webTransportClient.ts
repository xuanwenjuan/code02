import {
  MessageType,
  type InitSessionMessage,
  type FrameDataMessage,
  type EncodeRequestMessage,
  type EncodeProgressMessage,
  type EncodeResultMessage,
  type ErrorMessage,
  type ServerMessage,
  type FrameInfo,
} from '../../shared/types';

interface WebTransportCallbacks {
  onProgress: (progress: number, stage: 'sending' | 'receiving' | 'encoding' | 'muxing') => void;
  onResult: (data: ArrayBuffer) => void;
  onError: (error: string) => void;
  onConnected: () => void;
}

interface TransportClient {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  sendInitSession(codec: string, width: number, height: number, frameRate: number, totalFrames: number): Promise<void>;
  sendFrame(frameIndex: number, frameType: 'key' | 'delta', timestamp: number, duration: number, frameData: ArrayBuffer): Promise<void>;
  sendEncodeRequest(startFrame: number, endFrame: number, codec: string, quality: 'lossless' | 'high' | 'medium', outputFormat: 'mp4' | 'webm' | 'mkv'): Promise<void>;
}

export class WebSocketClient implements TransportClient {
  private socket: WebSocket | null = null;
  private sessionId: string;
  private serverUrl: string;
  private callbacks: WebTransportCallbacks;
  private isConnected = false;

  constructor(serverUrl: string, sessionId: string, callbacks: WebTransportCallbacks) {
    this.serverUrl = serverUrl.replace('https://', 'ws://').replace('http://', 'ws://');
    this.sessionId = sessionId;
    this.callbacks = callbacks;
  }

  async connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        this.socket = new WebSocket(this.serverUrl);
        this.socket.binaryType = 'arraybuffer';

        this.socket.onopen = () => {
          this.isConnected = true;
          this.callbacks.onConnected();
          resolve();
        };

        this.socket.onmessage = (event) => {
          this.handleMessage(new Uint8Array(event.data));
        };

        this.socket.onerror = (error) => {
          this.callbacks.onError(`WebSocket error: ${error}`);
          reject(error);
        };

        this.socket.onclose = () => {
          this.isConnected = false;
        };
      } catch (error) {
        reject(error);
      }
    });
  }

  async disconnect(): Promise<void> {
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
    this.isConnected = false;
  }

  private handleMessage(data: Uint8Array): void {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const messageType = view.getUint8(0) as MessageType;

    switch (messageType) {
      case MessageType.ENCODE_PROGRESS:
        this.handleEncodeProgress(data);
        break;
      case MessageType.ENCODE_RESULT:
        this.handleEncodeResult(data);
        break;
      case MessageType.ERROR:
        this.handleError(data);
        break;
    }
  }

  private handleEncodeProgress(data: Uint8Array): void {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const offset = 1;
    
    const sessionIdLength = view.getUint8(offset);
    const sessionId = new TextDecoder().decode(
      data.slice(offset + 1, offset + 1 + sessionIdLength)
    );
    
    let pos = offset + 1 + sessionIdLength;
    const currentFrame = view.getUint32(pos);
    pos += 4;
    const totalFrames = view.getUint32(pos);
    pos += 4;
    const stageByte = view.getUint8(pos);
    
    const stage = ['receiving', 'encoding', 'muxing'][stageByte] as 'receiving' | 'encoding' | 'muxing';
    const progress = totalFrames > 0 ? currentFrame / totalFrames : 0;

    this.callbacks.onProgress(progress, stage);
  }

  private handleEncodeResult(data: Uint8Array): void {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const offset = 1;
    
    const sessionIdLength = view.getUint8(offset);
    let pos = offset + 1 + sessionIdLength;
    
    const fileSize = view.getUint32(pos);
    pos += 4;
    
    const resultData = data.slice(pos, pos + fileSize);
    this.callbacks.onResult(resultData.buffer);
  }

  private handleError(data: Uint8Array): void {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const offset = 1;
    
    const sessionIdLength = view.getUint8(offset);
    let pos = offset + 1 + sessionIdLength;
    
    const messageLength = view.getUint16(pos);
    pos += 2;
    
    const message = new TextDecoder().decode(
      data.slice(pos, pos + messageLength)
    );
    
    this.callbacks.onError(message);
  }

  async sendInitSession(
    codec: string,
    width: number,
    height: number,
    frameRate: number,
    totalFrames: number
  ): Promise<void> {
    const codecBytes = new TextEncoder().encode(codec);
    const sessionIdBytes = new TextEncoder().encode(this.sessionId);
    
    const totalLength = 1 + 1 + sessionIdBytes.length + codecBytes.length + 4 + 4 + 4 + 4;
    const buffer = new ArrayBuffer(totalLength);
    const view = new DataView(buffer);
    
    let offset = 0;
    view.setUint8(offset++, MessageType.INIT_SESSION);
    view.setUint8(offset++, sessionIdBytes.length);
    
    for (let i = 0; i < sessionIdBytes.length; i++) {
      view.setUint8(offset++, sessionIdBytes[i]);
    }
    
    view.setUint8(offset++, codecBytes.length);
    for (let i = 0; i < codecBytes.length; i++) {
      view.setUint8(offset++, codecBytes[i]);
    }
    
    view.setUint32(offset, width);
    offset += 4;
    view.setUint32(offset, height);
    offset += 4;
    view.setFloat32(offset, frameRate);
    offset += 4;
    view.setUint32(offset, totalFrames);
    
    this.socket?.send(buffer);
  }

  async sendFrame(
    frameIndex: number,
    frameType: 'key' | 'delta',
    timestamp: number,
    duration: number,
    frameData: ArrayBuffer
  ): Promise<void> {
    const sessionIdBytes = new TextEncoder().encode(this.sessionId);
    const frameDataBytes = new Uint8Array(frameData);
    
    const totalLength = 1 + 1 + sessionIdBytes.length + 4 + 1 + 8 + 8 + 4 + frameDataBytes.length;
    const buffer = new ArrayBuffer(totalLength);
    const view = new DataView(buffer);
    
    let offset = 0;
    view.setUint8(offset++, MessageType.FRAME_DATA);
    view.setUint8(offset++, sessionIdBytes.length);
    
    for (let i = 0; i < sessionIdBytes.length; i++) {
      view.setUint8(offset++, sessionIdBytes[i]);
    }
    
    view.setUint32(offset, frameIndex);
    offset += 4;
    view.setUint8(offset++, frameType === 'key' ? 1 : 0);
    view.setFloat64(offset, timestamp);
    offset += 8;
    view.setFloat64(offset, duration);
    offset += 8;
    view.setUint32(offset, frameDataBytes.length);
    offset += 4;
    
    const targetArray = new Uint8Array(buffer, offset, frameDataBytes.length);
    targetArray.set(frameDataBytes);
    
    this.socket?.send(buffer);
  }

  async sendEncodeRequest(
    startFrame: number,
    endFrame: number,
    codec: string,
    quality: 'lossless' | 'high' | 'medium',
    outputFormat: 'mp4' | 'webm' | 'mkv'
  ): Promise<void> {
    const sessionIdBytes = new TextEncoder().encode(this.sessionId);
    const codecBytes = new TextEncoder().encode(codec);
    const formatBytes = new TextEncoder().encode(outputFormat);
    
    const qualityMap: Record<string, number> = {
      lossless: 0,
      high: 1,
      medium: 2,
    };
    
    const totalLength = 1 + 1 + sessionIdBytes.length + 4 + 4 + 1 + codecBytes.length + 1 + 1 + formatBytes.length;
    const buffer = new ArrayBuffer(totalLength);
    const view = new DataView(buffer);
    
    let offset = 0;
    view.setUint8(offset++, MessageType.ENCODE_REQUEST);
    view.setUint8(offset++, sessionIdBytes.length);
    
    for (let i = 0; i < sessionIdBytes.length; i++) {
      view.setUint8(offset++, sessionIdBytes[i]);
    }
    
    view.setUint32(offset, startFrame);
    offset += 4;
    view.setUint32(offset, endFrame);
    offset += 4;
    view.setUint8(offset++, qualityMap[quality]);
    
    view.setUint8(offset++, codecBytes.length);
    for (let i = 0; i < codecBytes.length; i++) {
      view.setUint8(offset++, codecBytes[i]);
    }
    
    view.setUint8(offset++, formatBytes.length);
    for (let i = 0; i < formatBytes.length; i++) {
      view.setUint8(offset++, formatBytes[i]);
    }
    
    this.socket?.send(buffer);
  }
}

export class WebTransportClient implements TransportClient {
  private transport: WebTransport | null = null;
  private sessionId: string;
  private serverUrl: string;
  private callbacks: WebTransportCallbacks;
  private sendStream: WebTransportBidirectionalStream | null = null;
  private receiveStream: ReadableStream | null = null;
  private writer: WritableStreamDefaultWriter | null = null;
  private reader: ReadableStreamDefaultReader | null = null;
  private isConnected = false;

  constructor(serverUrl: string, sessionId: string, callbacks: WebTransportCallbacks) {
    this.serverUrl = serverUrl;
    this.sessionId = sessionId;
    this.callbacks = callbacks;
  }

  async connect(): Promise<void> {
    try {
      this.transport = new WebTransport(this.serverUrl, {
        allowPooling: true,
        requireUnreliable: false,
      });

      await this.transport.ready;
      this.isConnected = true;

      this.sendStream = await this.transport.createBidirectionalStream();
      this.writer = this.sendStream.writable.getWriter();
      this.receiveStream = this.sendStream.readable;
      this.reader = this.receiveStream.getReader();

      this.startReceiving();

      this.callbacks.onConnected();
    } catch (error) {
      this.callbacks.onError(`Connection failed: ${(error as Error).message}`);
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    try {
      if (this.writer) {
        await this.writer.close();
        this.writer = null;
      }
      if (this.reader) {
        await this.reader.cancel();
        this.reader = null;
      }
      if (this.transport) {
        this.transport.close();
        this.transport = null;
      }
      this.isConnected = false;
    } catch (error) {
      console.error('Disconnect error:', error);
    }
  }

  private async startReceiving(): Promise<void> {
    if (!this.reader) return;

    try {
      while (true) {
        const { done, value } = await this.reader.read();
        if (done) break;

        this.handleMessage(value);
      }
    } catch (error) {
      console.error('Receive error:', error);
    }
  }

  private handleMessage(data: Uint8Array): void {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const messageType = view.getUint8(0) as MessageType;

    switch (messageType) {
      case MessageType.ENCODE_PROGRESS:
        this.handleEncodeProgress(data);
        break;
      case MessageType.ENCODE_RESULT:
        this.handleEncodeResult(data);
        break;
      case MessageType.ERROR:
        this.handleError(data);
        break;
    }
  }

  private handleEncodeProgress(data: Uint8Array): void {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const offset = 1;
    
    const sessionIdLength = view.getUint8(offset);
    const sessionId = new TextDecoder().decode(
      data.slice(offset + 1, offset + 1 + sessionIdLength)
    );
    
    let pos = offset + 1 + sessionIdLength;
    const currentFrame = view.getUint32(pos);
    pos += 4;
    const totalFrames = view.getUint32(pos);
    pos += 4;
    const stageByte = view.getUint8(pos);
    
    const stage = ['receiving', 'encoding', 'muxing'][stageByte] as 'receiving' | 'encoding' | 'muxing';
    const progress = totalFrames > 0 ? currentFrame / totalFrames : 0;

    this.callbacks.onProgress(progress, stage);
  }

  private handleEncodeResult(data: Uint8Array): void {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const offset = 1;
    
    const sessionIdLength = view.getUint8(offset);
    let pos = offset + 1 + sessionIdLength;
    
    const fileSize = view.getUint32(pos);
    pos += 4;
    
    const resultData = data.slice(pos, pos + fileSize);
    this.callbacks.onResult(resultData.buffer);
  }

  private handleError(data: Uint8Array): void {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const offset = 1;
    
    const sessionIdLength = view.getUint8(offset);
    let pos = offset + 1 + sessionIdLength;
    
    const messageLength = view.getUint16(pos);
    pos += 2;
    
    const message = new TextDecoder().decode(
      data.slice(pos, pos + messageLength)
    );
    
    this.callbacks.onError(message);
  }

  async sendInitSession(
    codec: string,
    width: number,
    height: number,
    frameRate: number,
    totalFrames: number
  ): Promise<void> {
    const codecBytes = new TextEncoder().encode(codec);
    const sessionIdBytes = new TextEncoder().encode(this.sessionId);
    
    const totalLength = 1 + 1 + sessionIdBytes.length + codecBytes.length + 4 + 4 + 4 + 4;
    const buffer = new ArrayBuffer(totalLength);
    const view = new DataView(buffer);
    
    let offset = 0;
    view.setUint8(offset++, MessageType.INIT_SESSION);
    view.setUint8(offset++, sessionIdBytes.length);
    
    for (let i = 0; i < sessionIdBytes.length; i++) {
      view.setUint8(offset++, sessionIdBytes[i]);
    }
    
    view.setUint8(offset++, codecBytes.length);
    for (let i = 0; i < codecBytes.length; i++) {
      view.setUint8(offset++, codecBytes[i]);
    }
    
    view.setUint32(offset, width);
    offset += 4;
    view.setUint32(offset, height);
    offset += 4;
    view.setFloat32(offset, frameRate);
    offset += 4;
    view.setUint32(offset, totalFrames);
    
    await this.writer?.write(new Uint8Array(buffer));
  }

  async sendFrame(
    frameIndex: number,
    frameType: 'key' | 'delta',
    timestamp: number,
    duration: number,
    frameData: ArrayBuffer
  ): Promise<void> {
    const sessionIdBytes = new TextEncoder().encode(this.sessionId);
    const frameDataBytes = new Uint8Array(frameData);
    
    const totalLength = 1 + 1 + sessionIdBytes.length + 4 + 1 + 8 + 8 + 4 + frameDataBytes.length;
    const buffer = new ArrayBuffer(totalLength);
    const view = new DataView(buffer);
    
    let offset = 0;
    view.setUint8(offset++, MessageType.FRAME_DATA);
    view.setUint8(offset++, sessionIdBytes.length);
    
    for (let i = 0; i < sessionIdBytes.length; i++) {
      view.setUint8(offset++, sessionIdBytes[i]);
    }
    
    view.setUint32(offset, frameIndex);
    offset += 4;
    view.setUint8(offset++, frameType === 'key' ? 1 : 0);
    view.setFloat64(offset, timestamp);
    offset += 8;
    view.setFloat64(offset, duration);
    offset += 8;
    view.setUint32(offset, frameDataBytes.length);
    offset += 4;
    
    const targetArray = new Uint8Array(buffer, offset, frameDataBytes.length);
    targetArray.set(frameDataBytes);
    
    await this.writer?.write(new Uint8Array(buffer));
  }

  async sendEncodeRequest(
    startFrame: number,
    endFrame: number,
    codec: string,
    quality: 'lossless' | 'high' | 'medium',
    outputFormat: 'mp4' | 'webm' | 'mkv'
  ): Promise<void> {
    const sessionIdBytes = new TextEncoder().encode(this.sessionId);
    const codecBytes = new TextEncoder().encode(codec);
    const formatBytes = new TextEncoder().encode(outputFormat);
    
    const qualityMap: Record<string, number> = {
      lossless: 0,
      high: 1,
      medium: 2,
    };
    
    const totalLength = 1 + 1 + sessionIdBytes.length + 4 + 4 + 1 + codecBytes.length + 1 + 1 + formatBytes.length;
    const buffer = new ArrayBuffer(totalLength);
    const view = new DataView(buffer);
    
    let offset = 0;
    view.setUint8(offset++, MessageType.ENCODE_REQUEST);
    view.setUint8(offset++, sessionIdBytes.length);
    
    for (let i = 0; i < sessionIdBytes.length; i++) {
      view.setUint8(offset++, sessionIdBytes[i]);
    }
    
    view.setUint32(offset, startFrame);
    offset += 4;
    view.setUint32(offset, endFrame);
    offset += 4;
    view.setUint8(offset++, qualityMap[quality]);
    
    view.setUint8(offset++, codecBytes.length);
    for (let i = 0; i < codecBytes.length; i++) {
      view.setUint8(offset++, codecBytes[i]);
    }
    
    view.setUint8(offset++, formatBytes.length);
    for (let i = 0; i < formatBytes.length; i++) {
      view.setUint8(offset++, formatBytes[i]);
    }
    
    await this.writer?.write(new Uint8Array(buffer));
  }
}

export function createTransportClient(
  useWebSocket: boolean,
  serverUrl: string,
  sessionId: string,
  callbacks: WebTransportCallbacks
): TransportClient {
  if (useWebSocket) {
    return new WebSocketClient(serverUrl, sessionId, callbacks);
  }
  return new WebTransportClient(serverUrl, sessionId, callbacks);
}

export async function checkWebTransportSupport(): Promise<boolean> {
  return 'WebTransport' in window;
}

export async function checkWebSocketSupport(): Promise<boolean> {
  return 'WebSocket' in window;
}
