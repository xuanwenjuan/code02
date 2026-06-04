import { create } from 'zustand'
import type { DocumentMeta, DocumentContent } from '@/lib/opfs'
import {
  initOPFS,
  loadAllMetas,
  loadDocumentFromOPFS,
  saveDocumentToOPFS,
  deleteDocumentFromOPFS,
  updateMetaSyncStatus,
  updateMeta,
} from '@/lib/opfs'
import { acquireDocumentLock } from '@/lib/locks'
import { broadcastChange, broadcastDeltaChange } from '@/lib/tab-sync'
import { syncDocument, addPendingOp, isOnline, pullRemoteChanges, forcePushDocument, fetchRemoteDoc, mergeAndPushDocument } from '@/lib/sync'
import { computeDiff } from '@/lib/diff'
import { saveOperationLog, deleteAllLogs, clearSyncedLogs } from '@/lib/oplogs'

interface DocumentsState {
  documents: DocumentMeta[]
  currentDoc: DocumentContent | null
  isLoading: boolean
  isLocked: boolean
  loadDocuments: () => Promise<void>
  loadDocument: (id: string) => Promise<void>
  saveCurrentDoc: (content: string, title?: string) => Promise<void>
  createDocument: (token: string) => Promise<string | null>
  removeDocument: (id: string, token: string) => Promise<void>
  setDocumentSyncStatus: (id: string, status: DocumentMeta['syncStatus']) => Promise<void>
  syncWithServer: (id: string, token: string) => Promise<{ success: boolean; conflict?: boolean; serverData?: any; mergedContent?: string }>
  mergeFromServer: (id: string, serverDoc: any) => Promise<void>
  forceResolveConflict: (id: string, token: string, strategy: 'local' | 'remote' | 'merge') => Promise<boolean>
}

