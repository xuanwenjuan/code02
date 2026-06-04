import type { Annotation, OnlineUser, ToolType, ReplaySpeed, WSMessage } from '../../shared/types'
import { create } from 'zustand'

interface CollabStore {
  roomId: string
  userId: string
  userName: string
  connected: boolean
  latency: number
  activeTool: ToolType
  onlineUsers: OnlineUser[]
  annotations: Annotation[]
  modelUrl: string
  roomName: string
  lastAnnotationTimestamp: number

  isReplaying: boolean
  replaySpeed: ReplaySpeed
  replayTime: number
  replayStartTime: number
  replayEndTime: number
  replayEvents: import('../../shared/types').TimelineEvent[]

  setRoom: (roomId: string, userId: string, userName: string) => void
  setConnected: (connected: boolean) => void
  setLatency: (latency: number) => void
  setActiveTool: (tool: ToolType) => void
  setOnlineUsers: (users: OnlineUser[]) => void
  addOnlineUser: (user: OnlineUser) => void
  removeOnlineUser: (userId: string) => void
  addAnnotation: (annotation: Annotation) => void
  deleteAnnotation: (id: string, deletedAt?: number) => void
  setAnnotations: (annotations: Annotation[]) => void
  setModelUrl: (url: string) => void
  setRoomName: (name: string) => void
  handleWSMessage: (msg: WSMessage) => void
  sortAnnotations: () => void

  setReplaying: (v: boolean) => void
  setReplaySpeed: (s: ReplaySpeed) => void
  setReplayTime: (t: number) => void
  setReplayRange: (start: number, end: number) => void
  setReplayEvents: (events: import('../../shared/types').TimelineEvent[]) => void
}

function sortAnnotationsByTime(annotations: Annotation[]): Annotation[] {
  return [...annotations].sort((a, b) => a.createdAt - b.createdAt)
}

export const useCollabStore = create<CollabStore>((set, get) => ({
  roomId: '',
  userId: '',
  userName: '',
  connected: false,
  latency: 0,
  activeTool: 'select',
  onlineUsers: [],
  annotations: [],
  modelUrl: '',
  roomName: '',
  lastAnnotationTimestamp: 0,

  isReplaying: false,
  replaySpeed: 1,
  replayTime: 0,
  replayStartTime: 0,
  replayEndTime: 0,
  replayEvents: [],

  setRoom: (roomId, userId, userName) => set({ roomId, userId, userName }),
  setConnected: (connected) => set({ connected }),
  setLatency: (latency) => set({ latency }),
  setActiveTool: (activeTool) => set({ activeTool }),
  setOnlineUsers: (onlineUsers) => set({ onlineUsers }),
  addOnlineUser: (user) =>
    set((s) => ({
      onlineUsers: [...s.onlineUsers.filter((u) => u.id !== user.id), user],
    })),
  removeOnlineUser: (userId) =>
    set((s) => ({
      onlineUsers: s.onlineUsers.filter((u) => u.id !== userId),
    })),
  addAnnotation: (annotation) =>
    set((s) => {
      const exists = s.annotations.find((a) => a.id === annotation.id)
      if (exists) return s
      const updated = sortAnnotationsByTime([...s.annotations, annotation])
      return {
        annotations: updated,
        lastAnnotationTimestamp: Math.max(s.lastAnnotationTimestamp, annotation.createdAt),
      }
    }),
  deleteAnnotation: (id, deletedAt) =>
    set((s) => ({
      annotations: s.annotations.map((a) =>
        a.id === id ? { ...a, deletedAt: deletedAt || Date.now() } : a
      ),
    })),
  setAnnotations: (annotations) =>
    set({
      annotations: sortAnnotationsByTime(annotations),
    }),
  setModelUrl: (modelUrl) => set({ modelUrl }),
  setRoomName: (roomName) => set({ roomName }),
  sortAnnotations: () =>
    set((s) => ({
      annotations: sortAnnotationsByTime(s.annotations),
    })),

  handleWSMessage: (msg: WSMessage) => {
    const state = get()
    switch (msg.type) {
      case 'sync_state': {
        const payload = msg.payload as {
          roomId: string
          roomName: string
          modelUrl: string
          annotations: Annotation[]
          users: OnlineUser[]
        }
        const sorted = sortAnnotationsByTime(payload.annotations)
        const maxTs = sorted.length > 0 ? sorted[sorted.length - 1].createdAt : Date.now()
        set({
          roomId: payload.roomId,
          roomName: payload.roomName,
          modelUrl: payload.modelUrl,
          annotations: sorted,
          onlineUsers: payload.users,
          lastAnnotationTimestamp: maxTs,
        })
        break
      }
      case 'annotation_add': {
        const annotation = msg.payload as Annotation
        if (msg.userId !== state.userId) {
          const exists = state.annotations.find((a) => a.id === annotation.id)
          if (!exists) {
            const updated = sortAnnotationsByTime([...state.annotations, annotation])
            set({
              annotations: updated,
              lastAnnotationTimestamp: Math.max(state.lastAnnotationTimestamp, annotation.createdAt),
            })
          }
        }
        break
      }
      case 'annotation_delete': {
        const { id, deletedAt } = msg.payload as { id: string; deletedAt: number }
        set((s) => ({
          annotations: s.annotations.map((a) =>
            a.id === id ? { ...a, deletedAt } : a
          ),
        }))
        break
      }
      case 'user_join': {
        const user = msg.payload as OnlineUser
        state.addOnlineUser(user)
        break
      }
      case 'user_leave': {
        const { id } = msg.payload as { id: string }
        state.removeOnlineUser(id)
        break
      }
      case 'cursor_move': {
        const { userId: uid, x, y } = msg.payload as { userId: string; x: number; y: number }
        set((s) => ({
          onlineUsers: s.onlineUsers.map((u) =>
            u.id === uid ? { ...u, cursor: { x, y } } : u
          ),
        }))
        break
      }
    }
  },

  setReplaying: (v) => set({ isReplaying: v }),
  setReplaySpeed: (s) => set({ replaySpeed: s }),
  setReplayTime: (t) => set({ replayTime: t }),
  setReplayRange: (start, end) => set({ replayStartTime: start, replayEndTime: end }),
  setReplayEvents: (events) => set({ replayEvents: events }),
}))
