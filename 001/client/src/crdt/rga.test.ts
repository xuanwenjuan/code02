import { describe, it, expect } from "vitest";
import { RGA } from "./rga";
import type { InsertOp } from "@/types";

describe("RGA CRDT Concurrent Insert Tests", () => {
  it("should handle concurrent inserts at same position by multiple users", () => {
    const alice = new RGA("alice");
    const bob = new RGA("bob");
    const charlie = new RGA("charlie");

    const aliceOp = alice.localInsert(0, "A");
    bob.remoteInsert(aliceOp);
    charlie.remoteInsert(aliceOp);

    expect(alice.getText()).toBe("A");
    expect(bob.getText()).toBe("A");
    expect(charlie.getText()).toBe("A");

    const opsFromBob = bob.localInsert(1, "B");
    const opsFromCharlie = charlie.localInsert(1, "C");

    alice.remoteInsert(opsFromBob);
    alice.remoteInsert(opsFromCharlie);

    bob.remoteInsert(opsFromCharlie);

    charlie.remoteInsert(opsFromBob);

    const expectedAlice = alice.getText();
    const expectedBob = bob.getText();
    const expectedCharlie = charlie.getText();

    expect(expectedAlice).toBe(expectedBob);
    expect(expectedBob).toBe(expectedCharlie);

    expect(["ABC", "ACB", "BAC"].includes(expectedAlice)).toBe(true);
  });

  it("should handle 3 users inserting at same position simultaneously", () => {
    const rga1 = new RGA("user1");
    const rga2 = new RGA("user2");
    const rga3 = new RGA("user3");

    const ops1: InsertOp[] = [];
    const ops2: InsertOp[] = [];
    const ops3: InsertOp[] = [];

    for (let i = 0; i < 10; i++) {
      ops1.push(rga1.localInsert(rga1.getLength(), String.fromCharCode(97 + i)));
      ops2.push(rga2.localInsert(rga2.getLength(), String.fromCharCode(107 + i)));
      ops3.push(rga3.localInsert(rga3.getLength(), String.fromCharCode(117 + i)));
    }

    for (const op of ops1) {
      rga2.remoteInsert(op);
      rga3.remoteInsert(op);
    }
    for (const op of ops2) {
      rga1.remoteInsert(op);
      rga3.remoteInsert(op);
    }
    for (const op of ops3) {
      rga1.remoteInsert(op);
      rga2.remoteInsert(op);
    }

    const text1 = rga1.getText();
    const text2 = rga2.getText();
    const text3 = rga3.getText();

    expect(text1).toBe(text2);
    expect(text2).toBe(text3);

    expect(text1.length).toBe(30);
  });

  it("should handle concurrent inserts at beginning", () => {
    const a = new RGA("a");
    const b = new RGA("b");
    const c = new RGA("c");

    const opA = a.localInsert(0, "a");

    b.remoteInsert(opA);
    c.remoteInsert(opA);

    const opB = b.localInsert(0, "b");
    const opC = c.localInsert(0, "c");

    a.remoteInsert(opB);
    a.remoteInsert(opC);

    b.remoteInsert(opC);

    c.remoteInsert(opB);

    expect(a.getText()).toBe(b.getText());
    expect(b.getText()).toBe(c.getText());
  });

  it("should handle concurrent deletes and inserts", () => {
    const a = new RGA("a");
    const b = new RGA("b");
    const c = new RGA("c");

    const initialOps: InsertOp[] = [];
    for (let i = 0; i < 10; i++) {
      initialOps.push(a.localInsert(a.getLength(), String.fromCharCode(97 + i)));
    }

    for (const op of initialOps) {
      b.remoteInsert(op);
      c.remoteInsert(op);
    }

    expect(a.getText()).toBe("abcdefghij");
    expect(b.getText()).toBe("abcdefghij");
    expect(c.getText()).toBe("abcdefghij");

    const delOpsB = b.localDelete(2, 3);
    const delOpsC = c.localDelete(5, 2);

    for (const op of delOpsB) {
      a.remoteDelete(op);
      c.remoteDelete(op);
    }
    for (const op of delOpsC) {
      a.remoteDelete(op);
      b.remoteDelete(op);
    }

    const insertOpA = a.localInsert(3, "X");
    const insertOpB = b.localInsert(3, "Y");

    a.remoteInsert(insertOpB);
    b.remoteInsert(insertOpA);
    c.remoteInsert(insertOpA);
    c.remoteInsert(insertOpB);

    expect(a.getText()).toBe(b.getText());
    expect(b.getText()).toBe(c.getText());
  });

  it("should handle three users inserting interleaved", () => {
    const alice = new RGA("alice");
    const bob = new RGA("bob");
    const charlie = new RGA("charlie");

    const ops: InsertOp[] = [];

    const a1 = alice.localInsert(0, "A");
    ops.push(a1);
    const b1 = bob.localInsert(0, "B");
    ops.push(b1);
    const c1 = charlie.localInsert(0, "C");
    ops.push(c1);

    for (const op of ops) {
      alice.remoteInsert(op);
      bob.remoteInsert(op);
      charlie.remoteInsert(op);
    }

    const text1 = alice.getText();
    const text2 = bob.getText();
    const text3 = charlie.getText();

    expect(text1).toBe(text2);
    expect(text2).toBe(text3);

    expect(text1.length).toBe(3);
    expect(text1).toContain("A");
    expect(text1).toContain("B");
    expect(text1).toContain("C");
  });
});
