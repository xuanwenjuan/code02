## 1. 架构设计

```mermaid
flowchart TB
    subgraph "浏览器前端（多用户）"
        A1["用户1：时间线编辑器"] --> B["WebCodecs VideoDecoder"]
        A2["用户2：时间线编辑器"] --> B
        A3["用户N：时间线编辑器"] --> B
        B --> C["帧数据缓冲区"]
        C --> D["协作状态管理器"]
        D --> E["片段锁管理"]
        E --> F["WebSocket/WebTransport客户端"]
        G["用户列表/光标同步"] --> F
        F --> H["剪辑结果接收器"]
        H --> I["预览与下载"]
    end

    subgraph "Node.js后端"
        J["WebSocket/WebTransport服务器"] --> K["协作会话管理器"]
        K --> L["并发控制/片段锁"]
        L --> M["冲突检测与合并"]
        M --> N["片段剪辑队列"]
        N --> O["FFmpeg WASM编码器"]
        O --> P["多片段拼接器"]
        P --> Q["最终视频生成"]
        Q --> R["结果回传"]
        K --> S["实时状态广播"]
        S --> J
    end

    F -->|"帧数据流/同步消息"| J
    R -->|"最终剪辑结果"| H
```

## 2. 技术说明

- **前端**：React@18 + TailwindCSS@3 + Vite
- **初始化工具**：Vite
- **后端**：Node.js + @ffmpeg/ffmpeg(WASM) + http3(WebTransport)
- **数据库**：无（纯流式处理，不持久化）
- **关键API**：WebCodecs API、WebTransport API、Web Workers

### 技术选型详情

| 模块 | 技术 | 说明 |
|------|------|------|
| 前端框架 | React 18 | 组件化开发，Hooks状态管理 |
| 样式方案 | TailwindCSS 3 | 原子化CSS，快速构建暗色UI |
| 构建工具 | Vite | HMR快速开发，ESM原生支持 |
| 视频解码 | WebCodecs VideoDecoder | 浏览器原生视频解码，零依赖 |
| 帧数据传输 | WebTransport / WebSocket | 基于QUIC或TCP的低延迟双向通信 |
| 视频编码 | @ffmpeg/ffmpeg (WASM) | 浏览器端FFmpeg WASM变体，无损编码 |
| 实时同步 | WebSocket | 多用户状态实时广播 |
| 协作会话管理 | 内存会话存储 | 无数据库，纯内存协作 |
| 冲突检测 | 时间轴重叠算法 | 自动检测和解决多用户片段冲突 |
| 结果合并 | FFmpeg concat demuxer | 多片段无损拼接 |
| 并行处理 | Web Workers | 帧解码与UI渲染分离，避免阻塞 |
| 时间线渲染 | Canvas 2D | 高性能帧分布可视化，多用户光标同步 |
| 状态管理 | Zustand | 轻量级状态管理，适合中等复杂度 |

## 3. 路由定义

| 路由 | 用途 |
|------|------|
| / | 主页面 — 视频上传、时间线编辑、剪辑操作、结果预览 |

## 4. API定义

### 4.1 WebTransport通信协议

前端与后端通过WebTransport进行双向流式通信，使用自定义二进制协议：

#### 消息类型定义

```typescript
enum MessageType {
  INIT_SESSION = 0x01,
  FRAME_DATA = 0x02,
  ENCODE_REQUEST = 0x03,
  ENCODE_PROGRESS = 0x04,
  ENCODE_RESULT = 0x05,
  ERROR = 0xFF,
}

interface InitSessionMessage {
  type: MessageType.INIT_SESSION;
  sessionId: string;
  videoCodec: string;
  width: number;
  height: number;
  frameRate: number;
  totalFrames: number;
}

interface FrameDataMessage {
  type: MessageType.FRAME_DATA;
  sessionId: string;
  frameIndex: number;
  frameType: 'key' | 'delta';
  timestamp: number;
  duration: number;
  data: ArrayBuffer;
}

interface EncodeRequestMessage {
  type: MessageType.ENCODE_REQUEST;
  sessionId: string;
  startFrame: number;
  endFrame: number;
  codec: string;
  quality: 'lossless' | 'high' | 'medium';
  outputFormat: 'mp4' | 'webm' | 'mkv';
}

interface EncodeProgressMessage {
  type: MessageType.ENCODE_PROGRESS;
  sessionId: string;
  currentFrame: number;
  totalFrames: number;
  stage: 'receiving' | 'encoding' | 'muxing';
}

interface EncodeResultMessage {
  type: MessageType.ENCODE_RESULT;
  sessionId: string;
  fileSize: number;
  data: ArrayBuffer;
}
```

