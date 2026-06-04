import { create } from "zustand";
import { Document } from "@/crdt/document";
import { OfflineQueue } from "@/crdt/offline-queue";
import {
  ConnectionState,
} from "@/types";
import type {
  Operation,
  CollaboratorState,
  OperationHistoryEntry,
  SyncState,
} from "@/types";

interface EditorState {
  document: Document | null;
  documentVersion: number;
  activeBlockId: string | null;
  cursorPosition: number;
  collaborators: Map<string, CollaboratorState>;
  operationHistory: OperationHistoryEntry[];
  connectionState: ConnectionState;
  e2eeEnabled: boolean;
  offlineQueue: OfflineQueue | null;
  syncState: SyncState;
  isOfflineMode: boolean;

  initDocument: (siteId: string, roomId?: string) => void;
  insertText: (
    blockId: string,
    index: number,
    content: string
  ) => Operation | null;
  deleteText: (
    blockId: string,
    index: number,
    length: number
  ) => Operation[];
  addBlock: (
    type: "heading" | "paragraph" | "list",
    afterBlockId?: string
  ) => string;
  removeBlock: (blockId: string) => void;
  applyRemoteOperation: (op: Operation) => void;
  updateCollaboratorCursor: (
    userId: string,
    blockId: string,
    position: number,
    selectionLength: number
  ) => void;
  removeCollaborator: (userId: string) => void;
  setConnectionState: (state: ConnectionState) => void;
  setE2EE: (enabled: boolean) => void;
  addOperationToHistory: (
    op: OperationHistoryEntry
  ) => void;
  setActiveBlock: (blockId: string | null) => void;
  setCursorPosition: (position: number) => void;
  forceUpdate: () => void;
  setOfflineMode: (offline: boolean) => void;
  setSyncState: (state: Partial<SyncState>) => void;
  initOfflineQueue: (roomId: string) => void;
  getPendingOperations: () => Operation[];
  clearOfflineQueue: () => void;
}

const COLLABORATOR_COLORS = [
  "#EF4444",
  "#F59E0B",
  "#10B981",
  "#3B82F6",
  "#8B5CF6",
  "#EC4899",
  "#06B6D4",
  "#F97316",
];

let colorIndex = 0;

const getNextColor = (): string => {
  const color = COLLABORATOR_COLORS[colorIndex % COLLABORATOR_COLORS.length];
  colorIndex++;
  return color;
};

const generateName = (): string => {
  const adjectives = ["Coding", "Design", "Product", "Growth", "Data"];
  const nouns = ["Penguin", "Dolphin", "Fox", "Owl", "Tiger"];
  const adj = adjectives[Math.floor(Math.random() * adjectives.length)];
  const noun = nouns[Math.floor(Math.random() * nouns.length)];
  return `${adj} ${noun}`;
};

