import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Scissors, RefreshCw, Server, Cpu, Users } from 'lucide-react';
import { VideoUpload } from '@/components/VideoUpload';
import { VideoPreview } from '@/components/VideoPreview';
import { TimelineEditor } from '@/components/TimelineEditor';
import { ClipPanel } from '@/components/ClipPanel';
import { ResultPreview } from '@/components/ResultPreview';
import { VideoInfoPanel } from '@/components/VideoInfoPanel';
import { UserList } from '@/components/UserList';
import { SegmentList } from '@/components/SegmentList';
import { CollabToolbar } from '@/components/CollabToolbar';
import { useVideoStore } from '@/store/videoStore';
import { VideoDecoderService } from '@/utils/videoDecoder';
import { createTransportClient, checkWebSocketSupport } from '@/utils/webTransportClient';
import { resolveClipRange } from '@/utils/clipUtils';
import { LocalFFmpegEncoder } from '@/utils/localEncoder';
import { collabService } from '@/utils/collabService';
import { getUserColor } from '../../api/utils/collabUtils';
import type { ClipSegment } from '../../shared/types';

export default function Home() {
  const {
    project,
    clipSession,
    frameDataCache,
    setProject,
    setClipRange,
    setClipStatus,
    setSendProgress,
    setEncodeProgress,
    setResult,
    setError,
    resetProject,
    resetClipSession,
    addFrame,
    addKeyFrame,
    setIsDecoding,
    setDecodeProgress,
    collabEnabled,
    collabSessionId,
    currentUser,
    isCollabConnected,
    setCollabEnabled,
    joinCollabSession,
    leaveCollabSession,
    setCollabConnected,
    segments,
    addSegment,
    updateSegment,
    setSegments,
    setMergeResult,
    resetMerge,
  } = useVideoStore();

  const [webCodecsSupported, setWebCodecsSupported] = useState(true);
  const [useServerEncoding, setUseServerEncoding] = useState(false);
  const [showCollabPanel, setShowCollabPanel] = useState(false);
  const [collabSessionInput, setCollabSessionInput] = useState('');
  const [userName, setUserName] = useState(`用户${Math.floor(Math.random() * 10000)}`);
  const decoderRef = useRef<VideoDecoderService | null>(null);
  const localEncoderRef = useRef<LocalFFmpegEncoder | null>(null);
  const frameCacheRef = useRef<Map<number, VideoFrame>>(new Map());
  const collabConnectedRef = useRef(false);

  useEffect(() => {
    const checkSupport = async () => {
      const webCodecs = 'VideoDecoder' in window;
      setWebCodecsSupported(webCodecs);
    };
    checkSupport();

    localEncoderRef.current = new LocalFFmpegEncoder();
  }, []);

  const handleFileSelect = useCallback(async (file: File) => {
    if (decoderRef.current) {
      decoderRef.current.abort();
      decoderRef.current = null;
    }

    resetProject();
    resetClipSession();
    frameCacheRef.current.clear();

    setProject({
      file,
      fileName: file.name,
      fileSize: file.size,
    });
    setIsDecoding(true);

    const decoder = new VideoDecoderService(file, {
      onFrame: async (frame, frameInfo) => {
        try {
          const imageBitmap = await createImageBitmap(frame);
          addFrame(frameInfo, imageBitmap);
          frame.close();
        } catch (e) {
          console.error('Error processing frame:', e);
          frame.close();
        }
      },
      onProgress: (progress) => {
        setDecodeProgress(progress);
      },
      onComplete: (result) => {
        setProject({
          width: result.width,
          height: result.height,
          frameRate: result.frameRate,
          duration: result.duration,
          totalFrames: result.totalFrames,
          codec: result.codec,
          keyFrameIndices: result.keyFrameIndices,
          frames: result.frames,
        });
        setClipRange(0, Math.min(100, result.totalFrames - 1));
        setIsDecoding(false);

        result.keyFrameIndices.forEach((index) => addKeyFrame(index));
      },
      onError: (error) => {
        setError(`解码失败: ${error.message}`);
        setIsDecoding(false);
      },
    });

    decoderRef.current = decoder;
    decoder.start();
  }, [addFrame, addKeyFrame, resetProject, resetClipSession, setClipRange, setDecodeProgress, setError, setIsDecoding, setProject]);

  const handleStartClip = useCallback(async (options: { quality: 'lossless' | 'high' | 'medium'; format: 'mp4' | 'webm' | 'mkv' }, segmentId?: string) => {
    setClipStatus('preparing');

    const range = resolveClipRange(project.frames, {
      inPoint: clipSession.inPoint,
      outPoint: clipSession.outPoint,
    });

    if (collabEnabled && segmentId && currentUser) {
      await handleCollabSegmentEncode(segmentId, range, options);
    } else if (useServerEncoding) {
      await startServerEncoding(range, options);
    } else {
      await startLocalEncoding(range, options);
    }
  }, [clipSession.inPoint, clipSession.outPoint, project.frames, project.codec, project.width, project.height, project.frameRate, useServerEncoding, collabEnabled, currentUser, setClipStatus, setEncodeProgress, setError, setResult, setSendProgress, frameDataCache]);

  const handleCollabSegmentEncode = useCallback(async (
    segmentId: string,
    range: any,
    options: { quality: 'lossless' | 'high' | 'medium'; format: 'mp4' | 'webm' | 'mkv' }
  ) => {
    try {
      if (!currentUser) return;

      collabService.updateSegment(segmentId, { status: 'encoding' });
      setClipStatus('encoding');
      setSendProgress(1);

      const encoder = localEncoderRef.current!;
      
      const frameOrder: number[] = [];
      for (let i = range.outputStartFrame; i <= range.outputEndFrame; i++) {
        frameOrder.push(i);
      }

      const result = await encoder.encodeFromCanvas(
        frameDataCache,
        frameOrder,
        {
          width: project.width,
          height: project.height,
          frameRate: project.frameRate,
          quality: options.quality,
          outputFormat: options.format,
        },
        {
          onProgress: (progress: number, stage: 'receiving' | 'encoding' | 'muxing') => {
            setEncodeProgress(progress, stage);
          },
        }
      );

      const arrayBuffer = await result.arrayBuffer();
      
      collabService.updateSegment(segmentId, {
        status: 'encoded',
        encodedData: arrayBuffer,
      });

      setClipStatus('done');
      setResult(result);
    } catch (error) {
      const errorMsg = (error as Error).message;
      setError(`编码失败: ${errorMsg}`);
      if (segmentId) {
        collabService.updateSegment(segmentId, {
          status: 'error',
          error: errorMsg,
        });
      }
    }
  }, [currentUser, frameDataCache, project.width, project.height, project.frameRate, setClipStatus, setEncodeProgress, setError, setResult, setSendProgress]);

  const startServerEncoding = async (
    range: any,
    options: { quality: 'lossless' | 'high' | 'medium'; format: 'mp4' | 'webm' | 'mkv' }
  ) => {
    try {
      const sessionId = crypto.randomUUID();
      const serverUrl = `ws://localhost:3001/wt`;

      const client = createTransportClient(true, serverUrl, sessionId, {
        onProgress: (progress, stage) => {
          if (stage === 'sending' || stage === 'receiving') {
            setSendProgress(progress);
          } else {
            setEncodeProgress(progress, stage);
          }
        },
        onResult: (data) => {
          const blob = new Blob([data], { type: `video/${options.format}` });
          setResult(blob);
          client.disconnect();
        },
        onError: (error) => {
          setError(error);
          client.disconnect();
        },
        onConnected: () => {
          sendFrames(client, range, options);
        },
      });

      setClipStatus('sending');
      await client.connect();
    } catch (error) {
      setError(`连接服务器失败: ${(error as Error).message}. 请尝试使用本地编码模式。`);
    }
  };

  const startLocalEncoding = async (
    range: any,
    options: { quality: 'lossless' | 'high' | 'medium'; format: 'mp4' | 'webm' | 'mkv' }
  ) => {
    try {
      setClipStatus('encoding');
      setSendProgress(1);

      const encoder = localEncoderRef.current!;
      
      const frameOrder: number[] = [];
      for (let i = range.outputStartFrame; i <= range.outputEndFrame; i++) {
        frameOrder.push(i);
      }

      const result = await encoder.encodeFromCanvas(
        frameDataCache,
        frameOrder,
        {
          width: project.width,
          height: project.height,
          frameRate: project.frameRate,
          quality: options.quality,
          outputFormat: options.format,
        },
        (progress: number, stage: 'receiving' | 'encoding' | 'muxing') => {
          setEncodeProgress(progress, stage);
        }
      );

      setResult(result);
    } catch (error) {
      setError(`编码失败: ${(error as Error).message}`);
    }
  };

  const sendFrames = async (
    client: any,
    range: any,
    options: { quality: 'lossless' | 'high' | 'medium'; format: 'mp4' | 'webm' | 'mkv' }
  ) => {
    await client.sendInitSession(
      project.codec,
      project.width,
      project.height,
      project.frameRate,
      range.actualEndFrame - range.actualStartFrame + 1
    );

    const totalFrames = range.actualEndFrame - range.actualStartFrame + 1;
    for (let i = range.actualStartFrame; i <= range.actualEndFrame; i++) {
      const frame = project.frames[i];
      const frameData = frameCacheRef.current.get(i);

      if (frameData) {
        const canvas = document.createElement('canvas');
        canvas.width = project.width;
        canvas.height = project.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(frameData, 0, 0);
          const imageData = ctx.getImageData(0, 0, project.width, project.height);
          await client.sendFrame(
            i,
            frame.type as 'key' | 'delta',
            frame.pts,
            frame.duration,
            imageData.data.buffer
          );
        }
      }

      setSendProgress((i - range.actualStartFrame + 1) / totalFrames);
    }

    setClipStatus('encoding');
    await client.sendEncodeRequest(
      range.outputStartFrame,
      range.outputEndFrame,
      project.codec,
      options.quality,
      options.format
    );
  };

  const handleReset = () => {
    resetClipSession();
  };

  const handleFullReset = () => {
    if (decoderRef.current) {
      decoderRef.current.abort();
      decoderRef.current = null;
    }
    if (collabEnabled) {
      collabService.disconnect();
      leaveCollabSession();
    }
    resetProject();
    resetClipSession();
    resetMerge();
    frameCacheRef.current.clear();
  };

  const handleToggleCollab = useCallback(async (enabled: boolean) => {
    if (!enabled) {
      collabService.disconnect();
      leaveCollabSession();
      setCollabEnabled(false);
      collabConnectedRef.current = false;
      return;
    }

    if (!project.file || project.totalFrames === 0) {
      setError('请先上传并解码视频');
      return;
    }

    if (!collabSessionInput.trim()) {
      setError('请输入会话ID');
      return;
    }

    const userId = crypto.randomUUID();
    const userColor = getUserColor(userId);
    const user = { id: userId, name: userName.trim() || '匿名用户', color: userColor };

    try {
      await collabService.connect('ws://localhost:3001/wt');
      
      collabService.joinSession(
        collabSessionInput.trim(),
        user.name,
        user.color,
        {
          fileName: project.fileName,
          totalFrames: project.totalFrames,
          frameRate: project.frameRate,
          width: project.width,
          height: project.height,
          codec: project.codec,
        }
      );

      joinCollabSession(collabSessionInput.trim(), user);
      setCollabEnabled(true);
      collabConnectedRef.current = true;
    } catch (error) {
      setError(`连接协作服务器失败: ${(error as Error).message}`);
      leaveCollabSession();
      setCollabEnabled(false);
      collabConnectedRef.current = false;
    }
  }, [project, collabSessionInput, userName, joinCollabSession, leaveCollabSession, setCollabEnabled, setError]);

  const handleCreateCollabSession = useCallback(() => {
    const newSessionId = `collab_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 8)}`;
    setCollabSessionInput(newSessionId);
  }, []);

  const handleAddSegment = useCallback(() => {
    if (!currentUser || !collabSessionId) return;

    const segmentId = `seg_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 6)}`;
    const segment: Omit<ClipSegment, 'createdAt' | 'updatedAt'> = {
      id: segmentId,
      projectId: project.fileName || 'default',
      ownerId: currentUser.id,
      inPoint: clipSession.inPoint,
      outPoint: clipSession.outPoint,
      name: `片段 ${segments.size + 1}`,
      color: currentUser.color,
      isLocked: false,
      lockedBy: null,
      lockedAt: null,
      resolvedRange: null,
      status: 'draft',
      encodedData: null,
      error: null,
    };

    collabService.addSegment(segment);
  }, [currentUser, collabSessionId, project.fileName, clipSession.inPoint, clipSession.outPoint, segments.size]);

  const handleDeleteSegment = useCallback((segmentId: string) => {
    if (!currentUser) return;
    collabService.deleteSegment(segmentId);
  }, [currentUser]);

  const handleEncodeSegment = useCallback(async (segmentId: string) => {
    const segment = segments.get(segmentId);
    if (!segment || !currentUser) return;

    setClipRange(segment.inPoint, segment.outPoint);
    
    setTimeout(() => {
      handleStartClip({ quality: 'lossless', format: 'mp4' }, segmentId);
    }, 100);
  }, [segments, currentUser, setClipRange, handleStartClip]);

  const handleLockSegment = useCallback((segmentId: string) => {
    collabService.lockSegment(segmentId);
  }, []);

  const handleUnlockSegment = useCallback((segmentId: string) => {
    collabService.unlockSegment(segmentId);
  }, []);

  const handleMergeSegments = useCallback(() => {
    if (!collabSessionId || segments.size === 0) return;

    const encodedSegments = Array.from(segments.values())
      .filter(s => s.status === 'encoded')
      .sort((a, b) => a.inPoint - b.inPoint);

    if (encodedSegments.length === 0) {
      setError('没有已编码的片段可以合并');
      return;
    }

    const segmentOrder = encodedSegments.map(s => s.id);
    collabService.requestMerge(segmentOrder, 'mp4', 'lossless');
  }, [collabSessionId, segments, setError]);

  if (!webCodecsSupported) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="max-w-md p-8 bg-base-900 rounded-xl text-center">
          <div className="text-6xl mb-4">⚠️</div>
          <h2 className="text-xl font-semibold text-gray-100 mb-2">
            浏览器不支持
          </h2>
          <p className="text-gray-400 text-sm mb-4">
            您的浏览器不支持本系统所需的现代Web API：
          </p>
          <ul className="text-sm space-y-1 mb-6">
            <li className={webCodecsSupported ? 'text-green-400' : 'text-red-400'}>
              {webCodecsSupported ? '✓' : '✗'} WebCodecs API
            </li>
          </ul>
          <p className="text-xs text-gray-500">
            请使用 Chrome 94+ 或 Edge 94+ 浏览器
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-base-950">
      <header className="flex items-center justify-between px-6 py-4 bg-base-900 border-b border-base-800">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-accent-cyan/20 to-accent-orange/20 flex items-center justify-center">
            <Scissors className="w-5 h-5 text-accent-cyan" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-gray-100">
              帧精确视频剪辑系统
            </h1>
            <p className="text-xs text-gray-500">
              WebCodecs + FFmpeg WASM {collabEnabled && '· 协作模式'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          {project.file && (
            <button
              onClick={() => setShowCollabPanel(!showCollabPanel)}
              className={`flex items-center gap-2 px-3 py-2 text-sm rounded-lg transition-colors ${
                showCollabPanel || collabEnabled
                  ? 'bg-accent-cyan/20 text-accent-cyan'
                  : 'text-gray-400 hover:text-gray-200'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>协作</span>
              {collabEnabled && (
                <span className={`w-2 h-2 rounded-full ${isCollabConnected ? 'bg-green-500' : 'bg-red-500'}`} />
              )}
            </button>
          )}

          <div className="flex items-center gap-2 px-3 py-1.5 bg-base-850 rounded-lg">
            <button
              onClick={() => setUseServerEncoding(false)}
              className={`flex items-center gap-1.5 px-2 py-1 rounded text-xs transition-colors ${
                !useServerEncoding
                  ? 'bg-accent-cyan/20 text-accent-cyan'
                  : 'text-gray-400 hover:text-gray-200'
              }`}
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>本地编码</span>
            </button>
            <button
              onClick={() => setUseServerEncoding(true)}
              className={`flex items-center gap-1.5 px-2 py-1 rounded text-xs transition-colors ${
                useServerEncoding
                  ? 'bg-accent-cyan/20 text-accent-cyan'
                  : 'text-gray-400 hover:text-gray-200'
              }`}
            >
              <Server className="w-3.5 h-3.5" />
              <span>服务器编码</span>
            </button>
          </div>

          {project.file && (
            <button
              onClick={handleFullReset}
              className="flex items-center gap-2 px-3 py-2 text-sm text-gray-400 hover:text-gray-200 transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              <span>重新上传</span>
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 overflow-hidden">
        {!project.file ? (
          <div className="h-full p-8">
            <VideoUpload onFileSelect={handleFileSelect} />
          </div>
        ) : (
          <div className="h-full flex flex-col p-4 gap-4 overflow-hidden">
            {showCollabPanel && (
              <div className="flex-shrink-0">
                <CollabToolbar />
              </div>
            )}

            <div className="flex-1 flex gap-4 min-h-0 overflow-hidden">
              <div className="flex-1 flex flex-col gap-4 min-w-0">
                <VideoInfoPanel />
                <div className="flex-1 min-h-0">
                  <VideoPreview />
                </div>
              </div>

              <div className="w-80 flex flex-col gap-4 flex-shrink-0 overflow-y-auto">
                {collabEnabled ? (
                  <>
                    <UserList />
                    <SegmentList />
                  </>
                ) : (
                  <>
                    {clipSession.status === 'done' ? (
                      <ResultPreview onReset={handleReset} />
                    ) : (
                      <ClipPanel onStartClip={handleStartClip} />
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="flex-shrink-0">
              <TimelineEditor height={collabEnabled ? 200 : 120} />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
