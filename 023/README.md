# WebGL 着色器协同编辑与版本管理系统

一个完整的全栈应用，提供 WebGL 着色器的实时预览、版本管理和多人光标同步功能。

## 功能特性

### 后端 (Node.js + Express + PostgreSQL)
- ✅ 着色器代码的持久化存储
- ✅ 版本记录系统（类似 Git 快照）
- ✅ RESTful API 接口
- ✅ WebSocket 实时多人光标同步
- ✅ PostgreSQL 数据库支持

### 前端 (React + TypeScript + WebGL)
- ✅ Monaco Editor 代码编辑器，支持 GLSL 语法高亮
- ✅ 顶点/片元着色器分离编辑
- ✅ WebGL 3D 立方体实时渲染预览
- ✅ 着色器编译错误实时显示
- ✅ 版本保存和历史回溯
- ✅ WebSocket 多人光标位置同步（仅显示，不协同编辑）
- ✅ 在线用户列表和改名功能

## 项目结构

```
.
├── backend/                 # 后端服务
│   ├── src/
│   │   ├── index.ts        # 主入口
│   │   ├── db.ts           # 数据库连接
│   │   ├── types.ts        # 类型定义
│   │   ├── routes/
│   │   │   └── shaders.ts  # 着色器 API 路由
│   │   └── websocket/
│   │       └── cursorServer.ts  # WebSocket 光标服务
│   ├── init.sql            # 数据库初始化脚本
│   ├── package.json
│   └── tsconfig.json
├── frontend/               # 前端应用
│   ├── src/
│   │   ├── components/
│   │   │   ├── ShaderEditor.tsx    # Monaco 编辑器组件
│   │   │   ├── WebGLRenderer.tsx   # WebGL 渲染组件
│   │   │   ├── VersionHistory.tsx  # 版本历史组件
│   │   │   └── UserList.tsx        # 用户列表组件
│   │   ├── hooks/
│   │   │   └── useWebSocket.ts     # WebSocket Hook
│   │   ├── utils/
│   │   │   └── webgl.ts            # WebGL 工具函数
│   │   ├── api.ts          # API 客户端
│   │   ├── types.ts        # 类型定义
│   │   ├── App.tsx         # 主应用组件
│   │   └── main.tsx        # 入口文件
│   ├── package.json
│   ├── tsconfig.json
│   └── vite.config.ts
└── package.json            # 根目录配置
```

## 快速开始

### 前置要求
- Node.js >= 18
- PostgreSQL >= 12
- npm 或 yarn

### 1. 数据库准备

创建 PostgreSQL 数据库：
```sql
CREATE DATABASE shader_db;
```

### 2. 安装依赖

在根目录执行：
```bash
npm run install:all
```

或分别安装：
```bash
cd backend && npm install
cd ../frontend && npm install
```

### 3. 配置环境变量

复制 `backend/.env.example` 为 `backend/.env` 并根据你的 PostgreSQL 配置修改：
```bash
cp backend/.env.example backend/.env
```

### 4. 启动服务

**方式一：同时启动前后端**
```bash
npm run dev
```

**方式二：分别启动**

启动后端 (端口 3001)：
```bash
npm run dev:backend
```

启动前端 (端口 5173)：
```bash
npm run dev:frontend
```

### 5. 访问应用

打开浏览器访问：http://localhost:5173

## API 接口

### 着色器管理
- `GET /api/shaders` - 获取所有着色器
- `GET /api/shaders/:id` - 获取指定着色器
- `POST /api/shaders` - 创建新着色器

### 版本管理
- `GET /api/shaders/:id/versions` - 获取着色器所有版本
- `GET /api/shaders/:id/versions/latest` - 获取最新版本
- `GET /api/shaders/:id/versions/:versionId` - 获取指定版本
- `POST /api/shaders/:id/versions` - 保存新版本

### 其他
- `GET /api/health` - 健康检查
- `WS /ws` - WebSocket 连接

## WebSocket 消息协议

### 客户端发送
```json
{
  "type": "cursor",
  "payload": {
    "lineNumber": 10,
    "column": 5,
    "editorType": "vertex"
  }
}
```

```json
{
  "type": "rename",
  "payload": {
    "userName": "newName"
  }
}
```

### 服务端发送
```json
{
  "type": "cursor",
  "payload": {
    "userId": "uuid",
    "userName": "User123",
    "lineNumber": 10,
    "column": 5,
    "editorType": "vertex",
    "timestamp": 1234567890
  }
}
```

```json
{
  "type": "users",
  "payload": [
    { "userId": "...", "userName": "...", "cursor": {...} }
  ]
}
```

## 使用说明

1. **编辑着色器**：在左侧编辑器中修改顶点/片元着色器代码
2. **实时预览**：右侧会实时显示 3D 立方体的渲染效果
3. **保存版本**：点击顶部的「保存版本」按钮，输入版本名称
4. **恢复版本**：在右侧版本历史中点击任意版本即可恢复
5. **多人协作**：打开多个浏览器标签页，可以看到其他用户的光标位置
6. **修改用户名**：点击「改名」按钮修改自己的显示名称

## 技术栈

**后端**
- Node.js + TypeScript
- Express.js
- PostgreSQL + node-postgres
- WebSocket (ws 库)
- UUID

**前端**
- React 18 + TypeScript
- Vite
- Monaco Editor (@monaco-editor/react)
- 原生 WebGL (无 Three.js 依赖)
- WebSocket API

## 注意事项

- 数据库表会在后端启动时自动创建
- 默认会创建一个 ID 为全零的默认着色器
- 光标位置每 100ms 节流发送一次
- 远程光标超过 10 秒未更新会自动隐藏
- 着色器编译错误会在预览区域顶部显示
