import { create } from 'zustand';
import type {
  VideoProject,
  ClipSession,
  FrameInfo,
  ResolvedClipRange,
  User,
  ClipSegment,
  ConflictInfo,
  MessageType,
} from '../../shared/types';

const MAX_CACHE_SIZE = 120;

interface VideoStore {
  project: VideoProject;
  clipSession: ClipSession;
  currentFrameIndex: number;
  isPlaying: boolean;
  isDecoding: boolean;
  decodeProgress: number;
  frameDataCache: Map<number, ImageBitmap>;

  collabEnabled: boolean;
  collabSessionId: string | null;
  currentUser: User | null;
  users: Map<string, User>;
  segments: Map<string, ClipSegment>;
  remoteCursors: Map<string, { frameIndex: number; timestamp: number }>;
  conflicts: ConflictInfo[];
  mergeStatus: 'idle' | 'merging' | 'done' | 'error';
  mergeProgress: number;
  mergeResult: Blob | null;
  isCollabConnected: boolean;

  setProject: (project: Partial<VideoProject>) => void;
  setCurrentFrameIndex: (index: number) => void;
  setIsPlaying: (playing: boolean) => void;
  setIsDecoding: (decoding: boolean) => void;
  setDecodeProgress: (progress: number) => void;
  setClipRange: (inPoint: number, outPoint: number) => void;
  setResolvedRange: (range: ResolvedClipRange) => void;
  setClipStatus: (status: ClipSession['status']) => void;
  setSendProgress: (progress: number) => void;
  setEncodeProgress: (progress: number, stage: ClipSession['stage']) => void;
  setResult: (blob: Blob) => void;
  setError: (error: string) => void;
  addFrame: (frame: FrameInfo, imageBitmap?: ImageBitmap) => void;
  addKeyFrame: (index: number) => void;
  resetProject: () => void;
  resetClipSession: () => void;
  getFrameData: (index: number) => ImageBitmap | undefined;
  evictDistantFrames: (centerFrame: number) => void;

  setCollabEnabled: (enabled: boolean) => void;
  joinCollabSession: (sessionId: string, user: User) => void;
  leaveCollabSession: () => void;
  setCollabConnected: (connected: boolean) => void;
  addUser: (user: User) => void;
  removeUser: (userId: string) => void;
  setUsers: (users: User[]) => void;
  updateRemoteCursor: (userId: string, frameIndex: number, timestamp: number) => void;

  addSegment: (segment: ClipSegment) => void;
  updateSegment: (segmentId: string, updates: Partial<ClipSegment>) => void;
  deleteSegment: (segmentId: string) => void;
  setSegments: (segments: ClipSegment[]) => void;
  lockSegment: (segmentId: string, userId: string) => void;
  unlockSegment: (segmentId: string) => void;

  setConflicts: (conflicts: ConflictInfo[]) => void;
  clearConflicts: () => void;

  setMergeStatus: (status: 'idle' | 'merging' | 'done' | 'error') => void;
  setMergeProgress: (progress: number) => void;
  setMergeResult: (blob: Blob | null) => void;
  resetMerge: () => void;
}

const initialProject: VideoProject = {
  file: null,
  fileName: '',
  fileSize: 0,
  codec: '',
  width: 0,
  height: 0,
  frameRate: 0,
  duration: 0,
  totalFrames: 0,
  keyFrameIndices: [],
  frames: [],
};

const initialClipSession: ClipSession = {
  id: '',
  projectId: '',
  inPoint: 0,
  outPoint: 0,
  resolvedRange: null,
  status: 'idle',
  sendProgress: 0,
  encodeProgress: 0,
  stage: 'receiving',
  resultBlob: null,
  resultUrl: null,
  error: null,
};

function closeEvictedBitmaps(cache: Map<number, ImageBitmap>, evictedKeys: number[]): void {
  for (const key of evictedKeys) {
    const bitmap = cache.get(key);
    if (bitmap) {
      try { bitmap.close(); } catch {}
    }
  }
}

