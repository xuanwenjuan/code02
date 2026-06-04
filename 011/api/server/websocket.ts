import { WebSocketServer, WebSocket } from 'ws';
import { ClipSessionManager } from '../sessions/clipSession.js';
import { ProtocolParser } from '../protocol/parser.js';
import { collabManager } from '../sessions/collaborativeSessionManager.js';
import { mergeCoordinator } from '../services/mergeCoordinator.js';
import type { Server } from 'http';
import { MessageType } from '../../shared/types.js';
import type {
  User,
  ClipSegment,
  ServerMessage,
  JoinCollabMessage,
  LeaveCollabMessage,
  CursorSyncMessage,
  ClipRangeAddMessage,
  ClipRangeUpdateMessage,
  ClipRangeDeleteMessage,
  ClipRangeLockMessage,
  ClipRangeUnlockMessage,
  MergeRequestMessage,
  StateSyncMessage,
  UserJoinedMessage,
  UserLeftMessage,
} from '../../shared/types.js';

interface WSEx extends WebSocket {
  collabSessionId?: string | null;
  collabUserId?: string | null;
}

export function setupWebSocketServer(httpServer: Server): void {
  const wss = new WebSocketServer({
    server: httpServer,
    path: '/wt',
  });

  const sessionManager = new ClipSessionManager({
    onProgress: (sessionId, currentFrame, totalFrames, stage) => {
      const message = ProtocolParser.encodeProgress(
        sessionId,
        currentFrame,
        totalFrames,
        stage
      );
      broadcastBinaryToSession(sessionId, message);
    },
    onResult: (sessionId, data) => {
      const message = ProtocolParser.encodeResult(
        sessionId,
        data.length,
        data
      );
      broadcastBinaryToSession(sessionId, message);
    },
    onError: (sessionId, message) => {
      const errorMsg = ProtocolParser.encodeError(sessionId, message);
      broadcastBinaryToSession(sessionId, errorMsg);
    },
  });

  const sessionConnections = new Map<string, Set<WebSocket>>();

  function broadcastBinaryToSession(sessionId: string, message: Uint8Array): void {
    const connections = sessionConnections.get(sessionId);
    if (connections) {
      connections.forEach((ws) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(message);
        }
      });
    }
  }

  wss.on('connection', (ws: WSEx) => {
    let currentSessionId: string | null = null;
    ws.collabSessionId = null;
    ws.collabUserId = null;

    ws.on('message', async (data) => {
      try {
        if (data instanceof Buffer && data[0] <= 0x05) {
          const message = ProtocolParser.parseMessage(data as Buffer);

          switch (message.type) {
            case 0x01:
              currentSessionId = message.sessionId;
              
              if (!sessionConnections.has(currentSessionId)) {
                sessionConnections.set(currentSessionId, new Set());
              }
              sessionConnections.get(currentSessionId)!.add(ws);

              sessionManager.createSession(
                message.sessionId,
                message.width,
                message.height,
                message.frameRate,
                message.totalFrames,
                message.videoCodec
              );
              break;

            case 0x02:
              if (message.sessionId) {
                sessionManager.addFrame(
                  message.sessionId,
                  message.frameIndex,
                  message.frameType,
                  message.timestamp,
                  message.duration,
                  Buffer.from(message.data)
                );
              }
              break;

            case 0x03:
              if (message.sessionId) {
                sessionManager.setEncodeOptions(
                  message.sessionId,
                  message.startFrame,
                  message.endFrame,
                  message.quality,
                  message.outputFormat,
                  message.codec
                );
                await sessionManager.startEncoding(message.sessionId);
              }
              break;
          }
        } else {
          const jsonStr = data.toString();
          const message = JSON.parse(jsonStr);
          await handleCollabMessage(ws, message);
        }
      } catch (error) {
        console.error('Message processing error:', error);
        if (currentSessionId) {
          const errorMsg = ProtocolParser.encodeError(
            currentSessionId,
            (error as Error).message
          );
          ws.send(errorMsg);
        }
      }
    });

    ws.on('close', () => {
      if (ws.collabSessionId && ws.collabUserId) {
        collabManager.unregisterConnection(ws.collabSessionId, ws.collabUserId);
        collabManager.leaveSession(ws.collabSessionId, ws.collabUserId);
        mergeCoordinator.cleanupSession(ws.collabSessionId);
      }

      if (currentSessionId) {
        const connections = sessionConnections.get(currentSessionId);
        if (connections) {
          connections.delete(ws);
          if (connections.size === 0) {
            sessionConnections.delete(currentSessionId);
            sessionManager.removeSession(currentSessionId);
          }
        }
      }
    });

    ws.on('error', (error) => {
      console.error('WebSocket error:', error);
    });
  });

  async function handleCollabMessage(ws: WSEx, message: any): Promise<void> {
    const { type, sessionId, userId } = message;

    switch (type) {
      case 0x10: {
        const { sessionId, userId, userName, userColor, projectInfo } = message as JoinCollabMessage;
        ws.collabSessionId = sessionId;
        ws.collabUserId = userId;

        const user: User = { id: userId, name: userName, color: userColor };
        
        const session = collabManager.getOrCreateSession(sessionId, user, projectInfo);
        collabManager.registerConnection(sessionId, userId, ws);

        const users = Array.from(session.users.values());
        const segments = Array.from(session.segments.values());
        
        const stateSync: StateSyncMessage = {
          type: 0x1A as typeof MessageType.STATE_SYNC,
          sessionId,
          users,
          segments,
        };
        ws.send(JSON.stringify(stateSync));
        break;
      }

      case 0x11: {
        const { sessionId, userId } = message as LeaveCollabMessage;
        collabManager.unregisterConnection(sessionId, userId);
        collabManager.leaveSession(sessionId, userId);
        ws.collabSessionId = null;
        ws.collabUserId = null;
        break;
      }

      case 0x14: {
        const { sessionId, userId, frameIndex, timestamp } = message as CursorSyncMessage;
        collabManager.broadcast(sessionId, message as ServerMessage, userId);
        break;
      }

      case 0x15: {
        const { sessionId, segment } = message as ClipRangeAddMessage;
        const { segment: added, conflicts } = collabManager.addSegment(sessionId, segment);
        
        if (conflicts.length > 0) {
          const conflictMsg = {
            type: MessageType.CONFLICT_WARNING,
            sessionId,
            conflicts,
          };
          ws.send(JSON.stringify(conflictMsg));
        }
        break;
      }

      case 0x16: {
        const { sessionId, segmentId, updates, userId } = message as ClipRangeUpdateMessage & { userId: string };
        const updated = collabManager.updateSegment(sessionId, segmentId, updates, userId);
        if (updated && updates.status === 'encoded' && updates.encodedData) {
          mergeCoordinator.storeSegmentData(sessionId, segmentId, updates.encodedData);
        }
        break;
      }

      case 0x17: {
        const { sessionId, segmentId, userId } = message as ClipRangeDeleteMessage & { userId: string };
        collabManager.deleteSegment(sessionId, segmentId, userId);
        break;
      }

      case 0x18: {
        const { sessionId, segmentId, userId } = message as ClipRangeLockMessage;
        collabManager.lockSegment(sessionId, segmentId, userId);
        break;
      }

      case 0x19: {
        const { sessionId, segmentId, userId } = message as ClipRangeUnlockMessage;
        collabManager.unlockSegment(sessionId, segmentId, userId);
        break;
      }

      case 0x1B: {
        const { sessionId, outputFormat, quality, segmentOrder } = message as MergeRequestMessage & { userId: string };
        mergeCoordinator.startMerge(sessionId, segmentOrder, outputFormat);
        
        const allData = mergeCoordinator.getAllSegmentData(sessionId);
        
        const segmentsData: Array<{ segment: ClipSegment; data: ArrayBuffer }> = [];
        const session = collabManager.getSession(sessionId);
        
        if (session) {
          for (const segId of segmentOrder) {
            const seg = session.segments.get(segId);
            const data = allData.get(segId);
            if (seg && data) {
              segmentsData.push({ segment: seg, data });
            }
          }
        }
        
        ws.send(JSON.stringify({
          type: MessageType.MERGE_PROGRESS,
          sessionId,
          stage: 'preparing',
          progress: 0.05,
          currentSegment: '',
          totalSegments: segmentsData.length,
          segmentsData: segmentsData.map(sd => ({
            segment: sd.segment,
            data: Array.from(new Uint8Array(sd.data)),
          })),
          outputFormat,
          quality,
          segmentOrder,
        }));
        break;
      }

      case 0x1C: {
        const { sessionId, stage, progress, currentSegment, totalSegments } = message;
        mergeCoordinator.updateMergeProgress(sessionId, progress, stage, currentSegment, totalSegments);
        collabManager.broadcast(sessionId, message as ServerMessage);
        break;
      }

      case 0x1D: {
        const { sessionId, data } = message;
        mergeCoordinator.completeMerge(sessionId, new Uint8Array(data).buffer);
        collabManager.broadcast(sessionId, message as ServerMessage);
        break;
      }
    }
  }

  sessionManager.init().catch((error) => {
    console.error('Failed to initialize session manager:', error);
  });

  console.log('WebSocket server initialized on /wt path with collaborative editing support');
}
