import { useEffect, useRef, useState, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useDocumentsStore } from '@/stores/documents'
import { useAuthStore } from '@/stores/auth'
import { useSyncStore } from '@/stores/sync'
import { acquireDocumentLock } from '@/lib/locks'
import { onRemoteChange, broadcastChange } from '@/lib/tab-sync'
import { applyDiff, computeDiff } from '@/lib/diff'
import { syncDocument, sendWsMessage, sendDeltaWsMessage, mergeAndPushDocument } from '@/lib/sync'
import { saveDocumentToOPFS, loadDocumentFromOPFS, updateMetaSyncStatus, updateMeta } from '@/lib/opfs'
import {
  ArrowLeft,
  Bold,
  Italic,
  Heading1,
  Heading2,
  List,
  ListOrdered,
  Save,
  Cloud,
  CloudOff,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Wifi,
  WifiOff,
  Merge,
  Sparkles,
} from 'lucide-react'

export default function Editor() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const token = useAuthStore((s) => s.token)
  const { currentDoc, loadDocument, saveCurrentDoc, syncWithServer, mergeFromServer, isLocked } = useDocumentsStore()
  const { isOnline, status } = useSyncStore()
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [showConflict, setShowConflict] = useState(false)
  const [serverData, setServerData] = useState<any>(null)
  const [lastSaved, setLastSaved] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (id) {
      loadDocument(id).then(() => {
        if (currentDoc) {
          setTitle(currentDoc.title)
          setContent(currentDoc.content)
        }
      })
    }
  }, [id])

  useEffect(() => {
    if (currentDoc) {
      setTitle(currentDoc.title)
      setContent(currentDoc.content)
    }
  }, [currentDoc?.id])

  const debouncedSave = useCallback((newContent: string, newTitle: string) => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(async () => {
      setSaving(true)
      const prevContent = currentDoc?.content || ''
      const prevVersion = currentDoc?.version || 1
      const diff = computeDiff(prevContent, newContent)
      await saveCurrentDoc(newContent, newTitle)
      setLastSaved(Date.now())
      setSaving(false)

      if (isOnline && token && id) {
        const result = await mergeAndPushDocument(token, id)
        if (result.conflict) {
          const doc = await loadDocumentFromOPFS(id)
          if (doc) {
            setServerData({
              content: result.mergedContent || doc.content,
              serverVersion: doc.version,
            })
            setShowConflict(true)
          }
        } else if (result.success) {
          const newVersion = result.mergedContent ? (prevVersion + 1) : prevVersion
          if (diff.length > 0) {
            sendDeltaWsMessage(id, prevVersion, newVersion, diff)
          } else {
            sendWsMessage({
              type: 'doc_updated',
              payload: { docId: id, version: newVersion },
            })
          }
        }
      }
    }, 800)
  }, [id, token, isOnline, currentDoc?.version, currentDoc?.content])

  useEffect(() => {
    if (!isOnline || !token) return
    let mounted = true

    const syncOnConnect = async () => {
      if (!id || !mounted) return
      await mergeAndPushDocument(token, id)
    }

    const timer = setTimeout(syncOnConnect, 1000)
    return () => {
      mounted = false
      clearTimeout(timer)
    }
  }, [isOnline, token, id])

  useEffect(() => {
    const unsub = onRemoteChange(async (data) => {
      if (data.docId === id) {
        if (data.diff && data.diff.length > 0) {
          setContent(prev => applyDiff(prev, data.diff!))
        } else if (data.content !== undefined) {
          setContent(data.content)
        }
        setTitle(data.title)
      }
    })
    return unsub
  }, [id])

  const handleContentChange = (val: string) => {
    setContent(val)
    debouncedSave(val, title)
  }

  const handleTitleChange = (val: string) => {
    setTitle(val)
    debouncedSave(content, val)
  }

  const insertMarkdown = (prefix: string, suffix: string = '') => {
    const textarea = textareaRef.current
    if (!textarea) return
    const start = textarea.selectionStart
    const end = textarea.selectionEnd
    const selected = content.substring(start, end)
    const newContent = content.substring(0, start) + prefix + selected + suffix + content.substring(end)
    setContent(newContent)
    debouncedSave(newContent, title)
    setTimeout(() => {
      textarea.selectionStart = start + prefix.length
      textarea.selectionEnd = start + prefix.length + selected.length
      textarea.focus()
    }, 0)
  }

  const handleResolveConflict = async (strategy: 'local' | 'remote' | 'merge') => {
    if (!id || !token) return
    setShowConflict(false)

    const { forceResolveConflict } = useDocumentsStore.getState()
    const success = await forceResolveConflict(id, token, strategy)
    if (success && strategy !== 'remote') {
      const updated = await loadDocumentFromOPFS(id)
      if (updated) {
        setContent(updated.content)
        setTitle(updated.title)
      }
    }
  }

  const formatLastSaved = () => {
    if (!lastSaved) return '未保存'
    const diff = Math.floor((Date.now() - lastSaved) / 1000)
    if (diff < 5) return '刚刚保存'
    if (diff < 60) return `${diff}秒前保存`
    return `${Math.floor(diff / 60)}分钟前保存`
  }

  const statusInfo = () => {
    if (!isOnline) return { icon: <WifiOff className="w-3.5 h-3.5" />, text: '离线编辑', color: 'text-amber-400', bg: 'bg-amber-400/10' }
    if (status === 'syncing' || saving) return { icon: <RefreshCw className="w-3.5 h-3.5 animate-spin" />, text: '同步中...', color: 'text-blue-400', bg: 'bg-blue-400/10' }
    if (status === 'conflict') return { icon: <AlertTriangle className="w-3.5 h-3.5" />, text: '版本冲突', color: 'text-red-400', bg: 'bg-red-400/10' }
    return { icon: <CheckCircle2 className="w-3.5 h-3.5" />, text: '已同步', color: 'text-emerald-400', bg: 'bg-emerald-400/10' }
  }

  const si = statusInfo()

  return (
    <div className="min-h-screen bg-slate-950 text-white flex flex-col">
      <header className="h-12 border-b border-white/5 flex items-center px-4 gap-3 bg-slate-950/90 backdrop-blur-md shrink-0">
        <button
          onClick={() => navigate('/')}
          className="p-1.5 hover:bg-white/5 rounded-lg transition-all"
        >
          <ArrowLeft className="w-4 h-4 text-slate-400" />
        </button>

        <input
          value={title}
          onChange={(e) => handleTitleChange(e.target.value)}
          className="flex-1 bg-transparent text-white font-medium text-sm focus:outline-none placeholder-slate-600"
          placeholder="文档标题"
        />

        <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs ${si.bg} ${si.color}`}>
          {si.icon}
          <span>{si.text}</span>
        </div>

        <div className="flex items-center gap-1 text-xs text-slate-500">
          {isOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
        </div>
      </header>

      <div className="h-10 border-b border-white/5 flex items-center px-4 gap-1 bg-slate-900/50 shrink-0">
        <button onClick={() => insertMarkdown('# ')} className="p-1.5 hover:bg-white/5 rounded transition-all" title="标题1">
          <Heading1 className="w-4 h-4 text-slate-400" />
        </button>
        <button onClick={() => insertMarkdown('## ')} className="p-1.5 hover:bg-white/5 rounded transition-all" title="标题2">
          <Heading2 className="w-4 h-4 text-slate-400" />
        </button>
        <div className="w-px h-4 bg-white/10 mx-1" />
        <button onClick={() => insertMarkdown('**', '**')} className="p-1.5 hover:bg-white/5 rounded transition-all" title="加粗">
          <Bold className="w-4 h-4 text-slate-400" />
        </button>
        <button onClick={() => insertMarkdown('*', '*')} className="p-1.5 hover:bg-white/5 rounded transition-all" title="斜体">
          <Italic className="w-4 h-4 text-slate-400" />
        </button>
        <div className="w-px h-4 bg-white/10 mx-1" />
        <button onClick={() => insertMarkdown('- ')} className="p-1.5 hover:bg-white/5 rounded transition-all" title="无序列表">
          <List className="w-4 h-4 text-slate-400" />
        </button>
        <button onClick={() => insertMarkdown('1. ')} className="p-1.5 hover:bg-white/5 rounded transition-all" title="有序列表">
          <ListOrdered className="w-4 h-4 text-slate-400" />
        </button>
      </div>

      <div className="flex-1 flex overflow-hidden">
        <div className="flex-1 flex flex-col">
          <textarea
            ref={textareaRef}
            value={content}
            onChange={(e) => handleContentChange(e.target.value)}
            className="flex-1 bg-transparent p-6 text-slate-200 font-mono text-sm leading-relaxed resize-none focus:outline-none"
            placeholder="开始书写... (支持Markdown语法)"
            spellCheck={false}
          />
        </div>

        <div className="w-1/2 border-l border-white/5 overflow-y-auto p-6 hidden lg:block">
          <div className="prose prose-invert prose-sm max-w-none">
            {content ? (
              <div className="text-slate-300 leading-relaxed whitespace-pre-wrap">
                {content.split('\n').map((line, i) => {
                  if (line.startsWith('# ')) return <h1 key={i} className="text-2xl font-bold text-white mt-4 mb-2">{line.slice(2)}</h1>
                  if (line.startsWith('## ')) return <h2 key={i} className="text-xl font-semibold text-white mt-3 mb-2">{line.slice(3)}</h2>
                  if (line.startsWith('- ')) return <div key={i} className="flex gap-2 ml-4"><span className="text-emerald-400">•</span><span>{line.slice(2)}</span></div>
                  if (/^\d+\.\s/.test(line)) return <div key={i} className="flex gap-2 ml-4"><span className="text-emerald-400">{line.match(/^(\d+)/)?.[1]}.</span><span>{line.replace(/^\d+\.\s/, '')}</span></div>
                  if (line.startsWith('**') && line.endsWith('**')) return <p key={i} className="font-bold">{line.slice(2, -2)}</p>
                  if (line.startsWith('*') && line.endsWith('*')) return <p key={i} className="italic">{line.slice(1, -1)}</p>
                  if (line === '') return <div key={i} className="h-3" />
                  return <p key={i}>{line}</p>
                })}
              </div>
            ) : (
              <p className="text-slate-600 italic">预览区域</p>
            )}
          </div>
        </div>
      </div>

      <footer className="h-8 border-t border-white/5 flex items-center px-4 gap-4 text-xs text-slate-500 bg-slate-950/90 shrink-0">
        <span>{formatLastSaved()}</span>
        {isLocked && (
          <span className="flex items-center gap-1 text-amber-400">
            <AlertTriangle className="w-3 h-3" />
            文档被其他标签页锁定
          </span>
        )}
        {id && (
          <span className="ml-auto">ID: {id.slice(0, 8)}...</span>
        )}
      </footer>

      {showConflict && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-slate-900 border border-white/10 rounded-xl p-6 max-w-lg w-full mx-4 shadow-2xl">
            <div className="flex items-center gap-2 mb-4">
              <AlertTriangle className="w-5 h-5 text-amber-400" />
              <h3 className="text-lg font-semibold">版本冲突</h3>
            </div>
            <p className="text-slate-400 text-sm mb-4">
              服务器上存在更新版本的文档。请选择如何处理。
            </p>
            <div className="grid grid-cols-2 gap-3 mb-4">
              <div className="border border-emerald-400/20 rounded-lg p-3">
                <p className="text-xs text-emerald-400 font-semibold mb-1">本地版本</p>
                <p className="text-xs text-slate-400 truncate">{content.slice(0, 80) || '空白文档'}</p>
              </div>
              <div className="border border-blue-400/20 rounded-lg p-3">
                <p className="text-xs text-blue-400 font-semibold mb-1">服务器版本</p>
                <p className="text-xs text-slate-400 truncate">{(serverData?.content || '').slice(0, 80) || '空白文档'}</p>
              </div>
            </div>
            <div className="bg-gradient-to-r from-emerald-500/10 to-blue-500/10 border border-emerald-400/20 rounded-lg p-3 mb-5">
              <div className="flex items-center gap-2 mb-1.5">
                <Sparkles className="w-4 h-4 text-emerald-400" />
                <p className="text-xs font-semibold text-emerald-300">智能合并（推荐）</p>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                系统将自动合并两个版本的增量变更。基于服务器最新版本，应用您的本地编辑操作。
              </p>
            </div>
            <div className="flex gap-2 justify-end flex-wrap">
              <button
                onClick={() => handleResolveConflict('remote')}
                className="px-3 py-1.5 text-sm bg-slate-700 hover:bg-slate-600 text-white rounded-lg transition-all"
              >
                使用服务器版本
              </button>
              <button
                onClick={() => handleResolveConflict('local')}
                className="px-3 py-1.5 text-sm bg-blue-500 hover:bg-blue-400 text-white rounded-lg transition-all"
              >
                保留本地版本
              </button>
              <button
                onClick={() => handleResolveConflict('merge')}
                className="px-3 py-1.5 text-sm bg-emerald-500 hover:bg-emerald-400 text-slate-900 font-semibold rounded-lg transition-all flex items-center gap-1.5"
              >
                <Merge className="w-3.5 h-3.5" />
                智能合并
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
