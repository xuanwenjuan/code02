# 基于Yjs的实时PDF批注协同平台

一个支持多人实时协同批注的PDF平台，使用Yjs CRDT算法实现无冲突的数据同步。

## 技术栈

### 前端
- **Vue 3** - 响应式前端框架
- **PDF.js** - PDF渲染引擎
- **Yjs + y-websocket** - 实时协同CRDT框架
- **Vite** - 构建工具
- **Axios** - HTTP客户端

### 后端
- **Node.js + Express** - Web服务器
- **PostgreSQL** - 持久化存储
- **y-websocket** - WebSocket协同服务
- **Multer** - 文件上传
- **Archiver** - ZIP导出

## 核心特性

✅ **PDF上传与渲染** - 支持拖拽上传，PDF.js高质量渲染

✅ **批注工具**
  - 🖍️ 高亮标注
  - 🖊️ 下划线标注
  - 〰️ 波浪线标注
  - 6种颜色可选

✅ **实时协同** - 基于Yjs CRDT，多人同时批注无冲突

✅ **批注管理** - 侧边栏列表，点击跳转，删除功能

✅ **导出功能** - 导出所有批注为ZIP（包含JSON数据）

## 项目结构

```
004/
├── backend/                 # 后端服务
│   ├── src/
│   │   ├── config/
│   │   │   └── database.js  # 数据库配置
│   │   ├── routes/
│   │   │   ├── pdf.js       # PDF相关API
│   │   │   └── export.js    # 导出API
│   │   ├── yjs-server.js    # Yjs WebSocket服务
│   │   └── server.js        # 主服务器
│   ├── uploads/             # PDF文件存储
│   ├── exports/             # 导出文件临时目录
│   ├── .env                 # 环境变量
│   └── package.json
│
└── frontend/                # 前端应用
    ├── src/
    │   ├── views/
    │   │   ├── Home.vue     # 首页/上传页
    │   │   └── PDFViewer.vue # PDF查看器
    │   ├── router/
    │   │   └── index.js     # 路由配置
    │   ├── App.vue
    │   └── main.js
    ├── index.html
    ├── vite.config.js
    └── package.json
```

## 快速开始

### 前置要求

- Node.js >= 16
- PostgreSQL >= 12
- npm 或 yarn

### 1. 数据库准备

创建PostgreSQL数据库：
```sql
CREATE DATABASE pdf_annotation;
```

### 2. 后端启动

```bash
cd backend

# 安装依赖
npm install

# 配置环境变量（.env）
# DB_HOST=localhost
# DB_PORT=5432
# DB_NAME=pdf_annotation
# DB_USER=postgres
# DB_PASSWORD=your_password

# 启动开发服务器
npm run dev
```

后端服务运行在 `http://localhost:3000`

### 3. 前端启动

```bash
cd frontend

# 安装依赖
npm install

# 启动开发服务器
npm run dev
```

前端服务运行在 `http://localhost:5173`

## API接口

### PDF相关
- `POST /api/pdf/upload` - 上传PDF
- `GET /api/pdf/list` - 获取PDF列表
- `GET /api/pdf/:id` - 获取PDF文件
- `GET /api/pdf/:id/info` - 获取PDF信息

### 导出相关
- `GET /api/export/:pdfId/annotations` - 导出批注为ZIP

### WebSocket
- `/yjs` - Yjs协同WebSocket端点

## 使用说明

1. **上传PDF** - 在首页点击或拖拽PDF文件上传
2. **选择工具** - 在工具栏选择批注类型（高亮/下划线/波浪线）
3. **选择颜色** - 点击颜色按钮选择标注颜色
4. **添加批注** - 在PDF页面上拖拽鼠标绘制批注区域
5. **查看批注** - 左侧边栏显示所有批注，点击可跳转
6. **删除批注** - 鼠标悬停在批注项上，点击删除按钮
7. **导出批注** - 点击"导出批注"按钮下载ZIP文件

## 实时协同说明

本平台使用**Yjs CRDT（无冲突复制数据类型）**算法实现实时协同：

- 每个PDF文档对应一个Yjs Document
- 批注数据存储在Y.Array中
- 通过WebSocket实时同步所有客户端
- CRDT算法自动处理并发修改，无需OT转换
- 即使离线后重连，数据也能自动合并

## 注意事项

1. PostgreSQL必须正确配置并运行
2. 首次运行会自动创建数据库表
3. 大文件上传可能需要调整Nginx/服务器限制
4. 生产环境建议配置Nginx反向代理和HTTPS

## 扩展建议

- 用户认证系统
- 批注评论功能
- 更多批注类型（图形、文本框等）
- 批注搜索和筛选
- 版本历史记录
- 移动端适配
