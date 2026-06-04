import { computeDiff, mergeContent, mergeOps, applyDiff, areDiffsCompatible } from './diff'
import type { DiffOp } from './diff'
import { loadOperationLogs, markLogsSynced } from './oplogs'
import { loadDocumentFromOPFS, saveDocumentToOPFS, updateMeta } from './opfs'

export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'error' | 'conflict'

interface PendingOp {
  type: 'update' | 'create' | 'delete'
  docId: string
  data?: any
  timestamp: number
}

const PENDING_KEY = 'opfs_pending_ops'
const SYNC_LOCK_KEY = 'opfs_sync_lock'

let ws: WebSocket | null = null
let statusListeners: ((status: SyncStatus) => void)[] = []
let currentStatus: SyncStatus = 'idle'

function notifyStatus(status: SyncStatus) {
  currentStatus = status
  for (const listener of statusListeners) {
    listener(status)
  }
}

export function getSyncStatus(): SyncStatus {
  return currentStatus
}

export function onSyncStatusChange(listener: (status: SyncStatus) => void): () => void {
  statusListeners.push(listener)
  return () => {
    statusListeners = statusListeners.filter(l => l !== listener)
  }
}

export function isOnline(): boolean {
  return navigator.onLine
}

export function getPendingOps(): PendingOp[] {
  try {
    const raw = localStorage.getItem(PENDING_KEY)
    return raw ? JSON.parse(raw) : []
  } catch {
    return []
  }
}

function savePendingOps(ops: PendingOp[]): void {
  localStorage.setItem(PENDING_KEY, JSON.stringify(ops))
}

export function addPendingOp(op: PendingOp): void {
  const ops = getPendingOps()
  const existingIdx = ops.findIndex(o => o.docId === op.docId && o.type === op.type)
  if (existingIdx >= 0) {
    ops[existingIdx] = op
  } else {
    ops.push(op)
  }
  savePendingOps(ops)
}

export function removePendingOp(docId: string, type?: string): void {
  let ops = getPendingOps()
  if (type) {
    ops = ops.filter(o => !(o.docId === docId && o.type === type))
  } else {
    ops = ops.filter(o => o.docId !== docId)
  }
  savePendingOps(ops)
}

async function acquireSyncLock(): Promise<boolean> {
  try {
    const lockId = `${SYNC_LOCK_KEY}_${Date.now()}`
    localStorage.setItem(SYNC_LOCK_KEY, lockId)
    await new Promise(resolve => setTimeout(resolve, 50))
    return localStorage.getItem(SYNC_LOCK_KEY) === lockId
  } catch {
    return false
  }
}

function releaseSyncLock(): void {
  try {
    localStorage.removeItem(SYNC_LOCK_KEY)
  } catch {
    // ignore
  }
}

export async function fetchRemoteDoc(token: string, docId: string): Promise<any | null> {
  try {
    const res = await fetch(`/api/documents/${docId}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!res.ok) return null
    const json = await res.json()
    return json.data || null
  } catch {
    return null
  }
}

async function pushDoc(
  token: string,
  docId: string,
  data: { title: string; content: string; version: number }
): Promise<{ success: boolean; conflict?: boolean; serverData?: any; data?: any }> {
  try {
    const res = await fetch(`/api/documents/${docId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })
    if (res.status === 409) {
      const json = await res.json()
      return { success: false, conflict: true, serverData: json.data }
    }
    if (res.ok) {
      const json = await res.json()
      return { success: true, data: json.data }
    }
    return { success: false }
  } catch {
    return { success: false }
  }
}

async function pushDelta(
  token: string,
  docId: string,
  diff: DiffOp[],
  baseVersion: number,
  title?: string
): Promise<{ success: boolean; conflict?: boolean; data?: any; deltas?: any[] }> {
  try {
    const res = await fetch(`/api/documents/${docId}/delta`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ diff, baseVersion, title }),
    })
    if (res.status === 409) {
      const json = await res.json()
      return { success: false, conflict: true, deltas: json.data?.deltas }
    }
    if (res.ok) {
      const json = await res.json()
      return { success: true, data: json.data }
    }
    return { success: false }
  } catch {
    return { success: false }
  }
}

