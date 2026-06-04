import React, { useState, useEffect, useRef, useCallback } from 'react';
import ReactECharts from 'echarts-for-react';
import { Card, Slider, Button, Table, Tag, Space, Alert, Tooltip, Statistic, Row, Col } from 'antd';
import { AlertOutlined, ForkOutlined, SyncOutlined, ReloadOutlined, InfoCircleOutlined } from '@ant-design/icons';

const categoryColors = {
  source: '#52c41a',
  anomaly_source: '#ff4d4f',
  intermediate: '#1890ff',
  sink: '#722ed1',
};

const categoryNames = {
  source: '传播源',
  anomaly_source: '异常源',
  intermediate: '中间节点',
  sink: '传播终点',
};

const PropagationGraph = ({
  multiDimData,
  anomalyRegions,
  onPathSelect,
  loading,
  onAnalyze,
}) => {
  const [propagationData, setPropagationData] = useState(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [selectedNode, setSelectedNode] = useState(null);
  const [maxLag, setMaxLag] = useState(50);
  const [correlationThreshold, setCorrelationThreshold] = useState(0.3);
  const [highlightEdges, setHighlightEdges] = useState(new Set());
  const [highlightNodes, setHighlightNodes] = useState(new Set());

  const chartRef = useRef(null);

  const analyzePropagation = useCallback(async () => {
    if (!multiDimData || !onAnalyze) return;

    setIsAnalyzing(true);
    try {
      const result = await onAnalyze(multiDimData, anomalyRegions, maxLag, correlationThreshold, correlationThreshold);
      setPropagationData(result);
      setSelectedNode(null);
      setHighlightEdges(new Set());
      setHighlightNodes(new Set());
    } catch (error) {
      console.error('Propagation analysis failed:', error);
    } finally {
      setIsAnalyzing(false);
    }
  }, [multiDimData, anomalyRegions, maxLag, correlationThreshold, onAnalyze]);

  useEffect(() => {
    if (multiDimData && Object.keys(multiDimData).length > 1) {
      analyzePropagation();
    }
  }, [multiDimData]);

  const buildGraphOption = useCallback(() => {
    if (!propagationData) return null;

    const { nodes, edges } = propagationData;

    const graphNodes = nodes.map(node => ({
      id: node.id,
      name: node.name,
      category: node.category,
      symbolSize: node.symbolSize,
      itemStyle: {
        color: categoryColors[node.category] || '#666',
        borderColor: highlightNodes.has(node.id) ? '#ffa940' : '#fff',
        borderWidth: highlightNodes.has(node.id) ? 4 : 2,
        shadowBlur: highlightNodes.has(node.id) ? 20 : 0,
        shadowColor: '#ffa940',
      },
      label: {
        show: true,
        formatter: node.name,
        fontSize: 12,
        fontWeight: highlightNodes.has(node.id) ? 'bold' : 'normal',
      },
      value: node.score,
      ...node,
    }));

    const graphEdges = edges.map((edge, idx) => {
      const edgeKey = `${edge.from}-${edge.to}`;
      const isHighlighted = highlightEdges.has(edgeKey);
      const opacity = highlightEdges.size > 0 ? (isHighlighted ? 1 : 0.15) : 0.7;

      return {
        source: edge.from,
        target: edge.to,
        lineStyle: {
          width: Math.max(1, edge.weight * 5),
          color: isHighlighted ? '#ffa940' : '#999',
          opacity,
          curveness: 0.2,
        },
        label: {
          show: edge.delay_samples > 0,
          formatter: `延迟 ${edge.delay_samples}`,
          fontSize: 10,
          backgroundColor: '#fff',
          padding: [2, 4],
          borderRadius: 4,
          opacity,
        },
        emphasis: {
          lineStyle: {
            width: Math.max(2, edge.weight * 7),
          },
        },
        value: edge.weight,
        ...edge,
      };
    });

    const categories = Object.keys(categoryNames).map(key => ({
      name: categoryNames[key],
      itemStyle: { color: categoryColors[key] },
    }));

    return {
      tooltip: {
        trigger: 'item',
        formatter: (params) => {
          if (params.dataType === 'node') {
            const data = params.data;
            return `
              <div style="padding: 8px;">
                <div style="font-weight: bold; margin-bottom: 4px;">${data.name}</div>
                <div>类型: ${categoryNames[data.category] || data.category}</div>
                <div>重要度: ${data.score.toFixed(4)}</div>
                <div>出度: ${data.out_degree}</div>
                <div>入度: ${data.in_degree}</div>
                <div>异常数: ${data.anomaly_count}</div>
              </div>
            `;
          } else if (params.dataType === 'edge') {
            const data = params.data;
            return `
              <div style="padding: 8px;">
                <div style="font-weight: bold; margin-bottom: 4px;">
                  ${data.source} → ${data.target}
                </div>
                <div>权重: ${data.weight.toFixed(4)}</div>
                <div>延迟: ${data.delay_samples} 样本</div>
                ${data.correlation ? `<div>相关系数: ${data.correlation.toFixed(4)}</div>` : ''}
                ${data.granger_score ? `<div>因果分数: ${data.granger_score.toFixed(4)}</div>` : ''}
                <div>证据: ${data.supported_by || '-'}</div>
              </div>
            `;
          }
          return '';
        },
      },
      legend: {
        data: categories.map(c => c.name),
        orient: 'vertical',
        left: 10,
        top: 'center',
        textStyle: { fontSize: 12 },
      },
      series: [{
        type: 'graph',
        layout: 'force',
        animation: true,
        roam: true,
        draggable: true,
        categories,
        data: graphNodes,
        links: graphEdges,
        label: {
          position: 'right',
        },
        lineStyle: {
          color: 'source',
          curveness: 0.2,
        },
        edgeSymbol: ['none', 'arrow'],
        edgeSymbolSize: [0, 8],
        force: {
          repulsion: 800,
          edgeLength: [100, 200],
          gravity: 0.1,
          edgeForce: 0.2,
        },
        emphasis: {
          focus: 'adjacency',
          lineStyle: {
            width: 6,
          },
        },
        select: {
          itemStyle: {
            borderWidth: 4,
            borderColor: '#ffa940',
          },
        },
        selectedMode: 'single',
      }],
    };
  }, [propagationData, highlightEdges, highlightNodes]);

  const handleChartClick = useCallback((params) => {
    if (!propagationData) return;

    if (params.dataType === 'node') {
      const nodeId = params.data.id;
      setSelectedNode(nodeId);

      const newHighlightEdges = new Set();
      const newHighlightNodes = new Set([nodeId]);

      propagationData.edges.forEach(edge => {
        if (edge.from === nodeId || edge.to === nodeId) {
          newHighlightEdges.add(`${edge.from}-${edge.to}`);
          newHighlightNodes.add(edge.from);
          newHighlightNodes.add(edge.to);
        }
      });

      setHighlightEdges(newHighlightEdges);
      setHighlightNodes(newHighlightNodes);
    } else if (params.dataType === 'edge') {
      const edge = params.data;
      const edgeKey = `${edge.source}-${edge.target}`;

      setSelectedNode(null);
      setHighlightEdges(new Set([edgeKey]));
      setHighlightNodes(new Set([edge.source, edge.target]));
    }
  }, [propagationData]);

  const handleBackgroundClick = useCallback(() => {
    setSelectedNode(null);
    setHighlightEdges(new Set());
    setHighlightNodes(new Set());
  }, []);

  const onEvents = {
    click: handleChartClick,
    contextmenu: handleBackgroundClick,
  };

  const pathColumns = [
    {
      title: '路径',
      dataIndex: 'path',
      key: 'path',
      render: (path) => (
        <Space>
          {path.map((node, idx) => (
            <React.Fragment key={idx}>
              <Tag color={categoryColors[propagationData?.nodes?.find(n => n.id === node)?.category] || 'default'}>
                {node}
              </Tag>
              {idx < path.length - 1 && <span style={{ color: '#999' }}>→</span>}
            </React.Fragment>
          ))}
        </Space>
      ),
    },
    {
      title: '长度',
      dataIndex: 'length',
      key: 'length',
      width: 80,
      render: (len) => <span style={{ fontWeight: 'bold' }}>{len}</span>,
    },
    {
      title: '总延迟',
      dataIndex: 'total_delay',
      key: 'total_delay',
      width: 100,
      render: (delay) => (
        <span style={{ color: delay > 0 ? '#fa8c16' : '#52c41a' }}>
          {delay} 样本
        </span>
      ),
    },
    {
      title: '平均权重',
      dataIndex: 'avg_weight',
      key: 'avg_weight',
      width: 100,
      render: (weight) => weight.toFixed(4),
    },
    {
      title: '路径分数',
      dataIndex: 'score',
      key: 'score',
      width: 100,
      render: (score) => (
        <Tag color={score > 0.5 ? 'red' : score > 0.3 ? 'orange' : 'blue'}>
          {score.toFixed(4)}
        </Tag>
      ),
    },
    {
      title: '操作',
      key: 'action',
      width: 80,
      render: (_, record) => (
        <Button
          type="link"
          size="small"
          onClick={() => {
            const pathSet = new Set(record.path);
            const edgeSet = new Set();
            for (let i = 0; i < record.path.length - 1; i++) {
              edgeSet.add(`${record.path[i]}-${record.path[i + 1]}`);
            }
            setHighlightEdges(edgeSet);
            setHighlightNodes(pathSet);
            if (onPathSelect) {
              onPathSelect(record);
            }
          }}
        >
          高亮
        </Button>
      ),
    },
  ];

  const getSelectedNodeInfo = () => {
    if (!selectedNode || !propagationData) return null;
    return propagationData.nodes.find(n => n.id === selectedNode);
  };

  const graphOption = buildGraphOption();
  const selectedNodeInfo = getSelectedNodeInfo();

  return (
    <Card
      title={
        <Space>
          <ForkOutlined style={{ color: '#1890ff' }} />
          异常传播图
          <Tooltip title="分析多维度时间序列间的异常传播路径、延迟和因果关系">
            <InfoCircleOutlined style={{ color: '#999', fontSize: 14 }} />
          </Tooltip>
        </Space>
      }
      extra={
        <Button
          icon={<ReloadOutlined />}
          onClick={analyzePropagation}
          loading={isAnalyzing}
          disabled={!multiDimData}
        >
          重新分析
        </Button>
      }
      style={{ width: '100%' }}
    >
      <Alert
        message="异常传播分析"
        description="通过交叉相关分析和格兰杰因果检验，自动检测多维度时间序列间的异常传播路径、传播延迟和因果关系。"
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
      />

      <Space style={{ marginBottom: 16, width: '100%' }} wrap>
        <div style={{ minWidth: 200 }}>
          <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>
            最大延迟窗口: {maxLag} 样本
          </div>
          <Slider
            min={10}
            max={200}
            value={maxLag}
            onChange={setMaxLag}
            disabled={isAnalyzing}
          />
        </div>
        <div style={{ minWidth: 200 }}>
          <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>
            相关性阈值: {correlationThreshold.toFixed(2)}
          </div>
          <Slider
            min={0.1}
            max={0.9}
            step={0.05}
            value={correlationThreshold}
            onChange={setCorrelationThreshold}
            disabled={isAnalyzing}
          />
        </div>
        <Button
          type="primary"
          icon={<SyncOutlined />}
          onClick={analyzePropagation}
          loading={isAnalyzing}
          disabled={!multiDimData}
        >
          分析传播路径
        </Button>
      </Space>

      {propagationData && (
        <Row gutter={16} style={{ marginBottom: 16 }}>
          <Col span={6}>
            <Statistic
              title="维度数量"
              value={propagationData.nodes.length}
              prefix={<span style={{ fontSize: 16 }}>📊</span>}
            />
          </Col>
          <Col span={6}>
            <Statistic
              title="传播关系"
              value={propagationData.edges.length}
              prefix={<span style={{ fontSize: 16 }}>🔗</span>}
            />
          </Col>
          <Col span={6}>
            <Statistic
              title="关键传播路径"
              value={propagationData.propagation_paths?.length || 0}
              prefix={<span style={{ fontSize: 16 }}>🛤️</span>}
            />
          </Col>
          <Col span={6}>
            <Statistic
              title="处理时间"
              value={propagationData.processing_time_ms?.toFixed(0)}
              suffix="ms"
              prefix={<span style={{ fontSize: 16 }}>⚡</span>}
            />
          </Col>
        </Row>
      )}

      {selectedNodeInfo && (
        <Alert
          message={
            <Space>
              <AlertOutlined style={{ color: categoryColors[selectedNodeInfo.category] }} />
              选中节点: <strong>{selectedNodeInfo.name}</strong>
              <Tag color={categoryColors[selectedNodeInfo.category]}>
                {categoryNames[selectedNodeInfo.category] || selectedNodeInfo.category}
              </Tag>
            </Space>
          }
          description={
            <div>
              重要度: <strong>{selectedNodeInfo.score.toFixed(4)}</strong> |
              出度: <strong>{selectedNodeInfo.out_degree}</strong> |
              入度: <strong>{selectedNodeInfo.in_degree}</strong> |
              关联异常数: <strong>{selectedNodeInfo.anomaly_count}</strong>
            </div>
          }
          type={selectedNodeInfo.category.includes('source') ? 'warning' : 'info'}
          showIcon
          closable
          onClose={() => {
            setSelectedNode(null);
            setHighlightEdges(new Set());
            setHighlightNodes(new Set());
          }}
          style={{ marginBottom: 16 }}
        />
      )}

      {propagationData?.summary?.strongest_propagation && (
        <Alert
          message="最强传播关系"
          description={
            <span>
              <strong style={{ color: '#1890ff' }}>
                {propagationData.summary.strongest_propagation.from}
              </strong>
              {' → '}
              <strong style={{ color: '#ff4d4f' }}>
                {propagationData.summary.strongest_propagation.to}
              </strong>
              ，权重: <strong>{propagationData.summary.strongest_propagation.weight.toFixed(4)}</strong>
              ，延迟: <strong>{propagationData.summary.strongest_propagation.delay_samples}</strong> 样本
            </span>
          }
          type="success"
          showIcon
          style={{ marginBottom: 16 }}
        />
      )}

      <div style={{ height: 500, width: '100%', background: '#fafafa', borderRadius: 8, padding: 16 }}>
        {loading || isAnalyzing ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: '#999' }}>
            <SyncOutlined spin style={{ fontSize: 24, marginRight: 8 }} />
            正在分析传播路径...
          </div>
        ) : graphOption ? (
          <ReactECharts
            ref={chartRef}
            option={graphOption}
            style={{ height: '100%', width: '100%' }}
            onEvents={onEvents}
            notMerge={true}
            lazyUpdate={true}
          />
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: '#999' }}>
            点击"分析传播路径"按钮开始分析
          </div>
        )}
      </div>

      {propagationData?.propagation_paths && propagationData.propagation_paths.length > 0 && (
        <Card
          title={
            <Space>
              <ForkOutlined style={{ color: '#722ed1' }} />
              主要传播路径 (Top {propagationData.propagation_paths.length})
            </Space>
          }
          size="small"
          style={{ marginTop: 16 }}
        >
          <Table
            dataSource={propagationData.propagation_paths}
            columns={pathColumns}
            rowKey={(record, idx) => `path-${idx}`}
            size="small"
            pagination={{
              pageSize: 5,
              size: 'small',
            }}
          />
        </Card>
      )}

      <div style={{ marginTop: 16, padding: 12, background: '#f6ffed', borderRadius: 8, border: '1px solid #b7eb8f' }}>
        <div style={{ fontWeight: 'bold', marginBottom: 8, color: '#389e0d' }}>
          <InfoCircleOutlined style={{ marginRight: 4 }} />
          图例说明
        </div>
        <Space wrap>
          {Object.entries(categoryNames).map(([key, name]) => (
            <Tag key={key} color={categoryColors[key]}>
              {name}
            </Tag>
          ))}
        </Space>
        <div style={{ marginTop: 8, fontSize: 12, color: '#666' }}>
          • 节点大小表示重要度，越大越重要<br/>
          • 箭头粗细表示传播强度，越粗越强<br/>
          • 点击节点高亮其关联的所有传播关系<br/>
          • 右键点击空白处取消选中<br/>
          • 边标签显示传播延迟（样本点数）
        </div>
      </div>
    </Card>
  );
};

export default PropagationGraph;
