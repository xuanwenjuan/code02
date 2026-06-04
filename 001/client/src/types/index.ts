export type SignalMessageType =
  | "join"
  | "offer"
  | "answer"
  | "ice-candidate"
  | "leave"
  | "key-exchange"
  | "user-joined"
  | "user-left"
  | "room-users";

export interface SignalMessage {
  type: SignalMessageType;
  roomId: string;
  userId: string;
  targetUserId?: string;
  payload?: unknown;
}

export interface JoinMessage extends SignalMessage {
  type: "join";
  payload: {
    publicKey: string;
  };
}

export interface OfferMessage extends SignalMessage {
  type: "offer";
  targetUserId: string;
  payload: RTCSessionDescriptionInit;
}

export interface AnswerMessage extends SignalMessage {
  type: "answer";
  targetUserId: string;
  payload: RTCSessionDescriptionInit;
}

export interface IceCandidateMessage extends SignalMessage {
  type: "ice-candidate";
  targetUserId: string;
  payload: RTCIceCandidateInit;
}

export interface KeyExchangeMessage extends SignalMessage {
  type: "key-exchange";
  targetUserId: string;
  payload: {
    encryptedSymmetricKey: string;
    iv: string;
  };
}

export interface UserJoinedMessage extends SignalMessage {
  type: "user-joined";
  payload: {
    userId: string;
    publicKey: string;
  };
}

export interface UserLeftMessage extends SignalMessage {
  type: "user-left";
  payload: {
    userId: string;
  };
}

export interface RoomUsersMessage extends SignalMessage {
  type: "room-users";
  payload: {
    users: Array<{
      userId: string;
      publicKey: string;
    }>;
  };
}

export type DataChannelMessageType =
  | "crdt-operation"
  | "cursor-update"
  | "sync-state"
  | "ack";

export interface DataChannelMessage {
  type: DataChannelMessageType;
  timestamp: number;
  userId: string;
}

export interface CharId {
  siteId: string;
  seq: number;
}

export interface RGACharacter {
  id: CharId;
  leftId: CharId | null;
  rightId: CharId | null;
  content: string;
  deleted: boolean;
  lamportTimestamp: number;
}

export interface InsertOp {
  type: "insert";
  blockId: string;
  position: CharId;
  leftId: CharId | null;
  rightId: CharId | null;
  content: string;
  lamportTimestamp: number;
  userId: string;
}

export interface DeleteOp {
  type: "delete";
  blockId: string;
  position: CharId;
  lamportTimestamp: number;
  userId: string;
}

export interface FormatOp {
  type: "format";
  blockId: string;
  position: CharId;
  length: number;
  format: Record<string, unknown>;
  lamportTimestamp: number;
  userId: string;
}

export type Operation = InsertOp | DeleteOp | FormatOp;

export interface CrdtOperationMessage extends DataChannelMessage {
  type: "crdt-operation";
  operation: Operation;
}

export interface CursorUpdateMessage extends DataChannelMessage {
  type: "cursor-update";
  blockId: string;
  position: number;
  selectionLength: number;
}

export interface SyncStateMessage extends DataChannelMessage {
  type: "sync-state";
  documentState: unknown;
  lamportClock: number;
}

export interface AckMessage extends DataChannelMessage {
  type: "ack";
  refTimestamp: number;
}

export interface DocumentBlock {
  blockId: string;
  type: "heading" | "paragraph" | "list";
  lamportTimestamp: number;
}

export interface User {
  userId: string;
  displayName: string;
  color: string;
  publicKey?: JsonWebKey;
}

export interface Room {
  roomId: string;
  users: User[];
  createdAt: number;
}

export interface EncryptedPayload {
  ciphertext: ArrayBuffer;
  iv: Uint8Array;
  encryptedKey?: ArrayBuffer;
}

export enum ConnectionState {
  DISCONNECTED = "disconnected",
  CONNECTING = "connecting",
  CONNECTED = "connected",
  OFFLINE = "offline",
  SYNCING = "syncing",
}

export interface QueuedOperation {
  id: string;
  operation: Operation;
  timestamp: number;
  retries: number;
}

export interface SyncState {
  isOnline: boolean;
  pendingCount: number;
  syncedCount: number;
  lastSyncTimestamp: number | null;
}

export interface CollaboratorState {
  position: number;
  blockId: string;
  selectionLength: number;
  color: string;
  displayName: string;
}

export interface OperationHistoryEntry {
  type: string;
  userId: string;
  timestamp: number;
  detail: string;
}
