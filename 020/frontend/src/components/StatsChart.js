import React, { useState, useEffect, useRef } from 'react';

function StatsChart({ refreshTrigger }) {
  const [overallStats, setOverallStats] = useState(null);
  const [anomalyStats, setAnomalyStats] = useState([]);
  const [timeSeries, setTimeSeries] = useState([]);
  const [activeTab, setActiveTab] = useState('overview');
  const [timeRange, setTimeRange] = useState(24);
  const canvasRef = useRef(null);
  const pieCanvasRef = useRef(null);

  useEffect(() => {
    fetchStats();
  }, [refreshTrigger, timeRange]);

  useEffect(() => {
    if (timeSeries.length > 0 && canvasRef.current) {
      drawLineChart();
    }
  }, [timeSeries]);

  useEffect(() => {
    if (anomalyStats.length > 0 && pieCanvasRef.current) {
      drawPieChart();
    }
  }, [anomalyStats]);

  const fetchStats = async () => {
    try {
      const [overallRes, anomalyRes, timeseriesRes] = await Promise.all([
        fetch('/api/stats/overall'),
        fetch(`/api/stats/anomaly?hours=${timeRange}`),
        fetch(`/api/stats/timeseries?hours=${timeRange}`)
      ]);
      
      const overall = await overallRes.json();
      const anomaly = await anomalyRes.json();
      const timeseries = await timeseriesRes.json();
      
      setOverallStats(overall);
      setAnomalyStats(anomaly);
      setTimeSeries(timeseries);
    } catch (error) {
      console.error('Failed to fetch stats:', error);
    }
  };

  const drawLineChart = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    
    const ctx = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;
    const padding = { top: 20, right: 20, bottom: 40, left: 50 };
    const chartWidth = width - padding.left - padding.right;
    const chartHeight = height - padding.top - padding.bottom;

    ctx.clearRect(0, 0, width, height);

    if (timeSeries.length === 0) return;

    const maxValue = Math.max(...timeSeries.map(d => Math.max(d.total, d.anomalies || 0)), 1);
    
    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 5; i++) {
      const y = padding.top + (chartHeight / 5) * i;
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(width - padding.right, y);
      ctx.stroke();
      
      const value = Math.round(maxValue - (maxValue / 5) * i);
      ctx.fillStyle = '#9ca3af';
      ctx.font = '11px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(value.toString(), padding.left - 8, y + 4);
    }

    const xStep = chartWidth / (timeSeries.length - 1 || 1);
    
    ctx.strokeStyle = '#667eea';
    ctx.lineWidth = 2;
    ctx.beginPath();
    timeSeries.forEach((d, i) => {
      const x = padding.left + xStep * i;
      const y = padding.top + chartHeight - (d.total / maxValue) * chartHeight;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    ctx.fillStyle = 'rgba(102, 126, 234, 0.1)';
    ctx.beginPath();
    timeSeries.forEach((d, i) => {
      const x = padding.left + xStep * i;
      const y = padding.top + chartHeight - (d.total / maxValue) * chartHeight;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.lineTo(padding.left + xStep * (timeSeries.length - 1), padding.top + chartHeight);
    ctx.lineTo(padding.left, padding.top + chartHeight);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2;
    ctx.beginPath();
    timeSeries.forEach((d, i) => {
      const x = padding.left + xStep * i;
      const y = padding.top + chartHeight - ((d.anomalies || 0) / maxValue) * chartHeight;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    if (timeSeries.length > 0) {
      ctx.fillStyle = '#6b7280';
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      
      const labelStep = Math.max(1, Math.floor(timeSeries.length / 6));
      timeSeries.forEach((d, i) => {
        if (i % labelStep === 0) {
          const x = padding.left + xStep * i;
          const timeStr = d.time.split(' ')[1]?.substring(0, 5) || '';
          ctx.fillText(timeStr, x, height - padding.bottom + 20);
        }
      });
    }

    ctx.font = '12px sans-serif';
    ctx.fillStyle = '#667eea';
    ctx.fillRect(padding.left, height - 18, 12, 12);
    ctx.fillText('总请求', padding.left + 18, height - 8);
    
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(padding.left + 100, height - 18, 12, 12);
    ctx.fillText('异常请求', padding.left + 118, height - 8);
  };

  const drawPieChart = () => {
    const canvas = pieCanvasRef.current;
    if (!canvas) return;
    
    const ctx = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;
    const centerX = width / 2;
    const centerY = height / 2;
    const radius = Math.min(centerX, centerY) - 40;

    ctx.clearRect(0, 0, width, height);

    if (anomalyStats.length === 0) {
      ctx.fillStyle = '#9ca3af';
      ctx.font = '14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('暂无异常数据', centerX, centerY);
      return;
    }

    const colors = {
      'PARSE_ERROR': '#ef4444',
      'PROTOCOL_VIOLATION_LENGTH': '#f59e0b',
      'PROTOCOL_VIOLATION_COMMAND': '#8b5cf6',
      'PROTOCOL_VIOLATION': '#3b82f6',
      'REJECTED': '#ec4899',
      'CRASH': '#dc2626'
    };

    const total = anomalyStats.reduce((sum, d) => sum + d.count, 0);
    let startAngle = -Math.PI / 2;

    anomalyStats.forEach((d, i) => {
      const sliceAngle = (d.count / total) * Math.PI * 2;
      const color = colors[d.type] || `hsl(${i * 60}, 70%, 50%)`;
      
      ctx.beginPath();
      ctx.moveTo(centerX, centerY);
      ctx.arc(centerX, centerY, radius, startAngle, startAngle + sliceAngle);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();

      const midAngle = startAngle + sliceAngle / 2;
      const labelX = centerX + Math.cos(midAngle) * (radius + 25);
      const labelY = centerY + Math.sin(midAngle) * (radius + 25);
      
      ctx.fillStyle = '#374151';
      ctx.font = '11px sans-serif';
      ctx.textAlign = 'center';
      const percentage = ((d.count / total) * 100).toFixed(1);
      ctx.fillText(`${d.type.replace(/_/g, ' ')}`, labelX, labelY - 6);
      ctx.fillText(`${d.count} (${percentage}%)`, labelX, labelY + 8);

      startAngle += sliceAngle;
    });

    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius * 0.5, 0, Math.PI * 2);
    ctx.fill();
    
    ctx.fillStyle = '#374151';
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(total.toString(), centerX, centerY - 5);
    ctx.font = '11px sans-serif';
    ctx.fillStyle = '#6b7280';
    ctx.fillText('异常总数', centerX, centerY + 12);
  };

  const getAnomalyColor = (type) => {
    const colors = {
      'PARSE_ERROR': '#fef2f2',
      'PROTOCOL_VIOLATION_LENGTH': '#fffbeb',
      'PROTOCOL_VIOLATION_COMMAND': '#f5f3ff',
      'PROTOCOL_VIOLATION': '#eff6ff',
      'REJECTED': '#fdf2f8',
      'CRASH': '#fef2f2'
    };
    return colors[type] || '#f3f4f6';
  };

  const getAnomalyTextColor = (type) => {
    const colors = {
      'PARSE_ERROR': '#991b1b',
      'PROTOCOL_VIOLATION_LENGTH': '#92400e',
      'PROTOCOL_VIOLATION_COMMAND': '#5b21b6',
      'PROTOCOL_VIOLATION': '#1e40af',
      'REJECTED': '#9d174d',
      'CRASH': '#991b1b'
    };
    return colors[type] || '#374151';
  };

  return (
    <div className="stats-chart">
      <style>{`
        .stats-chart {
          background: white;
          border-radius: 8px;
          box-shadow: 0 2px 8px rgba(0,0,0,0.1);
          padding: 20px;
        }
        .chart-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 16px;
        }
        .chart-title {
          font-size: 18px;
          font-weight: 600;
          color: #333;
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .tabs {
          display: flex;
          gap: 4px;
          background: #f3f4f6;
          padding: 4px;
          border-radius: 8px;
        }
        .tab-btn {
          padding: 6px 14px;
          border: none;
          background: transparent;
          border-radius: 6px;
          font-size: 13px;
          font-weight: 500;
          color: #6b7280;
          cursor: pointer;
          transition: all 0.2s;
        }
        .tab-btn.active {
          background: white;
          color: #374151;
          box-shadow: 0 1px 3px rgba(0,0,0,0.1);
        }
        .time-range-select {
          padding: 6px 12px;
          border: 1px solid #e5e7eb;
          border-radius: 6px;
          font-size: 13px;
          background: white;
        }
        .chart-container {
          position: relative;
        }
        canvas {
          width: 100%;
          max-height: 300px;
        }
        .anomaly-list {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
          gap: 12px;
          margin-top: 16px;
        }
        .anomaly-item {
          padding: 12px 16px;
          border-radius: 8px;
          display: flex;
          justify-content: space-between;
          align-items: center;
        }
        .anomaly-type {
          font-size: 12px;
          font-weight: 600;
        }
        .anomaly-count {
          font-size: 20px;
          font-weight: 700;
        }
        .stats-grid {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 12px;
          margin-bottom: 16px;
        }
        .stat-card {
          background: #f9fafb;
          padding: 14px;
          border-radius: 8px;
          text-align: center;
        }
        .stat-card .value {
          font-size: 24px;
          font-weight: 700;
          color: #374151;
        }
        .stat-card .label {
          font-size: 11px;
          color: #6b7280;
          margin-top: 4px;
        }
        .stat-card.warning .value { color: #f59e0b; }
        .stat-card.danger .value { color: #ef4444; }
        .stat-card.success .value { color: #10b981; }
        .chart-row {
          display: grid;
          grid-template-columns: 2fr 1fr;
          gap: 24px;
          align-items: start;
        }
        .pie-container {
          display: flex;
          flex-direction: column;
          align-items: center;
        }
        @media (max-width: 900px) {
          .chart-row {
            grid-template-columns: 1fr;
          }
          .stats-grid {
            grid-template-columns: repeat(2, 1fr);
          }
        }
      `}</style>

      <div className="chart-header">
        <div className="chart-title">📊 异常统计图表</div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <select 
            className="time-range-select"
            value={timeRange}
            onChange={(e) => setTimeRange(parseInt(e.target.value))}
          >
            <option value={1}>最近1小时</option>
            <option value={6}>最近6小时</option>
            <option value={24}>最近24小时</option>
            <option value={168}>最近7天</option>
          </select>
          <div className="tabs">
            <button 
              className={`tab-btn ${activeTab === 'overview' ? 'active' : ''}`}
              onClick={() => setActiveTab('overview')}
            >
              总览
            </button>
            <button 
              className={`tab-btn ${activeTab === 'trend' ? 'active' : ''}`}
              onClick={() => setActiveTab('trend')}
            >
              趋势
            </button>
            <button 
              className={`tab-btn ${activeTab === 'breakdown' ? 'active' : ''}`}
              onClick={() => setActiveTab('breakdown')}
            >
              分布
            </button>
          </div>
        </div>
      </div>

      {overallStats && (
        <div className="stats-grid">
          <div className="stat-card">
            <div className="value">{overallStats.totalRequests}</div>
            <div className="label">总请求数</div>
          </div>
          <div className="stat-card success">
            <div className="value">{overallStats.validRequests}</div>
            <div className="label">正常请求</div>
          </div>
          <div className="stat-card danger">
            <div className="value">{overallStats.invalidRequests}</div>
            <div className="label">异常请求</div>
          </div>
          <div className={`stat-card ${parseFloat(overallStats.anomalyRate) > 20 ? 'warning' : ''}`}>
            <div className="value">{overallStats.anomalyRate}%</div>
            <div className="label">异常率</div>
          </div>
        </div>
      )}

      {activeTab === 'overview' && (
        <>
          <div className="chart-row">
            <div className="chart-container">
              <canvas ref={canvasRef} width={600} height={280}></canvas>
            </div>
            <div className="pie-container">
              <canvas ref={pieCanvasRef} width={350} height={280}></canvas>
            </div>
          </div>
          
          <div className="anomaly-list">
            {anomalyStats.map((item, idx) => (
              <div 
                key={idx} 
                className="anomaly-item"
                style={{ 
                  backgroundColor: getAnomalyColor(item.type),
                  color: getAnomalyTextColor(item.type)
                }}
              >
                <span className="anomaly-type">
                  {item.type.replace(/_/g, ' ')}
                </span>
                <span className="anomaly-count">{item.count}</span>
              </div>
            ))}
            {anomalyStats.length === 0 && (
              <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '40px', color: '#9ca3af' }}>
                暂无异常数据
              </div>
            )}
          </div>
        </>
      )}

      {activeTab === 'trend' && (
        <div className="chart-container">
          <canvas ref={canvasRef} width={800} height={350}></canvas>
        </div>
      )}

      {activeTab === 'breakdown' && (
        <div className="pie-container">
          <canvas ref={pieCanvasRef} width={500} height={400}></canvas>
          <div className="anomaly-list" style={{ width: '100%', marginTop: 24 }}>
            {anomalyStats.map((item, idx) => (
              <div 
                key={idx} 
                className="anomaly-item"
                style={{ 
                  backgroundColor: getAnomalyColor(item.type),
                  color: getAnomalyTextColor(item.type)
                }}
              >
                <span className="anomaly-type">
                  {item.type.replace(/_/g, ' ')}
                </span>
                <span className="anomaly-count">
                  {item.count} ({overallStats ? ((item.count / overallStats.totalRequests) * 100).toFixed(1) : 0}%)
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default StatsChart;
