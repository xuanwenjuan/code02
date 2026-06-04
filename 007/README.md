# 大规模时序异常检测与根因定位系统

基于 **Matrix Profile** 算法的大规模时序异常检测与根因定位系统。

## 技术栈

### 后端
- **Python 3.8+**
- **FastAPI** - 高性能Web框架
- **NumPy/Pandas/SciPy** - 科学计算库
- **Scikit-learn** - 机器学习库
- **Stumpy** (可选) - Matrix Profile 高性能实现
- **InfluxDB** (可选) - 时序数据库

### 前端
- **React 18**
- **ECharts** - 数据可视化
- **Ant Design** - UI组件库
- **Axios** - HTTP客户端

## 功能特性

### 1. Matrix Profile 异常检测
- 支持百万级时间序列数据处理
- O(n log n) 时间复杂度
- 自动检测异常子序列 (Discords)
- 可配置窗口大小和异常阈值 (3σ原则)

### 2. 相似模式推荐
- 用户框选异常区域
- 自动搜索最相似的正常模式
- 基于欧氏距离的相似度计算
- 可视化对比异常模式与正常模式

### 3. 多维度根因定位
- 对比异常区间与正常区间
- 综合多种统计检验 (KS检验、效应量、分布差异)
- 输出差异最大的Top 3维度
- 可视化展示各维度统计特征对比

### 4. 数据模拟生成
- 支持生成多维度时序数据
- 可配置数据规模 (1K - 2M 点)
- 自动注入多种类型异常 (尖峰、水平偏移、趋势变化)

## 项目结构

```
.
├── backend/                    # 后端服务
│   ├── app/
│   │   ├── main.py            # FastAPI主应用
│   │   ├── core/              # 核心模块
│   │   │   ├── config.py      # 配置管理
│   │   │   └── influxdb.py    # InfluxDB连接
│   │   ├── services/          # 业务服务
│   │   │   ├── matrix_profile.py    # Matrix Profile算法
│   │   │   ├── anomaly_service.py   # 异常检测服务
│   │   │   ├── pattern_service.py   # 相似模式服务
│   │   │   └── root_cause_service.py # 根因分析服务
│   │   ├── routers/           # API路由
│   │   │   ├── anomaly.py
│   │   │   ├── patterns.py
│   │   │   ├── root_cause.py
│   │   │   └── data.py
│   │   └── models/            # 数据模型
│   │       └── schemas.py
│   ├── requirements.txt       # Python依赖
│   ├── run.py                # 启动脚本
│   └── test_backend.py       # 后端测试脚本
├── frontend/                  # 前端应用
│   ├── src/
│   │   ├── components/       # React组件
│   │   │   ├── ControlPanel.js
│   │   │   ├── TimeSeriesChart.js
│   │   │   ├── MatrixProfileChart.js
│   │   │   ├── SimilarPatterns.js
│   │   │   └── RootCauseAnalysis.js
│   │   ├── services/         # API服务
│   │   │   └── api.js
│   │   ├── styles/           # 样式
│   │   │   └── index.css
│   │   ├── App.js            # 主应用
│   │   └── index.js          # 入口文件
│   ├── public/
│   └── package.json
├── start.bat                 # Windows启动脚本
└── start.sh                  # Linux/Mac启动脚本
```

## 快速开始

### 1. 安装依赖

#### 后端
```bash
cd backend
pip install -r requirements.txt
```

#### 前端
```bash
cd frontend
npm install
```

### 2. 启动服务

#### Windows
```bat
start.bat
```

#### Linux/Mac
```bash
chmod +x start.sh
./start.sh
```

#### 手动启动
```bash
# 后端 (终端1)
cd backend
python run.py

# 前端 (终端2)
cd frontend
npm start
```

### 3. 访问应用

- **前端界面**: http://localhost:3000
- **后端API**: http://localhost:8000
- **API文档**: http://localhost:8000/docs

## API接口

### 异常检测
```
POST /api/anomaly/detect
Content-Type: application/json

{
  "data": [1.0, 2.0, 3.0, ...],
  "window_size": 100,
  "threshold": null,
  "top_k": 10
}
```

### 数据生成
```
POST /api/anomaly/generate
Content-Type: application/json

{
  "num_points": 10000,
  "num_dimensions": 5,
  "anomaly_count": 5,
  "anomaly_length": 100,
  "seed": 42
}
```

### 相似模式搜索
```
POST /api/patterns/similar
Content-Type: application/json

{
  "data": [...],
  "anomaly_start": 1000,
  "anomaly_end": 1200,
  "window_size": 100,
  "top_k": 5,
  "exclude_nearby": 200
}
```

### 根因分析
```
POST /api/root-cause/analyze
Content-Type: application/json

{
  "multi_dim_data": {
    "metric_1": [...],
    "metric_2": [...],
    ...
  },
  "anomaly_start": 1000,
  "anomaly_end": 1200,
  "normal_start": null,
  "normal_end": null,
  "top_k": 3
}
```

## 算法原理

### Matrix Profile
Matrix Profile 是一种高效的时间序列数据挖掘算法：
- 计算所有子序列与其最近邻（不相交）的欧式距离
- 高值表示异常模式 (Discord)，低值表示重复模式 (Motif)
- 支持快速发现异常、模式匹配、连接点检测等

### 根因定位算法
综合多种统计方法评估维度差异：
1. **效应量 (Effect Size)**: 衡量均值差异的标准化指标
2. **KS检验 (Kolmogorov-Smirnov)**: 检验两个样本是否来自同一分布
3. **分位数差异**: 比较各分位数的差异程度
4. **分布差异**: 基于直方图的欧氏距离

差异分数 = 0.3×效应量 + 0.25×KS统计量 + 0.2×分位数差异 + 0.25×(1-P值)

## 使用流程

1. **生成数据**: 配置参数，生成带异常的多维度时序数据
2. **检测异常**: 运行 Matrix Profile 算法，检测异常子序列
3. **框选区域**: 在图表上框选感兴趣的异常区域
4. **搜索相似模式**: 系统自动推荐最相似的正常模式
5. **根因分析**: 对比异常与正常区间，输出差异最大的维度

## 性能优化

- 使用 Stumpy 库的 STUMP 算法，支持 O(n log n) 复杂度
- 实现纯 NumPy 版本作为备选方案
- 使用 FFT 加速滑动点积计算
- 增量计算均值和标准差
- 前端使用 Web Worker 和数据分片处理大数据量

## 注意事项

1. 窗口大小建议设置为预期异常模式长度的 1-2 倍
2. 数据量过大时，前端可视化会自动采样
3. InfluxDB 为可选组件，默认使用内存存储
4. 首次运行需要安装 Node.js 和 Python 依赖

## 许可证

MIT License
