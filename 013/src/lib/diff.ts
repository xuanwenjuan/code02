export interface DiffOp {
  type: 'insert' | 'delete' | 'replace'
  start: number
  end?: number
  text?: string
  oldText?: string
}

export interface OperationLog {
  id: string
  docId: string
  version: number
  timestamp: number
  diff: DiffOp[]
  synced: boolean
  baseContent: string
  newContent: string
}

export function computeDiff(oldStr: string, newStr: string): DiffOp[] {
  if (oldStr === newStr) return []

  let start = 0
  const oldLen = oldStr.length
  const newLen = newStr.length
  const minLen = Math.min(oldLen, newLen)

  while (start < minLen && oldStr[start] === newStr[start]) {
    start++
  }

  let endOld = oldLen - 1
  let endNew = newLen - 1
  while (endOld > start && endNew > start && oldStr[endOld] === newStr[endNew]) {
    endOld--
    endNew--
  }

  const ops: DiffOp[] = []

  const deleted = oldStr.slice(start, endOld + 1)
  const inserted = newStr.slice(start, endNew + 1)

  if (deleted && inserted) {
    ops.push({
      type: 'replace',
      start,
      end: endOld,
      oldText: deleted,
      text: inserted,
    })
  } else if (deleted) {
    ops.push({
      type: 'delete',
      start,
      end: endOld,
      oldText: deleted,
    })
  } else if (inserted) {
    ops.push({
      type: 'insert',
      start,
      text: inserted,
    })
  }

  return ops
}

export function applyDiff(content: string, ops: DiffOp[]): string {
  let result = content
  const sortedOps = [...ops].sort((a, b) => b.start - a.start)

  for (const op of sortedOps) {
    if (op.type === 'insert' && op.text) {
      result = result.slice(0, op.start) + op.text + result.slice(op.start)
    } else if (op.type === 'delete' && op.end !== undefined) {
      result = result.slice(0, op.start) + result.slice(op.end + 1)
    } else if (op.type === 'replace' && op.end !== undefined && op.text) {
      result = result.slice(0, op.start) + op.text + result.slice(op.end + 1)
    }
  }

  return result
}

export function mergeOps(remoteContent: string, localOps: OperationLog[]): string {
  let merged = remoteContent
  const sortedLogs = [...localOps].sort((a, b) => a.timestamp - b.timestamp)

  for (const log of sortedLogs) {
    if (log.synced) continue
    merged = applyDiff(merged, log.diff)
  }

  return merged
}

export function areDiffsCompatible(remoteContent: string, ops: DiffOp[]): boolean {
  for (const op of ops) {
    if (op.type === 'delete' || op.type === 'replace') {
      if (op.end !== undefined && op.oldText) {
        const actual = remoteContent.slice(op.start, op.end + 1)
        if (actual !== op.oldText) {
          return false
        }
      }
    }
  }
  return true
}

export function mergeContent(
  baseContent: string,
  remoteContent: string,
  localContent: string
): string {
  const localDiff = computeDiff(baseContent, localContent)
  const remoteDiff = computeDiff(baseContent, remoteContent)

  if (areDiffsCompatible(remoteContent, localDiff)) {
    return applyDiff(remoteContent, localDiff)
  }

  if (areDiffsCompatible(localContent, remoteDiff)) {
    return applyDiff(localContent, remoteDiff)
  }

  return `--- 远程版本 ---\n${remoteContent}\n\n--- 本地版本 ---\n${localContent}`
}
