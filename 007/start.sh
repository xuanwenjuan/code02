#!/bin/bash
echo "========================================"
echo "大规模时序异常检测与根因定位系统"
echo "Matrix Profile based Anomaly Detection"
echo "========================================"
echo ""

echo "[1/2] 启动后端服务 (FastAPI, 端口: 8000)..."
cd "$(dirname "$0")/backend"
python run.py &
BACKEND_PID=$!

sleep 3

echo ""
echo "[2/2] 启动前端服务 (React, 端口: 3000)..."
cd "$(dirname "$0")/frontend"
npm start &
FRONTEND_PID=$!

echo ""
echo "========================================"
echo "服务启动完成!"
echo "后端API: http://localhost:8000"
echo "API文档: http://localhost:8000/docs"
echo "前端界面: http://localhost:3000"
echo "========================================"
echo ""

trap "kill $BACKEND_PID $FRONTEND_PID; exit" INT
wait
