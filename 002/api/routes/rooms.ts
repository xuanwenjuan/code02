import { Router } from 'express'
import * as db from '../db.js'
import { getRoomUsers } from '../room-manager.js'

const router = Router()

router.get('/:roomId/annotations', (req, res) => {
  const { roomId } = req.params
  const annotations = db.getAnnotationsByRoom(roomId)
  res.json(annotations)
})

router.get('/:roomId/annotations/timeline', (req, res) => {
  const { roomId } = req.params
  const timeline = db.getTimeline(roomId)
  res.json(timeline)
})

router.get('/:roomId/annotations/snapshot', (req, res) => {
  const { roomId } = req.params
  const at = parseInt(req.query.at as string, 10)
  if (isNaN(at)) {
    res.status(400).json({ error: 'Invalid timestamp' })
    return
  }
  const snapshot = db.getSnapshot(roomId, at)
  res.json(snapshot)
})

router.get('/:roomId/users', (req, res) => {
  const { roomId } = req.params
  const users = getRoomUsers(roomId)
  res.json(users)
})

router.get('/:roomId/model', (req, res) => {
  const { roomId } = req.params
  res.json({
    roomId,
    modelUrl: '/models/demo.glb',
  })
})

export default router
