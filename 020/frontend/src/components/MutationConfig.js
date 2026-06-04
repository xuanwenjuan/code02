import React, { useState, useEffect } from 'react';

function MutationConfig({ onStartFuzz, fuzzRunning }) {
  const [config, setConfig] = useState({
    bit_flip: true,
    byte_flip: true,
    boundary_insert: true,
    dict_replace: true,
    length_mutation: true,
    command_mutation: true,
    bit_flip_prob: 0.1,
    byte_flip_prob: 0.1,
    boundary_prob: 0.15,
    dict_prob: 0.2
  });
  
  const [count, setCount] = useState(100);
  const [delay, setDelay] = useState(0.1);
  const [strategies, setStrategies] = useState([]);
  const [fuzzOutput, setFuzzOutput] = useState([]);

  useEffect(() => {
    fetch('/api/fuzz/config')
      .then(res => res.json())
      .then(data => {
        setStrategies(data.strategies);
        setConfig(data.defaultConfig);
      });
  }, []);

  const toggleStrategy = (key) => {
    setConfig(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  const updateProb = (key, value) => {
    const numValue = parseFloat(value);
    if (!isNaN(numValue) && numValue >= 0 && numValue <= 1) {
      setConfig(prev => ({
        ...prev,
        [key]: numValue
      }));
    }
  };

  const handleStart = () => {
    setFuzzOutput([]);
    onStartFuzz({
      count,
      delay,
      config
    });
  };

  const addOutput = (text) => {
    setFuzzOutput(prev => [...prev, text]);
  };

  const getStrategyColor = (id) => {
    const colors = {
      bit_flip: '#f59e0b',
      byte_flip: '#10b981',
      boundary_insert: '#ef4444',
      dict_replace: '#8b5cf6',
      length_mutation: '#3b82f6',
      command_mutation: '#ec4899'
    };
    return colors[id] || '#6b7280';
  };

  return (
    <div className="mutation-config">
      <style>{`
        .mutation-config {
          background: white;
          border-radius: 8px;
          box-shadow: 0 2px 8px rgba(0,0,0,0.1);
          padding: 20px;
        }
        .config-title {
          font-size: 18px;
          font-weight: 600;
          margin-bottom: 16px;
          color: #333;
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .strategies-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
          gap: 12px;
          margin-bottom: 20px;
        }
        .strategy-card {
          border: 2px solid #e5e7eb;
          border-radius: 8px;
          padding: 12px;
          cursor: pointer;
          transition: all 0.2s;
          position: relative;
        }
        .strategy-card.active {
          border-color: #667eea;
          background: #f0f4ff;
        }
        .strategy-card:hover {
          transform: translateY(-2px);
          box-shadow: 0 4px 12px rgba(0,0,0,0.1);
        }
        .strategy-header {
          display: flex;
          align-items: center;
          gap: 8px;
          margin-bottom: 6px;
        }
        .strategy-dot {
          width: 12px;
          height: 12px;
          border-radius: 50%;
        }
        .strategy-name {
          font-weight: 600;
          font-size: 14px;
          color: #333;
        }
        .strategy-desc {
          font-size: 12px;
          color: #666;
          margin-bottom: 8px;
        }
        .prob-input {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .prob-input label {
          font-size: 11px;
          color: #999;
          min-width: 60px;
        }
        .prob-input input {
          flex: 1;
          padding: 4px 8px;
          border: 1px solid #ddd;
          border-radius: 4px;
          font-size: 12px;
          font-family: monospace;
        }
        .prob-input input:disabled {
          background: #f5f5f5;
          color: #ccc;
        }
        .config-row {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 12px;
          margin-bottom: 16px;
        }
        .config-item {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        .config-item label {
          font-size: 12px;
          font-weight: 600;
          color: #666;
        }
        .config-item input {
          padding: 8px 12px;
          border: 1px solid #ddd;
          border-radius: 6px;
          font-size: 14px;
        }
        .start-btn {
          width: 100%;
          padding: 12px;
          background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
          color: white;
          border: none;
          border-radius: 8px;
          font-size: 15px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.2s;
        }
        .start-btn:hover:not(:disabled) {
          transform: translateY(-1px);
          box-shadow: 0 6px 20px rgba(102, 126, 234, 0.4);
        }
        .start-btn:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }
        .fuzz-output {
          margin-top: 16px;
          background: #1e1e1e;
          color: #d4d4d4;
          padding: 12px;
          border-radius: 6px;
          font-family: 'Courier New', monospace;
          font-size: 12px;
          max-height: 200px;
          overflow-y: auto;
        }
        .fuzz-output-line {
          line-height: 1.6;
        }
        .fuzz-output-line.success { color: #4ec9b0; }
        .fuzz-output-line.crash { color: #f44747; }
        .fuzz-output-line.timeout { color: #dcdcaa; }
        .output-header {
          font-size: 13px;
          font-weight: 600;
          margin-bottom: 8px;
          color: #569cd6;
        }
        .quick-presets {
          display: flex;
          gap: 8px;
          margin-bottom: 16px;
          flex-wrap: wrap;
        }
        .preset-btn {
          padding: 6px 12px;
          background: #f3f4f6;
          border: 1px solid #e5e7eb;
          border-radius: 6px;
          font-size: 12px;
          cursor: pointer;
          transition: all 0.2s;
        }
        .preset-btn:hover {
          background: #e5e7eb;
        }
        .preset-btn.active {
          background: #667eea;
          color: white;
          border-color: #667eea;
        }
      `}</style>

      <div className="config-title">
        🧬 变异策略配置
      </div>

      <div className="quick-presets">
        <span style={{ fontSize: 12, color: '#666', alignSelf: 'center', marginRight: 8 }}>预设:</span>
        <button 
          className="preset-btn active"
          onClick={() => setConfig({
            bit_flip: true, byte_flip: true, boundary_insert: true,
            dict_replace: true, length_mutation: true, command_mutation: true,
            bit_flip_prob: 0.1, byte_flip_prob: 0.1, boundary_prob: 0.15, dict_prob: 0.2
          })}
        >
          全部启用
        </button>
        <button 
          className="preset-btn"
          onClick={() => setConfig({
            bit_flip: true, byte_flip: true, boundary_insert: false,
            dict_replace: false, length_mutation: false, command_mutation: false,
            bit_flip_prob: 0.05, byte_flip_prob: 0.05, boundary_prob: 0.15, dict_prob: 0.2
          })}
        >
          Bit级变异
        </button>
        <button 
          className="preset-btn"
          onClick={() => setConfig({
            bit_flip: false, byte_flip: false, boundary_insert: true,
            dict_replace: true, length_mutation: true, command_mutation: true,
            bit_flip_prob: 0.1, byte_flip_prob: 0.1, boundary_prob: 0.2, dict_prob: 0.3
          })}
        >
          协议级变异
        </button>
        <button 
          className="preset-btn"
          onClick={() => setConfig({
            bit_flip: false, byte_flip: false, boundary_insert: false,
            dict_replace: true, length_mutation: false, command_mutation: false,
            bit_flip_prob: 0.1, byte_flip_prob: 0.1, boundary_prob: 0.15, dict_prob: 0.5
          })}
        >
          仅字典替换
        </button>
      </div>

      <div className="strategies-grid">
        {strategies.map(strategy => (
          <div 
            key={strategy.id}
            className={`strategy-card ${config[strategy.id] ? 'active' : ''}`}
            onClick={() => toggleStrategy(strategy.id)}
          >
            <div className="strategy-header">
              <div 
                className="strategy-dot" 
                style={{ backgroundColor: getStrategyColor(strategy.id) }}
              ></div>
              <span className="strategy-name">{strategy.name}</span>
              <span style={{ 
                marginLeft: 'auto', 
                fontSize: 11, 
                color: config[strategy.id] ? '#10b981' : '#999',
                fontWeight: 600
              }}>
                {config[strategy.id] ? '✓ 启用' : '✗ 禁用'}
              </span>
            </div>
            <div className="strategy-desc">{strategy.description}</div>
            {strategy.id.includes('prob') === false && (
              <div className="prob-input">
                <label>概率:</label>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  max="1"
                  value={config[`${strategy.id}_prob`] || 0}
                  onChange={(e) => updateProb(`${strategy.id}_prob`, e.target.value)}
                  disabled={!config[strategy.id]}
                />
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="config-row">
        <div className="config-item">
          <label>发送包数量</label>
          <input
            type="number"
            value={count}
            onChange={(e) => setCount(parseInt(e.target.value) || 100)}
            min="1"
            max="10000"
          />
        </div>
        <div className="config-item">
          <label>发送间隔 (秒)</label>
          <input
            type="number"
            value={delay}
            onChange={(e) => setDelay(parseFloat(e.target.value) || 0.1)}
            step="0.05"
            min="0"
            max="5"
          />
        </div>
      </div>

      <button 
        className="start-btn"
        onClick={handleStart}
        disabled={fuzzRunning}
      >
        {fuzzRunning ? '🔥 模糊测试进行中...' : '🚀 开始模糊测试'}
      </button>

      {fuzzOutput.length > 0 && (
        <div className="fuzz-output">
          <div className="output-header">📡 实时输出</div>
          {fuzzOutput.slice(-20).map((line, idx) => (
            <div 
              key={idx} 
              className={`fuzz-output-line ${
                line.includes('SUCCESS') ? 'success' : 
                line.includes('CRASH') ? 'crash' : 
                line.includes('TIMEOUT') ? 'timeout' : ''
              }`}
            >
              {line}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default MutationConfig;
