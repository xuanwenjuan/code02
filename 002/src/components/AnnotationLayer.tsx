import { useCollabStore } from '../stores/collab-store'
import type { Annotation } from '../../../shared/types'

function ArrowAnnotation({ annotation }: { annotation: Annotation }) {
  const start = annotation.position
  const end = annotation.endPosition || annotation.position

  const dx = end.x - start.x
  const dy = end.y - start.y
  const length = Math.sqrt(dx * dx + dy * dy)
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI

  const headSize = Math.min(12, length * 0.3)

  return (
    <g
      transform={`translate(${start.x}, ${start.y}) rotate(${angle})`}
      className="animate-scale-in"
    >
      <line
        x1={0}
        y1={0}
        x2={length}
        y2={0}
        stroke={annotation.color}
        strokeWidth={3}
        strokeLinecap="round"
        opacity={0.9}
      />
      <polygon
        points={`${length},${-headSize / 2} ${length + headSize},0 ${length},${headSize / 2}`}
        fill={annotation.color}
        opacity={0.9}
      />
      {annotation.userName && (
        <text
          x={length / 2}
          y={-10}
          textAnchor="middle"
          fill={annotation.color}
          fontSize={10}
          fontFamily="JetBrains Mono, monospace"
          opacity={0.7}
        >
          {annotation.userName}
        </text>
      )}
    </g>
  )
}

function RectAnnotation({ annotation }: { annotation: Annotation }) {
  const start = annotation.position
  const end = annotation.endPosition || annotation.position

  const x = Math.min(start.x, end.x)
  const y = Math.min(start.y, end.y)
  const w = Math.abs(end.x - start.x)
  const h = Math.abs(end.y - start.y)

  return (
    <g className="animate-scale-in">
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        fill={`${annotation.color}15`}
        stroke={annotation.color}
        strokeWidth={2}
        strokeDasharray="8 4"
        rx={4}
        opacity={0.85}
      />
      {annotation.text && (
        <text
          x={x + w / 2}
          y={y + h / 2}
          textAnchor="middle"
          dominantBaseline="middle"
          fill={annotation.color}
          fontSize={14}
          fontFamily="Noto Sans SC, sans-serif"
        >
          {annotation.text}
        </text>
      )}
      {annotation.userName && (
        <text
          x={x}
          y={y - 6}
          fill={annotation.color}
          fontSize={10}
          fontFamily="JetBrains Mono, monospace"
          opacity={0.7}
        >
          {annotation.userName}
        </text>
      )}
    </g>
  )
}

function TextAnnotation({ annotation }: { annotation: Annotation }) {
  const pos = annotation.position

  return (
    <g className="animate-scale-in">
      <rect
        x={pos.x - 2}
        y={pos.y - 16}
        width={(annotation.text?.length || 4) * 9 + 12}
        height={24}
        fill="#0D1F3C"
        stroke={annotation.color}
        strokeWidth={1}
        rx={4}
        opacity={0.9}
      />
      <text
        x={pos.x + 4}
        y={pos.y + 2}
        fill={annotation.color}
        fontSize={13}
        fontFamily="Noto Sans SC, sans-serif"
        dominantBaseline="middle"
      >
        {annotation.text}
      </text>
    </g>
  )
}

export default function AnnotationLayer() {
  const annotations = useCollabStore((s) => s.annotations)
  const activeTool = useCollabStore((s) => s.activeTool)

  const visible = annotations.filter((a) => !a.deletedAt)

  return (
    <svg
      className="absolute inset-0 w-full h-full pointer-events-none"
      style={{ zIndex: 10 }}
    >
      {visible.map((a) => {
        switch (a.type) {
          case 'arrow':
            return <ArrowAnnotation key={a.id} annotation={a} />
          case 'rect':
            return <RectAnnotation key={a.id} annotation={a} />
          case 'text':
            return <TextAnnotation key={a.id} annotation={a} />
          default:
            return null
        }
      })}
    </svg>
  )
}
