import { MessageType } from '../../shared/types';
import type {
  ClipSegment,
  User,
  ServerMessage,
  JoinCollabMessage,
  LeaveCollabMessage,
  UserJoinedMessage,
  UserLeftMessage,
  CursorSyncMessage,
  ClipRangeAddMessage,
  ClipRangeUpdateMessage,
  ClipRangeDeleteMessage,
  ClipRangeLockMessage,
  ClipRangeUnlockMessage,
  StateSyncMessage,
  MergeRequestMessage,
  MergeProgressMessage,
  MergeResultMessage,
  ConflictWarningMessage,
} from '../../shared/types';
import { useVideoStore } from '../store/videoStore';
import { segmentMerger } from './segmentMerger';

class CollabService {
  private ws: WebSocket | null = null;
  private sessionId: string | null = null;
  private userId: string | null = null;
  private reconnectAttempts: number = 0;
  private maxReconnectAttempts: number = 5;
  private reconnectDelay: number = 2000;

  private lastCursorSendTime: number = 0;
  private cursorThrottleInterval: number = 100;
  private pendingCursorFrame: number | null = null;
  private cursorTimeout: ReturnType<typeof setTimeout> | null = null;

  private wsUrl: string | null = null;

  constructor() {}

  async connect(wsUrl: string): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        this.wsUrl = wsUrl;
        this.ws = new WebSocket(wsUrl);

        this.ws.onopen = () => {
          console.log('[CollabService] WebSocket connected');
          this.reconnectAttempts = 0;
          useVideoStore.getState().setCollabConnected(true);
          this.setupMessageHandlers();
          resolve();
        };

        this.ws.onerror = (error) => {
          console.error('[CollabService] WebSocket error:', error);
          reject(error);
        };

