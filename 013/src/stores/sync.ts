import { create } from 'zustand'
import type { SyncStatus } from '@/lib/sync'
import { onSyncStatusChange, getSyncStatus, isOnline } from '@/lib/sync'

interface SyncState {
  status: SyncStatus
  isOnline: boolean
  lastSyncedAt: number | null
  setOnline: (online: boolean) => void
  setStatus: (status: SyncStatus) => void
  init: () => () => void
}

export const useSyncStore = create<SyncState>((set) => ({
  status: isOnline() ? 'idle' : 'offline',
  isOnline: isOnline(),
  lastSyncedAt: null,
  setOnline: (online: boolean) => set({ isOnline: online, status: online ? 'idle' : 'offline' }),
  setStatus: (status: SyncStatus) => {
    if (status === 'idle') {
      set({ status, lastSyncedAt: Date.now() })
    } else {
      set({ status })
    }
  },
  init: () => {
    const unsub = onSyncStatusChange((status) => {
      set({ status })
      if (status === 'idle') {
        set({ lastSyncedAt: Date.now() })
      }
    })

    const onLine = () => set({ isOnline: true, status: 'idle' })
    const offLine = () => set({ isOnline: false, status: 'offline' })
    window.addEventListener('online', onLine)
    window.addEventListener('offline', offLine)

    return () => {
      unsub()
      window.removeEventListener('online', onLine)
      window.removeEventListener('offline', offLine)
    }
  },
}))
