import React, { useState, useEffect, useRef } from 'react';
import RequestList from './components/RequestList';
import MutationConfig from './components/MutationConfig';
import StatsChart from './components/StatsChart';

function App() {
  const [requests, setRequests] = useState([]);
  const [connected, setConnected] = useState(false);
  const [stats, setStats] = useState({ total: 0, valid: 0, invalid: 0 });
  const [fuzzRunning, setFuzzRunning] = useState(false);
  const [fuzzOutput, setFuzzOutput] = useState([]);
  const [activeTab, setActiveTab] = useState('requests');
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [selectedIds, setSelectedIds] = useState([]);
  
  const mutationConfigRef = useRef(null);
  const MAX_FRONTEND_REQUESTS = 500;
  const MAX_FUZZ_OUTPUT = 200;

  useEffect(() => {
    fetchRequests();
    connectWebSocket();
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      setRefreshTrigger(prev => prev + 1);
    }, 10000);
    return () => clearInterval(interval);
  }, []);

  const fetchRequests = async () => {
    try {
      const response = await fetch('/api/requests');
      const data = await response.json();
      setRequests(data);
      updateStats(data);
    } catch (error) {
      console.error('Failed to fetch requests:', error);
    }
  };

  const connectWebSocket = () => {
    const ws = new WebSocket('ws://localhost:3002');

    ws.onopen = () => {
      console.log('WebSocket connected');
      setConnected(true);
    };

    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.type === 'new_request') {
        setRequests(prev => {
          const next = [message.data, ...prev];
          return next.length > MAX_FRONTEND_REQUESTS ? next.slice(0, MAX_FRONTEND_REQUESTS) : next;
        });
        setStats(prev => ({
          total: prev.total + 1,
          valid: prev.valid + (message.data.isValid ? 1 : 0),
          invalid: prev.invalid + (message.data.isValid ? 0 : 1)
        }));
      } else if (message.type === 'new_requests_batch') {
        const batch = message.data || [];
        const validCount = batch.filter(r => r.isValid).length;
        const invalidCount = batch.length - validCount;
        setRequests(prev => {
          const next = [...batch, ...prev];
          return next.length > MAX_FRONTEND_REQUESTS ? next.slice(0, MAX_FRONTEND_REQUESTS) : next;
        });
        setStats(prev => ({
          total: prev.total + batch.length,
          valid: prev.valid + validCount,
          invalid: prev.invalid + invalidCount
        }));
      } else if (message.type === 'clear') {
        setRequests([]);
        setStats({ total: 0, valid: 0, invalid: 0 });
      } else if (message.type === 'fuzz_output') {
        setFuzzOutput(prev => {
          const next = [...prev, message.data];
          return next.length > MAX_FUZZ_OUTPUT ? next.slice(-MAX_FUZZ_OUTPUT) : next;
        });
        if (mutationConfigRef.current) {
          mutationConfigRef.current.addOutput(message.data);
        }
      } else if (message.type === 'fuzz_complete') {
        setFuzzRunning(false);
      }
    };

    ws.onclose = () => {
      console.log('WebSocket disconnected');
      setConnected(false);
      setTimeout(connectWebSocket, 3000);
    };

    ws.onerror = (error) => {
      console.error('WebSocket error:', error);
      setConnected(false);
    };
  };

  const updateStats = (data) => {
    const total = data.length;
    const valid = data.filter(r => r.isValid).length;
    const invalid = total - valid;
    setStats({ total, valid, invalid });
  };

  const handleClear = async () => {
    if (window.confirm('确定要清空所有请求记录吗？')) {
      try {
        await fetch('/api/requests', { method: 'DELETE' });
        setRequests([]);
        setStats({ total: 0, valid: 0, invalid: 0 });
        setRefreshTrigger(prev => prev + 1);
      } catch (error) {
        console.error('Failed to clear requests:', error);
      }
    }
  };

  const handleReplay = (result) => {
    console.log('Replay result:', result);
  };

  const handleSelectionChange = (newSelectedIds) => {
    setSelectedIds(newSelectedIds);
  };

  const handleBatchReplay = (result) => {
    console.log('Batch replay result:', result);
    if (result && result.success) {
      setTimeout(fetchRequests, 1000);
    }
  };

  const handleStartFuzz = async ({ count, delay, config }) => {
    setFuzzRunning(true);
    setFuzzOutput([]);
    
    try {
      const response = await fetch('/api/fuzz/start', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ count, delay, config })
      });
      
      const data = await response.json();
      console.log('Fuzzing started:', data);
    } catch (error) {
      console.error('Failed to start fuzzing:', error);
      setFuzzRunning(false);
    }
  };

  return (
    <div className="app">
      <style>{`
        * {
          margin: 0;
          padding: 0;
          box-sizing: border-box;
        }
        body {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          background: #f5f7fa;
          color: #333;
        }
        .app {
          min-height: 100vh;
        }
        .header {
          background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
          color: white;
          padding: 24px 32px;
          box-shadow: 0 2px 10px rgba(0,0,0,0.1);
        }
        .header h1 {
          font-size: 24px;
          font-weight: 600;
          margin-bottom: 8px;
        }
        .header p {
          font-size: 14px;
          opacity: 0.9;
        }
        .status-bar {
          display: flex;
          align-items: center;
          gap: 16px;
          margin-top: 16px;
          flex-wrap: wrap;
        }
        .status-indicator {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 4px 12px;
          background: rgba(255,255,255,0.2);
          border-radius: 20px;
          font-size: 13px;
        }
        .status-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #28a745;
          animation: pulse 2s infinite;
        }
        .status-dot.disconnected {
          background: #dc3545;
          animation: none;
        }
        .status-dot.fuzzing {
          background: #f59e0b;
          animation: pulse 0.5s infinite;
        }
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.5; }
        }
        .container {
          max-width: 1400px;
          margin: 24px auto;
          padding: 0 24px;
        }
        .stats-bar {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 16px;
          margin-bottom: 24px;
        }
        .stat-card {
          background: white;
          padding: 20px;
          border-radius: 8px;
          box-shadow: 0 2px 8px rgba(0,0,0,0.08);
          text-align: center;
          transition: transform 0.2s;
        }
        .stat-card:hover {
          transform: translateY(-2px);
        }
        .stat-value {
          font-size: 32px;
          font-weight: 700;
          color: #667eea;
        }
        .stat-value.valid { color: #28a745; }
        .stat-value.invalid { color: #dc3545; }
        .stat-value.rate { color: #f59e0b; }
        .stat-label {
          font-size: 13px;
          color: #666;
          margin-top: 4px;
        }
        .main-tabs {
          display: flex;
          gap: 4px;
          background: white;
          padding: 6px;
          border-radius: 10px;
          box-shadow: 0 2px 8px rgba(0,0,0,0.08);
          margin-bottom: 20px;
        }
        .main-tab-btn {
          flex: 1;
          padding: 12px 20px;
          border: none;
          background: transparent;
          border-radius: 8px;
          font-size: 14px;
          font-weight: 600;
          color: #6b7280;
          cursor: pointer;
          transition: all 0.2s;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
        }
        .main-tab-btn:hover {
          background: #f3f4f6;
        }
        .main-tab-btn.active {
          background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
          color: white;
        }
        .toolbar {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 16px;
        }
        .toolbar h2 {
          font-size: 18px;
          color: #333;
        }
        .btn {
          padding: 8px 16px;
          border: none;
          border-radius: 6px;
          cursor: pointer;
          font-size: 14px;
          font-weight: 500;
          transition: all 0.2s;
        }
        .btn-danger {
          background: #dc3545;
          color: white;
        }
        .btn-danger:hover {
          background: #c82333;
        }
        .btn-refresh {
          background: #6c757d;
          color: white;
          margin-right: 8px;
        }
        .btn-refresh:hover {
          background: #5a6268;
        }
        .content {
          display: grid;
          grid-template-columns: 1fr;
          gap: 24px;
        }
        .two-column {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 24px;
        }
        @media (max-width: 1000px) {
          .two-column {
            grid-template-columns: 1fr;
          }
          .stats-bar {
            grid-template-columns: repeat(2, 1fr);
          }
        }
        .fuzz-status-banner {
          background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%);
          color: white;
          padding: 12px 20px;
          border-radius: 8px;
          margin-bottom: 20px;
          display: flex;
          align-items: center;
          gap: 12px;
          animation: shimmer 2s infinite;
        }
        @keyframes shimmer {
          0% { opacity: 1; }
          50% { opacity: 0.8; }
          100% { opacity: 1; }
        }
        .fuzz-status-banner .spinner {
          width: 20px;
          height: 20px;
          border: 3px solid rgba(255,255,255,0.3);
          border-top-color: white;
          border-radius: 50%;
          animation: spin 1s linear infinite;
        }
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
      `}</style>
      
      <header className="header">
        <h1>🔐 二进制RPC协议模糊测试与流量重放系统</h1>
        <p>实时监控、解析并重放自定义二进制RPC协议请求 | 智能变异引擎</p>
        <div className="status-bar">
          <span className="status-indicator">
            <span className={`status-dot ${connected ? '' : 'disconnected'}`}></span>
            {connected ? 'WebSocket 已连接' : 'WebSocket 未连接'}
          </span>
          <span className="status-indicator">
            <span className={`status-dot ${fuzzRunning ? 'fuzzing' : ''}`}></span>
            {fuzzRunning ? '模糊测试进行中' : '系统空闲'}
          </span>
          <span className="status-indicator">
            RPC 端口: 9000
          </span>
          <span className="status-indicator">
            API 端口: 3001
          </span>
        </div>
      </header>

      <div className="container">
        <div className="stats-bar">
          <div className="stat-card">
            <div className="stat-value">{stats.total}</div>
            <div className="stat-label">总请求数</div>
          </div>
          <div className="stat-card">
            <div className="stat-value valid">{stats.valid}</div>
            <div className="stat-label">正常请求</div>
          </div>
          <div className="stat-card">
            <div className="stat-value invalid">{stats.invalid}</div>
            <div className="stat-label">异常请求</div>
          </div>
          <div className="stat-card">
            <div className="stat-value rate">
              {stats.total > 0 ? ((stats.invalid / stats.total) * 100).toFixed(1) : 0}%
            </div>
            <div className="stat-label">异常率</div>
          </div>
        </div>

        {fuzzRunning && (
          <div className="fuzz-status-banner">
            <div className="spinner"></div>
            <div>
              <strong>🔥 模糊测试进行中...</strong>
              <span style={{ marginLeft: 12, opacity: 0.9 }}>请等待测试完成，实时数据正在接收</span>
            </div>
          </div>
        )}

        <div className="main-tabs">
          <button 
            className={`main-tab-btn ${activeTab === 'requests' ? 'active' : ''}`}
            onClick={() => setActiveTab('requests')}
          >
            📋 请求列表
          </button>
          <button 
            className={`main-tab-btn ${activeTab === 'fuzzing' ? 'active' : ''}`}
            onClick={() => setActiveTab('fuzzing')}
          >
            🧬 智能模糊测试
          </button>
          <button 
            className={`main-tab-btn ${activeTab === 'stats' ? 'active' : ''}`}
            onClick={() => setActiveTab('stats')}
          >
            📊 异常统计图表
          </button>
        </div>

        {activeTab === 'requests' && (
          <div className="content">
            <div className="toolbar">
              <h2>📋 请求列表</h2>
              <div>
                <button className="btn btn-refresh" onClick={fetchRequests}>
                  🔄 刷新
                </button>
                <button className="btn btn-danger" onClick={handleClear}>
                  🗑️ 清空记录
                </button>
              </div>
            </div>
            <RequestList 
              requests={requests} 
              onReplay={handleReplay} 
              selectedIds={selectedIds}
              onSelectionChange={handleSelectionChange}
              onBatchReplay={handleBatchReplay}
            />
          </div>
        )}

        {activeTab === 'fuzzing' && (
          <div className="two-column">
            <MutationConfig 
              ref={mutationConfigRef}
              onStartFuzz={handleStartFuzz}
              fuzzRunning={fuzzRunning}
            />
            <StatsChart refreshTrigger={refreshTrigger} />
          </div>
        )}

        {activeTab === 'stats' && (
          <div className="content">
            <StatsChart refreshTrigger={refreshTrigger} />
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
