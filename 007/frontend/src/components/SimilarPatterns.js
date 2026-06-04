import React, { useState, useCallback } from 'react';
import ReactECharts from 'echarts-for-react';
import { Button, Card, Space, message, Tag, Statistic, Row, Col } from 'antd';
import { SearchOutlined, CheckCircleOutlined, ReloadOutlined, BarChartOutlined } from '@ant-design/icons';
import { patternAPI } from '../services/api';

function SimilarPatterns({ data, timestamps, selectedRegion, similarPatterns, setSimilarPatterns, windowSize, loading }) {
  const [isLoading, setIsLoading] = useState(false);
  const [selectedPattern, setSelectedPattern] = useState(null);

  const findSimilarPatterns = async () => {
    if (!selectedRegion) {
      message.warning('请先在时间序列图表上框选异常区域');
      return;
    }

    setIsLoading(true);
    try {
      const response = await patternAPI.findSimilar(
        data,
        selectedRegion.start,
        selectedRegion.end,
        windowSize,
        5,
        200
      );
      setSimilarPatterns(response.data);
      message.success(`找到 ${response.data.similar_patterns.length} 个相似模式，耗时 ${response.data.processing_time_ms.toFixed(2)}ms`);
    } catch (error) {
      message.error('相似模式搜索失败: ' + (error.response?.data?.detail || error.message));
    } finally {
      setIsLoading(false);
    }
  };

  const getComparisonOption = useCallback(() => {
    if (!similarPatterns || !similarPatterns.anomaly_pattern) {
      return {};
    }

    const series = [];

    series.push({
      name: '异常模式',
      type: 'line',
      data: similarPatterns.anomaly_pattern,
      smooth: true,
      lineStyle: { width: 3, color: '#ff4d4f' },
      areaStyle: {
        color: 'rgba(255, 77, 79, 0.2)',
      },
      z: 10,
    });

    similarPatterns.similar_patterns.forEach((pattern, index) => {
      const colors = ['#52c41a', '#1890ff', '#722ed1', '#fa8c16', '#13c2c2'];
      const isSelected = selectedPattern === index;
      series.push({
        name: `相似模式 ${index + 1} (相似度: ${(pattern.similarity * 100).toFixed(1)}%)`,
        type: 'line',
        data: pattern.values,
        smooth: true,
        lineStyle: {
          width: isSelected ? 2.5 : 1.5,
          color: colors[index % colors.length],
          opacity: isSelected ? 1 : 0.6,
          type: 'dashed',
        },
        z: isSelected ? 5 : 1,
      });
    });

    return {
      title: {
        text: '异常模式 vs 相似模式对比',
        left: 'left',
        textStyle: { fontSize: 16, fontWeight: 600, color: '#1f1f1f' },
      },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'cross' },
      },
      legend: {
        data: series.map(s => s.name),
        top: 0,
        right: 0,
        type: 'scroll',
      },
      grid: { left: '3%', right: '4%', bottom: '3%', top: '15%', containLabel: true },
      xAxis: {
        type: 'category',
        data: similarPatterns.anomaly_pattern.map((_, i) => i),
        axisLabel: { show: true },
      },
      yAxis: {
        type: 'value',
        name: '标准化值',
      },
      series,
    };
  }, [similarPatterns, selectedPattern]);

  const getSimilarityBadge = (similarity) => {
    if (similarity >= 0.8) {
      return <Tag color="success" className="similarity-badge similarity-high">高相似 ({(similarity * 100).toFixed(1)}%)</Tag>;
    } else if (similarity >= 0.5) {
      return <Tag color="warning" className="similarity-badge similarity-medium">中等相似 ({(similarity * 100).toFixed(1)}%)</Tag>;
    } else {
      return <Tag color="error" className="similarity-badge similarity-low">低相似 ({(similarity * 100).toFixed(1)}%)</Tag>;
    }
  };

  if (!selectedRegion) {
    return (
      <div className="chart-container">
        <div className="chart-title">
          <SearchOutlined style={{ marginRight: 8, color: '#52c41a' }} />
          相似模式推荐
        </div>
        <div style={{ height: 200, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: '#8c8c8c' }}>
          <SearchOutlined style={{ fontSize: 48, marginBottom: 16, opacity: 0.5 }} />
          <div>请先在时间序列图表上框选异常区域</div>
          <div style={{ fontSize: 12, marginTop: 8, color: '#bfbfbf' }}>
            系统将自动搜索最相似的正常模式进行对比
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="chart-container">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div className="chart-title">
          <SearchOutlined style={{ marginRight: 8, color: '#52c41a' }} />
          相似模式推荐
        </div>
        <Space>
          <span className="status-indicator success">
            已选择区域: {selectedRegion.start} - {selectedRegion.end}
          </span>
          <Button
            type="primary"
            icon={<SearchOutlined />}
            onClick={findSimilarPatterns}
            loading={isLoading || loading}
          >
            搜索相似模式
          </Button>
          {similarPatterns && (
            <Button
              icon={<ReloadOutlined />}
              onClick={() => setSimilarPatterns(null)}
            >
              重置
            </Button>
          )}
        </Space>
      </div>

      {similarPatterns && similarPatterns.similar_patterns && similarPatterns.similar_patterns.length > 0 && (
        <>
          <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
            <Col span={8}>
              <Card>
                <Statistic
                  title="异常模式长度"
                  value={similarPatterns.anomaly_pattern?.length || 0}
                  suffix="点"
                />
              </Card>
            </Col>
            <Col span={8}>
              <Card>
                <Statistic
                  title="找到相似模式"
                  value={similarPatterns.similar_patterns.length}
                  prefix={<CheckCircleOutlined style={{ color: '#52c41a' }} />}
                />
              </Card>
            </Col>
            <Col span={8}>
              <Card>
                <Statistic
                  title="最高相似度"
                  value={Math.max(...similarPatterns.similar_patterns.map(p => p.similarity)) * 100}
                  precision={1}
                  suffix="%"
                  valueStyle={{ color: '#52c41a' }}
                />
              </Card>
            </Col>
          </Row>

          <div className="chart-wrapper" style={{ height: 350, marginBottom: 20 }}>
            <ReactECharts
              option={getComparisonOption()}
              style={{ height: '100%', width: '100%' }}
              notMerge={true}
              onEvents={{
                legendselectchanged: (params) => {
                  const selected = Object.keys(params.selected).find(k => params.selected[k] && k.includes('相似模式'));
                  if (selected) {
                    const index = parseInt(selected.match(/\d+/)[0]) - 1;
                    setSelectedPattern(index);
                  }
                },
              }}
            />
          </div>

          <div style={{ marginTop: 20 }}>
            <h4 style={{ marginBottom: 16, color: '#1f1f1f' }}>
              <BarChartOutlined style={{ marginRight: 8, color: '#667eea' }} />
              匹配的相似模式详情
            </h4>
            <div className="pattern-comparison">
              {similarPatterns.similar_patterns.map((pattern, index) => {
                const colors = ['#52c41a', '#1890ff', '#722ed1', '#fa8c16', '#13c2c2'];
                return (
                  <div
                    key={index}
                    className={`pattern-card ${selectedPattern === index ? 'selected' : ''}`}
                    style={{ borderTop: `3px solid ${colors[index % colors.length]}` }}
                    onClick={() => setSelectedPattern(selectedPattern === index ? null : index)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                      <span style={{ fontWeight: 600, color: '#1f1f1f' }}>相似模式 {index + 1}</span>
                      {getSimilarityBadge(pattern.similarity)}
                    </div>
                    <div style={{ fontSize: 13, color: '#595959', marginBottom: 8 }}>
                      <strong>位置:</strong> [{pattern.start_index}, {pattern.end_index}]
                    </div>
                    <div style={{ fontSize: 13, color: '#595959', marginBottom: 8 }}>
                      <strong>距离:</strong> {pattern.distance.toFixed(4)}
                    </div>
                    <div style={{ fontSize: 13, color: '#595959' }}>
                      <strong>长度:</strong> {pattern.values.length} 点
                    </div>
                    {timestamps && timestamps[pattern.start_index] && (
                      <div style={{ fontSize: 12, color: '#8c8c8c', marginTop: 8, paddingTop: 8, borderTop: '1px solid #f0f0f0' }}>
                        {new Date(timestamps[pattern.start_index]).toLocaleString()}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="info-card" style={{ marginTop: 20 }}>
            <h4>💡 模式对比说明</h4>
            <p>
              <strong>相似度</strong>：基于欧氏距离计算，值越高表示模式越相似。相似度 &gt; 80% 表示高度相似。
            </p>
            <p>
              <strong>用途</strong>：通过对比异常模式与历史正常模式，可以帮助判断异常的类型和严重程度。
              如果找不到高相似度的正常模式，说明这是一种新型异常，需要重点关注。
            </p>
          </div>
        </>
      )}

      {similarPatterns && similarPatterns.similar_patterns && similarPatterns.similar_patterns.length === 0 && (
        <div style={{ textAlign: 'center', padding: 40, color: '#8c8c8c' }}>
          <SearchOutlined style={{ fontSize: 48, marginBottom: 16, opacity: 0.5 }} />
          <div>未找到相似的正常模式</div>
          <div style={{ fontSize: 12, marginTop: 8 }}>
            这可能表明该异常是一种新型的、从未出现过的模式，需要重点关注
          </div>
        </div>
      )}
    </div>
  );
}

export default SimilarPatterns;
