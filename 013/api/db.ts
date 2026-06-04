import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const DB_PATH = path.join(__dirname, '..', 'data', 'db.json')

interface User {
  id: string
  email: string
  passwordHash: string
  createdAt: number
}

interface DiffOp {
  type: 'insert' | 'delete' | 'replace'
  start: number
  end?: number
  text?: string
  oldText?: string
}

interface DeltaRecord {
  id: string
  docId: string
  fromVersion: number
  toVersion: number
  diff: DiffOp[]
  timestamp: number
}

interface Document {
  id: string
  userId: string
  title: string
  content: string
  version: number
  createdAt: number
  updatedAt: number
}

interface DB {
  users: User[]
  documents: Document[]
  deltas: DeltaRecord[]
}

function readDB(): DB {
  try {
    const dir = path.dirname(DB_PATH)
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true })
    }
    if (!fs.existsSync(DB_PATH)) {
      const initial: DB = { users: [], documents: [], deltas: [] }
      fs.writeFileSync(DB_PATH, JSON.stringify(initial, null, 2))
      return initial
    }
    const data = fs.readFileSync(DB_PATH, 'utf-8')
    const parsed = JSON.parse(data)
    if (!parsed.deltas) {
      parsed.deltas = []
    }
    return parsed
  } catch {
    return { users: [], documents: [], deltas: [] }
  }
}

function writeDB(db: DB): void {
  const dir = path.dirname(DB_PATH)
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2))
}

export function findUserByEmail(email: string): User | undefined {
  const db = readDB()
  return db.users.find(u => u.email === email)
}

export function findUserById(id: string): User | undefined {
  const db = readDB()
  return db.users.find(u => u.id === id)
}

export function createUser(user: User): User {
  const db = readDB()
  db.users.push(user)
  writeDB(db)
  return user
}

export function getDocumentsByUserId(userId: string): Document[] {
  const db = readDB()
  return db.documents.filter(d => d.userId === userId)
}

export function getDocumentById(id: string): Document | undefined {
  const db = readDB()
  return db.documents.find(d => d.id === id)
}

export function createDocument(doc: Document): Document {
  const db = readDB()
  db.documents.push(doc)
  writeDB(db)
  return doc
}

export function updateDocument(id: string, updates: Partial<Document>): Document | null {
  const db = readDB()
  const idx = db.documents.findIndex(d => d.id === id)
  if (idx === -1) return null
  db.documents[idx] = { ...db.documents[idx], ...updates, id }
  writeDB(db)
  return db.documents[idx]
}

export function deleteDocument(id: string): boolean {
  const db = readDB()
  const idx = db.documents.findIndex(d => d.id === id)
  if (idx === -1) return false
  db.documents.splice(idx, 1)
  db.deltas = db.deltas.filter(d => d.docId !== id)
  writeDB(db)
  return true
}

export function saveDelta(delta: DeltaRecord): void {
  const db = readDB()
  db.deltas.push(delta)
  writeDB(db)
}

export function getDeltas(docId: string, sinceVersion: number): DeltaRecord[] {
  const db = readDB()
  return db.deltas
    .filter(d => d.docId === docId && d.fromVersion >= sinceVersion)
    .sort((a, b) => a.fromVersion - b.fromVersion)
}

export function applyDeltaToDocument(docId: string, diff: DiffOp[]): { success: boolean; doc?: Document; error?: string } {
  const db = readDB()
  const docIdx = db.documents.findIndex(d => d.id === docId)
  if (docIdx === -1) return { success: false, error: '文档不存在' }

  const doc = db.documents[docIdx]
  let content = doc.content

  const sortedOps = [...diff].sort((a, b) => b.start - a.start)
  for (const op of sortedOps) {
    if (op.type === 'delete' || op.type === 'replace') {
      if (op.end !== undefined && op.oldText) {
        const actual = content.slice(op.start, op.end + 1)
        if (actual !== op.oldText) {
          return { success: false, error: '增量变更无法应用于当前内容' }
        }
      }
    }
  }

  for (const op of sortedOps) {
    if (op.type === 'insert' && op.text) {
      content = content.slice(0, op.start) + op.text + content.slice(op.start)
    } else if (op.type === 'delete' && op.end !== undefined) {
      content = content.slice(0, op.start) + content.slice(op.end + 1)
    } else if (op.type === 'replace' && op.end !== undefined && op.text) {
      content = content.slice(0, op.start) + op.text + content.slice(op.end + 1)
    }
  }

  const fromVersion = doc.version
  const toVersion = doc.version + 1
  const now = Math.floor(Date.now() / 1000)

  db.documents[docIdx].content = content
  db.documents[docIdx].version = toVersion
  db.documents[docIdx].updatedAt = now

  db.deltas.push({
    id: `delta_${docId}_${fromVersion}_${toVersion}`,
    docId,
    fromVersion,
    toVersion,
    diff,
    timestamp: Date.now(),
  })

  writeDB(db)
  return { success: true, doc: db.documents[docIdx] }
}
