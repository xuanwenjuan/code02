import React, { useState, useRef } from 'react';
import {
  List,
  Plus,
  Edit2,
  Trash2,
  Lock,
  Unlock,
  AlertTriangle,
  Check,
  Clock,
  Film,
  Loader2,
  GripVertical,
  X,
  PlayCircle,
} from 'lucide-react';
import { useVideoStore } from '@/store/videoStore';
import { collabService } from '@/utils/collabService';
import { LocalFFmpegEncoder } from '@/utils/localEncoder';
import { cn } from '@/lib/utils';
import {
  frameToTime,
  formatTime,
  calculateClipDuration,
} from '@/utils/clipUtils';
import type { ClipSegment } from '../../shared/types';

const STATUS_CONFIG = {
  draft: {
    label: '草稿',
    color: 'text-gray-400',
    bg: 'bg-gray-500/20',
    border: 'border-gray-500/30',
  },
  ready: {
    label: '就绪',
    color: 'text-blue-400',
    bg: 'bg-blue-500/20',
    border: 'border-blue-500/30',
  },
  encoding: {
    label: '编码中',
    color: 'text-accent-orange',
    bg: 'bg-accent-orange/20',
    border: 'border-accent-orange/30',
  },
  encoded: {
    label: '已编码',
    color: 'text-accent-cyan',
    bg: 'bg-accent-cyan/20',
    border: 'border-accent-cyan/30',
  },
  error: {
    label: '错误',
    color: 'text-red-400',
    bg: 'bg-red-500/20',
    border: 'border-red-500/30',
  },
};

const SEGMENT_COLORS = [
  '#00E5CC',
  '#FF6B35',
  '#FFB800',
  '#8B5CF6',
  '#EC4899',
  '#10B981',
  '#3B82F6',
  '#F97316',
  '#EF4444',
  '#6366F1',
];

interface SegmentItemProps {
  segment: ClipSegment;
  isOwner: boolean;
  isLocked: boolean;
  hasConflict: boolean;
  frameRate: number;
  ownerName?: string;
  onEdit: () => void;
  onDelete: () => void;
  onToggleLock: () => void;
  onEncode: () => void;
  onDragStart: (e: React.DragEvent) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
}

const SegmentItem: React.FC<SegmentItemProps> = ({
  segment,
  isOwner,
  isLocked,
  hasConflict,
  frameRate,
  ownerName,
  onEdit,
  onDelete,
  onToggleLock,
  onEncode,
  onDragStart,
  onDragOver,
  onDrop,
}) => {
  const statusConfig = STATUS_CONFIG[segment.status];
  const duration = calculateClipDuration(
    segment.inPoint,
    segment.outPoint,
    frameRate
  );

  return (
    <div
      draggable={!isLocked}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      className={cn(
        'relative p-3 rounded-lg border transition-all',
        'bg-base-850 hover:bg-base-800',
        isLocked ? 'opacity-60 cursor-not-allowed' : 'cursor-move',
        hasConflict
          ? 'border-red-500/50 bg-red-500/5'
          : 'border-base-700 hover:border-base-600'
      )}
    >
      {hasConflict && (
        <div className="absolute top-2 right-2">
          <AlertTriangle className="w-4 h-4 text-red-400 animate-pulse" />
        </div>
      )}

      <div className="flex items-start gap-3">
        <div
          className={cn(
            'flex-shrink-0 mt-1',
            isLocked ? 'cursor-not-allowed' : 'cursor-grab active:cursor-grabbing'
          )}
        >
          <GripVertical className="w-4 h-4 text-gray-600" />
        </div>

        <div
          className="w-1.5 flex-shrink-0 rounded-full self-stretch"
          style={{ backgroundColor: segment.color }}
        />

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-sm font-medium text-gray-200 truncate">
              {segment.name}
            </span>
            <span
              className={cn(
                'px-1.5 py-0.5 text-[10px] rounded font-medium',
                statusConfig.bg,
                statusConfig.color
              )}
            >
              {statusConfig.label}
            </span>
            {segment.status === 'encoding' && (
              <Loader2 className="w-3 h-3 text-accent-orange animate-spin" />
            )}
            {segment.status === 'encoded' && (
              <Check className="w-3 h-3 text-accent-cyan" />
            )}
          </div>

          <div className="flex items-center gap-2 text-xs text-gray-500 mb-2">
            <Film className="w-3 h-3" />
            <span className="font-mono">
              帧 {segment.inPoint + 1} - {segment.outPoint + 1}
            </span>
            <span className="text-gray-600">·</span>
            <Clock className="w-3 h-3" />
            <span className="font-mono">{formatTime(duration)}</span>
          </div>

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <div
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: segment.color }}
              />
              <span className="text-xs text-gray-500">
                {ownerName || '未知用户'}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={onEncode}
                disabled={isLocked || !isOwner || segment.status === 'encoding' || segment.status === 'encoded'}
                className="p-1.5 rounded hover:bg-accent-cyan/20 text-gray-400 hover:text-accent-cyan disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                title={segment.status === 'encoded' ? '已编码' : segment.status === 'encoding' ? '编码中...' : '编码片段'}
              >
                {segment.status === 'encoding' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : segment.status === 'encoded' ? (
                  <Check className="w-3.5 h-3.5 text-accent-cyan" />
                ) : (
                  <PlayCircle className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                onClick={onEdit}
                disabled={isLocked || !isOwner}
                className="p-1.5 rounded hover:bg-base-700 text-gray-400 hover:text-gray-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                title="编辑"
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={onToggleLock}
                disabled={!isOwner && !isLocked}
                className={cn(
                  'p-1.5 rounded transition-colors',
                  isLocked
                    ? 'text-accent-orange hover:bg-accent-orange/10'
                    : 'text-gray-400 hover:bg-base-700 hover:text-gray-200 disabled:opacity-40 disabled:cursor-not-allowed'
                )}
                title={isLocked ? '解锁' : '锁定'}
              >
                {isLocked ? (
                  <Lock className="w-3.5 h-3.5" />
                ) : (
                  <Unlock className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                onClick={onDelete}
                disabled={isLocked || !isOwner}
                className="p-1.5 rounded hover:bg-red-500/20 text-gray-400 hover:text-red-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                title="删除"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {segment.error && (
        <div className="mt-2 p-2 bg-red-500/10 border border-red-500/30 rounded">
          <p className="text-xs text-red-400">{segment.error}</p>
        </div>
      )}
    </div>
  );
};

