export async function acquireDocumentLock(
  docId: string,
  callback: () => Promise<void>,
  options?: { timeout?: number }
): Promise<boolean> {
  if (!navigator.locks) {
    await callback()
    return true
  }

  try {
    const result = await navigator.locks.request(
      `doc-lock-${docId}`,
      { mode: 'exclusive', signal: options?.timeout ? AbortSignal.timeout(options.timeout) : undefined },
      async () => {
        await callback()
      }
    )
    return true
  } catch (err: any) {
    if (err.name === 'AbortError' || err.name === 'TimeoutError') {
      return false
    }
    return false
  }
}

export async function isDocumentLocked(docId: string): Promise<boolean> {
  if (!navigator.locks) return false
  const state = await navigator.locks.query()
  return state.held.some(lock => lock.name === `doc-lock-${docId}`)
}

export async function waitForDocumentLock(
  docId: string,
  callback: () => Promise<void>,
  options?: { timeout?: number }
): Promise<boolean> {
  if (!navigator.locks) {
    await callback()
    return true
  }

  try {
    await navigator.locks.request(
      `doc-lock-${docId}`,
      { mode: 'exclusive', signal: options?.timeout ? AbortSignal.timeout(options.timeout) : undefined },
      async () => {
        await callback()
      }
    )
    return true
  } catch {
    return false
  }
}
