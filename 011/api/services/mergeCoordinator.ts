import type { ClipSegment, MergeProgressMessage, MergeResultMessage } from '../../shared/types';
import { MessageType } from '../../shared/types';

type MergeStatus = {
  status: 'idle' | 'merging' | 'done' | 'error';
  progress: number;
  result: ArrayBuffer | null;
  error?: string;
  outputFormat?: string;
  segmentOrder?: string[];
};

class MergeCoordinator {
  private segmentDataStore: Map<string, Map<string, ArrayBuffer>>;
  private mergeStatus: Map<string, MergeStatus>;

  constructor() {
    this.segmentDataStore = new Map();
    this.mergeStatus = new Map();
  }

  storeSegmentData(sessionId: string, segmentId: string, data: ArrayBuffer): void {
    if (!this.segmentDataStore.has(sessionId)) {
      this.segmentDataStore.set(sessionId, new Map());
    }
    const sessionStore = this.segmentDataStore.get(sessionId)!;
    sessionStore.set(segmentId, data);
  }

  getSegmentData(sessionId: string, segmentId: string): ArrayBuffer | null {
    const sessionStore = this.segmentDataStore.get(sessionId);
    if (!sessionStore) return null;
    return sessionStore.get(segmentId) || null;
  }

  getAllSegmentData(sessionId: string): Map<string, ArrayBuffer> {
    return this.segmentDataStore.get(sessionId) || new Map();
  }

  startMerge(sessionId: string, segmentOrder: string[], outputFormat: string): boolean {
    const currentStatus = this.mergeStatus.get(sessionId);
    if (currentStatus?.status === 'merging') {
      return false;
    }

    this.mergeStatus.set(sessionId, {
      status: 'merging',
      progress: 0,
      result: null,
      outputFormat,
      segmentOrder,
    });
    return true;
  }

  updateMergeProgress(
    sessionId: string,
    progress: number,
    stage: string,
    currentSegment: string,
    totalSegments: number
  ): void {
    const status = this.mergeStatus.get(sessionId);
    if (!status) return;

    status.progress = progress;
    this.mergeStatus.set(sessionId, status);
  }

  completeMerge(sessionId: string, result: ArrayBuffer): void {
    const status = this.mergeStatus.get(sessionId);
    if (!status) return;

    status.status = 'done';
    status.progress = 100;
    status.result = result;
    this.mergeStatus.set(sessionId, status);
  }

  failMerge(sessionId: string, error: string): void {
    const status = this.mergeStatus.get(sessionId);
    if (!status) return;

    status.status = 'error';
    status.error = error;
    this.mergeStatus.set(sessionId, status);
  }

  getMergeStatus(
    sessionId: string
  ): { status: string; progress: number; result: ArrayBuffer | null; error?: string } | null {
    const status = this.mergeStatus.get(sessionId);
    if (!status) return null;

    return {
      status: status.status,
      progress: status.progress,
      result: status.result,
      error: status.error,
    };
  }

  cleanupSession(sessionId: string): void {
    this.segmentDataStore.delete(sessionId);
    this.mergeStatus.delete(sessionId);
  }
}

export const mergeCoordinator = new MergeCoordinator();