interface EditSegmentModalProps {
  segment: ClipSegment | null;
  frameRate: number;
  onSave: (updates: Partial<ClipSegment>) => void;
  onClose: () => void;
}

const EditSegmentModal: React.FC<EditSegmentModalProps> = ({
  segment,
  frameRate,
  onSave,
  onClose,
}) => {
  const [name, setName] = useState(segment?.name || '');
  const [color, setColor] = useState(segment?.color || SEGMENT_COLORS[0]);
  const [inPointInput, setInPointInput] = useState(
    segment?.inPoint.toString() || ''
  );
  const [outPointInput, setOutPointInput] = useState(
    segment?.outPoint.toString() || ''
  );

  const handleSave = () => {
    const inPoint = parseInt(inPointInput);
    const outPoint = parseInt(outPointInput);

    if (name.trim() && !isNaN(inPoint) && !isNaN(outPoint) && inPoint < outPoint) {
      onSave({
        name: name.trim(),
        color,
        inPoint,
        outPoint,
      });
      onClose();
    }
  };

  if (!segment) return null;

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
      <div className="bg-base-900 border border-base-700 rounded-xl w-full max-w-md overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 bg-base-850 border-b border-base-700">
          <h3 className="font-medium text-gray-200">编辑片段</h3>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-base-700 text-gray-400 hover:text-gray-200 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs text-gray-400">片段名称</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 bg-base-800 border border-base-700 rounded-lg text-sm text-gray-200 focus:border-accent-cyan focus:outline-none"
              placeholder="输入片段名称"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs text-gray-400">颜色标记</label>
            <div className="flex gap-2 flex-wrap">
              {SEGMENT_COLORS.map((c) => (
                <button
                  key={c}
                  onClick={() => setColor(c)}
                  className={cn(
                    'w-8 h-8 rounded-lg transition-all',
                    color === c
                      ? 'ring-2 ring-white ring-offset-2 ring-offset-base-900 scale-110'
                      : 'hover:scale-105'
                  )}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs text-gray-400">入点 (帧)</label>
              <input
                type="number"
                value={inPointInput}
                onChange={(e) => setInPointInput(e.target.value)}
                className="w-full px-3 py-2 bg-base-800 border border-base-700 rounded-lg text-sm font-mono text-gray-200 focus:border-accent-cyan focus:outline-none"
              />
              <div className="text-[10px] text-gray-500 font-mono">
                {formatTime(frameToTime(parseInt(inPointInput) || 0, frameRate))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-gray-400">出点 (帧)</label>
              <input
                type="number"
                value={outPointInput}
                onChange={(e) => setOutPointInput(e.target.value)}
                className="w-full px-3 py-2 bg-base-800 border border-base-700 rounded-lg text-sm font-mono text-gray-200 focus:border-accent-cyan focus:outline-none"
              />
              <div className="text-[10px] text-gray-500 font-mono">
                {formatTime(frameToTime(parseInt(outPointInput) || 0, frameRate))}
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 px-4 py-3 bg-base-850 border-t border-base-700">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm text-gray-400 hover:text-gray-200 transition-colors"
          >
            取消
          </button>
          <button
            onClick={handleSave}
            className="px-4 py-2 text-sm bg-accent-cyan/20 text-accent-cyan rounded-lg hover:bg-accent-cyan/30 transition-colors"
          >
            保存
          </button>
        </div>
      </div>
    </div>
  );
};

export const SegmentList: React.FC = () => {
  const {
    segments,
    currentUser,
    conflicts,
    clipSession,
    project,
    isCollabConnected,
    updateSegment,
    setSegments,
  } = useVideoStore();

  const [editingSegment, setEditingSegment] = useState<ClipSegment | null>(null);
  const [draggedSegmentId, setDraggedSegmentId] = useState<string | null>(null);
  const dragOverSegmentId = useRef<string | null>(null);

  const segmentList = Array.from(segments.values()).sort(
    (a, b) => a.inPoint - b.inPoint
  );
  const { frameRate } = project;
  const { inPoint, outPoint } = clipSession;

  const hasConflict = (segmentId: string): boolean => {
    return conflicts.some(
      (c) => c.segment1Id === segmentId || c.segment2Id === segmentId
    );
  };

  const getUserName = (userId: string): string => {
    return useVideoStore.getState().users.get(userId)?.name || '未知用户';
  };

  const handleAddSegment = () => {
    if (!currentUser || inPoint >= outPoint) return;

    const newSegment: Omit<ClipSegment, 'createdAt' | 'updatedAt'> = {
      id: crypto.randomUUID(),
      projectId: clipSession.projectId,
      ownerId: currentUser.id,
      inPoint,
      outPoint,
      name: `片段 ${segmentList.length + 1}`,
      color: SEGMENT_COLORS[segmentList.length % SEGMENT_COLORS.length],
      isLocked: false,
      lockedBy: null,
      lockedAt: null,
      resolvedRange: null,
      status: 'draft',
      encodedData: null,
      error: null,
    };

    collabService.addSegment(newSegment);
  };

  const handleEditSegment = (segment: ClipSegment) => {
    setEditingSegment(segment);
  };

  const handleSaveEdit = (segmentId: string, updates: Partial<ClipSegment>) => {
    collabService.updateSegment(segmentId, updates);
  };

  const handleDeleteSegment = (segmentId: string) => {
    if (window.confirm('确定要删除这个片段吗？')) {
      collabService.deleteSegment(segmentId);
    }
  };

  const handleToggleLock = (segment: ClipSegment) => {
    if (!currentUser) return;

    if (segment.isLocked) {
      if (segment.lockedBy === currentUser.id) {
        collabService.unlockSegment(segment.id);
      }
    } else {
      collabService.lockSegment(segment.id);
    }
  };

  const handleEncodeSegment = async (segment: ClipSegment) => {
    if (!currentUser || segment.isLocked || segment.status === 'encoding' || segment.status === 'encoded') return;

    const state = useVideoStore.getState();
    const { width, height, frameRate } = state.project;

    if (width === 0 || height === 0 || frameRate === 0) {
      collabService.updateSegment(segment.id, { status: 'error', error: '视频信息不完整' });
      return;
    }

    collabService.updateSegment(segment.id, { status: 'encoding' });

    try {
      const encoder = new LocalFFmpegEncoder();
      await encoder.load({ onProgress: () => {} });

      const framesToEncode = new Map<number, ImageBitmap>();
      const frameOrder: number[] = [];

      for (let i = segment.inPoint; i <= segment.outPoint; i++) {
        const bitmap = state.frameDataCache.get(i);
        if (bitmap) {
          framesToEncode.set(i, bitmap);
          frameOrder.push(i);
        }
      }

      if (frameOrder.length === 0) {
        throw new Error('没有可用的帧数据，请先解码视频');
      }

      const blob = await encoder.encodeFromCanvas(
        framesToEncode,
        frameOrder,
        {
          width,
          height,
          frameRate,
          quality: 'high',
          outputFormat: 'mp4',
        },
        {
          onProgress: (progress, stage) => {
            console.log(`Encoding ${stage}: ${(progress * 100).toFixed(1)}%`);
          },
        }
      );

      const arrayBuffer = await blob.arrayBuffer();

      collabService.updateSegment(segment.id, {
        status: 'encoded',
        encodedData: arrayBuffer,
        error: null,
      });

      encoder.terminate();
    } catch (error) {
      console.error('Encode failed:', error);
      collabService.updateSegment(segment.id, {
        status: 'error',
        error: error instanceof Error ? error.message : '编码失败',
      });
    }
  };

  const handleDragStart = (e: React.DragEvent, segmentId: string) => {
    setDraggedSegmentId(segmentId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent, segmentId: string) => {
    e.preventDefault();
    dragOverSegmentId.current = segmentId;
  };

  const handleDrop = (e: React.DragEvent, targetSegmentId: string) => {
    e.preventDefault();

    if (!draggedSegmentId || draggedSegmentId === targetSegmentId) {
      setDraggedSegmentId(null);
      dragOverSegmentId.current = null;
      return;
    }

    const segmentsArray = Array.from(segments.values()).sort(
      (a, b) => a.inPoint - b.inPoint
    );
    const dragIndex = segmentsArray.findIndex((s) => s.id === draggedSegmentId);
    const dropIndex = segmentsArray.findIndex((s) => s.id === targetSegmentId);

    if (dragIndex === -1 || dropIndex === -1) {
      setDraggedSegmentId(null);
      dragOverSegmentId.current = null;
      return;
    }

    const newSegments = [...segmentsArray];
    const [removed] = newSegments.splice(dragIndex, 1);
    newSegments.splice(dropIndex, 0, removed);

    setSegments(newSegments);
    setDraggedSegmentId(null);
    dragOverSegmentId.current = null;
  };

  if (!isCollabConnected) {
    return (
      <div className="flex flex-col flex-1 bg-base-900 rounded-xl overflow-hidden">
        <div className="flex items-center gap-2 px-4 py-3 bg-base-850 border-b border-base-700">
          <List className="w-4 h-4 text-gray-500" />
          <h3 className="font-medium text-gray-500">片段列表</h3>
        </div>
        <div className="flex flex-col items-center justify-center p-8 text-center">
          <List className="w-8 h-8 text-gray-600 mb-2" />
          <p className="text-xs text-gray-500">未连接到协作会话</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col flex-1 bg-base-900 rounded-xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 bg-base-850 border-b border-base-700">
        <div className="flex items-center gap-2">
          <List className="w-4 h-4 text-accent-cyan" />
          <h3 className="font-medium text-gray-200">片段列表</h3>
          <span className="px-1.5 py-0.5 text-[10px] bg-base-800 text-gray-400 rounded">
            {segmentList.length}
          </span>
        </div>
        <button
          onClick={handleAddSegment}
          disabled={inPoint >= outPoint}
          className="flex items-center gap-1 px-2 py-1 text-xs bg-accent-cyan/20 text-accent-cyan rounded hover:bg-accent-cyan/30 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          添加
        </button>
      </div>

      {conflicts.length > 0 && (
        <div className="p-3 bg-red-500/10 border-b border-red-500/30">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-medium text-red-400">
                检测到 {conflicts.length} 个时间线冲突
              </div>
              <div className="text-[10px] text-red-300/70 mt-0.5">
                部分片段在时间线上存在重叠，请调整片段范围
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {segmentList.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <Film className="w-10 h-10 text-gray-600 mb-3" />
            <p className="text-sm text-gray-500 mb-1">暂无片段</p>
            <p className="text-xs text-gray-600">
              设置入点和出点后，点击"添加"创建片段
            </p>
          </div>
        ) : (
          segmentList.map((segment) => (
            <SegmentItem
              key={segment.id}
              segment={segment}
              isOwner={currentUser?.id === segment.ownerId}
              isLocked={segment.isLocked}
              hasConflict={hasConflict(segment.id)}
              frameRate={frameRate}
              ownerName={getUserName(segment.ownerId)}
              onEdit={() => handleEditSegment(segment)}
              onDelete={() => handleDeleteSegment(segment.id)}
              onToggleLock={() => handleToggleLock(segment)}
              onEncode={() => handleEncodeSegment(segment)}
              onDragStart={(e) => handleDragStart(e, segment.id)}
              onDragOver={(e) => handleDragOver(e, segment.id)}
              onDrop={(e) => handleDrop(e, segment.id)}
            />
          ))
        )}
      </div>

      {editingSegment && (
        <EditSegmentModal
          segment={editingSegment}
          frameRate={frameRate}
          onSave={(updates) => handleSaveEdit(editingSegment.id, updates)}
          onClose={() => setEditingSegment(null)}
        />
      )}
    </div>
  );
};
