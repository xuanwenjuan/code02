import { Router, type Request, type Response } from 'express'
import jwt from 'jsonwebtoken'
import { v4 as uuidv4 } from 'uuid'
import {
  getDocumentsByUserId,
  getDocumentById,
  createDocument,
  updateDocument,
  deleteDocument,
  getDeltas,
  applyDeltaToDocument,
} from '../db.js'

const router = Router()
const JWT_SECRET = process.env.JWT_SECRET || 'opfs-doc-sync-secret-2024'

interface JwtPayload {
  userId: string
  email: string
}

function authMiddleware(req: Request, res: Response, next: Function): void {
  const header = req.headers.authorization
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ success: false, error: '未认证' })
    return
  }
  try {
    const token = header.slice(7)
    const payload = jwt.verify(token, JWT_SECRET) as JwtPayload
    ;(req as any).user = payload
    next()
  } catch {
    res.status(401).json({ success: false, error: '令牌无效' })
  }
}

router.use(authMiddleware)

router.get('/', (req: Request, res: Response): void => {
  const { userId } = (req as any).user as JwtPayload
  const docs = getDocumentsByUserId(userId)
  res.json({
    success: true,
    data: docs.map(d => ({
      id: d.id,
      title: d.title,
      version: d.version,
      createdAt: d.createdAt,
      updatedAt: d.updatedAt,
    })),
  })
})

router.post('/', (req: Request, res: Response): void => {
  const { userId } = (req as any).user as JwtPayload
  const { title, content } = req.body
  const now = Math.floor(Date.now() / 1000)
  const doc = createDocument({
    id: uuidv4(),
    userId,
    title: title || '未命名文档',
    content: content || '',
    version: 1,
    createdAt: now,
    updatedAt: now,
  })
  res.status(201).json({ success: true, data: doc })
})

router.get('/:id', (req: Request, res: Response): void => {
  const { userId } = (req as any).user as JwtPayload
  const doc = getDocumentById(req.params.id)
  if (!doc || doc.userId !== userId) {
    res.status(404).json({ success: false, error: '文档不存在' })
    return
  }
  res.json({ success: true, data: doc })
})

router.put('/:id', (req: Request, res: Response): void => {
  const { userId } = (req as any).user as JwtPayload
  const doc = getDocumentById(req.params.id)
  if (!doc || doc.userId !== userId) {
    res.status(404).json({ success: false, error: '文档不存在' })
    return
  }
  const { title, content, version } = req.body
  if (version && doc.version !== version) {
    res.status(409).json({
      success: false,
      error: '版本冲突',
      data: { serverVersion: doc.version, serverContent: doc.content },
    })
    return
  }
  const now = Math.floor(Date.now() / 1000)
  const updated = updateDocument(req.params.id, {
    title: title ?? doc.title,
    content: content ?? doc.content,
    version: doc.version + 1,
    updatedAt: now,
  })
  res.json({ success: true, data: updated })
})

router.patch('/:id/delta', (req: Request, res: Response): void => {
  const { userId } = (req as any).user as JwtPayload
  const doc = getDocumentById(req.params.id)
  if (!doc || doc.userId !== userId) {
    res.status(404).json({ success: false, error: '文档不存在' })
    return
  }
  const { diff, baseVersion, title } = req.body
  if (!diff || !Array.isArray(diff)) {
    res.status(400).json({ success: false, error: '缺少diff数据' })
    return
  }
  if (baseVersion !== undefined && doc.version !== baseVersion) {
    res.status(409).json({
      success: false,
      error: '版本冲突，请先拉取最新增量变更',
      data: {
        serverVersion: doc.version,
        deltas: getDeltas(req.params.id, baseVersion),
      },
    })
    return
  }
  const result = applyDeltaToDocument(req.params.id, diff)
  if (!result.success) {
    res.status(409).json({
      success: false,
      error: result.error,
      data: { serverVersion: doc.version, serverContent: doc.content },
    })
    return
  }
  if (title && title !== doc.title) {
    updateDocument(req.params.id, { title })
  }
  const finalDoc = getDocumentById(req.params.id)!
  res.json({ success: true, data: finalDoc })
})

router.get('/:id/delta', (req: Request, res: Response): void => {
  const { userId } = (req as any).user as JwtPayload
  const doc = getDocumentById(req.params.id)
  if (!doc || doc.userId !== userId) {
    res.status(404).json({ success: false, error: '文档不存在' })
    return
  }
  const sinceVersion = parseInt(req.query.since as string) || 0
  const deltas = getDeltas(req.params.id, sinceVersion)
  res.json({
    success: true,
    data: {
      docId: doc.id,
      currentVersion: doc.version,
      deltas,
    },
  })
})

router.delete('/:id', (req: Request, res: Response): void => {
  const { userId } = (req as any).user as JwtPayload
  const doc = getDocumentById(req.params.id)
  if (!doc || doc.userId !== userId) {
    res.status(404).json({ success: false, error: '文档不存在' })
    return
  }
  deleteDocument(req.params.id)
  res.json({ success: true })
})

export default router
