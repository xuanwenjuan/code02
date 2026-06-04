import React, { useState } from 'react';

function ReplayButton({ request, onReplay }) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);

  const handleReplay = async () => {
    setLoading(true);
    setResult(null);
    try {
      let data;
      if (request.id) {
        const response = await fetch(`/api/replay/${request.id}`, {
          method: 'POST'
        });
        data = await response.json();
      } else if (request.hex) {
        const response = await fetch('/api/replay/hex', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ hex: request.hex })
        });
        data = await response.json();
      } else {
        data = { success: false, error: 'No replay data available' };
      }
      setResult(data);
      if (onReplay) onReplay(data);
    } catch (error) {
      setResult({ success: false, error: error.message });
    } finally {
      setLoading(false);
      setTimeout(() => setResult(null), 3000);
    }
  };

  return (
    <div className="replay-container">
      <style>{`
        .replay-container {
          display: inline-flex;
          align-items: center;
          gap: 8px;
        }
        .replay-btn {
          padding: 6px 14px;
          background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
          color: white;
          border: none;
          border-radius: 4px;
          cursor: pointer;
          font-size: 12px;
          font-weight: 600;
          transition: all 0.2s;
        }
        .replay-btn:hover:not(:disabled) {
          transform: translateY(-1px);
          box-shadow: 0 4px 12px rgba(102, 126, 234, 0.4);
        }
        .replay-btn:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }
        .replay-result {
          font-size: 12px;
          padding: 4px 8px;
          border-radius: 4px;
        }
        .replay-success {
          background: #d4edda;
          color: #155724;
        }
        .replay-error {
          background: #f8d7da;
          color: #721c24;
        }
      `}</style>
      <button 
        className="replay-btn"
        onClick={handleReplay}
        disabled={loading}
      >
        {loading ? '重放中...' : '🔄 重放'}
      </button>
      {result && (
        <span className={`replay-result ${result.success ? 'replay-success' : 'replay-error'}`}>
          {result.success ? `✓ 成功${result.response?.temperature !== undefined ? `: ${result.response.temperature.toFixed(2)}°C` : ''}` : '✗ 失败'}
        </span>
      )}
    </div>
  );
}

export default ReplayButton;