export const useVideoStore = create<VideoStore>((set, get) => ({
  project: initialProject,
  clipSession: initialClipSession,
  currentFrameIndex: 0,
  isPlaying: false,
  isDecoding: false,
  decodeProgress: 0,
  frameDataCache: new Map(),

  collabEnabled: false,
  collabSessionId: null,
  currentUser: null,
  users: new Map(),
  segments: new Map(),
  remoteCursors: new Map(),
  conflicts: [],
  mergeStatus: 'idle',
  mergeProgress: 0,
  mergeResult: null,
  isCollabConnected: false,

  setProject: (project) =>
    set((state) => ({
      project: { ...state.project, ...project },
    })),

  setCurrentFrameIndex: (index) =>
    set({ currentFrameIndex: index }),

  setIsPlaying: (playing) =>
    set({ isPlaying: playing }),

  setIsDecoding: (decoding) =>
    set({ isDecoding: decoding }),

  setDecodeProgress: (progress) =>
    set({ decodeProgress: progress }),

  setClipRange: (inPoint, outPoint) =>
    set((state) => ({
      clipSession: {
        ...state.clipSession,
        inPoint,
        outPoint,
      },
    })),

  setResolvedRange: (range) =>
    set((state) => ({
      clipSession: { ...state.clipSession, resolvedRange: range },
    })),

  setClipStatus: (status) =>
    set((state) => ({
      clipSession: { ...state.clipSession, status },
    })),

  setSendProgress: (progress) =>
    set((state) => ({
      clipSession: { ...state.clipSession, sendProgress: progress },
    })),

  setEncodeProgress: (progress, stage) =>
    set((state) => ({
      clipSession: { ...state.clipSession, encodeProgress: progress, stage },
    })),

  setResult: (blob) =>
    set((state) => ({
      clipSession: {
        ...state.clipSession,
        resultBlob: blob,
        resultUrl: URL.createObjectURL(blob),
        status: 'done',
      },
    })),

  setError: (error) =>
    set((state) => ({
      clipSession: { ...state.clipSession, error, status: 'error' },
    })),

  addFrame: (frame, imageBitmap) =>
    set((state) => {
      const newCache = new Map(state.frameDataCache);
      if (imageBitmap) {
        newCache.set(frame.index, imageBitmap);
      }

      if (newCache.size > MAX_CACHE_SIZE) {
        const centerFrame = frame.index;
        const entries = [...newCache.entries()];
        entries.sort((a, b) => {
          const distA = Math.abs(a[0] - centerFrame);
          const distB = Math.abs(b[0] - centerFrame);
          return distB - distA;
        });

        const toEvict = entries.slice(MAX_CACHE_SIZE);
        const evictedKeys = toEvict.map(([k]) => k);
        closeEvictedBitmaps(newCache, evictedKeys);
        for (const key of evictedKeys) {
          newCache.delete(key);
        }
      }

      return {
        project: {
          ...state.project,
          frames: [...state.project.frames, frame],
        },
        frameDataCache: newCache,
      };
    }),

  addKeyFrame: (index) =>
    set((state) => ({
      project: {
        ...state.project,
        keyFrameIndices: [...state.project.keyFrameIndices, index],
      },
    })),

  resetProject: () => {
    const oldCache = get().frameDataCache;
    for (const bitmap of oldCache.values()) {
      try { bitmap.close(); } catch {}
    }
    set({
      project: initialProject,
      currentFrameIndex: 0,
      isPlaying: false,
      isDecoding: false,
      decodeProgress: 0,
      frameDataCache: new Map(),
    });
  },

  resetClipSession: () =>
    set({
      clipSession: { ...initialClipSession, id: crypto.randomUUID() },
    }),

  getFrameData: (index) => {
    return get().frameDataCache.get(index);
  },

  evictDistantFrames: (centerFrame) =>
    set((state) => {
      const cache = state.frameDataCache;
      if (cache.size <= MAX_CACHE_SIZE) return state;

      const newCache = new Map(cache);
      const entries = [...newCache.entries()];
      entries.sort((a, b) => {
        const distA = Math.abs(a[0] - centerFrame);
        const distB = Math.abs(b[0] - centerFrame);
        return distB - distA;
      });

      const toEvict = entries.slice(MAX_CACHE_SIZE);
      const evictedKeys = toEvict.map(([k]) => k);
      closeEvictedBitmaps(newCache, evictedKeys);
      for (const key of evictedKeys) {
        newCache.delete(key);
      }

      return { frameDataCache: newCache };
    }),

  setCollabEnabled: (enabled) => set({ collabEnabled: enabled }),

  joinCollabSession: (sessionId: string, user: User) => set({
    collabSessionId: sessionId,
    currentUser: user,
    users: new Map([[user.id, user]]),
    segments: new Map(),
    remoteCursors: new Map(),
    conflicts: [],
    isCollabConnected: true,
  }),

  leaveCollabSession: () => set({
    collabEnabled: false,
    collabSessionId: null,
    currentUser: null,
    users: new Map(),
    segments: new Map(),
    remoteCursors: new Map(),
    conflicts: [],
    isCollabConnected: false,
  }),

  setCollabConnected: (connected) => set({ isCollabConnected: connected }),

  addUser: (user) => set((state) => {
    const newUsers = new Map(state.users);
    newUsers.set(user.id, user);
    return { users: newUsers };
  }),

  removeUser: (userId) => set((state) => {
    const newUsers = new Map(state.users);
    newUsers.delete(userId);
    const newCursors = new Map(state.remoteCursors);
    newCursors.delete(userId);
    return { users: newUsers, remoteCursors: newCursors };
  }),

  setUsers: (users) => set({
    users: new Map(users.map(u => [u.id, u])),
  }),

  updateRemoteCursor: (userId, frameIndex, timestamp) => set((state) => {
    const newCursors = new Map(state.remoteCursors);
    newCursors.set(userId, { frameIndex, timestamp });
    return { remoteCursors: newCursors };
  }),

  addSegment: (segment) => set((state) => {
    const newSegments = new Map(state.segments);
    newSegments.set(segment.id, segment);
    return { segments: newSegments };
  }),

  updateSegment: (segmentId, updates) => set((state) => {
    const segment = state.segments.get(segmentId);
    if (!segment) return state;
    const newSegments = new Map(state.segments);
    newSegments.set(segmentId, { ...segment, ...updates, updatedAt: Date.now() });
    return { segments: newSegments };
  }),

  deleteSegment: (segmentId) => set((state) => {
    const newSegments = new Map(state.segments);
    newSegments.delete(segmentId);
    return { segments: newSegments };
  }),

  setSegments: (segments) => set({
    segments: new Map(segments.map(s => [s.id, s])),
  }),

  lockSegment: (segmentId, userId) => set((state) => {
    const segment = state.segments.get(segmentId);
    if (!segment) return state;
    const newSegments = new Map(state.segments);
    newSegments.set(segmentId, {
      ...segment,
      isLocked: true,
      lockedBy: userId,
      lockedAt: Date.now(),
      updatedAt: Date.now(),
    });
    return { segments: newSegments };
  }),

  unlockSegment: (segmentId) => set((state) => {
    const segment = state.segments.get(segmentId);
    if (!segment) return state;
    const newSegments = new Map(state.segments);
    newSegments.set(segmentId, {
      ...segment,
      isLocked: false,
      lockedBy: null,
      lockedAt: null,
      updatedAt: Date.now(),
    });
    return { segments: newSegments };
  }),

  setConflicts: (conflicts) => set({ conflicts }),
  clearConflicts: () => set({ conflicts: [] }),

  setMergeStatus: (status) => set({ mergeStatus: status }),
  setMergeProgress: (progress) => set({ mergeProgress: progress }),
  setMergeResult: (blob) => set({
    mergeResult: blob,
    mergeStatus: blob ? 'done' : 'idle',
  }),
  resetMerge: () => set({
    mergeStatus: 'idle',
    mergeProgress: 0,
    mergeResult: null,
  }),
}));
