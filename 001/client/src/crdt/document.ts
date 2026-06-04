import { RGA } from "./rga";
import { LWWRegister } from "./lww-register";
import type { InsertOp, DeleteOp, Operation, DocumentBlock } from "@/types";

export interface DocumentBlockData {
  blockId: string;
  typeRegister: LWWRegister<string>;
  rga: RGA;
  order: LWWRegister<number>;
}

export class Document {
  private siteId: string;
  private lamportClock: number;
  private blocks: Map<string, DocumentBlockData>;
  private blockOrder: string[];
  private onOperationCallback: ((op: Operation) => void) | null;

  constructor(siteId: string) {
    this.siteId = siteId;
    this.lamportClock = 0;
    this.blocks = new Map();
    this.blockOrder = [];
    this.onOperationCallback = null;
  }

  tick(): number {
    this.lamportClock += 1;
    return this.lamportClock;
  }

  getClock(): number {
    return this.lamportClock;
  }

  setClock(value: number): void {
    if (value > this.lamportClock) {
      this.lamportClock = value;
    }
  }

  setOnOperationCallback(callback: (op: Operation) => void): void {
    this.onOperationCallback = callback;
  }

  createBlock(
    type: "heading" | "paragraph" | "list" = "paragraph",
    afterBlockId?: string
  ): { blockId: string; type: string; position: number } {
    const blockId = `${this.siteId}-${this.tick()}`;
    const timestamp = this.lamportClock;

    const blockData: DocumentBlockData = {
      blockId,
      typeRegister: new LWWRegister<string>(type, timestamp),
      rga: new RGA(this.siteId),
      order: new LWWRegister<number>(this.blocks.size, timestamp),
    };

    this.blocks.set(blockId, blockData);

    let position = this.blockOrder.length;
    if (afterBlockId) {
      const afterIndex = this.blockOrder.indexOf(afterBlockId);
      position = afterIndex >= 0 ? afterIndex + 1 : this.blockOrder.length;
    }

    this.blockOrder.splice(position, 0, blockId);

    return { blockId, type, position };
  }

  deleteBlock(blockId: string): void {
    const index = this.blockOrder.indexOf(blockId);
    if (index >= 0) {
      this.blockOrder.splice(index, 1);
      this.blocks.delete(blockId);
    }
  }

  getBlock(blockId: string): DocumentBlockData | undefined {
    return this.blocks.get(blockId);
  }

  getBlockIds(): string[] {
    return [...this.blockOrder];
  }

  getBlockCount(): number {
    return this.blockOrder.length;
  }

  insertText(
    blockId: string,
    index: number,
    content: string
  ): InsertOp | null {
    const block = this.blocks.get(blockId);
    if (!block) return null;

    this.tick();
    const op = block.rga.localInsert(index, content);
    op.blockId = blockId;
    op.lamportTimestamp = this.lamportClock;

    if (this.onOperationCallback) {
      this.onOperationCallback(op);
    }

    return op;
  }

  deleteText(
    blockId: string,
    index: number,
    length: number = 1
  ): DeleteOp[] {
    const block = this.blocks.get(blockId);
    if (!block) return [];

    this.tick();
    const ops = block.rga.localDelete(index, length);
    ops.forEach((op) => {
      op.blockId = blockId;
      op.lamportTimestamp = this.lamportClock;
      if (this.onOperationCallback) {
        this.onOperationCallback(op);
      }
    });

    return ops;
  }

  applyRemoteOperation(op: Operation): void {
    this.setClock(op.lamportTimestamp);

    if (op.type === "insert") {
      const block = this.blocks.get(op.blockId);
      if (!block) {
        this.createBlock("paragraph");
      }
      const targetBlock = this.blocks.get(op.blockId);
      if (targetBlock) {
        targetBlock.rga.remoteInsert(op);
      }
    } else if (op.type === "delete") {
      const block = this.blocks.get(op.blockId);
      if (block) {
        block.rga.remoteDelete(op);
      }
    }
  }

  getBlockContent(blockId: string): string {
    const block = this.blocks.get(blockId);
    return block ? block.rga.getText() : "";
  }

  getBlockType(blockId: string): string | null {
    const block = this.blocks.get(blockId);
    return block ? block.typeRegister.getValue() : null;
  }

  getAllBlocks(): DocumentBlock[] {
    return this.blockOrder.map((blockId) => {
      const block = this.blocks.get(blockId)!;
      return {
        blockId,
        type: block.typeRegister.getValue() as "heading" | "paragraph" | "list",
        lamportTimestamp: block.typeRegister.getTimestamp(),
      };
    });
  }

  getFullText(): string {
    return this.blockOrder
      .map((blockId) => this.getBlockContent(blockId))
      .join("\n");
  }

  serialize(): unknown {
    const blocksData: Record<
      string,
      {
        type: ReturnType<LWWRegister<string>["serialize"]>;
        rga: unknown;
        order: ReturnType<LWWRegister<number>["serialize"]>;
      }
    > = {};

    this.blocks.forEach((block, blockId) => {
      blocksData[blockId] = {
        type: block.typeRegister.serialize(),
        rga: block.rga.serialize(),
        order: block.order.serialize(),
      };
    });

    return {
      siteId: this.siteId,
      lamportClock: this.lamportClock,
      blocks: blocksData,
      blockOrder: this.blockOrder,
    };
  }

  static deserialize(data: unknown, siteId: string): Document {
    const parsed = data as {
      siteId: string;
      lamportClock: number;
      blocks: Record<
        string,
        {
          type: { value: string; timestamp: number };
          rga: unknown;
          order: { value: number; timestamp: number };
        }
      >;
      blockOrder: string[];
    };

    const doc = new Document(siteId);
    doc.lamportClock = parsed.lamportClock;
    doc.blockOrder = [...parsed.blockOrder];

    Object.entries(parsed.blocks).forEach(([blockId, blockData]) => {
      doc.blocks.set(blockId, {
        blockId,
        typeRegister: LWWRegister.deserialize(blockData.type),
        rga: RGA.deserialize(blockData.rga, siteId),
        order: LWWRegister.deserialize(blockData.order),
      });
    });

    return doc;
  }
}