        this.ws.onclose = () => {
          console.log('[CollabService] WebSocket disconnected');
          useVideoStore.getState().setCollabConnected(false);
          this.reconnect();
        };
      } catch (error) {
        reject(error);
      }
    });
  }

  disconnect(): void {
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
    this.sessionId = null;
    this.userId = null;
    this.reconnectAttempts = 0;
    this.wsUrl = null;
    if (this.cursorTimeout) {
      clearTimeout(this.cursorTimeout);
      this.cursorTimeout = null;
    }
    useVideoStore.getState().setCollabConnected(false);
  }

  private setupMessageHandlers(): void {
    if (!this.ws) return;

    this.ws.onmessage = (event) => {
      if (typeof event.data === 'string') {
        this.handleMessage(event.data);
      }
    };
  }

  private handleMessage(data: string): void {
    try {
      const message: ServerMessage = JSON.parse(data);
      const state = useVideoStore.getState();

      switch (message.type) {
        case MessageType.STATE_SYNC: {
          const syncMsg = message as StateSyncMessage;
          state.setUsers(syncMsg.users);
          state.setSegments(syncMsg.segments);
          break;
        }

        case MessageType.USER_JOINED: {
          const userMsg = message as UserJoinedMessage;
          state.addUser(userMsg.user);
          break;
        }

        case (MessageType.USER_LEFT as unknown): {
          const leaveMsg = message as UserLeftMessage;
          state.removeUser(leaveMsg.userId);
          break;
        }

        case (MessageType.CURSOR_SYNC as unknown): {
          const cursorMsg = message as CursorSyncMessage;
          if (cursorMsg.userId !== this.userId) {
            state.updateRemoteCursor(
              cursorMsg.userId,
              cursorMsg.frameIndex,
              cursorMsg.timestamp
            );
          }
          break;
        }

        case MessageType.CLIP_RANGE_ADD: {
          const addMsg = message as ClipRangeAddMessage;
          const segment: ClipSegment = {
            ...addMsg.segment,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };
          state.addSegment(segment);
          break;
        }

        case MessageType.CLIP_RANGE_UPDATE: {
          const updateMsg = message as ClipRangeUpdateMessage;
          state.updateSegment(updateMsg.segmentId, updateMsg.updates);
          break;
        }

        case (MessageType.CLIP_RANGE_DELETE as unknown): {
          const deleteMsg = message as ClipRangeDeleteMessage;
          state.deleteSegment(deleteMsg.segmentId);
          break;
        }

        case (MessageType.CLIP_RANGE_LOCK as unknown): {
          const lockMsg = message as ClipRangeLockMessage;
          state.lockSegment(lockMsg.segmentId, lockMsg.userId);
          break;
        }

        case MessageType.CLIP_RANGE_UNLOCK: {
          const unlockMsg = message as ClipRangeUnlockMessage;
          state.unlockSegment(unlockMsg.segmentId);
          break;
        }

        case MessageType.CONFLICT_WARNING: {
          const conflictMsg = message as ConflictWarningMessage;
          state.setConflicts(conflictMsg.conflicts);
          break;
        }

        case (MessageType.MERGE_PROGRESS as unknown): {
          const progressMsg = message as MergeProgressMessage & {
            segmentsData?: Array<{ segmentId: string; data: ArrayBuffer }>;
          };
          state.setMergeProgress(progressMsg.progress);

          if (progressMsg.segmentsData && progressMsg.segmentsData.length > 0) {
            this.handleLocalMerge(progressMsg);
          }
          break;
        }

        case MessageType.MERGE_RESULT: {
          const resultMsg = message as MergeResultMessage;
          const blob = new Blob([resultMsg.data]);
          state.setMergeResult(blob);
          break;
        }

        default:
          console.log('[CollabService] Unknown message type:', message.type);
      }
    } catch (error) {
      console.error('[CollabService] Failed to parse message:', error);
    }
  }

  private async handleLocalMerge(
    progressMsg: MergeProgressMessage & {
      segmentsData?: Array<{ segmentId: string; data: ArrayBuffer }>;
    }
  ): Promise<void> {
    if (!progressMsg.segmentsData || !this.sessionId) return;

    const state = useVideoStore.getState();
    state.setMergeStatus('merging');

    try {
      const segmentsMap = new Map(
        progressMsg.segmentsData.map((s) => [s.segmentId, s.data])
      );

      const segmentsWithData: Array<{ segment: ClipSegment; data: ArrayBuffer }> = [];
      for (const [id, data] of segmentsMap) {
        const segment = state.segments.get(id);
        if (segment) {
          segmentsWithData.push({ segment, data });
        }
      }

      const lastProgressMsg = progressMsg as MergeProgressMessage & {
        segmentOrder?: string[];
        outputFormat?: string;
        quality?: string;
      };

      const segmentOrder = lastProgressMsg.segmentOrder || Array.from(segmentsMap.keys());
      const outputFormat = (lastProgressMsg.outputFormat as 'mp4' | 'webm' | 'mkv') || 'mp4';
      const quality = (lastProgressMsg.quality as 'lossless' | 'high' | 'medium') || 'high';

      const result = await segmentMerger.mergeSegments(
        segmentsWithData,
        segmentOrder,
        outputFormat,
        quality,
        (stage, progress, currentSegment, totalSegments) => {
          this.sendMergeProgress(stage, progress, currentSegment, totalSegments);
          state.setMergeProgress(progress);
        }
      );

      this.sendMergeResult(result);
      state.setMergeResult(new Blob([result]));
    } catch (error) {
      console.error('[CollabService] Local merge failed:', error);
      state.setMergeStatus('error');
    }
  }

  joinSession(
    sessionId: string,
    userName: string,
    userColor: string,
    projectInfo?: any
  ): void {
    this.sessionId = sessionId;
    this.userId = crypto.randomUUID();

    const user: User = {
      id: this.userId,
      name: userName,
      color: userColor,
    };

    useVideoStore.getState().joinCollabSession(sessionId, user);

    const message: JoinCollabMessage = {
      type: MessageType.JOIN_COLLAB,
      sessionId,
      userId: this.userId,
      userName,
      userColor,
      projectInfo,
    };

    this.sendMessage(message);
  }

  leaveSession(): void {
    if (this.sessionId && this.userId) {
      const message: LeaveCollabMessage = {
        type: MessageType.LEAVE_COLLAB,
        sessionId: this.sessionId,
        userId: this.userId,
      };
      this.sendMessage(message);
    }

    useVideoStore.getState().leaveCollabSession();
    this.disconnect();
  }

  sendCursorSync(frameIndex: number): void {
    const now = Date.now();

    if (now - this.lastCursorSendTime >= this.cursorThrottleInterval) {
      this.sendCursorMessage(frameIndex);
    } else {
      this.pendingCursorFrame = frameIndex;
      if (!this.cursorTimeout) {
        const delay = this.cursorThrottleInterval - (now - this.lastCursorSendTime);
        this.cursorTimeout = setTimeout(() => {
          if (this.pendingCursorFrame !== null) {
            this.sendCursorMessage(this.pendingCursorFrame);
            this.pendingCursorFrame = null;
          }
          this.cursorTimeout = null;
        }, delay);
      }
    }
  }

  private sendCursorMessage(frameIndex: number): void {
    if (!this.sessionId || !this.userId) return;

    const message: CursorSyncMessage = {
      type: MessageType.CURSOR_SYNC,
      sessionId: this.sessionId,
      userId: this.userId,
      frameIndex,
      timestamp: Date.now(),
    };

    this.sendMessage(message);
    this.lastCursorSendTime = Date.now();
  }

  addSegment(segment: Omit<ClipSegment, 'createdAt' | 'updatedAt'>): void {
    if (!this.sessionId) return;

    const message: ClipRangeAddMessage = {
      type: MessageType.CLIP_RANGE_ADD,
      sessionId: this.sessionId,
      segment,
    };

    this.sendMessage(message);

    const fullSegment: ClipSegment = {
      ...segment,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    useVideoStore.getState().addSegment(fullSegment);
  }

  updateSegment(segmentId: string, updates: Partial<ClipSegment>): void {
    if (!this.sessionId) return;

    const message: ClipRangeUpdateMessage = {
      type: MessageType.CLIP_RANGE_UPDATE,
      sessionId: this.sessionId,
      segmentId,
      updates,
    };

    this.sendMessage(message);
    useVideoStore.getState().updateSegment(segmentId, updates);
  }

  deleteSegment(segmentId: string): void {
    if (!this.sessionId) return;

    const message: ClipRangeDeleteMessage = {
      type: MessageType.CLIP_RANGE_DELETE,
      sessionId: this.sessionId,
      segmentId,
    };

    this.sendMessage(message);
    useVideoStore.getState().deleteSegment(segmentId);
  }

  lockSegment(segmentId: string): void {
    if (!this.sessionId || !this.userId) return;

    const message: ClipRangeLockMessage = {
      type: MessageType.CLIP_RANGE_LOCK,
      sessionId: this.sessionId,
      segmentId,
      userId: this.userId,
    };

    this.sendMessage(message);
    useVideoStore.getState().lockSegment(segmentId, this.userId);
  }

  unlockSegment(segmentId: string): void {
    if (!this.sessionId || !this.userId) return;

    const message: ClipRangeUnlockMessage = {
      type: MessageType.CLIP_RANGE_UNLOCK,
      sessionId: this.sessionId,
      segmentId,
      userId: this.userId,
    };

    this.sendMessage(message);
    useVideoStore.getState().unlockSegment(segmentId);
  }

  requestMerge(
    segmentOrder: string[],
    outputFormat: string,
    quality: string
  ): void {
    if (!this.sessionId) return;

    const message: MergeRequestMessage = {
      type: MessageType.MERGE_REQUEST,
      sessionId: this.sessionId,
      outputFormat: outputFormat as 'mp4' | 'webm' | 'mkv',
      quality: quality as 'lossless' | 'high' | 'medium',
      segmentOrder,
    };

    this.sendMessage(message);
    useVideoStore.getState().setMergeStatus('merging');
  }

  sendMergeProgress(
    stage: string,
    progress: number,
    currentSegment: string,
    totalSegments: number
  ): void {
    if (!this.sessionId) return;

    const message: MergeProgressMessage = {
      type: MessageType.MERGE_PROGRESS,
      sessionId: this.sessionId,
      stage: stage as 'preparing' | 'encoding' | 'concatenating' | 'muxing',
      progress,
      currentSegment,
      totalSegments,
    };

    this.sendMessage(message);
  }

  sendMergeResult(data: ArrayBuffer): void {
    if (!this.sessionId) return;

    const message: MergeResultMessage = {
      type: MessageType.MERGE_RESULT,
      sessionId: this.sessionId,
      fileSize: data.byteLength,
      data,
    };

    this.sendMessage(message);
  }

  private sendMessage(message: any): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      console.warn('[CollabService] WebSocket not connected, message dropped');
      return;
    }

    try {
      this.ws.send(JSON.stringify(message));
    } catch (error) {
      console.error('[CollabService] Failed to send message:', error);
    }
  }

  private reconnect(): void {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      console.error('[CollabService] Max reconnect attempts reached');
      this.disconnect();
      return;
    }

    if (!this.wsUrl) return;

    this.reconnectAttempts++;
    const delay = this.reconnectDelay * Math.pow(2, this.reconnectAttempts - 1);

    console.log(
      `[CollabService] Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts}/${this.maxReconnectAttempts})`
    );

    setTimeout(() => {
      if (this.wsUrl) {
        this.connect(this.wsUrl).catch((error) => {
          console.error('[CollabService] Reconnect failed:', error);
        });
      }
    }, delay);
  }
}

export const collabService = new CollabService();