export const useEditorStore = create<EditorState>((set, get) => ({
  document: null,
  documentVersion: 0,
  activeBlockId: null,
  cursorPosition: 0,
  collaborators: new Map(),
  operationHistory: [],
  connectionState: ConnectionState.DISCONNECTED,
  e2eeEnabled: false,
  offlineQueue: null,
  syncState: {
    isOnline: true,
    pendingCount: 0,
    syncedCount: 0,
    lastSyncTimestamp: null,
  },
  isOfflineMode: false,

  initDocument: (siteId: string, roomId?: string) => {
    const doc = new Document(siteId);
    doc.createBlock("heading");
    doc.createBlock("paragraph");
    const blockIds = doc.getBlockIds();

    let queue: OfflineQueue | null = null;
    if (roomId) {
      queue = new OfflineQueue(roomId);
      queue.setOnChange((syncState) => {
        set({ syncState });
      });
    }

    set({
      document: doc,
      documentVersion: 1,
      activeBlockId: blockIds[0] || null,
      cursorPosition: 0,
      offlineQueue: queue,
    });
  },

  initOfflineQueue: (roomId: string) => {
    const queue = new OfflineQueue(roomId);
    queue.setOnChange((syncState) => {
      set({ syncState });
    });
    set({ offlineQueue: queue });
  },

  insertText: (blockId: string, index: number, content: string) => {
    const doc = get().document;
    if (!doc) return null;

    const op = doc.insertText(blockId, index, content);
    if (op) {
      const { offlineQueue, isOfflineMode } = get();
      if (offlineQueue) {
        offlineQueue.enqueue(op);
      }

      get().addOperationToHistory({
        type: "insert",
        userId: isOfflineMode ? "me (离线)" : "me",
        timestamp: Date.now(),
        detail: `插入文本: "${content.slice(0, 20)}${content.length > 20 ? "..." : ""}"`,
      });
      set({ documentVersion: get().documentVersion + 1 });
    }
    return op;
  },

  deleteText: (blockId: string, index: number, length: number) => {
    const doc = get().document;
    if (!doc) return [];

    const ops = doc.deleteText(blockId, index, length);
    if (ops.length > 0) {
      const { offlineQueue, isOfflineMode } = get();
      if (offlineQueue) {
        offlineQueue.enqueueMany(ops);
      }

      get().addOperationToHistory({
        type: "delete",
        userId: isOfflineMode ? "me (离线)" : "me",
        timestamp: Date.now(),
        detail: `删除 ${length} 个字符`,
      });
      set({ documentVersion: get().documentVersion + 1 });
    }
    return ops;
  },

  addBlock: (
    type: "heading" | "paragraph" | "list",
    afterBlockId?: string
  ) => {
    const doc = get().document;
    if (!doc) return "";

    const { blockId } = doc.createBlock(type, afterBlockId);
    get().addOperationToHistory({
      type: "add-block",
      userId: "me",
      timestamp: Date.now(),
      detail: `添加 ${type} 块`,
    });
    set({
      documentVersion: get().documentVersion + 1,
      activeBlockId: blockId,
    });
    return blockId;
  },

  removeBlock: (blockId: string) => {
    const doc = get().document;
    if (!doc) return;

    doc.deleteBlock(blockId);
    get().addOperationToHistory({
      type: "remove-block",
      userId: "me",
      timestamp: Date.now(),
      detail: `删除块 ${blockId.slice(0, 8)}`,
    });
    set({ documentVersion: get().documentVersion + 1 });
  },

  applyRemoteOperation: (op: Operation) => {
    const doc = get().document;
    if (!doc) return;

    doc.applyRemoteOperation(op);

    const collaborators = get().collaborators;
    let displayName = `User ${op.userId.slice(0, 6)}`;
    if (collaborators.has(op.userId)) {
      displayName = collaborators.get(op.userId)!.displayName;
    }

    const detail =
      op.type === "insert"
        ? `插入: "${(op as { content: string }).content.slice(0, 10)}${(op as { content: string }).content.length > 10 ? "..." : ""}"`
        : "删除";

    get().addOperationToHistory({
      type: op.type,
      userId: op.userId,
      timestamp: Date.now(),
      detail: `${displayName} ${detail}`,
    });
    set({ documentVersion: get().documentVersion + 1 });
  },

  updateCollaboratorCursor: (
    userId: string,
    blockId: string,
    position: number,
    selectionLength: number
  ) => {
    const collaborators = new Map(get().collaborators);
    if (collaborators.has(userId)) {
      const existing = collaborators.get(userId)!;
      collaborators.set(userId, {
        ...existing,
        position,
        blockId,
        selectionLength,
      });
    } else {
      collaborators.set(userId, {
        position,
        blockId,
        selectionLength,
        color: getNextColor(),
        displayName: generateName(),
      });
    }
    set({ collaborators });
  },

  removeCollaborator: (userId: string) => {
    const collaborators = new Map(get().collaborators);
    collaborators.delete(userId);
    set({ collaborators });
  },

  setConnectionState: (state: ConnectionState) => {
    const isOffline =
      state === ConnectionState.OFFLINE ||
      state === ConnectionState.DISCONNECTED;
    set({
      connectionState: state,
      isOfflineMode: isOffline && get().document !== null,
      syncState: {
        ...get().syncState,
        isOnline: state === ConnectionState.CONNECTED || state === ConnectionState.SYNCING,
      },
    });
  },

  setE2EE: (enabled: boolean) => {
    set({ e2eeEnabled: enabled });
  },

  addOperationToHistory: (op: OperationHistoryEntry) => {
    const history = [...get().operationHistory, op].slice(-100);
    set({ operationHistory: history });
  },

  setActiveBlock: (blockId: string | null) => {
    set({ activeBlockId: blockId });
  },

  setCursorPosition: (position: number) => {
    set({ cursorPosition: position });
  },

  forceUpdate: () => {
    set({ documentVersion: get().documentVersion + 1 });
  },

  setOfflineMode: (offline: boolean) => {
    set({
      isOfflineMode: offline,
      syncState: {
        ...get().syncState,
        isOnline: !offline,
      },
    });
  },

  setSyncState: (partial: Partial<SyncState>) => {
    set({
      syncState: {
        ...get().syncState,
        ...partial,
      },
    });
  },

  getPendingOperations: () => {
    const { offlineQueue } = get();
    if (!offlineQueue) return [];
    return offlineQueue.getPendingOperations().map((qop) => qop.operation);
  },

  clearOfflineQueue: () => {
    const { offlineQueue } = get();
    if (offlineQueue) {
      offlineQueue.clear();
    }
  },
}));
