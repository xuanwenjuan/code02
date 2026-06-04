import type { Operation, QueuedOperation, SyncState } from "@/types";

const STORAGE_KEY_PREFIX = "e2ee-collab-offline-ops";
const MAX_QUEUE_SIZE = 1000;
const MAX_RETRIES = 3;

export class OfflineQueue {
  private roomId: string;
  private queue: QueuedOperation[] = [];
  private persistedClock: number = 0;
  private onChangeCallback: ((syncState: SyncState) => void) | null = null;
  private onReplayCallback:
    | ((ops: QueuedOperation[]) => Promise<void>)
    | null = null;

  constructor(roomId: string) {
    this.roomId = roomId;
    this.loadFromStorage();
  }

  enqueue(operation: Operation): QueuedOperation {
    const queuedOp: QueuedOperation = {
      id: `${operation.userId}-${operation.lamportTimestamp}-${Date.now()}`,
      operation,
      timestamp: Date.now(),
      retries: 0,
    };

    if (this.queue.length >= MAX_QUEUE_SIZE) {
      this.queue.shift();
    }

    this.queue.push(queuedOp);
    this.persistedClock = operation.lamportTimestamp;
    this.saveToStorage();
    this.notifyChange();

    return queuedOp;
  }

  enqueueMany(operations: Operation[]): QueuedOperation[] {
    const results: QueuedOperation[] = [];
    for (const op of operations) {
      results.push(this.enqueue(op));
    }
    return results;
  }

  dequeue(queuedOpId: string): void {
    this.queue = this.queue.filter((op) => op.id !== queuedOpId);
    this.saveToStorage();
    this.notifyChange();
  }

  dequeueMany(queuedOpIds: string[]): void {
    const idSet = new Set(queuedOpIds);
    this.queue = this.queue.filter((op) => !idSet.has(op.id));
    this.saveToStorage();
    this.notifyChange();
  }

  markRetried(queuedOpId: string): boolean {
    const op = this.queue.find((o) => o.id === queuedOpId);
    if (op) {
      op.retries += 1;
      if (op.retries > MAX_RETRIES) {
        this.dequeue(queuedOpId);
        return false;
      }
      this.saveToStorage();
      return true;
    }
    return false;
  }

  getPendingOperations(): QueuedOperation[] {
    return [...this.queue];
  }

  getPendingCount(): number {
    return this.queue.length;
  }

  getSyncState(): SyncState {
    return {
      isOnline: true,
      pendingCount: this.queue.length,
      syncedCount: 0,
      lastSyncTimestamp:
        this.queue.length === 0
          ? Date.now()
          : null,
    };
  }

  setOnline(isOnline: boolean): SyncState {
    const state = this.getSyncState();
    state.isOnline = isOnline;
    return state;
  }

  async replayPendingOperations(): Promise<number> {
    if (this.queue.length === 0) return 0;

    const pending = [...this.queue];

    if (this.onReplayCallback) {
      try {
        await this.onReplayCallback(pending);

        const succeededIds = pending.map((op) => op.id);
        this.dequeueMany(succeededIds);
        return pending.length;
      } catch (e) {
        console.error("Failed to replay offline operations:", e);

        for (const op of pending) {
          this.markRetried(op.id);
        }
        return 0;
      }
    }

    return 0;
  }

  clear(): void {
    this.queue = [];
    this.saveToStorage();
    this.notifyChange();
  }

  getLatestClock(): number {
    return this.persistedClock;
  }

  setOnReplay(callback: (ops: QueuedOperation[]) => Promise<void>): void {
    this.onReplayCallback = callback;
  }

  setOnChange(callback: (syncState: SyncState) => void): void {
    this.onChangeCallback = callback;
  }

  private notifyChange(): void {
    if (this.onChangeCallback) {
      this.onChangeCallback(this.getSyncState());
    }
  }

  private saveToStorage(): void {
    try {
      const key = `${STORAGE_KEY_PREFIX}-${this.roomId}`;
      const data = {
        queue: this.queue.map((op) => ({
          ...op,
          operation: this.serializeOperation(op.operation),
        })),
        persistedClock: this.persistedClock,
      };
      localStorage.setItem(key, JSON.stringify(data));
    } catch (e) {
      console.warn("Failed to save offline queue to storage:", e);
    }
  }

  private loadFromStorage(): void {
    try {
      const key = `${STORAGE_KEY_PREFIX}-${this.roomId}`;
      const raw = localStorage.getItem(key);
      if (!raw) return;

      const data = JSON.parse(raw) as {
        queue: Array<{
          id: string;
          operation: Record<string, unknown>;
          timestamp: number;
          retries: number;
        }>;
        persistedClock: number;
      };

      this.queue = data.queue.map((item) => ({
        id: item.id,
        operation: this.deserializeOperation(item.operation),
        timestamp: item.timestamp,
        retries: item.retries,
      }));
      this.persistedClock = data.persistedClock || 0;
    } catch (e) {
      console.warn("Failed to load offline queue from storage:", e);
      this.queue = [];
    }
  }

  private serializeOperation(op: Operation): Record<string, unknown> {
    return { ...op } as Record<string, unknown>;
  }

  private deserializeOperation(
    data: Record<string, unknown>
  ): Operation {
    return data as unknown as Operation;
  }

  static clearRoomStorage(roomId: string): void {
    try {
      localStorage.removeItem(`${STORAGE_KEY_PREFIX}-${roomId}`);
    } catch {
      // ignore
    }
  }
}
