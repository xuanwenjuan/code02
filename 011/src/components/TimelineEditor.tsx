import React, { useRef, useEffect, useState, useCallback } from 'react';
import { useVideoStore } from '@/store/videoStore';
import { frameToTime, formatTime, getFrameTypeColor } from '@/utils/clipUtils';
import { collabService } from '@/utils/collabService';
import { cn } from '@/lib/utils';
import type { ClipSegment, User } from '../../shared/types';

interface TimelineEditorProps {
  height?: number;
}

export const TimelineEditor: React.FC<TimelineEditorProps> = ({
  height = 120,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [scrollOffset, setScrollOffset] = useState(0);
  const [isDragging, setIsDragging] = useState<'in' | 'out' | 'playhead' | null>(null);
  const pendingFrameRef = useRef<number | null>(null);
  const rafRef = useRef<number>();

  const {
    project,
    currentFrameIndex,
    clipSession,
    setCurrentFrameIndex,
    setClipRange,
    evictDistantFrames,
    collabEnabled,
    segments,
    users,
    remoteCursors,
    currentUser,
  } = useVideoStore();

  const { frames, keyFrameIndices, totalFrames, frameRate } = project;
  const { inPoint, outPoint } = clipSession;

  const drawSegments = useCallback((
    ctx: CanvasRenderingContext2D,
    segmentList: ClipSegment[],
    userMap: Map<string, User>,
    frameWidth: number,
    width: number,
    height: number
  ) => {
    const segmentsByRow: ClipSegment[][] = [[]];
    
    for (const segment of segmentList) {
      let placed = false;
      for (let i = 0; i < segmentsByRow.length; i++) {
        const row = segmentsByRow[i];
        const overlaps = row.some(s => 
          !(segment.outPoint <= s.inPoint || segment.inPoint >= s.outPoint)
        );
        if (!overlaps) {
          row.push(segment);
          placed = true;
          break;
        }
      }
      if (!placed) {
        segmentsByRow.push([segment]);
      }
    }

    const rowHeight = 24;
    const rowSpacing = 4;
    const startY = 25;

    for (let rowIdx = 0; rowIdx < segmentsByRow.length; rowIdx++) {
      const row = segmentsByRow[rowIdx];
      const y = startY + rowIdx * (rowHeight + rowSpacing);

      for (const segment of row) {
        const inX = (segment.inPoint * frameWidth) - scrollOffset;
        const outX = (segment.outPoint * frameWidth) - scrollOffset;
        const segWidth = outX - inX;

        if (outX < 0 || inX > width) continue;

        const owner = userMap.get(segment.ownerId);
        const color = segment.color || (owner?.color || '#6B7280');

        ctx.fillStyle = color + '40';
        ctx.fillRect(inX, y, segWidth, rowHeight);

        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.strokeRect(inX, y, segWidth, rowHeight);

        if (segWidth > 60) {
          ctx.fillStyle = '#FFFFFF';
          ctx.font = '11px "Noto Sans SC", sans-serif';
          ctx.textAlign = 'left';
          const textX = Math.max(0, inX) + 4;
          const textWidth = Math.min(segWidth - 8, width - textX - 4);
          ctx.fillText(segment.name, textX, y + rowHeight / 2 + 4, textWidth);
        }

        if (segment.isLocked) {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(inX + segWidth - 8, y + rowHeight / 2, 4, 0, Math.PI * 2);
          ctx.fill();
        }

        const statusColors: Record<string, string> = {
          draft: '#6B7280',
          ready: '#10B981',
          encoding: '#F59E0B',
          encoded: '#00E5CC',
          error: '#EF4444',
        };
        ctx.fillStyle = statusColors[segment.status] || '#6B7280';
        ctx.beginPath();
        ctx.arc(inX + 6, y + rowHeight / 2, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    return startY + segmentsByRow.length * (rowHeight + rowSpacing) + 10;
  }, [scrollOffset]);

  const drawRemoteCursors = useCallback((
    ctx: CanvasRenderingContext2D,
    cursors: Map<string, { frameIndex: number; timestamp: number }>,
    userMap: Map<string, User>,
    frameWidth: number,
    width: number,
    height: number,
    segmentsEndY: number
  ) => {
    const now = Date.now();

    for (const [userId, cursor] of cursors) {
      if (now - cursor.timestamp > 5000) continue;

      const user = userMap.get(userId);
      if (!user) continue;

      const x = (cursor.frameIndex * frameWidth) - scrollOffset;
      if (x < 0 || x > width) continue;

      ctx.fillStyle = user.color;
      ctx.beginPath();
      ctx.moveTo(x, segmentsEndY);
      ctx.lineTo(x - 6, segmentsEndY + 12);
      ctx.lineTo(x + 6, segmentsEndY + 12);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = user.color;
      ctx.fillRect(x - 1, segmentsEndY + 12, 2, height - segmentsEndY - 32);

      if (x + 80 < width) {
        ctx.fillStyle = user.color;
        ctx.fillRect(x + 8, segmentsEndY + 2, 72, 16);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '10px "Noto Sans SC", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(user.name, x + 12, segmentsEndY + 13, 64);
      }
    }
  }, [scrollOffset]);

  const drawTimeline = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container || totalFrames === 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = container.getBoundingClientRect();
    const width = rect.width;

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.scale(dpr, dpr);

    ctx.fillStyle = '#0D0F12';
    ctx.fillRect(0, 0, width, height);

    const frameWidth = Math.max(2, (width / totalFrames) * zoom);
    const visibleStart = Math.floor(scrollOffset / frameWidth);
    const visibleEnd = Math.min(totalFrames, Math.ceil((scrollOffset + width) / frameWidth));

    let segmentsEndY = 22;
    if (collabEnabled && segments.size > 0) {
      const segmentList = Array.from(segments.values()).sort((a, b) => a.inPoint - b.inPoint);
      segmentsEndY = drawSegments(ctx, segmentList, users, frameWidth, width, height);
    }

    drawRemoteCursors(ctx, remoteCursors, users, frameWidth, width, height, segmentsEndY);

    for (let i = visibleStart; i < visibleEnd; i++) {
      const frame = frames[i];
      if (!frame) continue;

      const x = (i * frameWidth) - scrollOffset;
      const barHeight = Math.max(4, Math.min(height - segmentsEndY - 40, (frame.size / 50000) * (height - segmentsEndY - 40)));

      ctx.fillStyle = getFrameTypeColor(frame.type);
      ctx.fillRect(
        x,
        height - 30 - barHeight,
        Math.max(1, frameWidth - 1),
        barHeight
      );
    }

    for (const keyFrame of keyFrameIndices) {
      if (keyFrame >= visibleStart && keyFrame <= visibleEnd) {
        const x = (keyFrame * frameWidth) - scrollOffset;
        
        ctx.fillStyle = '#00E5CC';
        ctx.beginPath();
        ctx.moveTo(x, segmentsEndY);
        ctx.lineTo(x - 5, segmentsEndY + 10);
        ctx.lineTo(x + 5, segmentsEndY + 10);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = 'rgba(0, 229, 204, 0.3)';
        ctx.fillRect(x, segmentsEndY + 12, 1, height - segmentsEndY - 42);
      }
    }

    if (inPoint < outPoint) {
      const inX = (inPoint * frameWidth) - scrollOffset;
      const outX = (outPoint * frameWidth) - scrollOffset;

      ctx.fillStyle = 'rgba(255, 107, 53, 0.15)';
      ctx.fillRect(inX, segmentsEndY + 12, outX - inX, height - segmentsEndY - 42);

      ctx.strokeStyle = 'rgba(255, 107, 53, 0.5)';
      ctx.lineWidth = 2;
      ctx.strokeRect(inX, segmentsEndY + 12, outX - inX, height - segmentsEndY - 42);
    }

    const playheadX = (currentFrameIndex * frameWidth) - scrollOffset;
    
    ctx.fillStyle = '#FF6B35';
    ctx.beginPath();
    ctx.moveTo(playheadX, segmentsEndY - 12);
    ctx.lineTo(playheadX - 6, segmentsEndY);
    ctx.lineTo(playheadX + 6, segmentsEndY);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#FF6B35';
    ctx.fillRect(playheadX - 1, segmentsEndY, 2, height - segmentsEndY);

    ctx.fillStyle = '#15181E';
    ctx.fillRect(0, height - 20, width, 20);

    const timeInterval = Math.max(1, Math.floor(5 / frameRate * zoom));
    ctx.font = '10px monospace';
    ctx.fillStyle = '#6B7280';
    ctx.textAlign = 'center';

    for (let i = 0; i < totalFrames; i += timeInterval) {
      const x = (i * frameWidth) - scrollOffset;
      if (x >= 0 && x <= width) {
        const time = frameToTime(i, frameRate);
        ctx.fillText(formatTime(time), x, height - 6);
      }
    }
  }, [
    frames, keyFrameIndices, totalFrames, frameRate, currentFrameIndex,
    inPoint, outPoint, zoom, scrollOffset, height,
    collabEnabled, segments, users, remoteCursors,
    drawSegments, drawRemoteCursors
  ]);

  useEffect(() => {
    drawTimeline();
  }, [drawTimeline]);

  useEffect(() => {
    const handleResize = () => drawTimeline();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [drawTimeline]);

  const getFrameFromClientX = (clientX: number): number => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container || totalFrames === 0) return 0;

    const rect = container.getBoundingClientRect();
    const x = clientX - rect.left;
    const frameWidth = Math.max(2, (rect.width / totalFrames) * zoom);
    const frame = Math.floor((x + scrollOffset) / frameWidth);

    return Math.max(0, Math.min(totalFrames - 1, frame));
  };

  const flushPendingFrame = useCallback(() => {
    const frame = pendingFrameRef.current;
    if (frame !== null) {
      pendingFrameRef.current = null;
      setCurrentFrameIndex(frame);
      evictDistantFrames(frame);
    }
  }, [setCurrentFrameIndex, evictDistantFrames]);

  const scheduleFrameUpdate = useCallback((frame: number) => {
    pendingFrameRef.current = frame;
    if (collabEnabled) {
      collabService.sendCursorSync(frame);
    }
    if (!rafRef.current) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = undefined;
        flushPendingFrame();
      });
    }
  }, [flushPendingFrame, collabEnabled]);

  const handleMouseDown = (e: React.MouseEvent) => {
    const frame = getFrameFromClientX(e.clientX);
    
    const container = containerRef.current;
    if (!container || totalFrames === 0) return;

    const rect = container.getBoundingClientRect();
    const frameWidth = Math.max(2, (rect.width / totalFrames) * zoom);
    const inX = (inPoint * frameWidth) - scrollOffset;
    const outX = (outPoint * frameWidth) - scrollOffset;
    const playheadX = (currentFrameIndex * frameWidth) - scrollOffset;
    const clickX = e.clientX - rect.left;

    if (Math.abs(clickX - inX) < 10) {
      setIsDragging('in');
    } else if (Math.abs(clickX - outX) < 10) {
      setIsDragging('out');
    } else if (Math.abs(clickX - playheadX) < 8) {
      setIsDragging('playhead');
    } else {
      scheduleFrameUpdate(frame);
      setIsDragging('playhead');
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging) return;

    const frame = getFrameFromClientX(e.clientX);

    if (isDragging === 'playhead') {
      scheduleFrameUpdate(frame);
    } else if (isDragging === 'in') {
      setClipRange(Math.min(frame, outPoint - 1), outPoint);
    } else if (isDragging === 'out') {
      setClipRange(inPoint, Math.max(frame, inPoint + 1));
    }
  };

  const handleMouseUp = () => {
    setIsDragging(null);
    flushPendingFrame();
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    if (e.ctrlKey) {
      const newZoom = Math.max(1, Math.min(10, zoom - e.deltaY * 0.01));
      setZoom(newZoom);
    } else {
      const container = containerRef.current;
      if (!container || totalFrames === 0) return;

      const rect = container.getBoundingClientRect();
      const frameWidth = Math.max(2, (rect.width / totalFrames) * zoom);
      const maxOffset = Math.max(0, totalFrames * frameWidth - rect.width);
      
      setScrollOffset(Math.max(0, Math.min(maxOffset, scrollOffset + e.deltaY)));
    }
  };

  return (
    <div className="flex flex-col w-full bg-base-900 rounded-xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2 bg-base-850 border-b border-base-700">
        <div className="flex items-center gap-4">
          <span className="text-xs text-gray-400">
            缩放: {zoom.toFixed(1)}x
          </span>
          <div className="flex gap-1">
            <button
              onClick={() => setZoom(Math.max(1, zoom - 0.5))}
              className="px-2 py-1 text-xs bg-base-800 hover:bg-base-700 rounded text-gray-300"
            >
              -
            </button>
            <button
              onClick={() => setZoom(Math.min(10, zoom + 0.5))}
              className="px-2 py-1 text-xs bg-base-800 hover:bg-base-700 rounded text-gray-300"
            >
              +
            </button>
            <button
              onClick={() => { setZoom(1); setScrollOffset(0); }}
              className="px-2 py-1 text-xs bg-base-800 hover:bg-base-700 rounded text-gray-300"
            >
              重置
            </button>
          </div>
        </div>

        <div className="flex items-center gap-4 text-xs">
          <div className="flex items-center gap-1">
            <div className="w-3 h-3 rounded bg-frame-key"></div>
            <span className="text-gray-400">I帧</span>
          </div>
          <div className="flex items-center gap-1">
            <div className="w-3 h-3 rounded bg-frame-p"></div>
            <span className="text-gray-400">P帧</span>
          </div>
          <div className="flex items-center gap-1">
            <div className="w-3 h-3 rounded bg-frame-b"></div>
            <span className="text-gray-400">B帧</span>
          </div>
        </div>
      </div>

      <div
        ref={containerRef}
        className="relative cursor-crosshair select-none"
        style={{ height }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
      >
        <canvas ref={canvasRef} className="absolute inset-0" />

        {totalFrames > 0 && (
          <>
            <Handle
              position="left"
              frameIndex={inPoint}
              label="入点"
              isDragging={isDragging === 'in'}
            />
            <Handle
              position="right"
              frameIndex={outPoint}
              label="出点"
              isDragging={isDragging === 'out'}
            />
          </>
        )}
      </div>
    </div>
  );
};

interface HandleProps {
  position: 'left' | 'right';
  frameIndex: number;
  label: string;
  isDragging: boolean;
}

const Handle: React.FC<HandleProps> = ({ position, label, isDragging }) => (
  <div
    className={cn(
      'absolute top-22 z-10 flex flex-col items-center',
      position === 'left' ? '-left-3' : '-right-3',
      isDragging && 'scale-110'
    )}
  >
    <div className="px-1.5 py-0.5 text-[10px] font-mono bg-accent-orange text-white rounded">
      {label}
    </div>
    <div
      className={cn(
        'w-2 h-2 bg-accent-orange rounded-full',
        position === 'left' ? 'border-l-2' : 'border-r-2',
        'border-white/50'
      )}
    />
  </div>
);
