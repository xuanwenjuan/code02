# WebRTC P2P 分布式缓存共享平台

一个类似BT的网页资源共享系统，使用WebRTC技术实现浏览器之间的P2P资源共享。

## 功能特性

- 🔗 **WebRTC P2P连接**: 基于浏览器原生WebRTC API实现点对点数据传输
- 📡 **Socket.io信令服务器**: Node.js + Socket.io实现房间管理和信令交换
- 📦 **块级数据传输**: 资源分块下载，支持块请求与响应协议
- 💾 **IndexedDB持久化**: 下载的资源块存储在浏览器IndexedDB中
- 🔄 **自动回退机制**: 当P2P无法获取资源时，自动回退到HTTP服务器下载
- 👥 **多对等端连接**: 支持同时连接多个对等端，并行下载不同块
- 📊 **实时状态显示**: 显示下载进度、对等端列表、缓存状态等信息

## 技术架构

### 后端 (Node.js + Socket.io)
- 信令服务器：管理房间、转发WebRTC信令
- 房间管理：基于资源URL哈希创建房间
- 不存储任何文件内容，仅负责信令交换

### 前端 (Vue3 + WebRTC)
- **SignalingClient**: 与信令服务器通信
- **PeerConnection**: 封装WebRTC RTCPeerConnection和DataChannel
- **PeerManager**: 管理多个对等端连接
- **CacheStore**: IndexedDB缓存管理
- **ResourceManager**: 资源下载、分片、组装逻辑
- **块协议**: 支持块请求、块响应、资源信息交换等消息类型

## 块请求协议

### 消息类型
```javascript
BLOCK_REQUEST: {
  type: 'block_request',
  resourceUrl: string,
  blockIndex: number,
  offset: number,
  length: number,
  requestId: string
}

BLOCK_RESPONSE: {
  type: 'block_response',
  requestId: string,
  resourceUrl: string,
  blockIndex: number,
  data: number[]  // Uint8Array序列化
}

RESOURCE_INFO: {
  type: 'resource_info',
  resourceUrl: string,
  totalSize: number,
  blockCount: number,
  hash: string,
  mimeType: string
}
```

## 项目结构

```
.
├── server/                    # 信令服务器
│   ├── index.js              # 服务器主文件
│   └── package.json          # 服务器依赖
├── client/                    # 前端应用
│   ├── src/
│   │   ├── main.js           # Vue入口
│   │   ├── App.vue           # 主组件
│   │   ├── config.js         # 配置文件
│   │   └── utils/
│   │       ├── SignalingClient.js    # 信令客户端
│   │       ├── PeerConnection.js     # WebRTC连接
│   │       ├── PeerManager.js        # 连接管理器
│   │       ├── CacheStore.js         # IndexedDB存储
│   │       └── ResourceManager.js    # 资源管理器
│   ├── public/
│   │   ├── test.js           # 测试资源1
│   │   └── test2.js          # 测试资源2
│   ├── index.html            # HTML入口
│   ├── vite.config.js        # Vite配置
│   └── package.json          # 前端依赖
└── package.json              # 根配置
```

## 安装和运行

### 1. 安装依赖
```bash
npm run install:all
```

### 2. 启动开发服务器
```bash
# 同时启动信令服务器和前端
npm run dev

# 或单独启动
npm run server    # 信令服务器: http://localhost:3001
npm run client    # 前端: http://localhost:5173
```

### 3. 测试P2P功能

#### 方法一：使用同一浏览器的多个标签页（推荐）
1. 打开第一个浏览器标签页，访问 `http://localhost:5173`
2. 输入测试资源URL：`http://localhost:5173/test.js`
3. 点击"开始下载"，等待下载完成
4. 打开第二个浏览器标签页（无痕模式），访问 `http://localhost:5173`
5. 在第二个标签页输入相同的URL并点击下载
6. 观察第二个标签页应该从P2P获取资源（进度条显示绿色）

#### 方法二：使用不同浏览器
1. 在Chrome中下载资源
2. 在Firefox中下载相同资源
3. 观察P2P连接和块传输

### 4. 信令服务器API
```
GET /api/rooms          # 获取所有房间列表
GET /api/rooms/:roomId  # 获取指定房间信息
```

## 使用说明

### 下载资源
1. 在输入框中输入资源URL（如JS、CSS、图片等文件）
2. 点击"开始下载"
3. 系统会自动：
   - 加入对应资源的房间
   - 发现并连接其他对等端
   - 优先从P2P下载资源块
   - 无对等端时自动从源服务器下载
   - 将下载的块存入IndexedDB

### 查看缓存
- "本地缓存"区域显示所有已缓存的资源
- 可以预览文本类型资源
- 可以删除单个资源或清空所有缓存

### 查看对等端
- "对等端"区域显示当前房间内的其他用户
- 绿色边框表示已建立P2P连接
- "📦 有资源"标记表示该对等端拥有完整资源

## 配置参数

可在 `client/src/config.js` 中修改：

```javascript
{
  SIGNALING_SERVER_URL: 'http://localhost:3001',
  CHUNK_SIZE: 16 * 1024,      // 块大小：16KB
  MAX_RETRIES: 3,             // 块请求最大重试次数
  REQUEST_TIMEOUT: 5000,      // 块请求超时：5秒
  ICE_SERVERS: [              // STUN服务器列表
    { urls: 'stun:stun.l.google.com:19302' },
    // ...
  ]
}
```

## 工作流程

1. **加入房间**: 用户输入资源URL后，系统根据URL哈希创建/加入对应房间
2. **对等端发现**: 信令服务器通知房间内所有用户有新对等端加入
3. **建立连接**: ID较大的对等端主动发起WebRTC连接
4. **资源信息交换**: 对等端之间交换资源元信息（大小、块数、哈希等）
5. **块下载**: 
   - 优先请求缺少的块
   - 从多个对等端并行下载
   - 失败自动重试，最多3次
   - 超时5秒自动重传
6. **缓存存储**: 每个块下载后立即存入IndexedDB
7. **资源组装**: 所有块下载完成后，组装成完整文件
8. **提供服务**: 下载完成后，向其他对等端广播"有资源"状态，开始提供上传服务

## 注意事项

1. **WebRTC限制**: 
   - 需要HTTPS才能在公网使用（localhost除外）
   - 部分网络环境可能无法建立P2P连接（防火墙/NAT限制）
   - 连接失败时会自动回退到HTTP下载

2. **IndexedDB限制**:
   - 浏览器通常限制50MB-1GB存储
   - 无痕模式下数据不会持久化

3. **测试建议**:
   - 使用同一台机器的多个浏览器标签页测试
   - 或使用同一局域网内的不同设备
   - 打开浏览器开发者工具查看详细日志

## 开发说明

### 核心模块
- **SignalingClient**: 处理与信令服务器的Socket.io通信
- **PeerConnection**: 封装单个WebRTC连接，管理DataChannel
- **PeerManager**: 管理所有对等端连接，处理连接建立/断开
- **CacheStore**: IndexedDB的Promise封装，提供资源和块的CRUD操作
- **ResourceManager**: 协调P2P下载、HTTP回退、块调度等逻辑

### 添加新功能
1. 块级校验：在块响应中添加哈希校验
2. 并行下载优化：根据对等端带宽动态调整并发数
3. 块稀有度：优先下载最少对等端拥有的块
4. 上传限流：限制本地上传速度
5. 加密传输：对DataChannel数据进行加密

## License

MIT
