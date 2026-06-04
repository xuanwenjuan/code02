import { memo, useMemo } from 'react'
import type { Annotation } from '../../../shared/types'

interface ReplayAnnotationLayerProps {
  annotations: Annotation[]
}

const ArrowAnnotation = memo(function ArrowAnnotation({ a }: { a: Annotation }) {
  const end = a.endPosition || a.position
  const dx = end.x - a.position.x
  const dy = end.y - a.position.y
  const len = Math.sqrt(dx * dx + dy * dy)
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI

  return (
    <g
      transform={`translate(${a.position.x}, ${a.position.y}) rotate(${angle})`}
      opacity={0.8}
    >
      <line x1={0} y1={0} x2={len} y2={0} stroke={a.color} strokeWidth={3} />
      <polygon
        points={`${len},-4 ${len + 8},0 ${len},4`}
        fill={a.color}
      />
    </g>
  )
})

const RectAnnotation = memo(function RectAnnotation({ a }: { a: Annotation }) {
  if (!a.endPosition) return null
  const x = Math.min(a.position.x, a.endPosition.x)
  const y = Math.min(a.position.y, a.endPosition.y)
  const w = Math.abs(a.endPosition.x - a.position.x)
  const h = Math.abs(a.endPosition.y - a.position.y)

  return (
    <rect
      x={x}
      y={y}
      width={w}
      height={h}
      fill={`${a.color}15`}
      stroke={a.color}
      strokeWidth={2}
      strokeDasharray="8 4"
      rx={4}
      opacity={0.8}
    />
  )
})

const TextAnnotation = memo(function TextAnnotation({ a }: { a: Annotation }) {
  return (
    <g opacity={0.9}>
      <rect
        x={a.position.x - 2}
        y={a.position.y - 16}
        width={(a.text?.length || 4) * 9 + 12}
        height={24}
        fill="#0D1F3C"
        stroke={a.color}
        strokeWidth={1}
        rx={4}
      />
      <text
        x={a.position.x + 4}
        y={a.position.y + 2}
        fill={a.color}
        fontSize={13}
        dominantBaseline="middle"
      >
        {a.text}
      </text>
    </g>
  )
})

function ReplayAnnotationLayerInner({ annotations }: ReplayAnnotationLayerProps) {
  const annotationIds = useMemo(
    () => annotations.map((a) => a.id).join(','),
    [annotations]
  )

  return (
    <svg
      className="absolute inset-0 w-full h-full pointer-events-none"
      style={{ zIndex: 10 }}
      data-ids={annotationIds}
    >
      {annotations.map((a) => {
        switch (a.type) {
          case 'arrow':
            return <ArrowAnnotation key={a.id} a={a} />
          case 'rect':
            return <RectAnnotation key={a.id} a={a} />
          case 'text':
            return <TextAnnotation key={a.id} a={a} />
          default:
            return null
        }
      })}
    </svg>
  )
}

export default memo(ReplayAnnotationLayerInner, (prev, next) => {
  if (prev.annotations.length !== next.annotations.length) return false
  if (prev.annotations === next.annotations) return true
  for (let i = 0; i < prev.annotations.length; i++) {
    if (prev.annotations[i].id !== next.annotations[i].id) return false
  }
  return true
})
