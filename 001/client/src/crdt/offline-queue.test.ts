import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { OfflineQueue } from "./offline-queue";
import type { Operation, InsertOp, QueuedOperation } from "@/types";

describe("OfflineQueue", () => {
  let queue: OfflineQueue;
  const roomId = "test-room-offline";

  beforeEach(() => {
    localStorage.clear();
    queue = new OfflineQueue(roomId);
  });

  afterEach(() => {
    localStorage.clear();
  });

  const createInsertOp = (siteId: string, seq: number, content: string): InsertOp => ({
    type: "insert",
    blockId: "block-1",
    position: { siteId, seq },
    leftId: null,
    rightId: null,
    content,
    lamportTimestamp: seq,
    userId: siteId,
  });

  it("should enqueue and retrieve operations", () => {
    const op = createInsertOp("user1", 1, "A");
    const queued = queue.enqueue(op);

    expect(queued.id).toBeDefined();
    expect(queued.operation).toEqual(op);
    expect(queued.timestamp).toBeGreaterThan(0);
    expect(queued.retries).toBe(0);

    const pending = queue.getPendingOperations();
    expect(pending.length).toBe(1);
    expect(pending[0].id).toBe(queued.id);
  });

  it("should dequeue specific operation", () => {
    const op1 = createInsertOp("user1", 1, "A");
    const op2 = createInsertOp("user1", 2, "B");

    const q1 = queue.enqueue(op1);
    const q2 = queue.enqueue(op2);

    expect(queue.getPendingCount()).toBe(2);

    queue.dequeue(q1.id);

    expect(queue.getPendingCount()).toBe(1);
    const pending = queue.getPendingOperations();
    expect(pending[0].id).toBe(q2.id);
  });

  it("should dequeue multiple operations at once", () => {
    const ops = [
      createInsertOp("user1", 1, "A"),
      createInsertOp("user1", 2, "B"),
      createInsertOp("user1", 3, "C"),
    ];

    const queued = queue.enqueueMany(ops);
    expect(queue.getPendingCount()).toBe(3);

    queue.dequeueMany([queued[0].id, queued[2].id]);

    expect(queue.getPendingCount()).toBe(1);
    const pending = queue.getPendingOperations();
    expect(pending[0].operation.content).toBe("B");
  });

  it("should persist and restore from localStorage", () => {
    const op1 = createInsertOp("user1", 1, "A");
    const op2 = createInsertOp("user1", 2, "B");

    queue.enqueue(op1);
    queue.enqueue(op2);

    const restored = new OfflineQueue(roomId);
    expect(restored.getPendingCount()).toBe(2);
    expect(restored.getPendingOperations()[0].operation.content).toBe("A");
    expect(restored.getPendingOperations()[1].operation.content).toBe("B");
  });

  it("should track retry count and remove after max retries", () => {
    const op = createInsertOp("user1", 1, "A");
    const queued = queue.enqueue(op);

    expect(queue.markRetried(queued.id)).toBe(true);
    expect(queue.getPendingOperations()[0].retries).toBe(1);

    expect(queue.markRetried(queued.id)).toBe(true);
    expect(queue.getPendingOperations()[0].retries).toBe(2);

    expect(queue.markRetried(queued.id)).toBe(true);
    expect(queue.getPendingOperations()[0].retries).toBe(3);

    expect(queue.markRetried(queued.id)).toBe(false);
    expect(queue.getPendingCount()).toBe(0);
  });

  it("should clear all operations", () => {
    queue.enqueue(createInsertOp("user1", 1, "A"));
    queue.enqueue(createInsertOp("user1", 2, "B"));

    expect(queue.getPendingCount()).toBe(2);

    queue.clear();

    expect(queue.getPendingCount()).toBe(0);
  });

  it("should respect max queue size", () => {
    for (let i = 0; i < 1010; i++) {
      queue.enqueue(createInsertOp("user1", i + 1, String(i)));
    }

    expect(queue.getPendingCount()).toBeLessThanOrEqual(1000);
  });

  it("should notify on change", () => {
    const changes: unknown[] = [];
    queue.setOnChange((syncState) => {
      changes.push(syncState);
    });

    queue.enqueue(createInsertOp("user1", 1, "A"));

    expect(changes.length).toBeGreaterThanOrEqual(1);
  });

  it("should provide sync state", () => {
    const state = queue.getSyncState();
    expect(state.isOnline).toBe(true);
    expect(state.pendingCount).toBe(0);

    queue.enqueue(createInsertOp("user1", 1, "A"));
    const stateAfter = queue.getSyncState();
    expect(stateAfter.pendingCount).toBe(1);
  });

  it("should handle replay with callback", async () => {
    const op1 = createInsertOp("user1", 1, "A");
    const op2 = createInsertOp("user1", 2, "B");
    queue.enqueue(op1);
    queue.enqueue(op2);

    let replayedOps: QueuedOperation[] = [];
    queue.setOnReplay(async (ops) => {
      replayedOps = ops;
    });

    const count = await queue.replayPendingOperations();

    expect(count).toBe(2);
    expect(replayedOps.length).toBe(2);
    expect(queue.getPendingCount()).toBe(0);
  });

  it("should handle replay failure with retry", async () => {
    queue.enqueue(createInsertOp("user1", 1, "A"));

    queue.setOnReplay(async () => {
      throw new Error("Replay failed");
    });

    const count = await queue.replayPendingOperations();

    expect(count).toBe(0);
    expect(queue.getPendingCount()).toBe(1);
    expect(queue.getPendingOperations()[0].retries).toBe(1);
  });

  it("should isolate queues by room ID", () => {
    const queue1 = new OfflineQueue("room-1");
    const queue2 = new OfflineQueue("room-2");

    queue1.enqueue(createInsertOp("user1", 1, "A"));
    queue2.enqueue(createInsertOp("user1", 1, "B"));

    expect(queue1.getPendingCount()).toBe(1);
    expect(queue2.getPendingCount()).toBe(1);
    expect(queue1.getPendingOperations()[0].operation.content).toBe("A");
    expect(queue2.getPendingOperations()[0].operation.content).toBe("B");
  });

  it("should clear room storage statically", () => {
    queue.enqueue(createInsertOp("user1", 1, "A"));
    expect(queue.getPendingCount()).toBe(1);

    OfflineQueue.clearRoomStorage(roomId);

    const restored = new OfflineQueue(roomId);
    expect(restored.getPendingCount()).toBe(0);
  });
});