### 4.2 帧精确剪辑逻辑

```typescript
interface FrameInfo {
  index: number;
  pts: number;
  dts: number;
  duration: number;
  type: 'key' | 'delta';
  size: number;
}

interface ClipRange {
  inPoint: number;
  outPoint: number;
}

interface ResolvedClipRange {
  actualStartFrame: number;
  actualEndFrame: number;
  outputStartFrame: number;
  outputEndFrame: number;
  referenceFramesNeeded: FrameInfo[];
}

function resolveClipRange(
  frames: FrameInfo[],
  clipRange: ClipRange
): ResolvedClipRange {
  const { inPoint, outPoint } = clipRange;
  let actualStart = inPoint;
  let actualEnd = outPoint;

  if (frames[inPoint].type !== 'key') {
    for (let i = inPoint - 1; i >= 0; i--) {
      if (frames[i].type === 'key') {
        actualStart = i;
        break;
      }
    }
  }

  if (frames[outPoint].type !== 'key') {
    for (let i = outPoint + 1; i < frames.length; i++) {
      actualEnd = i;
      break;
    }
  }

  return {
    actualStartFrame: actualStart,
    actualEndFrame: actualEnd,
    outputStartFrame: inPoint,
    outputEndFrame: outPoint,
    referenceFramesNeeded: frames.slice(actualStart, actualEnd + 1),
  };
}
```

## 5. 服务端架构图

```mermaid
flowchart LR
    A["WebTransport控制器"] --> B["会话管理器"]
    B --> C["帧数据缓冲区"]
    C --> D["FFmpeg WASM编码器"]
    D --> E["Muxer封装器"]
    E --> F["结果回传"]
```

### 服务端处理流程

1. **WebTransport控制器**：接收WebTransport连接，创建双向流
2. **会话管理器**：为每次剪辑任务创建会话，管理帧数据接收状态
3. **帧数据缓冲区**：按帧序号重组接收到的帧数据，确保有序完整
4. **FFmpeg WASM编码器**：加载FFmpeg WASM，输入原始帧数据，执行无损编码
5. **Muxer封装器**：将编码后的帧封装为目标格式（MP4/WebM）
6. **结果回传**：通过WebTransport将结果文件流式回传前端

## 6. 数据模型

本项目为纯流式处理架构，不使用数据库。核心数据结构如下：

### 6.1 前端数据结构

```typescript
interface VideoProject {
  file: File;
  fileName: string;
  fileSize: number;
  codec: string;
  width: number;
  height: number;
  frameRate: number;
  duration: number;
  totalFrames: number;
  keyFrameIndices: number[];
  frames: FrameInfo[];
}

interface ClipSession {
  id: string;
  project: VideoProject;
  inPoint: number;
  outPoint: number;
  resolvedRange: ResolvedClipRange;
  status: 'preparing' | 'sending' | 'encoding' | 'done' | 'error';
  sendProgress: number;
  encodeProgress: number;
  resultUrl: string | null;
}
```

### 6.2 后端数据结构

```typescript
interface ServerSession {
  id: string;
  codec: string;
  width: number;
  height: number;
  frameRate: number;
  receivedFrames: Map<number, FrameBuffer>;
  expectedFrames: { start: number; end: number };
  status: 'receiving' | 'encoding' | 'done' | 'error';
  resultBuffer: Buffer | null;
}

interface FrameBuffer {
  index: number;
  type: 'key' | 'delta';
  timestamp: number;
  duration: number;
  data: Buffer;
}
```