export const useDocumentsStore = create<DocumentsState>((set, get) => ({
  documents: [],
  currentDoc: null,
  isLoading: false,
  isLocked: false,

  loadDocuments: async () => {
    set({ isLoading: true })
    await initOPFS()
    const metas = await loadAllMetas()
    set({ documents: metas, isLoading: false })
  },

  loadDocument: async (id: string) => {
    set({ isLoading: true })
    await initOPFS()
    const locked = await acquireDocumentLock(id, async () => {}, { timeout: 5000 })
    set({ isLocked: !locked })
    const doc = await loadDocumentFromOPFS(id)
    set({ currentDoc: doc, isLoading: false })
    await clearSyncedLogs(id)
  },

  saveCurrentDoc: async (content: string, title?: string) => {
    const { currentDoc } = get()
    if (!currentDoc) return

    const newTitle = title ?? currentDoc.title
    const diff = computeDiff(currentDoc.content, content)

    const updated: DocumentContent = {
      ...currentDoc,
      content,
      title: newTitle,
      version: currentDoc.version,
      updatedAt: Math.floor(Date.now() / 1000),
    }

    await acquireDocumentLock(currentDoc.id, async () => {
      await saveDocumentToOPFS(updated)
      if (diff.length > 0) {
        await saveOperationLog({
          id: crypto.randomUUID(),
          docId: currentDoc.id,
          version: currentDoc.version,
          timestamp: Date.now(),
          diff,
          synced: false,
          baseContent: currentDoc.content,
          newContent: content,
        })
      }
    })

    set({ currentDoc: updated })
    broadcastDeltaChange(updated.id, currentDoc.version, updated.version, diff, updated.title)

    const docs = get().documents
    const idx = docs.findIndex(d => d.id === updated.id)
    if (idx >= 0) {
      const newDocs = [...docs]
      newDocs[idx] = {
        ...newDocs[idx],
        title: updated.title,
        updatedAt: updated.updatedAt,
        syncStatus: 'pending' as const,
      }
      set({ documents: newDocs })
    }
  },

  createDocument: async (token: string) => {
    const id = crypto.randomUUID()
    const now = Math.floor(Date.now() / 1000)
    const doc: DocumentContent = {
      id,
      content: '',
      title: '未命名文档',
      version: 1,
      updatedAt: now,
    }
    await initOPFS()
    await saveDocumentToOPFS(doc)

    if (isOnline()) {
      try {
        const res = await fetch('/api/documents', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ title: doc.title, content: doc.content }),
        })
        if (res.ok) {
          const json = await res.json()
          if (json.data) {
            doc.version = json.data.version
            await saveDocumentToOPFS(doc)
            await updateMetaSyncStatus(id, 'synced')
          }
        } else {
          addPendingOp({ type: 'create', docId: id, data: { title: doc.title, content: doc.content }, timestamp: Date.now() })
        }
      } catch {
        addPendingOp({ type: 'create', docId: id, data: { title: doc.title, content: doc.content }, timestamp: Date.now() })
      }
    } else {
      addPendingOp({ type: 'create', docId: id, data: { title: doc.title, content: doc.content }, timestamp: Date.now() })
    }

    const docs = get().documents
    const meta: DocumentMeta = {
      id,
      title: doc.title,
      version: doc.version,
      createdAt: now,
      updatedAt: now,
      syncStatus: isOnline() ? 'synced' : 'pending',
    }
    set({ documents: [meta, ...docs] })
    return id
  },

  removeDocument: async (id: string, token: string) => {
    await deleteDocumentFromOPFS(id)
    await deleteAllLogs(id)
    if (isOnline()) {
      try {
        await fetch(`/api/documents/${id}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        })
      } catch {
        addPendingOp({ type: 'delete', docId: id, timestamp: Date.now() })
      }
    } else {
      addPendingOp({ type: 'delete', docId: id, timestamp: Date.now() })
    }
    const docs = get().documents.filter(d => d.id !== id)
    set({ documents: docs, currentDoc: null })
  },

  setDocumentSyncStatus: async (id: string, status: DocumentMeta['syncStatus']) => {
    await updateMetaSyncStatus(id, status)
    const docs = get().documents
    const idx = docs.findIndex(d => d.id === id)
    if (idx >= 0) {
      const newDocs = [...docs]
      newDocs[idx] = { ...newDocs[idx], syncStatus: status }
      set({ documents: newDocs })
    }
  },

  syncWithServer: async (id: string, token: string): Promise<{ success: boolean; conflict?: boolean; mergedContent?: string }> => {
    const doc = await loadDocumentFromOPFS(id)
    if (!doc) return { success: false, conflict: false }

    await get().setDocumentSyncStatus(id, 'pending')
    const result = await mergeAndPushDocument(token, id)

    if (result.success) {
      await get().setDocumentSyncStatus(id, 'synced')
      const updatedDoc = await loadDocumentFromOPFS(id)
      if (updatedDoc) {
        set({ currentDoc: updatedDoc })
      }
    } else if (result.conflict) {
      await get().setDocumentSyncStatus(id, 'conflict')
    }

    return result
  },

  mergeFromServer: async (id: string, serverDoc: any) => {
    const merged: DocumentContent = {
      id,
      content: serverDoc.content ?? '',
      title: serverDoc.title ?? '未命名文档',
      version: serverDoc.version ?? 1,
      updatedAt: Math.floor(Date.now() / 1000),
    }
    await saveDocumentToOPFS(merged)
    await updateMeta(id, {
      title: merged.title,
      version: merged.version,
      syncStatus: 'synced',
      updatedAt: merged.updatedAt,
    })

    const docs = get().documents
    const idx = docs.findIndex(d => d.id === id)
    if (idx >= 0) {
      const newDocs = [...docs]
      newDocs[idx] = { ...newDocs[idx], title: merged.title, version: merged.version, syncStatus: 'synced', updatedAt: merged.updatedAt }
      set({ documents: newDocs })
    }

    if (get().currentDoc?.id === id) {
      set({ currentDoc: merged })
    }
  },

  forceResolveConflict: async (id: string, token: string, strategy: 'local' | 'remote' | 'merge'): Promise<boolean> => {
    if (strategy === 'remote') {
      const remoteDoc = await fetchRemoteDoc(token, id)
      if (remoteDoc) {
        await get().mergeFromServer(id, remoteDoc)
        return true
      }
      return false
    } else if (strategy === 'local') {
      const result = await forcePushDocument(token, id)
      if (result.success) {
        await get().setDocumentSyncStatus(id, 'synced')
        const doc = await loadDocumentFromOPFS(id)
        if (doc) set({ currentDoc: doc })
        return true
      }
      return false
    } else {
      const result = await get().syncWithServer(id, token)
      return result.success ?? false
    }
  },
}))
