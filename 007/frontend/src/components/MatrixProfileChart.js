import React, { useCallback } from 'react';
import ReactECharts from 'echarts-for-react';
import * as echarts from 'echarts';
import { AlertOutlined, LineChartOutlined } from '@ant-design/icons';

function MatrixProfileChart({ matrixProfile, threshold, anomalies, loading }) {
  const getOption = useCallback(() => {
    if (!matrixProfile || matrixProfile.length === 0) {
      return {
        title: {
          text: '请先运行异常检测',
          subtext: 'Matrix Profile 将显示每个子序列与其最近邻的距离',
          left: 'center',
          top: 'center',
          textStyle: { color: '#8c8c8c', fontSize: 16 },
          subtextStyle: { color: '#bfbfbf', fontSize: 12 },
        },
      };
    }

    const indices = matrixProfile.map((_, i) => i);
    const thresholdLine = new Array(matrixProfile.length).fill(threshold);

    const anomalyPoints = anomalies.map(a => ({
      xAxis: a.index,
      yAxis: a.matrix_profile_value,
      value: a.matrix_profile_value,
      itemStyle: {
        color: '#ff4d4f',
        borderColor: '#fff',
        borderWidth: 2,
      },
      symbolSize: 12,
    }));

    return {
      title: {
        text: 'Matrix Profile 分析结果',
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
          const anomaly = anomalies.find(a => a.index === idx);
          
          let html = `
            <div style="padding: 8px;">
              <div style="font-weight: 600; margin-bottom: 4px;">索引: ${idx}</div>
              <div style="color: #667eea; font-size: 14px;">Matrix Profile: ${param.value.toFixed(4)}</div>
              <div style="color: #8c8c8c; font-size: 12px; margin-top: 4px;">阈值: ${threshold.toFixed(4)}</div>
          `;
          
          if (anomaly) {
            html += `
              <div style="margin-top: 8px; padding-top: 8px; border-top: 1px solid #f0f0f0;">
                <div style="color: #ff4d4f; font-weight: 600;">⚠️ 异常点</div>
                <div>Z-score: ${anomaly.z_score.toFixed(4)}</div>
                <div>原始值: ${anomaly.value.toFixed(4)}</div>
              </div>
            `;
          }
          
          html += '</div>';
          return html;
        },
      },
      legend: {
        data: ['Matrix Profile', '异常阈值', '异常点'],
        top: 0,
        right: 0,
      },
      grid: { left: '3%', right: '4%', bottom: '10%', top: '15%', containLabel: true },
      xAxis: {
        type: 'category',
        data: indices,
        axisLabel: {
          formatter: (value) => value.toLocaleString(),
          rotate: 45,
        },
      },
      yAxis: {
        type: 'value',
        name: '距离',
        axisLabel: { formatter: (value) => value.toFixed(2) },
      },
      dataZoom: [
        { type: 'inside', xAxisIndex: 0, start: 0, end: 100 },
        { type: 'slider', xAxisIndex: 0, start: 0, end: 100, height: 30, bottom: 10 },
      ],
      series: [
        {
          name: 'Matrix Profile',
          type: 'line',
          data: matrixProfile,
          smooth: false,
          symbol: 'none',
          lineStyle: { width: 1.5, color: '#667eea' },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: 'rgba(102, 126, 234, 0.4)' },
              { offset: 1, color: 'rgba(102, 126, 234, 0.05)' },
            ]),
          },
        },
        {
          name: '异常阈值',
          type: 'line',
          data: thresholdLine,
          smooth: false,
          symbol: 'none',
          lineStyle: { width: 2, color: '#ff4d4f', type: 'dashed' },
          markLine: {
            silent: true,
            symbol: 'none',
            data: [{ yAxis: threshold, label: { formatter: `阈值: ${threshold.toFixed(2)}`, position: 'end' } }],
            lineStyle: { color: '#ff4d4f', type: 'dashed' },
          },
        },
        {
          name: '异常点',
          type: 'scatter',
          data: anomalyPoints,
          tooltip: {
            trigger: 'item',
          },
        },
      ],
      visualMap: {
        show: false,
        pieces: [
          {
            gt: threshold,
            color: '#ff4d4f',
          },
          {
            lte: threshold,
            color: '#667eea',
          },
        ],
        seriesIndex: 0,
      },
    };
  }, [matrixProfile, threshold, anomalies]);

  if (!matrixProfile || matrixProfile.length === 0) {
    return (
      <div className="chart-container">
        <div className="chart-title">
          <LineChartOutlined style={{ marginRight: 8, color: '#667eea' }} />
          Matrix Profile 分析
        </div>
        <div style={{ height: 400, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: '#8c8c8c' }}>
          <AlertOutlined style={{ fontSize: 48, marginBottom: 16, opacity: 0.5 }} />
          <div>请先运行异常检测</div>
          <div style={{ fontSize: 12, marginTop: 8, color: '#bfbfbf' }}>
            Matrix Profile 将显示每个子序列与其最近邻的距离
          </div>
        </div>
      </div>
    );
  }

  const mpMean = matrixProfile.reduce((a, b) => a + b, 0) / matrixProfile.length;
  const mpMax = Math.max(...matrixProfile);
  const mpMin = Math.min(...matrixProfile);

  return (
    <div className="chart-container">
      <div className="chart-title">
        <LineChartOutlined style={{ marginRight: 8, color: '#667eea' }} />
        Matrix Profile 分析结果
      </div>

      <div className="info-card" style={{ marginBottom: 16 }}>
        <h4>📊 Matrix Profile 解读</h4>
        <p>
          <strong>高值（超过阈值）</strong>：表示该子序列与其他子序列差异大，可能是<strong style={{ color: '#ff4d4f' }}>异常模式（Discord）</strong>
        </p>
        <p>
          <strong>低值</strong>：表示该子序列有相似的匹配，可能是<strong style={{ color: '#52c41a' }}>重复模式（Motif）</strong>
        </p>
        <p>
          当前阈值：<strong style={{ color: '#ff4d4f' }}>{threshold.toFixed(4)}</strong> (均值 + 3σ)
        </p>
      </div>

      <div className="chart-wrapper">
        <ReactECharts
          option={getOption()}
          style={{ height: '100%', width: '100%' }}
          notMerge={true}
          lazyUpdate={false}
        />
      </div>

      <div className="matrix-profile-info">
        <div className="metric-item">
          <div className="metric-value">{mpMean.toFixed(4)}</div>
          <div className="metric-label">MP 均值</div>
        </div>
        <div className="metric-item">
          <div className="metric-value" style={{ color: '#ff4d4f' }}>{mpMax.toFixed(4)}</div>
          <div className="metric-label">MP 最大值</div>
        </div>
        <div className="metric-item">
          <div className="metric-value" style={{ color: '#52c41a' }}>{mpMin.toFixed(4)}</div>
          <div className="metric-label">MP 最小值</div>
        </div>
        <div className="metric-item">
          <div className="metric-value" style={{ color: '#fa8c16' }}>{threshold.toFixed(4)}</div>
          <div className="metric-label">异常阈值</div>
        </div>
        <div className="metric-item">
          <div className="metric-value" style={{ color: '#722ed1' }}>{matrixProfile.length.toLocaleString()}</div>
          <div className="metric-label">子序列数</div>
        </div>
      </div>
    </div>
  );
}

export default MatrixProfileChart;
