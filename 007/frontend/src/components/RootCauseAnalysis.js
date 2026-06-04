import React, { useState, useCallback } from 'react';
import ReactECharts from 'echarts-for-react';
import { Button, Card, Space, message, Tag, Statistic, Row, Col, Progress, Table } from 'antd';
import { AlertOutlined, SearchOutlined, BarChartOutlined, ReloadOutlined, TrophyOutlined } from '@ant-design/icons';
import { rootCauseAPI } from '../services/api';

function RootCauseAnalysis({ multiDimData, selectedRegion, rootCauseResult, setRootCauseResult, loading }) {
  const [isLoading, setIsLoading] = useState(false);
  const [selectedDimension, setSelectedDimension] = useState(null);

  const analyzeRootCause = async () => {
    if (!selectedRegion) {
      message.warning('请先在时间序列图表上框选异常区域');
      return;
    }

    if (!multiDimData || Object.keys(multiDimData).length < 2) {
      message.warning('需要至少2个维度才能进行根因分析');
      return;
    }

    setIsLoading(true);
    try {
      const response = await rootCauseAPI.analyze(
        multiDimData,
        selectedRegion.start,
        selectedRegion.end,
        null,
        null,
        10
      );
      setRootCauseResult(response.data);
      if (response.data.root_causes.length > 0) {
        setSelectedDimension(response.data.root_causes[0].dimension);
      }
      message.success(`根因分析完成，找到 ${response.data.root_causes.length} 个关键维度，耗时 ${response.data.processing_time_ms.toFixed(2)}ms`);
    } catch (error) {
      message.error('根因分析失败: ' + (error.response?.data?.detail || error.message));
    } finally {
      setIsLoading(false);
    }
  };

  const getDimensionComparisonOption = useCallback(() => {
    if (!rootCauseResult || !selectedDimension || !multiDimData) {
      return {};
    }

    const dimData = multiDimData[selectedDimension];
    if (!dimData) return {};

    const anomalyStart = rootCauseResult.anomaly_range.start;
    const anomalyEnd = rootCauseResult.anomaly_range.end;

    const indices = dimData.map((_, i) => i);
    const normalData = dimData.map((v, i) => (i >= anomalyStart && i < anomalyEnd ? null : v));
    const anomalyData = dimData.map((v, i) => (i >= anomalyStart && i < anomalyEnd ? v : null));

    return {
      title: {
        text: `维度 ${selectedDimension} - 正常 vs 异常对比`,
        left: 'left',
        textStyle: { fontSize: 16, fontWeight: 600, color: '#1f1f1f' },
      },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'cross' },
      },
      legend: {
        data: ['正常区间', '异常区间'],
        top: 0,
        right: 0,
      },
      grid: { left: '3%', right: '4%', bottom: '10%', top: '15%', containLabel: true },
      xAxis: {
        type: 'category',
        data: indices,
        axisLabel: { formatter: (value) => value.toLocaleString(), rotate: 45 },
      },
      yAxis: {
        type: 'value',
        name: '标准化值',
      },
      dataZoom: [
        { type: 'inside', xAxisIndex: 0, start: Math.max(0, anomalyStart / dimData.length * 100 - 10), end: Math.min(100, anomalyEnd / dimData.length * 100 + 10) },
        { type: 'slider', xAxisIndex: 0, start: 0, end: 100, height: 30, bottom: 10 },
      ],
      series: [
        {
          name: '正常区间',
          type: 'line',
          data: normalData,
          smooth: false,
          symbol: 'none',
          lineStyle: { width: 1.5, color: '#52c41a' },
          areaStyle: { color: 'rgba(82, 196, 26, 0.1)' },
        },
        {
          name: '异常区间',
          type: 'line',
          data: anomalyData,
          smooth: false,
          symbol: 'none',
          lineStyle: { width: 2.5, color: '#ff4d4f' },
          areaStyle: { color: 'rgba(255, 77, 79, 0.3)' },
          markArea: {
            silent: true,
            data: [[
              { xAxis: anomalyStart, itemStyle: { color: 'rgba(255, 77, 79, 0.1)' } },
              { xAxis: anomalyEnd },
            ]],
          },
        },
      ],
    };
  }, [rootCauseResult, selectedDimension, multiDimData]);

  const getDistributionOption = useCallback(() => {
    if (!rootCauseResult || !selectedDimension) {
      return {};
    }

    const cause = rootCauseResult.root_causes.find(c => c.dimension === selectedDimension);
    if (!cause) return {};

    return {
      title: {
        text: '统计特征对比',
        left: 'center',
        textStyle: { fontSize: 14, fontWeight: 600 },
      },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
      },
      legend: {
        data: ['异常区间', '正常区间'],
        bottom: 0,
      },
      grid: { left: '3%', right: '4%', bottom: '15%', top: '15%', containLabel: true },
      xAxis: {
        type: 'category',
        data: ['均值', '标准差'],
      },
      yAxis: {
        type: 'value',
      },
      series: [
        {
          name: '异常区间',
          type: 'bar',
          data: [cause.anomaly_mean, cause.anomaly_std],
          itemStyle: { color: '#ff4d4f' },
          label: { show: true, position: 'top', formatter: (p) => p.value.toFixed(3) },
        },
        {
          name: '正常区间',
          type: 'bar',
          data: [cause.normal_mean, cause.normal_std],
          itemStyle: { color: '#52c41a' },
          label: { show: true, position: 'top', formatter: (p) => p.value.toFixed(3) },
        },
      ],
    };
  }, [rootCauseResult, selectedDimension]);

  const columns = [
    {
      title: '排名',
      dataIndex: 'rank',
      key: 'rank',
      width: 80,
      render: (text) => (
        <Tag color={text === 1 ? 'red' : text === 2 ? 'orange' : 'gold'}>
          <TrophyOutlined /> #{text}
        </Tag>
      ),
    },
    {
      title: '维度名称',
      dataIndex: 'dimension',
      key: 'dimension',
      render: (text) => <strong style={{ color: '#1f1f1f' }}>{text}</strong>,
    },
    {
      title: '差异分数',
      dataIndex: 'difference_score',
      key: 'difference_score',
      render: (value) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Progress
            percent={Math.min(value * 50, 100)}
            showInfo={false}
            strokeColor={{ '0%': '#52c41a', '100%': '#ff4d4f' }}
            style={{ width: 120 }}
          />
          <strong style={{ color: value > 1.5 ? '#ff4d4f' : value > 1 ? '#fa8c16' : '#52c41a' }}>
            {value.toFixed(4)}
          </strong>
        </div>
      ),
    },
    {
      title: 'KS检验统计量',
      dataIndex: 'ks_statistic',
      key: 'ks_statistic',
      render: (value) => value.toFixed(4),
    },
    {
      title: 'KS检验P值',
      dataIndex: 'ks_pvalue',
      key: 'ks_pvalue',
      render: (value) => (
        <span style={{ color: value < 0.05 ? '#ff4d4f' : '#52c41a' }}>
          {value.toExponential(2)}
          {value < 0.05 && ' *'}
        </span>
      ),
    },
    {
      title: '异常均值',
      dataIndex: 'anomaly_mean',
      key: 'anomaly_mean',
      render: (value) => value.toFixed(4),
    },
    {
      title: '正常均值',
      dataIndex: 'normal_mean',
      key: 'normal_mean',
      render: (value) => value.toFixed(4),
    },
    {
      title: '操作',
      key: 'action',
      render: (_, record) => (
        <Button
          type="link"
          size="small"
          onClick={() => setSelectedDimension(record.dimension)}
        >
          查看详情
        </Button>
      ),
    },
  ];

  if (!selectedRegion) {
    return (
      <div className="chart-container">
        <div className="chart-title">
          <AlertOutlined style={{ marginRight: 8, color: '#ff4d4f' }} />
          根因定位分析
        </div>
        <div style={{ height: 200, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: '#8c8c8c' }}>
          <AlertOutlined style={{ fontSize: 48, marginBottom: 16, opacity: 0.5 }} />
          <div>请先在时间序列图表上框选异常区域</div>
          <div style={{ fontSize: 12, marginTop: 8, color: '#bfbfbf' }}>
            系统将对比异常区间和正常区间，找出差异最大的维度
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="chart-container">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div className="chart-title">
          <AlertOutlined style={{ marginRight: 8, color: '#ff4d4f' }} />
          根因定位分析
        </div>
        <Space>
          <span className="status-indicator warning">
            分析区域: {selectedRegion.start} - {selectedRegion.end}
          </span>
          <Button
            type="danger"
            icon={<SearchOutlined />}
            onClick={analyzeRootCause}
            loading={isLoading || loading}
          >
            执行根因分析
          </Button>
          {rootCauseResult && (
            <Button
              icon={<ReloadOutlined />}
              onClick={() => {
                setRootCauseResult(null);
                setSelectedDimension(null);
              }}
            >
              重置
            </Button>
          )}
        </Space>
      </div>

      {rootCauseResult && rootCauseResult.root_causes && rootCauseResult.root_causes.length > 0 && (
        <>
          <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
            <Col span={6}>
              <Card>
                <Statistic
                  title="分析维度总数"
                  value={rootCauseResult.all_dimensions?.length || 0}
                  prefix={<BarChartOutlined style={{ color: '#667eea' }} />}
                />
              </Card>
            </Col>
            <Col span={6}>
              <Card>
                <Statistic
                  title="Top 1 根因维度"
                  value={rootCauseResult.root_causes[0]?.dimension || '-'}
                  valueStyle={{ color: '#ff4d4f', fontSize: 18 }}
                />
              </Card>
            </Col>
            <Col span={6}>
              <Card>
                <Statistic
                  title="最大差异分数"
                  value={rootCauseResult.root_causes[0]?.difference_score || 0}
                  precision={4}
                  valueStyle={{ color: '#ff4d4f' }}
                />
              </Card>
            </Col>
            <Col span={6}>
              <Card>
                <Statistic
                  title="分析方法"
                  value="KS检验 + 效应量"
                  valueStyle={{ fontSize: 14, color: '#722ed1' }}
                />
              </Card>
            </Col>
          </Row>

          <div className="info-card" style={{ marginBottom: 16 }}>
            <h4>🔍 根因分析结果 - Top 3 差异维度</h4>
            <p>
              下表展示了各维度在异常区间与正常区间的差异程度。<strong style={{ color: '#ff4d4f' }}>差异分数越高</strong>，说明该维度与异常的相关性越强，越可能是根因。
              P值 {'<'} 0.05 表示统计显著，标记为 *。
            </p>
          </div>

          <div style={{ marginBottom: 24 }}>
            {[0, 1, 2].map((index) => {
              const cause = rootCauseResult.root_causes[index];
              if (!cause) return null;
              const colors = ['#ff4d4f', '#fa8c16', '#faad14'];
              return (
                <div
                  key={cause.dimension}
                  className={`root-cause-card rank-${index + 1}`}
                  style={{ cursor: 'pointer', borderLeftColor: colors[index] }}
                  onClick={() => setSelectedDimension(cause.dimension)}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <div className="dimension-name">
                        <TrophyOutlined style={{ marginRight: 8, color: colors[index] }} />
                        #{index + 1} {cause.dimension}
                      </div>
                      <Row gutter={24} style={{ marginTop: 8 }}>
                        <Col span={6}>
                          <div className="stat-row">
                            <span>差异分数:</span>
                            <strong style={{ color: colors[index] }}>{cause.difference_score.toFixed(4)}</strong>
                          </div>
                        </Col>
                        <Col span={6}>
                          <div className="stat-row">
                            <span>KS统计量:</span>
                            <span>{cause.ks_statistic.toFixed(4)}</span>
                          </div>
                        </Col>
                        <Col span={6}>
                          <div className="stat-row">
                            <span>异常均值:</span>
                            <span style={{ color: '#ff4d4f' }}>{cause.anomaly_mean.toFixed(4)}</span>
                          </div>
                        </Col>
                        <Col span={6}>
                          <div className="stat-row">
                            <span>正常均值:</span>
                            <span style={{ color: '#52c41a' }}>{cause.normal_mean.toFixed(4)}</span>
                          </div>
                        </Col>
                      </Row>
                    </div>
                    <div className="difference-score" style={{ color: colors[index] }}>
                      {(cause.difference_score * 100).toFixed(1)}%
                    </div>
                  </div>
                  <div style={{ marginTop: 8 }}>
                    <Progress
                      percent={Math.min(cause.difference_score * 50, 100)}
                      showInfo={false}
                      strokeColor={colors[index]}
                      style={{ width: '100%' }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {selectedDimension && (
            <>
              <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h4 style={{ margin: 0, color: '#1f1f1f' }}>
                  📊 {selectedDimension} 维度详细分析
                </h4>
                <Space>
                  {rootCauseResult.root_causes.map((cause, index) => (
                    <Tag
                      key={cause.dimension}
                      color={selectedDimension === cause.dimension ? 'blue' : 'default'}
                      style={{ cursor: 'pointer', padding: '4px 12px' }}
                      onClick={() => setSelectedDimension(cause.dimension)}
                    >
                      {cause.dimension}
                    </Tag>
                  ))}
                </Space>
              </div>

              <Row gutter={[16, 16]}>
                <Col span={16}>
                  <div className="chart-wrapper" style={{ height: 350 }}>
                    <ReactECharts
                      option={getDimensionComparisonOption()}
                      style={{ height: '100%', width: '100%' }}
                      notMerge={true}
                    />
                  </div>
                </Col>
                <Col span={8}>
                  <div className="chart-wrapper" style={{ height: 350 }}>
                    <ReactECharts
                      option={getDistributionOption()}
                      style={{ height: '100%', width: '100%' }}
                      notMerge={true}
                    />
                  </div>
                </Col>
              </Row>
            </>
          )}

          <div style={{ marginTop: 24 }}>
            <h4 style={{ marginBottom: 16, color: '#1f1f1f' }}>
              <BarChartOutlined style={{ marginRight: 8, color: '#667eea' }} />
              所有维度差异详情
            </h4>
            <Table
              dataSource={rootCauseResult.all_dimensions?.map((item, index) => ({ ...item, rank: index + 1, key: item.dimension })) || []}
              columns={columns}
              pagination={{ pageSize: 10 }}
              size="small"
              onRow={(record) => ({
                onClick: () => setSelectedDimension(record.dimension),
                style: { cursor: 'pointer', backgroundColor: selectedDimension === record.dimension ? '#e6f7ff' : 'transparent' },
              })}
            />
          </div>

          <div className="info-card" style={{ marginTop: 20 }}>
            <h4>📋 分析方法说明</h4>
            <p>
              <strong>差异分数</strong>：综合效应量（Effect Size）、KS检验统计量、分位数差异和分布差异计算得出，值越大表示该维度在异常区间与正常区间的差异越显著。
            </p>
            <p>
              <strong>Kolmogorov-Smirnov (KS) 检验</strong>：非参数检验，用于检验两个样本是否来自同一分布。P值 {'<'} 0.05 表示拒绝原假设，即两个分布存在显著差异。
            </p>
            <p>
              <strong>效应量 (Effect Size)</strong>：衡量两组均值差异的标准化指标，消除了样本量的影响，值越大表示差异越显著。
            </p>
          </div>
        </>
      )}
    </div>
  );
}

export default RootCauseAnalysis;