async function pullDeltas(
  token: string,
  docId: string,
  sinceVersion: number
): Promise<{ deltas: any[]; currentVersion: number } | null> {
  try {
    const res = await fetch(`/api/documents/${docId}/delta?since=${sinceVersion}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!res.ok) return null
    const json = await res.json()
    return json.data || null
  } catch {
    return null
  }
}

async function applyRemoteDeltasToLocal(localDoc: any, deltas: any[]): Promise<string | null> {
  if (!deltas || deltas.length === 0) return localDoc.content

  let content = localDoc.content
  const sortedDeltas = [...deltas].sort((a, b) => a.fromVersion - b.fromVersion)

  for (const delta of sortedDeltas) {
    content = applyDiff(content, delta.diff)
  }

  return content
}

export async function pushIncrementalChanges(
  token: string,
  docId: string
): Promise<{ success: boolean; conflict?: boolean; mergedContent?: string; newVersion?: number }> {
  const localDoc = await loadDocumentFromOPFS(docId)
  if (!localDoc) return { success: false }

  const localLogs = await loadOperationLogs(docId)
  if (localLogs.length === 0) {
    return { success: true }
  }

  const mergedDiff: DiffOp[] = []
  for (const log of localLogs) {
    mergedDiff.push(...log.diff)
  }

  const result = await pushDelta(token, docId, mergedDiff, localDoc.version, localDoc.title)

  if (result.success && result.data) {
    await saveDocumentToOPFS({
      ...localDoc,
      version: result.data.version,
    })
    await updateMeta(docId, {
      version: result.data.version,
      syncStatus: 'synced',
      updatedAt: result.data.updatedAt,
    })
    await markLogsSynced(docId, result.data.version)
    return { success: true, newVersion: result.data.version }
  }

  if (result.conflict) {
    const remoteDoc = await fetchRemoteDoc(token, docId)
    if (!remoteDoc) return { success: false, conflict: true }

    return handleConflict(token, docId, localDoc, remoteDoc)
  }

  return { success: false }
}

export async function pullIncrementalChanges(
  token: string,
  docId: string
): Promise<{ success: boolean; updatedContent?: string; newVersion?: number }> {
  const localDoc = await loadDocumentFromOPFS(docId)
  if (!localDoc) return { success: false }

  const deltaData = await pullDeltas(token, docId, localDoc.version)
  if (!deltaData || deltaData.deltas.length === 0) {
    if (deltaData && deltaData.currentVersion === localDoc.version) {
      await updateMeta(docId, { syncStatus: 'synced' })
    }
    return { success: true, newVersion: localDoc.version }
  }

  const updatedContent = await applyRemoteDeltasToLocal(localDoc, deltaData.deltas)
  if (updatedContent === null) {
    return { success: false }
  }

  const newVersion = deltaData.currentVersion
  await saveDocumentToOPFS({
    ...localDoc,
    content: updatedContent,
    version: newVersion,
  })
  await updateMeta(docId, {
    version: newVersion,
    syncStatus: 'synced',
    updatedAt: Math.floor(Date.now() / 1000),
  })
  await markLogsSynced(docId, newVersion)

  return { success: true, updatedContent, newVersion }
}

export async function mergeAndPushDocument(
  token: string,
  docId: string,
  options?: { force?: boolean }
): Promise<{ success: boolean; conflict?: boolean; mergedContent?: string }> {
  if (!isOnline()) {
    return { success: false }
  }

  const gotLock = await acquireSyncLock()
  if (!gotLock) {
    return { success: false }
  }

  try {
    const localDoc = await loadDocumentFromOPFS(docId)
    if (!localDoc) {
      return { success: false }
    }

    notifyStatus('syncing')

    const localLogs = await loadOperationLogs(docId)
    const hasLocalChanges = localLogs.length > 0

    if (!hasLocalChanges && !options?.force) {
      const pullResult = await pullIncrementalChanges(token, docId)
      if (pullResult.success) {
        notifyStatus('idle')
        return { success: true, mergedContent: pullResult.updatedContent }
      }
    }

    if (hasLocalChanges) {
      const pullResult = await pullIncrementalChanges(token, docId)
      if (pullResult.success && pullResult.updatedContent !== undefined) {
        const localLogsAfterPull = await loadOperationLogs(docId)
        if (localLogsAfterPull.length === 0) {
          notifyStatus('idle')
          return { success: true, mergedContent: pullResult.updatedContent }
        }
      }
    }

    const remoteDoc = await fetchRemoteDoc(token, docId)
    if (!remoteDoc) {
      const pushResult = await pushDoc(token, docId, {
        title: localDoc.title,
        content: localDoc.content,
        version: localDoc.version,
      })
      if (pushResult.success && pushResult.data) {
        await saveDocumentToOPFS({
          ...localDoc,
          version: pushResult.data.version,
        })
        await updateMeta(docId, {
          version: pushResult.data.version,
          syncStatus: 'synced',
          updatedAt: pushResult.data.updatedAt,
        })
        await markLogsSynced(docId, localDoc.version)
        notifyStatus('idle')
        return { success: true }
      }
      notifyStatus('error')
      return { success: false, conflict: pushResult.conflict }
    }

    if (remoteDoc.version === localDoc.version && !options?.force) {
      if (hasLocalChanges) {
        const deltaResult = await pushDelta(token, docId, localLogs.flatMap(l => l.diff), localDoc.version, localDoc.title)
        if (deltaResult.success && deltaResult.data) {
          await saveDocumentToOPFS({
            ...localDoc,
            version: deltaResult.data.version,
          })
          await updateMeta(docId, {
            version: deltaResult.data.version,
            syncStatus: 'synced',
            updatedAt: deltaResult.data.updatedAt,
          })
          await markLogsSynced(docId, deltaResult.data.version)
          notifyStatus('idle')
          return { success: true }
        }
        if (deltaResult.conflict) {
          return handleConflict(token, docId, localDoc, remoteDoc)
        }
      }
      await updateMeta(docId, { syncStatus: 'synced' })
      await markLogsSynced(docId, localDoc.version)
      notifyStatus('idle')
      return { success: true }
    }

    if (remoteDoc.version > localDoc.version) {
      if (hasLocalChanges) {
        const compatible = areDiffsCompatible(remoteDoc.content, localLogs.flatMap(l => l.diff))
        if (compatible) {
          const deltaResult = await pushDelta(token, docId, localLogs.flatMap(l => l.diff), remoteDoc.version, localDoc.title)
          if (deltaResult.success && deltaResult.data) {
            const merged = applyDiff(remoteDoc.content, localLogs.flatMap(l => l.diff))
            await saveDocumentToOPFS({
              ...localDoc,
              content: merged,
              version: deltaResult.data.version,
            })
            await updateMeta(docId, {
              version: deltaResult.data.version,
              syncStatus: 'synced',
              updatedAt: deltaResult.data.updatedAt,
            })
            await markLogsSynced(docId, deltaResult.data.version)
            notifyStatus('idle')
            return { success: true, mergedContent: merged }
          }
          if (deltaResult.conflict && deltaResult.deltas && deltaResult.deltas.length > 0) {
            let localContent = localDoc.content
            for (const delta of deltaResult.deltas.sort((a: any, b: any) => a.fromVersion - b.fromVersion)) {
              localContent = applyDiff(localContent, delta.diff)
            }
            const newLocalDoc = { ...localDoc, content: localContent, version: deltaResult.deltas[deltaResult.deltas.length - 1].toVersion }
            await saveDocumentToOPFS(newLocalDoc)
            return handleConflict(token, docId, newLocalDoc, { ...remoteDoc, content: localContent, version: newLocalDoc.version })
          }
        }
      } else {
        const pullResult = await pullIncrementalChanges(token, docId)
        if (pullResult.success) {
          notifyStatus('idle')
          return { success: true, mergedContent: pullResult.updatedContent }
        }
      }
      return handleConflict(token, docId, localDoc, remoteDoc)
    }

    if (options?.force) {
      const pushResult = await pushDoc(token, docId, {
        title: localDoc.title,
        content: localDoc.content,
        version: remoteDoc.version,
      })
      if (pushResult.success && pushResult.data) {
        await saveDocumentToOPFS({
          ...localDoc,
          version: pushResult.data.version,
        })
        await updateMeta(docId, {
          version: pushResult.data.version,
          syncStatus: 'synced',
          updatedAt: pushResult.data.updatedAt,
        })
        await markLogsSynced(docId, localDoc.version)
        notifyStatus('idle')
        return { success: true, mergedContent: pushResult.data.content }
      }
      if (pushResult.conflict) {
        return handleConflict(token, docId, localDoc, pushResult.serverData)
      }
    }

    return handleConflict(token, docId, localDoc, remoteDoc)
  } finally {
    releaseSyncLock()
  }
}

async function handleConflict(
  token: string,
  docId: string,
  localDoc: any,
  remoteDoc: any
): Promise<{ success: boolean; conflict?: boolean; mergedContent?: string }> {
  const localLogs = await loadOperationLogs(docId)

  if (localLogs.length > 0) {
    const merged = mergeOps(remoteDoc.content, localLogs)
    const compatible = areDiffsCompatible(remoteDoc.content, localLogs.flatMap(l => l.diff))

    if (compatible) {
      const deltaResult = await pushDelta(token, docId, localLogs.flatMap(l => l.diff), remoteDoc.version, localDoc.title)
      if (deltaResult.success && deltaResult.data) {
        await saveDocumentToOPFS({
          ...localDoc,
          content: merged,
          version: deltaResult.data.version,
        })
        await updateMeta(docId, {
          version: deltaResult.data.version,
          syncStatus: 'synced',
          updatedAt: deltaResult.data.updatedAt,
        })
        await markLogsSynced(docId, deltaResult.data.version)
        notifyStatus('idle')
        return { success: true, mergedContent: merged }
      }
    }

    const pushResult = await pushDoc(token, docId, {
      title: localDoc.title,
      content: merged,
      version: remoteDoc.version,
    })
    if (pushResult.success && pushResult.data) {
      await saveDocumentToOPFS({
        ...localDoc,
        content: merged,
        version: pushResult.data.version,
      })
      await updateMeta(docId, {
        version: pushResult.data.version,
        syncStatus: 'synced',
        updatedAt: pushResult.data.updatedAt,
      })
      await markLogsSynced(docId, pushResult.data.version)
      notifyStatus('idle')
      return { success: true, mergedContent: merged }
    }
  }

  const localLogsMap = new Map<string, string>()
  let baseContent = remoteDoc.content
  for (const log of localLogs) {
    baseContent = log.baseContent
    localLogsMap.set(log.baseContent, log.newContent)
  }

  const autoMerged = mergeContent(
    baseContent,
    remoteDoc.content,
    localDoc.content
  )

  if (autoMerged.includes('--- 远程版本 ---')) {
    notifyStatus('conflict')
    return { success: false, conflict: true }
  }

  const pushResult = await pushDoc(token, docId, {
    title: localDoc.title,
    content: autoMerged,
    version: remoteDoc.version,
  })
  if (pushResult.success && pushResult.data) {
    await saveDocumentToOPFS({
      ...localDoc,
      content: autoMerged,
      version: pushResult.data.version,
    })
    await updateMeta(docId, {
      version: pushResult.data.version,
      syncStatus: 'synced',
      updatedAt: pushResult.data.updatedAt,
    })
    await markLogsSynced(docId, pushResult.data.version)
    notifyStatus('idle')
    return { success: true, mergedContent: autoMerged }
  }

  notifyStatus('conflict')
  return { success: false, conflict: true }
}

export async function pushPendingChanges(token: string): Promise<void> {
  if (!isOnline()) return

  const ops = getPendingOps()
  if (ops.length === 0) return

  notifyStatus('syncing')

  const sortedOps = [...ops].sort((a, b) => a.timestamp - b.timestamp)

  for (const op of sortedOps) {
    try {
      if (op.type === 'delete') {
        const res = await fetch(`/api/documents/${op.docId}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        })
        if (res.ok) removePendingOp(op.docId, 'delete')
      } else if (op.type === 'create') {
        const res = await fetch('/api/documents', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(op.data),
        })
        if (res.ok) {
          removePendingOp(op.docId, 'create')
        }
      } else if (op.type === 'update') {
        const result = await mergeAndPushDocument(token, op.docId)
        if (result.success || result.conflict) {
          removePendingOp(op.docId, 'update')
        }
      }
    } catch {
      notifyStatus('error')
      return
    }
  }

  notifyStatus('idle')
}

