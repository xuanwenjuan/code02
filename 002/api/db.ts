import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import type { Annotation, TimelineEvent } from '../../shared/types.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const DATA_DIR = path.join(__dirname, '..', 'data')
const ANNOTATIONS_FILE = path.join(DATA_DIR, 'annotations.json')

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true })
}

function readAnnotations(): Annotation[] {
  try {
    if (fs.existsSync(ANNOTATIONS_FILE)) {
      const data = fs.readFileSync(ANNOTATIONS_FILE, 'utf-8')
      return JSON.parse(data)
    }
  } catch {
    // ignore
  }
  return []
}

function writeAnnotations(annotations: Annotation[]): void {
  fs.writeFileSync(ANNOTATIONS_FILE, JSON.stringify(annotations, null, 2))
}

export function getAnnotationsByRoom(roomId: string): Annotation[] {
  return readAnnotations().filter(
    (a) => a.roomId === roomId && !a.deletedAt
  )
}

export function addAnnotation(annotation: Annotation): void {
  const annotations = readAnnotations()
  annotations.push(annotation)
  writeAnnotations(annotations)
}

export function deleteAnnotation(annotationId: string): Annotation | null {
  const annotations = readAnnotations()
  const target = annotations.find((a) => a.id === annotationId)
  if (target && !target.deletedAt) {
    target.deletedAt = Date.now()
    writeAnnotations(annotations)
    return target
  }
  return null
}

export function getTimeline(roomId: string): TimelineEvent[] {
  const annotations = readAnnotations().filter((a) => a.roomId === roomId)
  const events: TimelineEvent[] = []

  for (const a of annotations) {
    events.push({
      timestamp: a.createdAt,
      type: 'add',
      annotation: { ...a, deletedAt: undefined },
    })
    if (a.deletedAt) {
      events.push({
        timestamp: a.deletedAt,
        type: 'delete',
        annotation: { ...a },
      })
    }
  }

  events.sort((a, b) => a.timestamp - b.timestamp)
  return events
}

export function getSnapshot(roomId: string, atTimestamp: number): Annotation[] {
  const annotations = readAnnotations().filter(
    (a) => a.roomId === roomId && a.createdAt <= atTimestamp
  )
  return annotations.filter((a) => !a.deletedAt || a.deletedAt > atTimestamp)
}
