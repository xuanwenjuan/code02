export enum MessageType {
  INIT_SESSION = 0x01,
  FRAME_DATA = 0x02,
  ENCODE_REQUEST = 0x03,
  ENCODE_PROGRESS = 0x04,
  ENCODE_RESULT = 0x05,
  ERROR = 0xFF,
  JOIN_COLLAB = 0x10,
  LEAVE_COLLAB = 0x11,
  USER_JOINED = 0x12,
  USER_LEFT = 0x13,
  CURSOR_SYNC = 0x14,
  CLIP_RANGE_ADD = 0x15,
  CLIP_RANGE_UPDATE = 0x16,
  CLIP_RANGE_DELETE = 0x17,
  CLIP_RANGE_LOCK = 0x18,
  CLIP_RANGE_UNLOCK = 0x19,
  STATE_SYNC = 0x1A,
  MERGE_REQUEST = 0x1B,
  MERGE_PROGRESS = 0x1C,
  MERGE_RESULT = 0x1D,
  CONFLICT_WARNING = 0x1E,
}

export interface User {
  id: string;
  name: string;
  color: string;
  avatar?: string;
}

export interface ClipSegment {
  id: string;
  projectId: string;
  ownerId: string;
  inPoint: number;
  outPoint: number;
  name: string;
  color: string;
  createdAt: number;
  updatedAt: number;
  isLocked: boolean;
  lockedBy: string | null;
  lockedAt: number | null;
  resolvedRange: ResolvedClipRange | null;
  status: 'draft' | 'ready' | 'encoding' | 'encoded' | 'error';
  encodedData: ArrayBuffer | null;
  error: string | null;
}

export interface CollaborativeSession {
  id: string;
  projectId: string;
  projectName: string;
  totalFrames: number;
  frameRate: number;
  users: Map<string, User>;
  segments: Map<string, ClipSegment>;
  createdAt: number;
  createdBy: string;
  mergeStatus: 'idle' | 'merging' | 'done' | 'error';
  mergeProgress: number;
  finalResult: ArrayBuffer | null;
}

export interface ConflictInfo {
  segment1Id: string;
  segment2Id: string;
  overlapStart: number;
  overlapEnd: number;
  resolution: 'reject' | 'auto-merge' | 'manual' | null;
}

export interface JoinCollabMessage {
  type: MessageType.JOIN_COLLAB;
  sessionId: string;
  userId: string;
  userName: string;
  userColor: string;
  projectInfo?: {
    fileName: string;
    totalFrames: number;
    frameRate: number;
    width: number;
    height: number;
    codec: string;
  };
}

export interface LeaveCollabMessage {
  type: MessageType.LEAVE_COLLAB;
  sessionId: string;
  userId: string;
}

export interface UserJoinedMessage {
  type: MessageType.USER_JOINED;
  sessionId: string;
  user: User;
}

export interface UserLeftMessage {
  type: MessageType.USER_LEFT;
  sessionId: string;
  userId: string;
}

export interface CursorSyncMessage {
  type: MessageType.CURSOR_SYNC;
  sessionId: string;
  userId: string;
  frameIndex: number;
  timestamp: number;
}

export interface ClipRangeAddMessage {
  type: MessageType.CLIP_RANGE_ADD;
  sessionId: string;
  segment: Omit<ClipSegment, 'createdAt' | 'updatedAt'>;
}

export interface ClipRangeUpdateMessage {
  type: MessageType.CLIP_RANGE_UPDATE;
  sessionId: string;
  segmentId: string;
  updates: Partial<ClipSegment>;
}

export interface ClipRangeDeleteMessage {
  type: MessageType.CLIP_RANGE_DELETE;
  sessionId: string;
  segmentId: string;
}

export interface ClipRangeLockMessage {
  type: MessageType.CLIP_RANGE_LOCK;
  sessionId: string;
  segmentId: string;
  userId: string;
}

export interface ClipRangeUnlockMessage {
  type: MessageType.CLIP_RANGE_UNLOCK;
  sessionId: string;
  segmentId: string;
  userId: string;
}

