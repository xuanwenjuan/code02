import type { CharId, RGACharacter, InsertOp, DeleteOp } from "@/types";

export class RGA {
  private siteId: string;
  private clock: number;
  private chars: Map<string, RGACharacter>;
  private head: CharId | null;

  constructor(siteId: string) {
    this.siteId = siteId;
    this.clock = 0;
    this.chars = new Map();
    this.head = null;
  }

  tick(): number {
    this.clock += 1;
    return this.clock;
  }

  getClock(): number {
    return this.clock;
  }

  setClock(value: number): void {
    if (value > this.clock) {
      this.clock = value;
    }
  }

  resolveCharId(id: CharId): string {
    return `${id.siteId}:${id.seq}`;
  }

  parseCharId(key: string): CharId {
    const [siteId, seq] = key.split(":");
    return { siteId, seq: parseInt(seq, 10) };
  }

  getChar(id: CharId): RGACharacter | undefined {
    return this.chars.get(this.resolveCharId(id));
  }

  private compareCharIds(a: CharId, b: CharId): number {
    if (a.siteId !== b.siteId) {
      return a.siteId.localeCompare(b.siteId);
    }
    return a.seq - b.seq;
  }

  private charIdLessThan(a: CharId, b: CharId): boolean {
    return this.compareCharIds(a, b) < 0;
  }

  private insertBetween(
    leftId: CharId | null,
    rightId: CharId | null,
    newChar: RGACharacter
  ): void {
    const newKey = this.resolveCharId(newChar.id);
    this.chars.set(newKey, newChar);

    let p: RGACharacter | undefined = leftId
      ? this.getChar(leftId)
      : undefined;

    let q: RGACharacter | undefined = p
      ? p.rightId
        ? this.getChar(p.rightId)
        : undefined
      : this.head
      ? this.getChar(this.head)
      : undefined;

    while (q && this.charIdLessThan(q.id, newChar.id)) {
      p = q;
      q = q.rightId ? this.getChar(q.rightId) : undefined;
    }

    newChar.leftId = p ? p.id : null;
    newChar.rightId = q ? q.id : null;

    if (p) {
      p.rightId = newChar.id;
    } else {
      this.head = newChar.id;
    }

    if (q) {
      q.leftId = newChar.id;
    }
  }

  localInsert(index: number, content: string): InsertOp {
    const visibleChars = this.getVisibleChars();
    const timestamp = this.tick();
    const seq = this.clock;

    const leftId = index > 0 ? visibleChars[index - 1].id : null;
    const rightId = index < visibleChars.length ? visibleChars[index].id : null;

    const newChar: RGACharacter = {
      id: { siteId: this.siteId, seq },
      leftId,
      rightId,
      content,
      deleted: false,
      lamportTimestamp: timestamp,
    };

    this.insertBetween(leftId, rightId, newChar);

    return {
      type: "insert",
      blockId: "",
      position: newChar.id,
      leftId,
      rightId,
      content,
      lamportTimestamp: timestamp,
      userId: this.siteId,
    };
  }

  localDelete(index: number, length: number = 1): DeleteOp[] {
    const visibleChars = this.getVisibleChars();
    const ops: DeleteOp[] = [];

    for (let i = 0; i < length && index + i < visibleChars.length; i++) {
      const char = visibleChars[index + i];
      if (!char.deleted) {
        char.deleted = true;
        char.lamportTimestamp = this.tick();
        ops.push({
          type: "delete",
          blockId: "",
          position: char.id,
          lamportTimestamp: char.lamportTimestamp,
          userId: this.siteId,
        });
      }
    }

    return ops;
  }

  remoteInsert(op: InsertOp): void {
    this.setClock(op.lamportTimestamp);

    const existingChar = this.getChar(op.position);
    if (existingChar) {
      return;
    }

    const newChar: RGACharacter = {
      id: op.position,
      leftId: op.leftId,
      rightId: op.rightId,
      content: op.content,
      deleted: false,
      lamportTimestamp: op.lamportTimestamp,
    };

    this.insertBetween(op.leftId, op.rightId, newChar);
  }

  remoteDelete(op: DeleteOp): void {
    this.setClock(op.lamportTimestamp);

    const char = this.getChar(op.position);
    if (char && !char.deleted) {
      char.deleted = true;
      char.lamportTimestamp = Math.max(char.lamportTimestamp, op.lamportTimestamp);
    }
  }

  getOrderedChars(): RGACharacter[] {
    const result: RGACharacter[] = [];
    let current = this.head ? this.getChar(this.head) : undefined;

    while (current) {
      result.push(current);
      current = current.rightId ? this.getChar(current.rightId) : undefined;
    }

    return result;
  }

  getVisibleChars(): RGACharacter[] {
    return this.getOrderedChars().filter((c) => !c.deleted);
  }

  getCharIdAtIndex(index: number): CharId | null {
    const visible = this.getVisibleChars();
    return index >= 0 && index < visible.length ? visible[index].id : null;
  }

  getIndexOfCharId(id: CharId): number {
    const visible = this.getVisibleChars();
    const key = this.resolveCharId(id);
    for (let i = 0; i < visible.length; i++) {
      if (this.resolveCharId(visible[i].id) === key) {
        return i;
      }
    }
    return -1;
  }

  getText(): string {
    return this.getVisibleChars()
      .map((c) => c.content)
      .join("");
  }

  getLength(): number {
    return this.getVisibleChars().length;
  }

  serialize(): unknown {
    const chars: Record<string, RGACharacter> = {};
    this.chars.forEach((char, key) => {
      chars[key] = char;
    });
    return {
      siteId: this.siteId,
      clock: this.clock,
      chars,
      head: this.head,
    };
  }

  static deserialize(data: unknown, siteId: string): RGA {
    const parsed = data as {
      siteId: string;
      clock: number;
      chars: Record<string, RGACharacter>;
      head: CharId | null;
    };
    const rga = new RGA(siteId);
    rga.clock = parsed.clock;
    rga.head = parsed.head;

    Object.values(parsed.chars).forEach((char) => {
      rga.chars.set(rga.resolveCharId(char.id), char);
    });

    return rga;
  }
}
