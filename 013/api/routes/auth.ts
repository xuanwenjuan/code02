import { Router, type Request, type Response } from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { v4 as uuidv4 } from 'uuid'
import { findUserByEmail, createUser } from '../db.js'

const router = Router()
const JWT_SECRET = process.env.JWT_SECRET || 'opfs-doc-sync-secret-2024'

function signToken(userId: string, email: string): string {
  return jwt.sign({ userId, email }, JWT_SECRET, { expiresIn: '7d' })
}

router.post('/register', async (req: Request, res: Response): Promise<void> => {
  const { email, password } = req.body
  if (!email || !password) {
    res.status(400).json({ success: false, error: '邮箱和密码不能为空' })
    return
  }
  if (password.length < 6) {
    res.status(400).json({ success: false, error: '密码至少6位' })
    return
  }
  const existing = findUserByEmail(email)
  if (existing) {
    res.status(409).json({ success: false, error: '邮箱已注册' })
    return
  }
  const passwordHash = await bcrypt.hash(password, 10)
  const user = createUser({
    id: uuidv4(),
    email,
    passwordHash,
    createdAt: Math.floor(Date.now() / 1000),
  })
  const token = signToken(user.id, user.email)
  res.status(201).json({
    success: true,
    data: { token, user: { id: user.id, email: user.email } },
  })
})

router.post('/login', async (req: Request, res: Response): Promise<void> => {
  const { email, password } = req.body
  if (!email || !password) {
    res.status(400).json({ success: false, error: '邮箱和密码不能为空' })
    return
  }
  const user = findUserByEmail(email)
  if (!user) {
    res.status(401).json({ success: false, error: '邮箱或密码错误' })
    return
  }
  const valid = await bcrypt.compare(password, user.passwordHash)
  if (!valid) {
    res.status(401).json({ success: false, error: '邮箱或密码错误' })
    return
  }
  const token = signToken(user.id, user.email)
  res.json({
    success: true,
    data: { token, user: { id: user.id, email: user.email } },
  })
})

export default router
