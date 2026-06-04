import type { DiffOp } from './diff'

export interface RemoteChange {
  docId: string
  content?: string
  title: string
  version: number
  diff?: DiffOp[]
  fromVersion?: number
}

type ChangeHandler = (data: RemoteChange) => void

const CHANNEL_NAME = 'opfs-doc-sync'

let channel: BroadcastChannel | null = null
const handlers: ChangeHandler[] = []

export function initTabSync(): void {
  if (channel) return
  channel = new BroadcastChannel(CHANNEL_NAME)
  channel.onmessage = (event: MessageEvent) => {
    const data = event.data as RemoteChange
    for (const handler of handlers) {
      handler(data)
    }
  }
}

export function broadcastChange(doc: RemoteChange): void {
  if (!channel) initTabSync()
  channel!.postMessage(doc)
}

export function broadcastDeltaChange(docId: string, fromVersion: number, toVersion: number, diff: DiffOp[], title: string): void {
  broadcastChange({
    docId,
    title,
    version: toVersion,
    diff,
    fromVersion,
  })
}

export function onRemoteChange(handler: ChangeHandler): () => void {
  handlers.push(handler)
  return () => {
    const idx = handlers.indexOf(handler)
    if (idx >= 0) handlers.splice(idx, 1)
  }
}

export function destroyTabSync(): void {
  if (channel) {
    channel.close()
    channel = null
  }
  handlers.length = 0
}