## 7. 多用户协作功能

### 7.1 协作架构图

```mermaid
sequenceDiagram
    participant U1 as 用户1
    participant U2 as 用户2
    participant Server as 协作服务器
    participant FFmpeg as FFmpeg合并器

    Note over U1,Server: 阶段1：加入会话
    U1->>Server: JOIN_COLLAB(sessionId, user1, projectInfo)
    Server->>U1: STATE_SYNC(users=[user1], segments=[])
    U2->>Server: JOIN_COLLAB(sessionId, user2)
    Server->>U1: USER_JOINED(user2)
    Server->>U2: STATE_SYNC(users=[user1, user2], segments=[])

    Note over U1,Server: 阶段2：实时协作
    U1->>Server: CURSOR_SYNC(frame=120)
    Server->>U2: CURSOR_SYNC(user1, frame=120)
    U1->>Server: CLIP_RANGE_ADD(segmentA: 100-200)
    Server->>U1: CONFLICT_WARNING? (检查冲突)
    Server->>U2: CLIP_RANGE_ADD(segmentA)
    U2->>Server: CLIP_RANGE_ADD(segmentB: 300-400)
    Server->>U1: CLIP_RANGE_ADD(segmentB)

    Note over U1,Server: 阶段3：片段编码
    U1->>Server: CLIP_RANGE_UPDATE(segmentA.status='encoding')
    U1->>Server: FRAME_DATA(100-200)
    Server->>FFmpeg: 编码片段A
    FFmpeg-->>Server: 片段A编码完成
    Server->>U1: CLIP_RANGE_UPDATE(segmentA.status='encoded')
    Server->>U2: CLIP_RANGE_UPDATE(segmentA.status='encoded')

    Note over U1,FFmpeg: 阶段4：合并输出
    U1->>Server: MERGE_REQUEST(segmentOrder=[A,B])
    Server->>U1: MERGE_PROGRESS(encoding, 0%)
    Server->>U2: MERGE_PROGRESS(encoding, 0%)
    Server->>FFmpeg: 合并片段A+B
    loop 合并进度
        Server->>U1: MERGE_PROGRESS(concatenating, 50%)
        Server->>U2: MERGE_PROGRESS(concatenating, 50%)
    end
    FFmpeg-->>Server: 最终视频
    Server->>U1: MERGE_RESULT(finalVideo)
    Server->>U2: MERGE_RESULT(finalVideo)
```

### 7.2 冲突检测算法

```typescript
function detectConflicts(
  segments: ClipSegment[],
  newSegment: Omit<ClipSegment, 'createdAt' | 'updatedAt'>
): ConflictInfo[] {
  const conflicts: ConflictInfo[] = [];

  for (const existing of segments) {
    if (existing.id === newSegment.id) continue;

    const overlapStart = Math.max(existing.inPoint, newSegment.inPoint);
    const overlapEnd = Math.min(existing.outPoint, newSegment.outPoint);

    if (overlapStart < overlapEnd) {
      const overlapFrames = overlapEnd - overlapStart;
      const minDuration = Math.min(
        existing.outPoint - existing.inPoint,
        newSegment.outPoint - newSegment.inPoint
      );

      if (overlapFrames > minDuration * 0.1) {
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

function resolveConflicts(
  segments: ClipSegment[],
  conflicts: ConflictInfo[]
): { resolved: ClipSegment[]; warnings: string[] } {
  const warnings: string[] = [];
  const resolved = [...segments];

  for (const conflict of conflicts) {
    const seg1 = resolved.find(s => s.id === conflict.segment1Id)!;
    const seg2 = resolved.find(s => s.id === conflict.segment2Id)!;

    if (seg1.ownerId === seg2.ownerId) {
      if (seg1.updatedAt > seg2.updatedAt) {
        seg2.outPoint = Math.min(seg2.outPoint, seg1.inPoint);
        warnings.push(`自动调整片段"${seg2.name}"结束时间以避免与"${seg1.name}"冲突`);
      } else {
        seg1.outPoint = Math.min(seg1.outPoint, seg2.inPoint);
        warnings.push(`自动调整片段"${seg1.name}"结束时间以避免与"${seg2.name}"冲突`);
      }
    } else {
      warnings.push(`片段"${seg1.name}"与"${seg2.name}"存在重叠，请手动调整`);
      conflict.resolution = 'manual';
    }
  }

  return { resolved, warnings };
}
```