export interface StateSyncMessage {
  type: MessageType.STATE_SYNC;
  sessionId: string;
  users: User[];
  segments: ClipSegment[];
}

export interface MergeRequestMessage {
  type: MessageType.MERGE_REQUEST;
  sessionId: string;
  outputFormat: 'mp4' | 'webm' | 'mkv';
  quality: 'lossless' | 'high' | 'medium';
  segmentOrder: string[];
}

export interface MergeProgressMessage {
  type: MessageType.MERGE_PROGRESS;
  sessionId: string;
  stage: 'preparing' | 'encoding' | 'concatenating' | 'muxing';
  progress: number;
  currentSegment: string;
  totalSegments: number;
}

export interface MergeResultMessage {
  type: MessageType.MERGE_RESULT;
  sessionId: string;
  fileSize: number;
  data: ArrayBuffer;
}

export interface ConflictWarningMessage {
  type: MessageType.CONFLICT_WARNING;
  sessionId: string;
  conflicts: ConflictInfo[];
}

export interface FrameInfo {
  index: number;
  pts: number;
  dts: number;
  duration: number;
  type: 'key' | 'delta';
  size: number;
}

export interface VideoProject {
  file: File | null;
  fileName: string;
  fileSize: number;
  codec: string;
  width: number;
  height: number;
  frameRate: number;
  duration: number;
  totalFrames: number;
  keyFrameIndices: number[];
  frames: FrameInfo[];
}

export interface ClipRange {
  inPoint: number;
  outPoint: number;
}

export interface ResolvedClipRange {
  actualStartFrame: number;
  actualEndFrame: number;
  outputStartFrame: number;
  outputEndFrame: number;
  referenceFramesNeeded: FrameInfo[];
}

export interface ClipSession {
  id: string;
  projectId: string;
  inPoint: number;
  outPoint: number;
  resolvedRange: ResolvedClipRange | null;
  status: 'idle' | 'preparing' | 'sending' | 'encoding' | 'done' | 'error';
  sendProgress: number;
  encodeProgress: number;
  stage: 'receiving' | 'encoding' | 'muxing';
  resultBlob: Blob | null;
  resultUrl: string | null;
  error: string | null;
}

export interface InitSessionMessage {
  type: MessageType.INIT_SESSION;
  sessionId: string;
  videoCodec: string;
  width: number;
  height: number;
  frameRate: number;
  totalFrames: number;
}

export interface FrameDataMessage {
  type: MessageType.FRAME_DATA;
  sessionId: string;
  frameIndex: number;
  frameType: 'key' | 'delta';
  timestamp: number;
  duration: number;
  data: ArrayBuffer;
}

export interface EncodeRequestMessage {
  type: MessageType.ENCODE_REQUEST;
  sessionId: string;
  startFrame: number;
  endFrame: number;
  codec: string;
  quality: 'lossless' | 'high' | 'medium';
  outputFormat: 'mp4' | 'webm' | 'mkv';
}

export interface EncodeProgressMessage {
  type: MessageType.ENCODE_PROGRESS;
  sessionId: string;
  currentFrame: number;
  totalFrames: number;
  stage: 'receiving' | 'encoding' | 'muxing';
}

export interface EncodeResultMessage {
  type: MessageType.ENCODE_RESULT;
  sessionId: string;
  fileSize: number;
  data: ArrayBuffer;
}

export interface ErrorMessage {
  type: MessageType.ERROR;
  sessionId: string;
  message: string;
}

export type ServerMessage =
  | InitSessionMessage
  | FrameDataMessage
  | EncodeRequestMessage
  | EncodeProgressMessage
  | EncodeResultMessage
  | ErrorMessage
  | UserJoinedMessage
  | UserLeftMessage
  | CursorSyncMessage
  | ClipRangeAddMessage
  | ClipRangeUpdateMessage
  | ClipRangeDeleteMessage
  | ClipRangeLockMessage
  | ClipRangeUnlockMessage
  | StateSyncMessage
  | MergeProgressMessage
  | MergeResultMessage
  | ConflictWarningMessage;
