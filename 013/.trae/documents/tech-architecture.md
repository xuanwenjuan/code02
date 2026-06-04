## 1. 架构设计

```mermaid
flowchart TB
    subgraph "浏览器前端"
        SW["Service Worker<br/>离线缓存/后台同步"]
        BC["BroadcastChannel<br/>跨标签页通信"]
        WL["Web Locks API<br/>写入锁控制"]
        OPFS["OPFS<br/>文档本地存储"]
        UI["React UI<br/>页面渲染"]
        Sync["同步引擎<br/>在线/离线队列"]
    end

    subgraph "后端服务"
        Auth["Auth模块<br/>JWT认证"]
        DocAPI["文档API<br/>元数据CRUD"]
        WSS["WebSocket<br/>实时推送"]
    end

    subgraph "数据层"
        SQLite["SQLite<br/>用户/文档数据"]
    end

    UI --> WL
    UI --> OPFS
    UI --> Sync
    UI --> BC
    Sync --> SW
    SW --> Auth
    SW --> DocAPI
    Sync --> WSS
    Auth --> SQLite
    DocAPI --> SQLite
    WSS --> SQLite
```

## 2. 技术说明

- 前端：React@18 + TypeScript + TailwindCSS@3 + Vite
- 状态管理：Zustand
- 初始化工具：vite-init
- 后端：Express@4 + TypeScript（ESM格式）
- 数据库：SQLite（better-sqlite3）
- 认证：JWT（jsonwebtoken）
- 实时通信：WebSocket（ws）
- 前端存储：OPFS（navigator.storage.getDirectory）
- 并发控制：Web Locks API（navigator.locks.request）
- 跨标签页通信：BroadcastChannel API
- 离线支持：Service Worker + Online/Offline事件监听

## 3. 路由定义

| 路由 | 用途 |
|------|------|
| /login | 用户登录/注册页面 |
| / | 文档列表页（需认证） |
| /doc/:id | 文档编辑页（需认证） |

## 4. API定义

### 4.1 认证相关

```typescript
interface RegisterRequest {
  email: string;
  password: string;
}

interface LoginRequest {
  email: string;
  password: string;
}

interface AuthResponse {
  token: string;
  user: { id: string; email: string };
}

// POST /api/auth/register
// POST /api/auth/login
```

### 4.2 文档元数据相关

```typescript
interface DocumentMeta {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  version: number;
  syncStatus: "synced" | "pending" | "conflict";
}

interface DocumentContent {
  id: string;
  content: string;
  version: number;
  updatedAt: number;
}

// GET    /api/documents          - 获取文档列表
// POST   /api/documents          - 创建文档
// GET    /api/documents/:id      - 获取文档详情（含内容）
// PUT    /api/documents/:id      - 更新文档（含版本冲突检测）
// DELETE /api/documents/:id      - 删除文档
```

### 4.3 WebSocket消息

```typescript
interface WsMessage {
  type: "doc_updated" | "doc_deleted" | "sync_request";
  payload: {
    docId: string;
    version: number;
    userId: string;
  };
}
```

## 5. 服务端架构图

```mermaid
flowchart LR
    Controller["路由控制器"] --> Service["业务服务层"]
    Service --> Repo["数据访问层"]
    Repo --> DB["SQLite"]
    Service --> WS["WebSocket管理器"]
    WS --> Clients["客户端连接"]
```

## 6. 数据模型

### 6.1 数据模型定义

```mermaid
erDiagram
    "users" {
        string id PK
        string email UK
        string password_hash
        number created_at
    }
    "documents" {
        string id PK
        string user_id FK
        string title
        text content
        integer version
        number created_at
        number updated_at
    }
    "users" ||--o{ "documents" : "owns"
```

### 6.2 数据定义语言

```sql
CREATE TABLE users (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE documents (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT 'Untitled',
  content TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX idx_documents_user_id ON documents(user_id);
CREATE INDEX idx_documents_updated_at ON documents(updated_at);
```

## 7. 前端核心模块设计

### 7.1 OPFS存储层

```typescript
class OPFSStorage {
  async init(): Promise<void>;
  async saveDocument(doc: DocumentContent): Promise<void>;
  async loadDocument(id: string): Promise<DocumentContent | null>;
  async deleteDocument(id: string): Promise<void>;
  async listDocuments(): Promise<DocumentMeta[]>;
}
```

### 7.2 Web Locks并发控制

```typescript
class DocumentLockManager {
  async acquireLock(docId: string, callback: () => Promise<void>): Promise<void>;
  async isLocked(docId: string): Promise<boolean>;
}
```

### 7.3 同步引擎

```typescript
class SyncEngine {
  async pushPendingChanges(): Promise<void>;
  async pullRemoteChanges(): Promise<void>;
  async resolveConflict(docId: string, strategy: "local" | "remote" | "merge"): Promise<void>;
  onStatusChange(callback: (status: SyncStatus) => void): void;
}
```

### 7.4 BroadcastChannel通信

```typescript
class TabSync {
  broadcastChange(docId: string, content: string, version: number): void;
  onRemoteChange(callback: (data: RemoteChange) => void): void;
}
```
