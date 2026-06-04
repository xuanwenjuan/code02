import { WebSocket } from 'ws';
import type {
  User,
  ClipSegment,
  CollaborativeSession,
  ConflictInfo,
  ServerMessage,
  VideoProject,
} from '../../shared/types';
import { MessageType } from '../../shared/types';
import { detectConflicts, generateId, getUserColor } from '../utils/collabUtils';

interface ProjectInfo {
  fileName: string;
  totalFrames: number;
  frameRate: number;
  width: number;
  height: number;
  codec: string;
}

export class CollaborativeSessionManager {
  private sessions: Map<string, CollaborativeSession>;
  private userConnections: Map<string, Map<string, WebSocket>>;

  constructor() {
    this.sessions = new Map();
    this.userConnections = new Map();
  }

  getSession(sessionId: string): CollaborativeSession | undefined {
    return this.sessions.get(sessionId);
  }

  getOrCreateSession(
    sessionId: string,
    user: User,
    projectInfo?: ProjectInfo
  ): CollaborativeSession {
    let session = this.sessions.get(sessionId);

    if (!session) {
      session = {
        id: sessionId,
        projectId: projectInfo?.fileName || sessionId,
        projectName: projectInfo?.fileName || 'Untitled Project',
        totalFrames: projectInfo?.totalFrames || 0,
        frameRate: projectInfo?.frameRate || 30,
        users: new Map(),
        segments: new Map(),
        createdAt: Date.now(),
        createdBy: user.id,
        mergeStatus: 'idle',
        mergeProgress: 0,
        finalResult: null,
      };
      this.sessions.set(sessionId, session);
    }

    if (!session.users.has(user.id)) {
      session.users.set(user.id, user);

      const message: ServerMessage = {
        type: MessageType.USER_JOINED,
        sessionId,
        user,
      };
      this.broadcast(sessionId, message, user.id);
    }

    return session;
  }

  leaveSession(sessionId: string, userId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    session.users.delete(userId);
    this.unregisterConnection(sessionId, userId);

    const message: ServerMessage = {
      type: MessageType.USER_LEFT,
      sessionId,
      userId,
    };
    this.broadcast(sessionId, message);

    if (session.users.size === 0) {
      this.sessions.delete(sessionId);
      this.userConnections.delete(sessionId);
    }
  }

  registerConnection(sessionId: string, userId: string, ws: WebSocket): void {
    if (!this.userConnections.has(sessionId)) {
      this.userConnections.set(sessionId, new Map());
    }
    this.userConnections.get(sessionId)!.set(userId, ws);
  }

  unregisterConnection(sessionId: string, userId: string): void {
    const connections = this.userConnections.get(sessionId);
    if (connections) {
      connections.delete(userId);
      if (connections.size === 0) {
        this.userConnections.delete(sessionId);
      }
    }
  }

  addSegment(
    sessionId: string,
    segment: Omit<ClipSegment, 'createdAt' | 'updatedAt'>
  ): { segment: ClipSegment; conflicts: ConflictInfo[] } {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new Error(`Session not found: ${sessionId}`);
    }

    const now = Date.now();
    const newSegment: ClipSegment = {
      ...segment,
      createdAt: now,
      updatedAt: now,
    };

    const existingSegmentsArray = Array.from(session.segments.values());
    const conflicts = detectConflicts(existingSegmentsArray, newSegment);

    session.segments.set(newSegment.id, newSegment);

    const message: ServerMessage = {
      type: MessageType.CLIP_RANGE_ADD,
      sessionId,
      segment: {
        id: newSegment.id,
        projectId: newSegment.projectId,
        ownerId: newSegment.ownerId,
        inPoint: newSegment.inPoint,
        outPoint: newSegment.outPoint,
        name: newSegment.name,
        color: newSegment.color,
        isLocked: newSegment.isLocked,
        lockedBy: newSegment.lockedBy,
        lockedAt: newSegment.lockedAt,
        resolvedRange: newSegment.resolvedRange,
        status: newSegment.status,
        encodedData: newSegment.encodedData,
        error: newSegment.error,
      },
    };
    this.broadcast(sessionId, message);

    if (conflicts.length > 0) {
      const conflictMessage: ServerMessage = {
        type: MessageType.CONFLICT_WARNING,
        sessionId,
        conflicts,
      };
      this.broadcast(sessionId, conflictMessage);
    }

