import React, { useState, useEffect } from 'react';
import {
  Users,
  Link,
  Unlink,
  Download,
  Merge,
  Loader2,
  Copy,
  Check,
  Palette,
  Wifi,
  WifiOff,
  AlertCircle,
} from 'lucide-react';
import { useVideoStore } from '@/store/videoStore';
import { collabService } from '@/utils/collabService';
import { cn } from '@/lib/utils';
import type { User } from '../../shared/types';

const USER_COLORS = [
  '#00E5CC',
  '#FF6B35',
  '#FFB800',
  '#8B5CF6',
  '#EC4899',
  '#10B981',
  '#3B82F6',
  '#F97316',
];

const CONNECTION_STATUS = {
  disconnected: {
    label: '已断开',
    color: 'text-gray-500',
    bg: 'bg-gray-500/20',
    icon: WifiOff,
  },
  connecting: {
    label: '连接中',
    color: 'text-accent-orange',
    bg: 'bg-accent-orange/20',
    icon: Loader2,
  },
  connected: {
    label: '已连接',
    color: 'text-green-500',
    bg: 'bg-green-500/20',
    icon: Wifi,
  },
};

export const CollabToolbar: React.FC = () => {
  const {
    collabEnabled,
    collabSessionId,
    currentUser,
    segments,
    mergeStatus,
    mergeProgress,
    mergeResult,
    isCollabConnected,
    setCollabEnabled,
    joinCollabSession,
    leaveCollabSession,
    setMergeStatus,
    setMergeProgress,
    setMergeResult,
    resetMerge,
  } = useVideoStore();

  const [sessionIdInput, setSessionIdInput] = useState('');
  const [userName, setUserName] = useState('');
  const [userColor, setUserColor] = useState(USER_COLORS[0]);
  const [isConnecting, setIsConnecting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [mode, setMode] = useState<'solo' | 'collab'>('solo');

  const allSegmentsEncoded =
    segments.size > 0 &&
    Array.from(segments.values()).every((s) => s.status === 'encoded');

  const connectionStatus = isConnecting
    ? 'connecting'
    : isCollabConnected
    ? 'connected'
    : 'disconnected';

  const statusConfig = CONNECTION_STATUS[connectionStatus];
  const StatusIcon = statusConfig.icon;

  const handleModeChange = (newMode: 'solo' | 'collab') => {
    if (newMode === mode) return;
    setMode(newMode);
    setCollabEnabled(newMode === 'collab');

    if (newMode === 'solo' && isCollabConnected) {
      leaveCollabSession();
    }
  };

  const generateSessionId = () => {
    const id = crypto.randomUUID().slice(0, 8).toUpperCase();
    setSessionIdInput(id);
  };

  const handleConnect = async () => {
    if (!sessionIdInput.trim() || !userName.trim()) return;

    setIsConnecting(true);

    const user: User = {
      id: crypto.randomUUID(),
      name: userName.trim(),
      color: userColor,
    };

    try {
      await collabService.connect('ws://localhost:3001/wt');
      
      const project = useVideoStore.getState().project;
      collabService.joinSession(
        sessionIdInput.trim().toUpperCase(),
        user.name,
        user.color,
        project.fileName ? {
          fileName: project.fileName,
          totalFrames: project.totalFrames,
          frameRate: project.frameRate,
          width: project.width,
          height: project.height,
          codec: project.codec,
        } : undefined
      );

      joinCollabSession(sessionIdInput.trim().toUpperCase(), user);
    } catch (error) {
      console.error('Failed to connect:', error);
      useVideoStore.getState().setError(`连接失败: ${(error as Error).message}`);
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDisconnect = () => {
    collabService.disconnect();
    leaveCollabSession();
    resetMerge();
  };

  const handleCopySessionId = () => {
    if (collabSessionId) {
      navigator.clipboard.writeText(collabSessionId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleMerge = async () => {
    if (!allSegmentsEncoded || mergeStatus === 'merging' || !collabSessionId) return;

    setMergeStatus('merging');
    setMergeProgress(0);

    try {
      const encodedSegments = Array.from(segments.values())
        .filter(s => s.status === 'encoded')
        .sort((a, b) => a.inPoint - b.inPoint);

      const segmentOrder = encodedSegments.map(s => s.id);
      collabService.requestMerge(segmentOrder, 'mp4', 'lossless');
    } catch (error) {
      console.error('Merge failed:', error);
      useVideoStore.getState().setError(`合并失败: ${(error as Error).message}`);
      setMergeStatus('error');
    }
  };

  const handleDownload = () => {
    if (!mergeResult) return;

    const url = URL.createObjectURL(mergeResult);
    const a = document.createElement('a');
    a.href = url;
    a.download = `collab-merge-${collabSessionId || 'result'}.mp4`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col w-full bg-base-900 rounded-xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 bg-base-850 border-b border-base-700">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-accent-cyan" />
          <h3 className="font-medium text-gray-200">协作剪辑</h3>
        </div>

        <div className="flex items-center gap-1 p-1 bg-base-800 rounded-lg">
          <button
            onClick={() => handleModeChange('solo')}
            className={cn(
              'px-3 py-1 text-xs rounded-md transition-all',
              mode === 'solo'
                ? 'bg-base-700 text-gray-200'
                : 'text-gray-500 hover:text-gray-300'
            )}
          >
            独立模式
          </button>
          <button
            onClick={() => handleModeChange('collab')}
            className={cn(
              'px-3 py-1 text-xs rounded-md transition-all',
              mode === 'collab'
                ? 'bg-accent-cyan/20 text-accent-cyan'
                : 'text-gray-500 hover:text-gray-300'
            )}
          >
            协作模式
          </button>
        </div>
      </div>

      <div className="p-4 space-y-4">
        {!isCollabConnected ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <div className={cn('p-1.5 rounded-lg', statusConfig.bg)}>
                <StatusIcon
                  className={cn(
                    'w-4 h-4',
                    statusConfig.color,
                    connectionStatus === 'connecting' && 'animate-spin'
                  )}
                />
              </div>
              <div>
                <div className={cn('text-sm font-medium', statusConfig.color)}>
                  {statusConfig.label}
                </div>
                <div className="text-xs text-gray-500">
                  {mode === 'solo'
                    ? '当前为独立剪辑模式'
                    : '请输入会话信息加入协作'}
                </div>
              </div>
            </div>

            {collabEnabled && (
              <>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs text-gray-400">会话 ID</label>
                    <button
                      onClick={generateSessionId}
                      className="text-xs text-accent-cyan hover:underline"
                    >
                      生成新会话
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={sessionIdInput}
                      onChange={(e) =>
                        setSessionIdInput(e.target.value.toUpperCase())
                      }
                      placeholder="输入或生成会话ID"
                      className="flex-1 px-3 py-2 bg-base-800 border border-base-700 rounded-lg text-sm font-mono text-gray-200 focus:border-accent-cyan focus:outline-none"
                      maxLength={8}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs text-gray-400">用户名</label>
                    <input
                      type="text"
                      value={userName}
                      onChange={(e) => setUserName(e.target.value)}
                      placeholder="输入你的名字"
                      className="w-full px-3 py-2 bg-base-800 border border-base-700 rounded-lg text-sm text-gray-200 focus:border-accent-cyan focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs text-gray-400 flex items-center gap-1">
                      <Palette className="w-3 h-3" />
                      颜色标记
                    </label>
                    <div className="flex gap-1.5 flex-wrap">
                      {USER_COLORS.map((color) => (
                        <button
                          key={color}
                          onClick={() => setUserColor(color)}
                          className={cn(
                            'w-6 h-6 rounded transition-all',
                            userColor === color
                              ? 'ring-2 ring-white ring-offset-1 ring-offset-base-900 scale-110'
                              : 'hover:scale-105'
                          )}
                          style={{ backgroundColor: color }}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <button
                  onClick={handleConnect}
                  disabled={
                    isConnecting ||
                    !sessionIdInput.trim() ||
                    !userName.trim()
                  }
                  className={cn(
                    'w-full py-2.5 rounded-lg font-medium text-sm transition-all flex items-center justify-center gap-2',
                    isConnecting || !sessionIdInput.trim() || !userName.trim()
                      ? 'bg-base-700 text-gray-400 cursor-not-allowed'
                      : 'bg-gradient-to-r from-accent-cyan to-accent-purple text-white hover:opacity-90 active:scale-[0.98]'
                  )}
                >
                  {isConnecting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      连接中...
                    </>
                  ) : (
                    <>
                      <Link className="w-4 h-4" />
                      加入协作
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-3 p-3 bg-base-850 rounded-lg">
              <div className="p-2 bg-green-500/20 rounded-lg">
                <Wifi className="w-5 h-5 text-green-500" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-gray-200">
                  已连接到协作会话
                </div>
                <div className="flex items-center gap-1 mt-0.5">
                  <span className="text-xs text-gray-500">会话ID:</span>
                  <span className="text-xs font-mono text-accent-cyan">
                    {collabSessionId}
                  </span>
                  <button
                    onClick={handleCopySessionId}
                    className="p-0.5 hover:bg-base-700 rounded transition-colors"
                  >
                    {copied ? (
                      <Check className="w-3 h-3 text-green-500" />
                    ) : (
                      <Copy className="w-3 h-3 text-gray-500 hover:text-gray-300" />
                    )}
                  </button>
                </div>
              </div>
              {currentUser && (
                <div
                  className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium text-white"
                  style={{ backgroundColor: currentUser.color }}
                >
                  {currentUser.name[0]?.toUpperCase()}
                </div>
              )}
            </div>

            <div className="p-3 bg-base-850 rounded-lg space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Merge className="w-4 h-4 text-accent-orange" />
                  <span className="text-sm font-medium text-gray-200">
                    合并输出
                  </span>
                </div>
                <span className="text-xs text-gray-500">
                  {segments.size} 个片段
                </span>
              </div>

              {!allSegmentsEncoded && segments.size > 0 && (
                <div className="flex items-start gap-2 p-2 bg-accent-orange/10 border border-accent-orange/30 rounded-lg">
                  <AlertCircle className="w-4 h-4 text-accent-orange flex-shrink-0 mt-0.5" />
                  <div className="text-xs text-gray-300">
                    所有片段必须编码完成后才能合并
                  </div>
                </div>
              )}

              {segments.size === 0 && (
                <div className="text-xs text-gray-500 text-center py-2">
                  还没有片段，请先添加并编码片段
                </div>
              )}

              {mergeStatus === 'merging' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-gray-400">正在合并片段...</span>
                    <span className="text-gray-300 font-mono">
                      {Math.round(mergeProgress)}%
                    </span>
                  </div>
                  <div className="h-2 bg-base-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-accent-cyan to-accent-orange rounded-full transition-all duration-300"
                      style={{ width: `${mergeProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {mergeStatus === 'done' && mergeResult && (
                <div className="flex items-center gap-2 p-2 bg-green-500/10 border border-green-500/30 rounded-lg">
                  <Check className="w-4 h-4 text-green-500 flex-shrink-0" />
                  <span className="text-xs text-green-400 flex-1">
                    合并完成！文件大小:{' '}
                    {(mergeResult.size / (1024 * 1024)).toFixed(2)} MB
                  </span>
                </div>
              )}

              <div className="flex gap-2">
                <button
                  onClick={handleMerge}
                  disabled={
                    !allSegmentsEncoded ||
                    mergeStatus === 'merging' ||
                    mergeStatus === 'done'
                  }
                  className={cn(
                    'flex-1 py-2 rounded-lg text-sm font-medium transition-all flex items-center justify-center gap-2',
                    !allSegmentsEncoded ||
                    mergeStatus === 'merging' ||
                    mergeStatus === 'done'
                      ? 'bg-base-700 text-gray-500 cursor-not-allowed'
                      : 'bg-accent-orange/20 text-accent-orange hover:bg-accent-orange/30'
                  )}
                >
                  {mergeStatus === 'merging' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      合并中
                    </>
                  ) : (
                    <>
                      <Merge className="w-4 h-4" />
                      合并片段
                    </>
                  )}
                </button>

                <button
                  onClick={handleDownload}
                  disabled={mergeStatus !== 'done' || !mergeResult}
                  className={cn(
                    'flex-1 py-2 rounded-lg text-sm font-medium transition-all flex items-center justify-center gap-2',
                    mergeStatus !== 'done' || !mergeResult
                      ? 'bg-base-700 text-gray-500 cursor-not-allowed'
                      : 'bg-accent-cyan/20 text-accent-cyan hover:bg-accent-cyan/30'
                  )}
                >
                  <Download className="w-4 h-4" />
                  下载
                </button>
              </div>
            </div>

            <button
              onClick={handleDisconnect}
              className="w-full py-2 border border-red-500/30 text-red-400 rounded-lg text-sm hover:bg-red-500/10 transition-colors flex items-center justify-center gap-2"
            >
              <Unlink className="w-4 h-4" />
              断开连接
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
