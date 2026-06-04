import type { OperationLog } from './diff'

const OPS_DIR = 'ops_logs'

let root: FileSystemDirectoryHandle | null = null

async function getRoot(): Promise<FileSystemDirectoryHandle> {
  if (!root) {
    root = await navigator.storage.getDirectory()
  }
  return root
}

async function getOpsDir(): Promise<FileSystemDirectoryHandle> {
  const r = await getRoot()
  return await r.getDirectoryHandle(OPS_DIR, { create: true })
}

export async function saveOperationLog(log: OperationLog): Promise<void> {
  const dir = await getOpsDir()
  const fileHandle = await dir.getFileHandle(`${log.docId}_${log.id}.json`, { create: true })
  const writable = await fileHandle.createWritable()
  await writable.write(JSON.stringify(log))
  await writable.close()
}

export async function loadOperationLogs(docId: string): Promise<OperationLog[]> {
  try {
    const dir = await getOpsDir()
    const logs: OperationLog[] = []
    const dirAsAny = dir as any
    for await (const [name, handle] of dirAsAny.entries()) {
      if (handle.kind === 'file' && name.startsWith(`${docId}_`)) {
        try {
          const file = await handle.getFile()
          const text = await file.text()
          const log = JSON.parse(text) as OperationLog
          if (!log.synced) {
            logs.push(log)
          }
        } catch {
          // ignore corrupted logs
        }
      }
    }
    return logs.sort((a, b) => a.timestamp - b.timestamp)
  } catch {
    return []
  }
}

export async function markLogsSynced(docId: string, beforeVersion: number): Promise<void> {
  try {
    const dir = await getOpsDir()
    const dirAsAny = dir as any
    for await (const [name, handle] of dirAsAny.entries()) {
      if (handle.kind === 'file' && name.startsWith(`${docId}_`)) {
        try {
          const file = await handle.getFile()
          const text = await file.text()
          const log = JSON.parse(text) as OperationLog
          if (log.version <= beforeVersion) {
            log.synced = true
            const writable = await handle.createWritable()
            await writable.write(JSON.stringify(log))
            await writable.close()
          }
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }
}

export async function clearSyncedLogs(docId: string): Promise<void> {
  try {
    const dir = await getOpsDir()
    const dirAsAny = dir as any
    for await (const [name, handle] of dirAsAny.entries()) {
      if (handle.kind === 'file' && name.startsWith(`${docId}_`)) {
        try {
          const file = await handle.getFile()
          const text = await file.text()
          const log = JSON.parse(text) as OperationLog
          if (log.synced) {
            await dir.removeEntry(name)
          }
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }
}

export async function deleteAllLogs(docId: string): Promise<void> {
  try {
    const dir = await getOpsDir()
    const dirAsAny = dir as any
    for await (const [name, handle] of dirAsAny.entries()) {
      if (handle.kind === 'file' && name.startsWith(`${docId}_`)) {
        await dir.removeEntry(name)
      }
    }
  } catch {
    // ignore
  }
}

export async function saveDocumentVersion(docId: string, version: number, content: string): Promise<void> {
  const r = await getRoot()
  const dir = await r.getDirectoryHandle('versions', { create: true })
  const fileHandle = await dir.getFileHandle(`${docId}_v${version}.json`, { create: true })
  const writable = await fileHandle.createWritable()
  await writable.write(JSON.stringify({ content, timestamp: Date.now() }))
  await writable.close()
}

export async function loadDocumentVersion(docId: string, version: number): Promise<string | null> {
  try {
    const r = await getRoot()
    const dir = await r.getDirectoryHandle('versions', { create: false })
    const fileHandle = await dir.getFileHandle(`${docId}_v${version}.json`)
    const file = await fileHandle.getFile()
    const text = await file.text()
    const data = JSON.parse(text)
    return data.content
  } catch {
    return null
  }
}