    return { segment: newSegment, conflicts };
  }

  updateSegment(
    sessionId: string,
    segmentId: string,
    updates: Partial<ClipSegment>,
    userId: string
  ): ClipSegment | null {
    const session = this.sessions.get(sessionId);
    if (!session) return null;

    const segment = session.segments.get(segmentId);
    if (!segment) return null;

    if (segment.isLocked && segment.lockedBy !== userId) {
      return null;
    }

    if (segment.ownerId !== userId) {
      return null;
    }

    const updatedSegment: ClipSegment = {
      ...segment,
      ...updates,
      updatedAt: Date.now(),
    };

    session.segments.set(segmentId, updatedSegment);

    const message: ServerMessage = {
      type: MessageType.CLIP_RANGE_UPDATE,
      sessionId,
      segmentId,
      updates,
    };
    this.broadcast(sessionId, message);

    return updatedSegment;
  }

  deleteSegment(
    sessionId: string,
    segmentId: string,
    userId: string
  ): boolean {
    const session = this.sessions.get(sessionId);
    if (!session) return false;

    const segment = session.segments.get(segmentId);
    if (!segment) return false;

    if (segment.ownerId !== userId) {
      return false;
    }

    session.segments.delete(segmentId);

    const message: ServerMessage = {
      type: MessageType.CLIP_RANGE_DELETE,
      sessionId,
      segmentId,
    };
    this.broadcast(sessionId, message);

    return true;
  }

  lockSegment(
    sessionId: string,
    segmentId: string,
    userId: string
  ): boolean {
    const session = this.sessions.get(sessionId);
    if (!session) return false;

    const segment = session.segments.get(segmentId);
    if (!segment) return false;

    if (segment.isLocked && segment.lockedBy !== userId) {
      return false;
    }

    segment.isLocked = true;
    segment.lockedBy = userId;
    segment.lockedAt = Date.now();
    segment.updatedAt = Date.now();

    const message: ServerMessage = {
      type: MessageType.CLIP_RANGE_LOCK,
      sessionId,
      segmentId,
      userId,
    };
    this.broadcast(sessionId, message);

    return true;
  }

  unlockSegment(
    sessionId: string,
    segmentId: string,
    userId: string
  ): boolean {
    const session = this.sessions.get(sessionId);
    if (!session) return false;

    const segment = session.segments.get(segmentId);
    if (!segment) return false;

    if (segment.lockedBy !== userId) {
      return false;
    }

    segment.isLocked = false;
    segment.lockedBy = null;
    segment.lockedAt = null;
    segment.updatedAt = Date.now();

    const message: ServerMessage = {
      type: MessageType.CLIP_RANGE_UNLOCK,
      sessionId,
      segmentId,
      userId,
    };
    this.broadcast(sessionId, message);

    return true;
  }

  broadcast(sessionId: string, message: ServerMessage, excludeUserId?: string): void {
    const connections = this.userConnections.get(sessionId);
    if (!connections) return;

    let serialized: string;
    if (message.type === MessageType.STATE_SYNC) {
      serialized = JSON.stringify({
        ...message,
        users: Array.from((message as any).users),
        segments: Array.from((message as any).segments),
      });
    } else {
      serialized = JSON.stringify(message);
    }

    connections.forEach((ws, userId) => {
      if (excludeUserId && userId === excludeUserId) return;
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(serialized);
      }
    });
  }

  sendToUser(sessionId: string, userId: string, message: ServerMessage): void {
    const connections = this.userConnections.get(sessionId);
    if (!connections) return;

    const ws = connections.get(userId);
    if (!ws || ws.readyState !== WebSocket.OPEN) return;

    let serialized: string;
    if (message.type === MessageType.STATE_SYNC) {
      serialized = JSON.stringify({
        ...message,
        users: Array.from((message as any).users),
        segments: Array.from((message as any).segments),
      });
    } else {
      serialized = JSON.stringify(message);
    }

    ws.send(serialized);
  }

  getAllSessions(): CollaborativeSession[] {
    return Array.from(this.sessions.values());
  }

  cleanup(): void {
    this.userConnections.forEach((connections) => {
      connections.forEach((ws) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.close();
        }
      });
    });
    this.sessions.clear();
    this.userConnections.clear();
  }
}

export const collabManager = new CollaborativeSessionManager();
