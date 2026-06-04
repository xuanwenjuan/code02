export interface Vec3 {
  x: number
  y: number
  z: number
}

export type AnnotationType = 'arrow' | 'rect' | 'text'

export interface Annotation {
  id: string
  type: AnnotationType
  roomId: string
  userId: string
  userName: string
  position: Vec3
  endPosition?: Vec3
  text?: string
  color: string
  createdAt: number
  deletedAt?: number
}

export interface OnlineUser {
  id: string
  name: string
  cursor?: { x: number; y: number }
}

export interface RoomState {
  roomId: string
  roomName: string
  modelUrl: string
  annotations: Annotation[]
  users: OnlineUser[]
}

export type WSMessageType =
  | 'annotation_add'
  | 'annotation_delete'
  | 'cursor_move'
  | 'user_join'
  | 'user_leave'
  | 'sync_state'
  | 'pong'
  | 'batch'

export interface WSMessage {
  type: WSMessageType
  payload: unknown
  timestamp: number
  userId: string
  seq?: number
  id?: string
}

export interface BatchPayload {
  messages: WSMessage[]
  batchId: number
}

export interface TimelineEvent {
  timestamp: number
  type: 'add' | 'delete'
  annotation: Annotation
}

export type ToolType = 'select' | 'arrow' | 'rect' | 'text' | 'delete'

export type ReplaySpeed = 0.5 | 1 | 2 | 4

export interface CollabState {
  roomId: string
  userId: string
  userName: string
  connected: boolean
  latency: number
  activeTool: ToolType
  onlineUsers: OnlineUser[]
  annotations: Annotation[]
  isReplaying: boolean
}