### 7.3 多片段合并算法

```typescript
async function mergeSegments(
  segments: ClipSegment[],
  segmentOrder: string[],
  outputFormat: 'mp4' | 'webm' | 'mkv'
): Promise<ArrayBuffer> {
  const orderedSegments = segmentOrder
    .map(id => segments.find(s => s.id === id)!)
    .filter(s => s && s.status === 'encoded' && s.encodedData);

  if (orderedSegments.length === 0) {
    throw new Error('没有可用的已编码片段');
  }

  const tempFiles: string[] = [];

  try {
    for (let i = 0; i < orderedSegments.length; i++) {
      const seg = orderedSegments[i];
      const fileName = `segment_${i}.${outputFormat}`;
      await ffmpeg.writeFile(fileName, new Uint8Array(seg.encodedData!));
      tempFiles.push(fileName);
    }

    const concatFile = 'concat_list.txt';
    const concatContent = tempFiles.map(f => `file '${f}'`).join('\n');
    await ffmpeg.writeFile(concatFile, concatContent);

    await ffmpeg.exec([
      '-f', 'concat',
      '-safe', '0',
      '-i', concatFile,
      '-c', 'copy',
      `-f`, outputFormat,
      `output.${outputFormat}`
    ]);

    const result = await ffmpeg.readFile(`output.${outputFormat}`);
    return result.buffer;
  } finally {
    for (const file of [...tempFiles, 'concat_list.txt', `output.${outputFormat}`]) {
      try { await ffmpeg.deleteFile(file); } catch {}
    }
  }
}
```

### 7.4 协作状态管理

```typescript
class CollaborativeSessionManager {
  private sessions: Map<string, CollaborativeSession> = new Map();
  private userConnections: Map<string, Set<WebSocket>> = new Map();

  joinSession(
    sessionId: string,
    user: User,
    projectInfo?: VideoProject
  ): CollaborativeSession {
    let session = this.sessions.get(sessionId);

    if (!session) {
      if (!projectInfo) {
        throw new Error('创建会话需要提供项目信息');
      }
      session = {
        id: sessionId,
        projectId: `proj_${Date.now()}`,
        projectName: projectInfo.fileName,
        totalFrames: projectInfo.totalFrames,
        frameRate: projectInfo.frameRate,
        users: new Map([[user.id, user]]),
        segments: new Map(),
        createdAt: Date.now(),
        createdBy: user.id,
        mergeStatus: 'idle',
        mergeProgress: 0,
        finalResult: null,
      };
      this.sessions.set(sessionId, session);
    } else {
      session.users.set(user.id, user);
    }

    this.broadcast(sessionId, {
      type: MessageType.USER_JOINED,
      sessionId,
      user,
    });

    return session;
  }

  addSegment(sessionId: string, segment: Omit<ClipSegment, 'createdAt' | 'updatedAt'>): ClipSegment {
    const session = this.getSession(sessionId);
    const fullSegment: ClipSegment = {
      ...segment,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    const conflicts = this.detectConflicts(
      Array.from(session.segments.values()),
      segment
    );

    if (conflicts.length > 0) {
      this.broadcast(sessionId, {
        type: MessageType.CONFLICT_WARNING,
        sessionId,
        conflicts,
      });
    }

    session.segments.set(segment.id, fullSegment);
    this.broadcast(sessionId, {
      type: MessageType.CLIP_RANGE_ADD,
      sessionId,
      segment: fullSegment,
    });

    return fullSegment;
  }

  broadcast(sessionId: string, message: ServerMessage): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    const connections = this.userConnections.get(sessionId);
    if (!connections) return;

    const data = JSON.stringify(message);
    for (const ws of connections) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(data);
      }
    }
  }
}
```
