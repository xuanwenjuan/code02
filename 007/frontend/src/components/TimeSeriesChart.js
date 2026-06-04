import React, { useRef, useEffect, useState, useCallback } from 'react';
import ReactECharts from 'echarts-for-react';
import * as echarts from 'echarts';
import { Button, Tooltip, Space, message } from 'antd';
import { ZoomInOutlined, ZoomOutOutlined, ReloadOutlined, ScissorOutlined } from '@ant-design/icons';

function TimeSeriesChart({ data, timestamps, dimension, anomalies, selectedRegion, onRegionSelect, loading }) {
  const chartRef = useRef(null);
  const [isSelecting, setIsSelecting] = useState(false);
  const [selectStart, setSelectStart] = useState(null);
  const [brushType, setBrushType] = useState('lineX');

  useEffect(() => {
    if (chartRef.current) {
      const chart = chartRef.current.getEchartsInstance();

      chart.off('brushSelected');
      chart.on('brushSelected', (params) => {
        const brushComponents = params.batch[0];
        if (brushComponents && brushComponents.areas && brushComponents.areas.length > 0) {
          const area = brushComponents.areas[0];
          if (area.coordRange && area.coordRange.length >= 2) {
            const start = Math.floor(area.coordRange[0]);
            const end = Math.ceil(area.coordRange[1]);
            if (end > start && end - start > 10) {
              onRegionSelect({ start, end });
              message.info(`已选择区域: ${start} - ${end} (共 ${end - start} 个点)`);
            }
          }
        }
      });
    }
  }, [onRegionSelect]);

  const getOption = useCallback(() => {
    if (!data || data.length === 0) {
      return {
        title: { text: '暂无数据', left: 'center', top: 'center' },
      };
    }

    const indices = data.map((_, i) => i);
    const anomalyPoints = anomalies.map(a => ({
      xAxis: a.index,
      yAxis: a.value,
      value: a.value,
      itemStyle: {
        color: '#ff4d4f',
        borderColor: '#fff',
        borderWidth: 2,
      },
      symbolSize: 12,
    }));

    const markAreas = [];
    if (selectedRegion) {
      markAreas.push([
        { xAxis: selectedRegion.start, itemStyle: { color: 'rgba(255, 77, 79, 0.2)' } },
        { xAxis: selectedRegion.end },
      ]);
    }

    return {
      title: {
        text: `时间序列数据 - ${dimension}`,
        left: 'left',
        textStyle: { fontSize: 16, fontWeight: 600, color: '#1f1f1f' },
      },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'cross' },
        formatter: (params) => {
          if (!params || params.length === 0) return '';
          const param = params[0];
          const idx = param.dataIndex;
          const timestamp = timestamps[idx] ? new Date(timestamps[idx]).toLocaleString() : idx;
          return `
            <div style="padding: 8px;">
              <div style="font-weight: 600; margin-bottom: 4px;">索引: ${idx}</div>
              <div style="color: #8c8c8c; margin-bottom: 4px;">时间: ${timestamp}</div>
              <div style="color: #667eea; font-size: 16px; font-weight: 600;">值: ${param.value.toFixed(4)}</div>
            </div>
          `;
        },
      },
      grid: { left: '3%', right: '4%', bottom: '10%', top: '15%', containLabel: true },
      xAxis: {
        type: 'category',
        data: indices,
        axisLabel: {
          formatter: (value) => value.toLocaleString(),
          rotate: 45,
        },
        axisPointer: { label: { show: true } },
      },
      yAxis: {
        type: 'value',
        name: '数值',
        axisLabel: { formatter: (value) => value.toFixed(2) },
      },
      toolbox: {
        feature: {
          dataZoom: { yAxisIndex: 'none' },
          restore: {},
          saveAsImage: {},
        },
        right: 20,
      },
      brush: {
        toolbox: ['lineX', 'clear'],
        xAxisIndex: 0,
        brushStyle: {
          borderWidth: 2,
          color: 'rgba(255, 77, 79, 0.2)',
          borderColor: '#ff4d4f',
        },
      },
      dataZoom: [
        { type: 'inside', xAxisIndex: 0, start: 0, end: 100 },
        { type: 'slider', xAxisIndex: 0, start: 0, end: 100, height: 30, bottom: 10 },
      ],
      series: [
        {
          name: dimension,
          type: 'line',
          data: data,
          smooth: false,
          symbol: 'none',
          lineStyle: { width: 1.5, color: '#667eea' },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: 'rgba(102, 126, 234, 0.3)' },
              { offset: 1, color: 'rgba(102, 126, 234, 0.05)' },
            ]),
          },
          markArea: {
            silent: true,
            data: markAreas,
          },
        },
        {
          name: '异常点',
          type: 'scatter',
          data: anomalyPoints,
          tooltip: {
            formatter: (params) => {
              const a = anomalies.find(an => an.index === params.data.xAxis);
              if (!a) return '';
              return `
                <div style="padding: 8px;">
                  <div style="font-weight: 600; color: #ff4d4f; margin-bottom: 4px;">⚠️ 异常点</div>
                  <div>索引: ${a.index}</div>
                  <div>值: ${a.value.toFixed(4)}</div>
                  <div>Matrix Profile: ${a.matrix_profile_value.toFixed(4)}</div>
                  <div>Z-score: ${a.z_score.toFixed(4)}</div>
                </div>
              `;
            },
          },
        },
      ],
    };
  }, [data, timestamps, dimension, anomalies, selectedRegion]);

  const clearSelection = () => {
    if (chartRef.current) {
      const chart = chartRef.current.getEchartsInstance();
      chart.dispatchAction({ type: 'brush', command: 'clear', areas: [] });
    }
    onRegionSelect(null);
    message.info('已清除选择');
  };

  if (!data || data.length === 0) {
    return (
      <div className="chart-container">
        <div className="chart-title">时间序列可视化</div>
        <div style={{ height: 400, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#8c8c8c' }}>
          {loading ? '加载中...' : '暂无数据，请先生成数据'}
        </div>
      </div>
    );
  }

  return (
    <div className="chart-container">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div className="chart-title">
          <ScissorOutlined style={{ marginRight: 8, color: '#ff4d4f' }} />
          时间序列数据 - {dimension}
        </div>
        <Space>
          <span style={{ fontSize: 13, color: '#8c8c8c' }}>
            💡 提示：点击工具栏的框选图标，在图表上拖动选择异常区域
          </span>
          {selectedRegion && (
            <Button size="small" onClick={clearSelection}>
              清除选择
            </Button>
          )}
        </Space>
      </div>

      {selectedRegion && (
        <div className="status-indicator warning" style={{ marginBottom: 16 }}>
          已选择区域: <strong>{selectedRegion.start}</strong> - <strong>{selectedRegion.end}</strong>
          (共 {selectedRegion.end - selectedRegion.start} 个点)
        </div>
      )}

      <div className="chart-wrapper">
        <ReactECharts
          ref={chartRef}
          option={getOption()}
          style={{ height: '100%', width: '100%' }}
          notMerge={true}
          lazyUpdate={false}
        />
      </div>

      <div className="matrix-profile-info">
        <div className="metric-item">
          <div className="metric-value">{data.length.toLocaleString()}</div>
          <div className="metric-label">数据点数</div>
        </div>
        <div className="metric-item">
          <div className="metric-value" style={{ color: '#ff4d4f' }}>{anomalies.length}</div>
          <div className="metric-label">检测到异常</div>
        </div>
        <div className="metric-item">
          <div className="metric-value" style={{ color: '#52c41a' }}>
            {data.length > 0 ? (Math.min(...data)).toFixed(2) : '-'}
          </div>
          <div className="metric-label">最小值</div>
        </div>
        <div className="metric-item">
          <div className="metric-value" style={{ color: '#fa8c16' }}>
            {data.length > 0 ? (Math.max(...data)).toFixed(2) : '-'}
          </div>
          <div className="metric-label">最大值</div>
        </div>
        <div className="metric-item">
          <div className="metric-value" style={{ color: '#722ed1' }}>
            {data.length > 0 ? (data.reduce((a, b) => a + b, 0) / data.length).toFixed(4) : '-'}
          </div>
          <div className="metric-label">均值</div>
        </div>
      </div>
    </div>
  );
}

export default TimeSeriesChart;
