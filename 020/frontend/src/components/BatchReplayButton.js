import React, { useState } from 'react';

function BatchReplayButton({ selectedIds, selectedRequests, onBatchReplay }) {
  const [showModal, setShowModal] = useState(false);
  const [interval, setInterval] = useState(100);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState(null);

  const handleStart = async () => {
    if (selectedIds.length === 0) return;

    setLoading(true);
    setResults(null);

    try {
      const numericIds = selectedIds.filter(id => typeof id === 'number' && id > 0);
      const hexKeys = selectedIds.filter(id => typeof id === 'string');
      const hexes = hexKeys;
      
      const body = { interval };
      if (numericIds.length > 0) body.ids = numericIds;
      if (hexes.length > 0) body.hexes = hexes;

      const response = await fetch('/api/replay/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });

      const data = await response.json();
      setResults(data);
      
      if (onBatchReplay) {
        onBatchReplay(data);
      }
    } catch (error) {
      setResults({
        success: false,
        error: error.message
      });
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    setShowModal(false);
    setResults(null);
  };

  const disabled = selectedIds.length === 0;

  return (
    <div className="batch-replay-container">
      <style>{`
        .batch-replay-container {
          display: inline-block;
        }
        .batch-replay-btn {
          padding: 8px 16px;
          background: ${disabled ? '#ccc' : '#1565c0'};
          color: white;
          border: none;
          border-radius: 6px;
          cursor: ${disabled ? 'not-allowed' : 'pointer'};
          font-size: 13px;
          font-weight: 600;
          transition: all 0.2s;
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .batch-replay-btn:hover:not(:disabled) {
          background: #0d47a1;
        }
        .batch-replay-btn:disabled {
          opacity: 0.6;
        }
        .modal-overlay {
          position: fixed;
          top: 0;
          left: 0;
          right: 0;
          bottom: 0;
          background: rgba(0,0,0,0.5);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 1000;
        }
        .modal {
          background: white;
          border-radius: 12px;
          padding: 24px;
          min-width: 450px;
          max-width: 600px;
          max-height: 80vh;
          overflow-y: auto;
          box-shadow: 0 8px 32px rgba(0,0,0,0.2);
        }
        .modal-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 20px;
          padding-bottom: 12px;
          border-bottom: 1px solid #eee;
        }
        .modal-title {
          font-size: 18px;
          font-weight: 600;
          color: #333;
        }
        .close-btn {
          background: none;
          border: none;
          font-size: 24px;
          cursor: pointer;
          color: #999;
          padding: 0;
          line-height: 1;
        }
        .close-btn:hover {
          color: #333;
        }
        .form-group {
          margin-bottom: 16px;
        }
        .form-label {
          display: block;
          font-size: 13px;
          font-weight: 600;
          color: #555;
          margin-bottom: 8px;
        }
        .form-input {
          width: 100%;
          padding: 10px 12px;
          border: 1px solid #ddd;
          border-radius: 6px;
          font-size: 14px;
          box-sizing: border-box;
        }
        .form-input:focus {
          outline: none;
          border-color: #1565c0;
        }
        .form-hint {
          font-size: 12px;
          color: #999;
          margin-top: 4px;
        }
        .modal-actions {
          display: flex;
          justify-content: flex-end;
          gap: 12px;
          margin-top: 20px;
          padding-top: 16px;
          border-top: 1px solid #eee;
        }
        .btn {
          padding: 10px 20px;
          border-radius: 6px;
          font-size: 14px;
          font-weight: 600;
          cursor: pointer;
          border: none;
          transition: all 0.2s;
        }
        .btn-cancel {
          background: #f5f5f5;
          color: #333;
        }
        .btn-cancel:hover {
          background: #e0e0e0;
        }
        .btn-primary {
          background: #1565c0;
          color: white;
        }
        .btn-primary:hover:not(:disabled) {
          background: #0d47a1;
        }
        .btn-primary:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }
        .results-container {
          margin-top: 16px;
        }
        .results-summary {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 12px;
          margin-bottom: 16px;
        }
        .result-stat {
          background: #f8f9fa;
          padding: 12px;
          border-radius: 8px;
          text-align: center;
        }
        .stat-value {
          font-size: 24px;
          font-weight: 700;
          color: #333;
        }
        .stat-value.success { color: #28a745; }
        .stat-value.failed { color: #dc3545; }
        .stat-label {
          font-size: 12px;
          color: #666;
          margin-top: 4px;
        }
        .results-list {
          max-height: 200px;
          overflow-y: auto;
          background: #f8f9fa;
          border-radius: 8px;
          padding: 8px;
        }
        .result-item {
          display: flex;
          justify-content: space-between;
          padding: 6px 10px;
          font-size: 13px;
          border-radius: 4px;
          margin-bottom: 4px;
        }
        .result-item.success {
          background: #d4edda;
          color: #155724;
        }
        .result-item.failed {
          background: #f8d7da;
          color: #721c24;
        }
        .loading-spinner {
          display: inline-block;
          width: 16px;
          height: 16px;
          border: 2px solid #f3f3f3;
          border-top: 2px solid #1565c0;
          border-radius: 50%;
          animation: spin 1s linear infinite;
        }
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
        .loading-text {
          text-align: center;
          padding: 30px;
          color: #666;
        }
        .error-message {
          background: #f8d7da;
          color: #721c24;
          padding: 12px;
          border-radius: 6px;
          margin-top: 12px;
          font-size: 13px;
        }
      `}</style>

      <button
        className="batch-replay-btn"
        onClick={() => setShowModal(true)}
        disabled={disabled}
      >
        <span>▶</span>
        批量重放 ({selectedIds.length})
      </button>

      {showModal && (
        <div className="modal-overlay" onClick={handleClose}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span className="modal-title">批量重放配置</span>
              <button className="close-btn" onClick={handleClose}>×</button>
            </div>

            {loading ? (
              <div className="loading-text">
                <div className="loading-spinner" style={{ width: 40, height: 40, borderWidth: 4 }}></div>
                <div style={{ marginTop: 16 }}>正在重放 {selectedIds.length} 条请求...</div>
              </div>
            ) : results ? (
              <div className="results-container">
                {results.error ? (
                  <div className="error-message">❌ 错误: {results.error}</div>
                ) : (
                  <>
                    <div className="results-summary">
                      <div className="result-stat">
                        <div className="stat-value">{results.total}</div>
                        <div className="stat-label">总数</div>
                      </div>
                      <div className="result-stat">
                        <div className="stat-value success">{results.successCount}</div>
                        <div className="stat-label">成功</div>
                      </div>
                      <div className="result-stat">
                        <div className="stat-value failed">{results.failedCount}</div>
                        <div className="stat-label">失败</div>
                      </div>
                    </div>

                    <div className="results-list">
                      {results.results.map((r, idx) => (
                        <div key={idx} className={`result-item ${r.success ? 'success' : 'failed'}`}>
                          <span>#{r.id} {r.success ? '✓' : '✗'}</span>
                          <span>{r.success ? '成功' : (r.error || '失败')}</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                <div className="modal-actions">
                  <button className="btn btn-cancel" onClick={handleClose}>
                    关闭
                  </button>
                  {!results.error && (
                    <button className="btn btn-primary" onClick={handleStart}>
                      再次执行
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                <div className="form-group">
                  <label className="form-label">发送间隔 (毫秒)</label>
                  <input
                    type="number"
                    className="form-input"
                    value={interval}
                    onChange={(e) => setInterval(Math.max(0, parseInt(e.target.value) || 0))}
                    min="0"
                    max="5000"
                  />
                  <div className="form-hint">
                    发送间隔设为0可实现最快速度重放（不推荐超过500条请求时使用）
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">将要重放的请求</label>
                  <div style={{
                    background: '#f8f9fa',
                    padding: '12px',
                    borderRadius: '6px',
                    fontFamily: 'monospace',
                    fontSize: '13px'
                  }}>
                    {selectedIds.length > 10 
                      ? `${selectedIds.slice(0, 10).join(', ')} ... (共 ${selectedIds.length} 条)`
                      : selectedIds.join(', ')
                    }
                  </div>
                </div>

                <div className="modal-actions">
                  <button className="btn btn-cancel" onClick={handleClose}>
                    取消
                  </button>
                  <button className="btn btn-primary" onClick={handleStart}>
                    开始重放
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default BatchReplayButton;
