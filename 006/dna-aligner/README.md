# DNA序列比对与突变追踪工具

基于 Tauri + SQLite 的离线 DNA 序列比对与突变追踪桌面应用。

## 功能特性

### 1. 序列导入
- 支持 FASTA 和 FASTQ 格式解析
- 自动识别时间戳（如 ID 中的 T2024-01-15）
- 序列碱基颜色可视化显示

### 2. Smith-Waterman 局部比对
- 双序列和多序列比对支持
- 可自定义比对参数（匹配得分、错配得分、Gap 开放/延伸）
- 比对结果可视化展示
- 一致性百分比统计

### 3. 比对矩阵热图
- Smith-Waterman 得分矩阵可视化
- 支持放大/缩小调整
- 渐变色热图显示

### 4. 突变位点检测
- 自动检测转换（Transition）、颠换（Transversion）、插入（Insertion）、缺失（Deletion）
- 突变位点上下文展示
- 突变率统计
- 按突变类型筛选

### 5. 时间轴追踪
- 不同时间点样本的突变累积追踪
- 突变趋势可视化
- 时间轴突变事件展示

### 6. 历史记录
- SQLite 本地存储所有比对结果
- 比对历史查询
- 详细结果查看

## 项目结构

```
dna-aligner/
├── src/                          # 前端代码 (Svelte + TypeScript)
│   ├── routes/
│   │   ├── +layout.svelte       # 布局组件
│   │   ├── +page.svelte         # 序列导入页面
│   │   ├── align/+page.svelte   # 序列比对页面
│   │   ├── heatmap/+page.svelte # 热图可视化页面
│   │   ├── mutations/+page.svelte # 突变检测页面
│   │   ├── timeline/+page.svelte # 时间轴追踪页面
│   │   └── history/+page.svelte  # 历史记录页面
│   ├── app.css                   # 全局样式
│   └── app.html                  # HTML 模板
├── src-tauri/                     # 后端代码 (Rust)
│   ├── src/
│   │   ├── lib.rs                # 主库文件
│   │   ├── main.rs               # 主入口
│   │   ├── fasta.rs              # FASTA/Q 解析器
│   │   ├── alignment.rs          # Smith-Waterman 算法
│   │   ├── mutation.rs           # 突变检测
│   │   └── database.rs           # SQLite 数据库操作
│   ├── Cargo.toml                # Rust 依赖配置
│   └── tauri.conf.json           # Tauri 配置
├── package.json                   # 前端依赖
├── svelte.config.js               # Svelte 配置
├── vite.config.ts                 # Vite 配置
└── tsconfig.json                  # TypeScript 配置
```

## 核心技术实现

### Rust 后端

#### 1. FASTA/Q 解析器 ([fasta.rs](file:///d:/AA_code/solo2/006/dna-aligner/src-tauri/src/fasta.rs))
- 支持 FASTA 和 FASTQ 两种格式
- 自动提取序列 ID 和描述
- 时间戳自动识别（从 ID 中提取日期）

#### 2. Smith-Waterman 算法 ([alignment.rs](file:///d:/AA_code/solo2/006/dna-aligner/src-tauri/src/alignment.rs))
- 经典动态规划实现
- 仿射 Gap 罚分模型
- 回溯重建比对路径
- 多序列比对支持
- 距离矩阵计算

#### 3. 突变检测 ([mutation.rs](file:///d:/AA_code/solo2/006/dna-aligner/src-tauri/src/mutation.rs))
- 基于比对结果的突变位点识别
- 突变类型分类（转换/颠换/插入/缺失）
- 突变上下文提取
- 时间轴突变追踪

#### 4. SQLite 存储 ([database.rs](file:///d:/AA_code/solo2/006/dna-aligner/src-tauri/src/database.rs))
- Rusqlite 嵌入式数据库
- 比对结果持久化
- 样本管理
- 历史查询

### Svelte 前端

- 现代化深色主题 UI 设计
- 响应式布局
- Canvas 热图渲染
- 交互式数据表格

## 构建指南

### 前置要求

- Node.js >= 18
- Rust >= 1.96
- WebView2 (Windows)

### 安装依赖

```bash
cd dna-aligner
npm install
```

### 开发模式

```bash
npm run tauri dev
```

### 生产构建

```bash
npm run tauri build
```

## 解决 Windows 中文系统 Rust 编译问题

在某些中文 Windows 系统上，Rust 编译可能会遇到以下错误：

```
called `Result::unwrap()` on an `Err` value: Os { code: 0, kind: Uncategorized, message: "操作成功完成。" }
```

**解决方案：**

### 方法 1: 使用 GNU 工具链

```bash
rustup toolchain install stable-x86_64-pc-windows-gnu
cargo +stable-x86_64-pc-windows-gnu build --release
```

需要安装 MinGW-w64：
```bash
winget install Gnu.MinGW-w64
```

### 方法 2: 更改系统区域设置

1. 打开「控制面板」→「区域」
2. 选择「管理」选项卡
3. 点击「更改系统区域设置」
4. 勾选「Beta 版: 使用 Unicode UTF-8 提供全球语言支持」
5. 重启电脑

### 方法 3: 使用 WSL (推荐)

在 Windows Subsystem for Linux 中构建：

```bash
# 在 WSL 中
sudo apt update && sudo apt install -y libwebkit2gtk-4.0-dev build-essential curl wget file libssl-dev libayatana-appindicator3-dev librsvg2-dev
rustup target add x86_64-pc-windows-msvc
npm run tauri build -- --target x86_64-pc-windows-msvc
```

## 使用说明

### 1. 导入序列

- 在「序列导入」页面粘贴 FASTA 或 FASTQ 格式数据
- 点击「载入示例」可加载测试数据
- 点击「解析并导入」保存到数据库

### 2. 序列比对

- 选择至少 2 条序列
- 调整比对参数（可选）
- 点击「开始比对」

### 3. 查看热图

- 选择两条序列
- 点击「生成热图」
- 使用放大/缩小按钮调整

### 4. 检测突变

- 选择两条序列（参考和查询）
- 点击「检测突变」
- 可按突变类型筛选结果

### 5. 时间轴追踪

- 选择参考序列
- 其他带有时间戳的样本将自动比对
- 查看突变累积趋势

## 比对参数说明

| 参数 | 默认值 | 说明 |
|------|--------|------|
| 匹配得分 | +2 | 碱基匹配时的奖励得分 |
| 错配得分 | -1 | 碱基不匹配时的惩罚得分 |
| Gap 开放 | -3 | 开启一个 Gap 的惩罚 |
| Gap 延伸 | -1 | 延伸已有 Gap 的惩罚 |

## 突变类型说明

| 类型 | 说明 | 颜色 |
|------|------|------|
| 转换 (Transition) | A↔G 或 C↔T | 黄色 |
| 颠换 (Transversion) | A↔C, A↔T, G↔C, G↔T | 红色 |
| 插入 (Insertion) | 新增碱基 | 蓝色 |
| 缺失 (Deletion) | 丢失碱基 | 灰色 |

## 许可证

MIT License
