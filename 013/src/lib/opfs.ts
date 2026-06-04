export interface DocumentMeta {
  id: string
  title: string
  version: number
  createdAt: number
  updatedAt: number
  syncStatus: 'synced' | 'pending' | 'conflict'
}

export interface DocumentContent {
  id: string
  content: string
  title: string
  version: number
  updatedAt: number
}

const META_FILE = 'documents_meta.json'

let root: FileSystemDirectoryHandle | null = null

async function getRoot(): Promise<FileSystemDirectoryHandle> {
  if (!root) {
    root = await navigator.storage.getDirectory()
  }
  return root
}

export async function initOPFS(): Promise<void> {
  await getRoot()
}

export async function saveDocumentToOPFS(doc: DocumentContent): Promise<void> {
  const r = await getRoot()
  const fileHandle = await r.getFileHandle(`${doc.id}.json`, { create: true })
  const writable = await fileHandle.createWritable()
  await writable.write(JSON.stringify(doc))
  await writable.close()

  const metas = await loadAllMetas()
  const idx = metas.findIndex(m => m.id === doc.id)
  const meta: DocumentMeta = {
    id: doc.id,
    title: doc.title,
    version: doc.version,
    createdAt: idx >= 0 ? metas[idx].createdAt : Math.floor(Date.now() / 1000),
    updatedAt: Math.floor(Date.now() / 1000),
    syncStatus: 'pending',
  }
  if (idx >= 0) {
    metas[idx] = meta
  } else {
    metas.push(meta)
  }
  await saveAllMetas(metas)
}

export async function loadDocumentFromOPFS(id: string): Promise<DocumentContent | null> {
  try {
    const r = await getRoot()
    const fileHandle = await r.getFileHandle(`${id}.json`)
    const file = await fileHandle.getFile()
    const text = await file.text()
    return JSON.parse(text) as DocumentContent
  } catch {
    return null
  }
}

export async function deleteDocumentFromOPFS(id: string): Promise<void> {
  try {
    const r = await getRoot()
    await r.removeEntry(`${id}.json`)
  } catch {
    // file may not exist
  }
  const metas = await loadAllMetas()
  const filtered = metas.filter(m => m.id !== id)
  await saveAllMetas(filtered)
}

export async function loadAllMetas(): Promise<DocumentMeta[]> {
  try {
    const r = await getRoot()
    const fileHandle = await r.getFileHandle(META_FILE)
    const file = await fileHandle.getFile()
    const text = await file.text()
    return JSON.parse(text) as DocumentMeta[]
  } catch {
    return []
  }
}

async function saveAllMetas(metas: DocumentMeta[]): Promise<void> {
  const r = await getRoot()
  const fileHandle = await r.getFileHandle(META_FILE, { create: true })
  const writable = await fileHandle.createWritable()
  await writable.write(JSON.stringify(metas))
  await writable.close()
}

export async function updateMetaSyncStatus(
  id: string,
  status: DocumentMeta['syncStatus']
): Promise<void> {
  const metas = await loadAllMetas()
  const idx = metas.findIndex(m => m.id === id)
  if (idx >= 0) {
    metas[idx].syncStatus = status
    await saveAllMetas(metas)
  }
}

export async function updateMeta(id: string, updates: Partial<DocumentMeta>): Promise<void> {
  const metas = await loadAllMetas()
  const idx = metas.findIndex(m => m.id === id)
  if (idx >= 0) {
    metas[idx] = { ...metas[idx], ...updates }
    await saveAllMetas(metas)
  }
}
