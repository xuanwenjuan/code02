import React, { useState } from 'react';
import HexViewer from './HexViewer';
import ReplayButton from './ReplayButton';
import BatchReplayButton from './BatchReplayButton';

function RequestList({ requests, onReplay, onBatchReplay, selectedIds, onSelectionChange }) {
  const [expandedId, setExpandedId] = useState(null);

  const toggleExpand = (id, e) => {
    if (e && e.target.closest('.checkbox-container')) return;
    setExpandedId(expandedId === id ? null : id);
  };

  const toggleSelect = (id, e) => {
    e.stopPropagation();
    const newSelected = selectedIds.includes(id)
      ? selectedIds.filter(sid => sid !== id)
      : [...selectedIds, id];
    onSelectionChange(newSelected);
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === requests.length) {
      onSelectionChange([]);
    } else {
      onSelectionChange(requests.map(r => r.id || r.hex));
    }
  };

  const getRequestKey = (req) => req.id || req.hex;

  const getAnomalyBadge = (req) => {
    if (!req.anomalyType) return null;
    if (req.anomalyType === 'CRASH') return <span className="request-badge badge-crash">💥 CRASH</span>;
    if (req.anomalyType.startsWith('PARSE')) return <span className="request-badge badge-parse">📜 解析错误</span>;
    if (req.anomalyType.startsWith('PROTOCOL')) return <span className="request-badge badge-protocol">⚠ 协议违规</span>;
    return <span className="request-badge badge-anomaly">异常: {req.anomalyType}</span>;
  };

  if (!requests || requests.length === 0) {
    return (
      <div className="empty-state">
        <p>暂无请求记录</p>
        <p className="empty-hint">启动服务端并使用Python客户端发送请求</p>
      </div>
    );
  }

  return (
    <div className="request-list">
      <style>{`
        .request-list {
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .request-list-toolbar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 12px 16px;
          background: white;
          border-radius: 8px;
          box-shadow: 0 2px 8px rgba(0,0,0,0.1);
          margin-bottom: 8px;
        }
        .toolbar-left {
          display: flex;
          align-items: center;
          gap: 16px;
        }
        .select-all-btn {
          padding: 6px 12px;
          border: 1px solid #ddd;
          background: white;
          border-radius: 6px;
          cursor: pointer;
          font-size: 13px;
          transition: all 0.2s;
        }
        .select-all-btn:hover {
          background: #f5f5f5;
          border-color: #999;
        }
        .selection-info {
          font-size: 13px;
          color: #666;
        }
        .selection-count {
          font-weight: 600;
          color: #1565c0;
        }
        .request-card {
          background: white;
          border-radius: 8px;
          box-shadow: 0 2px 8px rgba(0,0,0,0.1);
          border-left: 4px solid #28a745;
          transition: all 0.2s;
        }
        .request-card.selected {
          border-left-color: #1565c0;
          background: #f0f7ff;
        }
        .request-card.invalid {
          border-left-color: #dc3545;
        }
        .request-card.invalid.selected {
          border-left-color: #1565c0;
        }
        .request-card:hover {
          box-shadow: 0 4px 16px rgba(0,0,0,0.15);
        }
        .request-header {
          padding: 12px 16px;
          display: flex;
          align-items: center;
          gap: 12px;
          cursor: pointer;
        }
        .checkbox-container {
          display: flex;
          align-items: center;
        }
        .select-checkbox {
          width: 18px;
          height: 18px;
          cursor: pointer;
          accent-color: #1565c0;
        }
        .request-badge {
          padding: 3px 8px;
          border-radius: 12px;
          font-size: 11px;
          font-weight: 600;
        }
        .badge-valid {
          background: #d4edda;
          color: #155724;
        }
        .badge-invalid {
          background: #f8d7da;
          color: #721c24;
        }
        .badge-command {
          background: #e3f2fd;
          color: #1565c0;
        }
        .badge-anomaly {
          background: #fef3c7;
          color: #92400e;
        }
        .badge-crash {
          background: #fee2e2;
          color: #991b1b;
        }
        .badge-parse {
          background: #fce7f3;
          color: #9d174d;
        }
        .badge-protocol {
          background: #ede9fe;
          color: #5b21b6;
        }
        .request-id {
          font-family: monospace;
          font-size: 13px;
          color: #666;
        }
        .request-time {
          font-size: 12px;
          color: #999;
          margin-left: auto;
        }
        .expand-icon {
          font-size: 12px;
          color: #666;
          transition: transform 0.2s;
        }
        .expand-icon.expanded {
          transform: rotate(90deg);
        }
        .request-body {
          padding: 0 16px 16px;
          border-top: 1px solid #eee;
        }
        .field-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
          gap: 12px;
          margin: 16px 0;
        }
        .field-item {
          background: #f8f9fa;
          padding: 10px 12px;
          border-radius: 6px;
        }
        .field-label {
          font-size: 11px;
          color: #666;
          text-transform: uppercase;
          letter-spacing: 0.5px;
          margin-bottom: 4px;
        }
        .field-value {
          font-family: monospace;
          font-size: 13px;
          color: #333;
          word-break: break-all;
        }
        .errors-list {
          background: #fff3f3;
          border: 1px solid #f5c6cb;
          border-radius: 6px;
          padding: 10px 14px;
          margin-bottom: 12px;
        }
        .error-item {
          color: #721c24;
          font-size: 13px;
          margin: 4px 0;
        }
        .section-title {
          font-size: 12px;
          font-weight: 600;
          color: #666;
          margin: 16px 0 8px;
          text-transform: uppercase;
          letter-spacing: 0.5px;
        }
        .replay-section {
          display: flex;
          justify-content: flex-end;
          margin-top: 16px;
          padding-top: 12px;
          border-top: 1px solid #eee;
        }
        .empty-state {
          text-align: center;
          padding: 60px 20px;
          color: #999;
        }
        .empty-hint {
          font-size: 13px;
          margin-top: 8px;
        }
      `}</style>

      <div className="request-list-toolbar">
        <div className="toolbar-left">
          <button className="select-all-btn" onClick={toggleSelectAll}>
            {selectedIds.length === requests.length ? '取消全选' : '全选'}
          </button>
          <span className="selection-info">
            已选择 <span className="selection-count">{selectedIds.length}</span> / {requests.length} 条
          </span>
        </div>
        <div className="toolbar-right">
          <BatchReplayButton 
            selectedIds={selectedIds} 
            onBatchReplay={onBatchReplay}
          />
        </div>
      </div>

      {requests.map(req => {
        const key = getRequestKey(req);
        return (
        <div key={key} className={`request-card ${req.isValid ? '' : 'invalid'} ${selectedIds.includes(key) ? 'selected' : ''}`}>
          <div className="request-header" onClick={(e) => toggleExpand(key, e)}>
            <div className="checkbox-container" onClick={(e) => e.stopPropagation()}>
              <input
                type="checkbox"
                className="select-checkbox"
                checked={selectedIds.includes(key)}
                onChange={(e) => toggleSelect(key, e)}
              />
            </div>
            <span className={`expand-icon ${expandedId === key ? 'expanded' : ''}`}>▶</span>
            <span className={`request-badge ${req.isValid ? 'badge-valid' : 'badge-invalid'}`}>
              {req.isValid ? '✓ 正常' : '✗ 异常'}
            </span>
            <span className="request-badge badge-command">
              {req.commandName || `0x${(req.commandId || 0).toString(16).padStart(4, '0')}`}
            </span>
            {getAnomalyBadge(req)}
            {req.id && <span className="request-id">#{req.id}</span>}
            <span className="request-time">{new Date(req.timestamp).toLocaleString()}</span>
          </div>
          
          {expandedId === key && (
            <div className="request-body">
              {req.errors && req.errors.length > 0 && (
                <div className="errors-list">
                  {req.errors.map((err, idx) => (
                    <div key={idx} className="error-item">⚠ {err}</div>
                  ))}
                </div>
              )}
              
              <div className="field-grid">
                <div className="field-item">
                  <div className="field-label">源地址</div>
                  <div className="field-value">{req.sourceIp}</div>
                </div>
                <div className="field-item">
                  <div className="field-label">Payload长度</div>
                  <div className="field-value">{req.payloadLength} bytes</div>
                </div>
                <div className="field-item">
                  <div className="field-label">命令ID</div>
                  <div className="field-value">0x{(req.commandId || 0).toString(16).padStart(4, '0')}</div>
                </div>
                {req.anomalyType && (
                  <div className="field-item">
                    <div className="field-label">异常类型</div>
                    <div className="field-value" style={{ color: '#dc2626', fontWeight: 600 }}>
                      {req.anomalyType.replace(/_/g, ' ')}
                    </div>
                  </div>
                )}
                {req.fuzzSessionId && (
                  <div className="field-item">
                    <div className="field-label">模糊测试会话</div>
                    <div className="field-value">{req.fuzzSessionId}</div>
                  </div>
                )}
              </div>
              
              <div className="section-title">Payload (JSON)</div>
              <div className="field-item" style={{ marginBottom: 12 }}>
                <div className="field-value">
                  {typeof req.parsedPayload === 'object' 
                    ? JSON.stringify(req.parsedPayload, null, 2)
                    : req.parsedPayload || '(空)'}
                </div>
              </div>
              
              <div className="section-title">原始十六进制数据</div>
              <HexViewer hex={req.hex} />
              
              <div className="replay-section">
                <ReplayButton request={req} onReplay={onReplay} />
              </div>
            </div>
          )}
        </div>
        );
      })}
    </div>
  );
}

export default RequestList;
