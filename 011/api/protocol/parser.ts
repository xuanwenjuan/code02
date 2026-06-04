import { MessageType } from '../../shared/types';
import type {
  InitSessionMessage,
  FrameDataMessage,
  EncodeRequestMessage,
  EncodeProgressMessage,
  EncodeResultMessage,
  ErrorMessage,
} from '../../shared/types';

export class ProtocolParser {
  static parseMessage(data: Buffer | Uint8Array): any {
    const view = new DataView(
      data.buffer,
      data.byteOffset,
      data.byteLength
    );
    const messageType = view.getUint8(0) as MessageType;

    switch (messageType) {
      case MessageType.INIT_SESSION:
        return this.parseInitSession(data);
      case MessageType.FRAME_DATA:
        return this.parseFrameData(data);
      case MessageType.ENCODE_REQUEST:
        return this.parseEncodeRequest(data);
      default:
        throw new Error(`Unknown message type: ${messageType}`);
    }
  }

  static parseInitSession(data: Buffer | Uint8Array): InitSessionMessage {
    const view = new DataView(
      data.buffer,
      data.byteOffset,
      data.byteLength
    );
    let offset = 1;

    const sessionIdLength = view.getUint8(offset++);
    const sessionId = new TextDecoder().decode(
      data.slice(offset, offset + sessionIdLength)
    );
    offset += sessionIdLength;

    const codecLength = view.getUint8(offset++);
    const videoCodec = new TextDecoder().decode(
      data.slice(offset, offset + codecLength)
    );
    offset += codecLength;

    const width = view.getUint32(offset);
    offset += 4;
    const height = view.getUint32(offset);
    offset += 4;
    const frameRate = view.getFloat32(offset);
    offset += 4;
    const totalFrames = view.getUint32(offset);

    return {
      type: MessageType.INIT_SESSION,
      sessionId,
      videoCodec,
      width,
      height,
      frameRate,
      totalFrames,
    };
  }

  static parseFrameData(data: Buffer | Uint8Array): FrameDataMessage {
    const view = new DataView(
      data.buffer,
      data.byteOffset,
      data.byteLength
    );
    let offset = 1;

    const sessionIdLength = view.getUint8(offset++);
    const sessionId = new TextDecoder().decode(
      data.slice(offset, offset + sessionIdLength)
    );
    offset += sessionIdLength;

    const frameIndex = view.getUint32(offset);
    offset += 4;
    const frameTypeByte = view.getUint8(offset++);
    const timestamp = view.getFloat64(offset);
    offset += 8;
    const duration = view.getFloat64(offset);
    offset += 8;
    const frameDataLength = view.getUint32(offset);
    offset += 4;

    const frameData = data.slice(offset, offset + frameDataLength);

    return {
      type: MessageType.FRAME_DATA,
      sessionId,
      frameIndex,
      frameType: frameTypeByte === 1 ? 'key' : 'delta',
      timestamp,
      duration,
      data: frameData.buffer.slice(
        frameData.byteOffset,
        frameData.byteOffset + frameData.byteLength
      ),
    };
  }

  static parseEncodeRequest(data: Buffer | Uint8Array): EncodeRequestMessage {
    const view = new DataView(
      data.buffer,
      data.byteOffset,
      data.byteLength
    );
    let offset = 1;

    const sessionIdLength = view.getUint8(offset++);
    const sessionId = new TextDecoder().decode(
      data.slice(offset, offset + sessionIdLength)
    );
    offset += sessionIdLength;

    const startFrame = view.getUint32(offset);
    offset += 4;
    const endFrame = view.getUint32(offset);
    offset += 4;
    const qualityByte = view.getUint8(offset++);
    
    const codecLength = view.getUint8(offset++);
    const codec = new TextDecoder().decode(
      data.slice(offset, offset + codecLength)
    );
    offset += codecLength;

    const formatLength = view.getUint8(offset++);
    const outputFormat = new TextDecoder().decode(
      data.slice(offset, offset + formatLength)
    );

    const qualityMap = ['lossless', 'high', 'medium'] as const;

    return {
      type: MessageType.ENCODE_REQUEST,
      sessionId,
      startFrame,
      endFrame,
      codec,
      quality: qualityMap[qualityByte],
      outputFormat: outputFormat as 'mp4' | 'webm' | 'mkv',
    };
  }

  static encodeProgress(
    sessionId: string,
    currentFrame: number,
    totalFrames: number,
    stage: 'receiving' | 'encoding' | 'muxing'
  ): Uint8Array {
    const sessionIdBytes = new TextEncoder().encode(sessionId);
    const stageIndex = ['receiving', 'encoding', 'muxing'].indexOf(stage);

    const totalLength = 1 + 1 + sessionIdBytes.length + 4 + 4 + 1;
    const buffer = new ArrayBuffer(totalLength);
    const view = new DataView(buffer);

    let offset = 0;
    view.setUint8(offset++, MessageType.ENCODE_PROGRESS);
    view.setUint8(offset++, sessionIdBytes.length);

    for (let i = 0; i < sessionIdBytes.length; i++) {
      view.setUint8(offset++, sessionIdBytes[i]);
    }

    view.setUint32(offset, currentFrame);
    offset += 4;
    view.setUint32(offset, totalFrames);
    offset += 4;
    view.setUint8(offset, stageIndex);

    return new Uint8Array(buffer);
  }

  static encodeResult(
    sessionId: string,
    fileSize: number,
    data: Uint8Array
  ): Uint8Array {
    const sessionIdBytes = new TextEncoder().encode(sessionId);

    const totalLength = 1 + 1 + sessionIdBytes.length + 4 + data.length;
    const buffer = new ArrayBuffer(totalLength);
    const view = new DataView(buffer);
    const result = new Uint8Array(buffer);

    let offset = 0;
    view.setUint8(offset++, MessageType.ENCODE_RESULT);
    view.setUint8(offset++, sessionIdBytes.length);

    for (let i = 0; i < sessionIdBytes.length; i++) {
      view.setUint8(offset++, sessionIdBytes[i]);
    }

    view.setUint32(offset, fileSize);
    offset += 4;

    result.set(data, offset);

    return result;
  }

  static encodeError(sessionId: string, message: string): Uint8Array {
    const sessionIdBytes = new TextEncoder().encode(sessionId);
    const messageBytes = new TextEncoder().encode(message);

    const totalLength = 1 + 1 + sessionIdBytes.length + 2 + messageBytes.length;
    const buffer = new ArrayBuffer(totalLength);
    const view = new DataView(buffer);

    let offset = 0;
    view.setUint8(offset++, MessageType.ERROR);
    view.setUint8(offset++, sessionIdBytes.length);

    for (let i = 0; i < sessionIdBytes.length; i++) {
      view.setUint8(offset++, sessionIdBytes[i]);
    }

    view.setUint16(offset, messageBytes.length);
    offset += 2;

    for (let i = 0; i < messageBytes.length; i++) {
      view.setUint8(offset++, messageBytes[i]);
    }

    return new Uint8Array(buffer);
  }
}
