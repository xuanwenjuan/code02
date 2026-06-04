import type { ClipSegment, ConflictInfo } from '../../shared/types';

const PRESET_COLORS = [
  '#3B82F6',
  '#10B981',
  '#F59E0B',
  '#EF4444',
  '#8B5CF6',
  '#EC4899',
  '#06B6D4',
  '#84CC16',
  '#F97316',
  '#6366F1',
];

export function detectConflicts(
  segments: ClipSegment[],
  newSegment: ClipSegment
): ConflictInfo[] {
  const conflicts: ConflictInfo[] = [];
  const newDuration = newSegment.outPoint - newSegment.inPoint + 1;

  for (const existing of segments) {
    if (existing.id === newSegment.id) {
      continue;
    }

    const overlapStart = Math.max(existing.inPoint, newSegment.inPoint);
    const overlapEnd = Math.min(existing.outPoint, newSegment.outPoint);

    if (overlapStart <= overlapEnd) {
      const overlapDuration = overlapEnd - overlapStart + 1;
      const existingDuration = existing.outPoint - existing.inPoint + 1;
      const minDuration = Math.min(existingDuration, newDuration);
      const overlapRatio = overlapDuration / minDuration;

      if (overlapRatio > 0.1) {
        conflicts.push({
          segment1Id: existing.id,
          segment2Id: newSegment.id,
          overlapStart,
          overlapEnd,
          resolution: null,
        });
      }
    }
  }

  return conflicts;
}

export function resolveConflictsAuto(
  segments: ClipSegment[],
  conflicts: ConflictInfo[]
): { resolved: ClipSegment[]; warnings: string[] } {
  const resolved = [...segments];
  const warnings: string[] = [];
  const processedConflicts = new Set<string>();

  for (const conflict of conflicts) {
    const conflictKey = [conflict.segment1Id, conflict.segment2Id].sort().join('-');
    if (processedConflicts.has(conflictKey)) {
      continue;
    }
    processedConflicts.add(conflictKey);

    const seg1 = resolved.find((s) => s.id === conflict.segment1Id);
    const seg2 = resolved.find((s) => s.id === conflict.segment2Id);

    if (!seg1 || !seg2) {
      continue;
    }

    if (seg1.ownerId === seg2.ownerId) {
      if (seg1.inPoint < seg2.inPoint) {
        seg2.inPoint = conflict.overlapEnd + 1;
        if (seg2.outPoint < seg2.inPoint) {
          seg2.outPoint = seg2.inPoint;
        }
        seg2.updatedAt = Date.now();
        conflict.resolution = 'auto-merge';
      } else {
        seg1.inPoint = conflict.overlapEnd + 1;
        if (seg1.outPoint < seg1.inPoint) {
          seg1.outPoint = seg1.inPoint;
        }
        seg1.updatedAt = Date.now();
        conflict.resolution = 'auto-merge';
      }
    } else {
      warnings.push(
        `Manual resolution required: segments ${conflict.segment1Id} and ${conflict.segment2Id} belong to different users`
      );
      conflict.resolution = 'manual';
    }
  }

  return { resolved, warnings };
}

export function generateId(prefix: string): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 10);
  return `${prefix}_${timestamp}${random}`;
}

export function getUserColor(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    const char = userId.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash;
  }
  const index = Math.abs(hash) % PRESET_COLORS.length;
  return PRESET_COLORS[index];
}

export function sortSegmentsForMerge(
  segments: ClipSegment[],
  segmentOrder: string[]
): ClipSegment[] {
  const segmentMap = new Map(segments.map((s) => [s.id, s]));
  const sorted: ClipSegment[] = [];

  for (const id of segmentOrder) {
    const segment = segmentMap.get(id);
    if (segment) {
      sorted.push(segment);
      segmentMap.delete(id);
    }
  }

  const remaining = Array.from(segmentMap.values());
  remaining.sort((a, b) => a.inPoint - b.inPoint);
  sorted.push(...remaining);

  return sorted;
}
