import { useEffect, useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useDocumentsStore } from '@/stores/documents'
import { useAuthStore } from '@/stores/auth'
import { useSyncStore } from '@/stores/sync'
import { pullRemoteChanges, connectWebSocket, disconnectWebSocket, pushPendingChanges, sendWsMessage } from '@/lib/sync'
import { initTabSync, onRemoteChange } from '@/lib/tab-sync'
import { initOPFS, saveDocumentToOPFS, updateMetaSyncStatus } from '@/lib/opfs'
import {
  Plus,
  FileText,
  Trash2,
  Search,
  Cloud,
  CloudOff,
  RefreshCw,
  LogOut,
  CheckCircle2,
  AlertTriangle,
  Clock,
} from 'lucide-react'

export default function Documents() {
  const navigate = useNavigate()
  const { documents, loadDocuments, createDocument, removeDocument, mergeFromServer } = useDocumentsStore()
  const token = useAuthStore((s) => s.token)
  const email = useAuthStore((s) => s.email)
  const logout = useAuthStore((s) => s.logout)
  const { isOnline, status } = useSyncStore()
  const [search, setSearch] = useState('')
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null)
  const [syncing, setSyncing] = useState(false)

  useEffect(() => {
    loadDocuments()
    if (token) {
      connectWebSocket(token)
      initTabSync()
      if (isOnline) {
        pullAndMerge()
      }
    }

    const unsub = onRemoteChange(async (data) => {
      await initOPFS()
      await saveDocumentToOPFS({
        id: data.docId,
        content: data.content,
        title: data.title,
        version: data.version,
        updatedAt: Math.floor(Date.now() / 1000),
      })
      await updateMetaSyncStatus(data.docId, 'synced')
      loadDocuments()
    })

    const handleWs = async (e: Event) => {
      const msg = (e as CustomEvent).detail
      if (msg.type === 'doc_updated') {
        if (token && isOnline) {
          try {
            const res = await fetch(`/api/documents/${msg.payload.docId}`, {
              headers: { Authorization: `Bearer ${token}` },
            })
            if (res.ok) {
              const json = await res.json()
              if (json.data) {
                await mergeFromServer(msg.payload.docId, json.data)
              }
            }
          } catch { /* ignore */ }
        }
        loadDocuments()
      } else if (msg.type === 'doc_deleted') {
        loadDocuments()
      }
    }
    window.addEventListener('ws-message', handleWs)

    return () => {
      unsub()
      disconnectWebSocket()
      window.removeEventListener('ws-message', handleWs)
    }
  }, [])

  const pullAndMerge = async () => {
    if (!token || !isOnline) return
    setSyncing(true)
    try {
      await pushPendingChanges(token)
      const remoteDocs = await pullRemoteChanges(token)
      await initOPFS()
      for (const doc of remoteDocs) {
        await saveDocumentToOPFS({
          id: doc.id,
          content: doc.content,
          title: doc.title,
          version: doc.version,
          updatedAt: doc.updatedAt,
        })
        await updateMetaSyncStatus(doc.id, 'synced')
      }
      loadDocuments()
    } catch { /* ignore */ } finally {
      setSyncing(false)
    }
  }

  const handleCreate = async () => {
    if (!token) return
    const id = await createDocument(token)
    if (id) navigate(`/doc/${id}`)
  }

  const handleDelete = async (id: string) => {
    if (!token) return
    await removeDocument(id, token)
    setDeleteConfirm(null)
    sendWsMessage({ type: 'doc_deleted', payload: { docId: id } })
  }

  const filteredDocs = useMemo(() => {
    if (!search) return documents
    const q = search.toLowerCase()
    return documents.filter(d => d.title.toLowerCase().includes(q))
  }, [documents, search])

  const syncIcon = (s: string) => {
    switch (s) {
      case 'synced': return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
      case 'pending': return <Clock className="w-3.5 h-3.5 text-amber-400" />
      case 'conflict': return <AlertTriangle className="w-3.5 h-3.5 text-red-400" />
      default: return <Clock className="w-3.5 h-3.5 text-slate-500" />
    }
  }

  const formatTime = (ts: number) => {
    const d = new Date(ts * 1000)
    const now = new Date()
    const diffMs = now.getTime() - d.getTime()
    const diffMins = Math.floor(diffMs / 60000)
    if (diffMins < 1) return '刚刚'
    if (diffMins < 60) return `${diffMins}分钟前`
    const diffHours = Math.floor(diffMins / 60)
    if (diffHours < 24) return `${diffHours}小时前`
    return d.toLocaleDateString('zh-CN')
  }

  return (
    <div className="min-h-screen bg-slate-950 text-white flex">
      <aside className="w-64 border-r border-white/5 flex flex-col bg-slate-950/80">
        <div className="p-5 border-b border-white/5">
          <div className="flex items-center gap-2.5 mb-4">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 flex items-center justify-center">
              <FileText className="w-4 h-4 text-emerald-400" />
            </div>
            <span className="font-bold text-lg tracking-tight">DocSync</span>
          </div>
          <button
            onClick={handleCreate}
            className="w-full py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-900 font-semibold rounded-lg transition-all flex items-center justify-center gap-2 text-sm shadow-lg shadow-emerald-500/20"
          >
            <Plus className="w-4 h-4" />
            新建文档
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索文档..."
              className="w-full pl-9 pr-3 py-2 bg-white/5 border border-white/5 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-400/50"
            />
          </div>

          <div className="mt-3 space-y-0.5">
            {filteredDocs.map(doc => (
              <div
                key={doc.id}
                className="group flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-white/5 cursor-pointer transition-all"
                onClick={() => navigate(`/doc/${doc.id}`)}
              >
                {syncIcon(doc.syncStatus)}
                <span className="text-sm text-slate-300 truncate flex-1">{doc.title}</span>
                <button
                  onClick={(e) => { e.stopPropagation(); setDeleteConfirm(doc.id) }}
                  className="opacity-0 group-hover:opacity-100 p-1 hover:bg-red-500/10 rounded transition-all"
                >
                  <Trash2 className="w-3.5 h-3.5 text-red-400" />
                </button>
              </div>
            ))}
            {filteredDocs.length === 0 && (
              <p className="text-xs text-slate-600 text-center py-4">
                {search ? '未找到匹配文档' : '暂无文档'}
              </p>
            )}
          </div>
        </div>

        <div className="p-4 border-t border-white/5">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              {isOnline ? (
                <>
                  <span className="w-2 h-2 bg-emerald-400 rounded-full animate-pulse" />
                  在线
                </>
              ) : (
                <>
                  <span className="w-2 h-2 bg-amber-400 rounded-full" />
                  离线
                </>
              )}
            </div>
            {isOnline && (
              <button
                onClick={pullAndMerge}
                disabled={syncing}
                className="text-xs text-slate-500 hover:text-emerald-400 transition-colors flex items-center gap-1"
              >
                <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} />
                同步
              </button>
            )}
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500 truncate">{email}</span>
            <button
              onClick={() => { logout(); navigate('/login') }}
              className="text-slate-500 hover:text-red-400 transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      <main className="flex-1 flex items-center justify-center">
        <div className="text-center max-w-lg px-4">
          <div className="w-20 h-20 mx-auto mb-6 rounded-2xl bg-gradient-to-br from-emerald-500/20 to-blue-500/20 flex items-center justify-center border border-white/5">
            {isOnline ? (
              <Cloud className="w-10 h-10 text-emerald-400/80" />
            ) : (
              <CloudOff className="w-10 h-10 text-amber-400/80" />
            )}
          </div>
          <h2 className="text-2xl font-bold mb-3 text-white">
            {isOnline ? '所有文档已同步' : '离线模式 — 编辑将本地保存'}
          </h2>
          <p className="text-slate-400 mb-6 text-sm leading-relaxed">
            {isOnline
              ? '您的文档已通过OPFS安全存储，多标签页自动同步。'
              : '离线时编辑的内容将在恢复连接后自动同步至服务器。'}
          </p>
          <button
            onClick={handleCreate}
            className="px-6 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-900 font-semibold rounded-lg transition-all shadow-lg shadow-emerald-500/20"
          >
            创建新文档
          </button>
        </div>
      </main>

      {deleteConfirm && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-slate-900 border border-white/10 rounded-xl p-6 max-w-sm w-full mx-4 shadow-2xl">
            <h3 className="text-lg font-semibold mb-2">确认删除</h3>
            <p className="text-slate-400 text-sm mb-6">此操作将删除本地和远程文档，无法恢复。</p>
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => setDeleteConfirm(null)}
                className="px-4 py-2 text-sm text-slate-400 hover:text-white rounded-lg hover:bg-white/5 transition-all"
              >
                取消
              </button>
              <button
                onClick={() => handleDelete(deleteConfirm)}
                className="px-4 py-2 text-sm bg-red-500 hover:bg-red-400 text-white rounded-lg transition-all"
              >
                删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
