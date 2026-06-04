import type { FrameInfo, ClipRange, ResolvedClipRange } from '../../shared/types';

export function findPreviousKeyFrame(
  frames: FrameInfo[],
  startIndex: number
): number {
  for (let i = startIndex; i >= 0; i--) {
    if (frames[i]?.type === 'key') {
      return i;
    }
  }
  return 0;
}

export function findNextNecessaryFrames(
  frames: FrameInfo[],
  endIndex: number,
  maxLookahead = 10
): number {
  let actualEnd = endIndex;
  const lookahead = Math.min(maxLookahead, frames.length - endIndex - 1);
  
  for (let i = endIndex + 1; i <= endIndex + lookahead; i++) {
    if (i < frames.length) {
      actualEnd = i;
      if (frames[i].type === 'key') {
        break;
      }
    }
  }
  
  return actualEnd;
}

export function resolveClipRange(
  frames: FrameInfo[],
  clipRange: ClipRange
): ResolvedClipRange {
  const { inPoint, outPoint } = clipRange;
  
  if (frames.length === 0) {
    return {
      actualStartFrame: 0,
      actualEndFrame: 0,
      outputStartFrame: 0,
      outputEndFrame: 0,
      referenceFramesNeeded: [],
    };
  }

  const clampedInPoint = Math.max(0, Math.min(inPoint, frames.length - 1));
  const clampedOutPoint = Math.max(clampedInPoint, Math.min(outPoint, frames.length - 1));

  let actualStart = clampedInPoint;
  let actualEnd = clampedOutPoint;

  if (frames[clampedInPoint]?.type !== 'key') {
    actualStart = findPreviousKeyFrame(frames, clampedInPoint);
  }

  actualEnd = findNextNecessaryFrames(frames, clampedOutPoint);

  return {
    actualStartFrame: actualStart,
    actualEndFrame: actualEnd,
    outputStartFrame: clampedInPoint,
    outputEndFrame: clampedOutPoint,
    referenceFramesNeeded: frames.slice(actualStart, actualEnd + 1),
  };
}

export function formatTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 1000);
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}.${ms.toString().padStart(3, '0')}`;
}

export function frameToTime(
  frameIndex: number,
  frameRate: number
): number {
  return frameIndex / frameRate;
}

export function timeToFrame(
  time: number,
  frameRate: number
): number {
  return Math.floor(time * frameRate);
}

export function getFrameTypeColor(type: string): string {
  switch (type) {
    case 'key':
      return '#00E5CC';
    case 'p':
      return '#FFB800';
    case 'b':
      return '#8B5CF6';
    default:
      return '#4B5563';
  }
}

export function getFrameTypeLabel(type: string): string {
  switch (type) {
    case 'key':
      return 'I';
    case 'delta':
      return 'P/B';
    default:
      return type.toUpperCase();
  }
}

export function calculateClipDuration(
  inPoint: number,
  outPoint: number,
  frameRate: number
): number {
  return (outPoint - inPoint + 1) / frameRate;
}

export function calculateEstimatedSize(
  frames: FrameInfo[],
  startFrame: number,
  endFrame: number
): number {
  let totalSize = 0;
  for (let i = startFrame; i <= endFrame; i++) {
    if (frames[i]) {
      totalSize += frames[i].size;
    }
  }
  return totalSize;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