export async function pullRemoteChanges(token: string): Promise<any[]> {
  if (!isOnline()) return []

  notifyStatus('syncing')
  try {
    const res = await fetch('/api/documents', {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!res.ok) {
      notifyStatus('error')
      return []
    }
    const json = await res.json()
    notifyStatus('idle')
    return json.data || []
  } catch {
    notifyStatus('error')
    return []
  }
}

export async function syncDocument(
  token: string,
  docId: string,
  data: { title: string; content: string; version: number }
): Promise<{ success: boolean; conflict?: boolean; serverData?: any; mergedContent?: string }> {
  if (!isOnline()) {
    addPendingOp({ type: 'update', docId, data, timestamp: Date.now() })
    notifyStatus('offline')
    return { success: false }
  }

  const result = await mergeAndPushDocument(token, docId)

  if (result.conflict) {
    const remoteDoc = await fetchRemoteDoc(token, docId)
    return { success: false, conflict: true, serverData: remoteDoc, mergedContent: result.mergedContent }
  }

  return result
}

export async function forcePushDocument(
  token: string,
  docId: string
): Promise<{ success: boolean; mergedContent?: string }> {
  return mergeAndPushDocument(token, docId, { force: true })
}

export function connectWebSocket(token: string): void {
  if (ws && ws.readyState === WebSocket.OPEN) return

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  const wsUrl = `${protocol}//${window.location.host}/ws`
  ws = new WebSocket(wsUrl)

  ws.onopen = () => {
    ws!.send(JSON.stringify({ type: 'auth', token }))
  }

  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data)
      if (msg.type === 'doc_updated' || msg.type === 'doc_delta' || msg.type === 'doc_deleted') {
        window.dispatchEvent(new CustomEvent('ws-message', { detail: msg }))
      }
    } catch {
      // ignore
    }
  }

  ws.onclose = () => {
    setTimeout(() => {
      if (token) connectWebSocket(token)
    }, 3000)
  }

  ws.onerror = () => {
    ws?.close()
  }
}

export function disconnectWebSocket(): void {
  if (ws) {
    ws.onclose = null
    ws.close()
    ws = null
  }
}

export function sendWsMessage(msg: object): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg))
  }
}

export function sendDeltaWsMessage(docId: string, fromVersion: number, toVersion: number, diff: DiffOp[]): void {
  sendWsMessage({
    type: 'doc_delta',
    payload: { docId, fromVersion, toVersion, diff },
  })
}
