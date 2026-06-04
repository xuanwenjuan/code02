import React from 'react';
import { Form, InputNumber, Button, Select, Slider, Row, Col, Space, Tooltip } from 'antd';
import { SettingOutlined, PlayCircleOutlined, AlertOutlined, InfoCircleOutlined } from '@ant-design/icons';

const { Option } = Select;

function ControlPanel({
  dataConfig,
  setDataConfig,
  windowSize,
  setWindowSize,
  anomalyThreshold,
  setAnomalyThreshold,
  dimensions,
  selectedDimension,
  setSelectedDimension,
  onGenerate,
  onDetect,
  loading,
}) {
  const handleConfigChange = (key, value) => {
    setDataConfig(prev => ({ ...prev, [key]: value }));
  };

  return (
    <div className="control-panel">
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 20 }}>
        <SettingOutlined style={{ fontSize: 20, color: '#667eea', marginRight: 10 }} />
        <h3 style={{ margin: 0, color: '#1f1f1f' }}>参数配置</h3>
      </div>

      <Row gutter={[24, 16]}>
        <Col xs={24} sm={12} md={8} lg={6}>
          <Form.Item label="数据点数" style={{ marginBottom: 0 }}>
            <InputNumber
              min={1000}
              max={2000000}
              step={1000}
              value={dataConfig.numPoints}
              onChange={(value) => handleConfigChange('numPoints', value)}
              style={{ width: '100%' }}
              formatter={(value) => `${value}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
              parser={(value) => value.replace(/\$\s?|(,*)/g, '')}
            />
            <div style={{ fontSize: 12, color: '#8c8c8c', marginTop: 4 }}>
              支持 1K - 2M 数据点
            </div>
          </Form.Item>
        </Col>

        <Col xs={24} sm={12} md={8} lg={6}>
          <Form.Item label="维度数量" style={{ marginBottom: 0 }}>
            <InputNumber
              min={1}
              max={20}
              value={dataConfig.numDimensions}
              onChange={(value) => handleConfigChange('numDimensions', value)}
              style={{ width: '100%' }}
            />
            <div style={{ fontSize: 12, color: '#8c8c8c', marginTop: 4 }}>
              多维度时序数据
            </div>
          </Form.Item>
        </Col>

        <Col xs={24} sm={12} md={8} lg={6}>
          <Form.Item label="注入异常数" style={{ marginBottom: 0 }}>
            <InputNumber
              min={0}
              max={20}
              value={dataConfig.anomalyCount}
              onChange={(value) => handleConfigChange('anomalyCount', value)}
              style={{ width: '100%' }}
            />
            <div style={{ fontSize: 12, color: '#8c8c8c', marginTop: 4 }}>
              模拟异常区域数量
            </div>
          </Form.Item>
        </Col>

        <Col xs={24} sm={12} md={8} lg={6}>
          <Form.Item label="异常长度" style={{ marginBottom: 0 }}>
            <InputNumber
              min={10}
              max={500}
              value={dataConfig.anomalyLength}
              onChange={(value) => handleConfigChange('anomalyLength', value)}
              style={{ width: '100%' }}
            />
            <div style={{ fontSize: 12, color: '#8c8c8c', marginTop: 4 }}>
              每个异常的持续点数
            </div>
          </Form.Item>
        </Col>

        <Col xs={24} sm={12} md={8} lg={6}>
          <Form.Item label="随机种子" style={{ marginBottom: 0 }}>
            <InputNumber
              value={dataConfig.seed}
              onChange={(value) => handleConfigChange('seed', value)}
              style={{ width: '100%' }}
            />
            <div style={{ fontSize: 12, color: '#8c8c8c', marginTop: 4 }}>
              保证数据可复现
            </div>
          </Form.Item>
        </Col>

        <Col xs={24} sm={12} md={8} lg={6}>
          <Form.Item label="当前维度" style={{ marginBottom: 0 }}>
            <Select
              value={selectedDimension}
              onChange={setSelectedDimension}
              style={{ width: '100%' }}
              disabled={dimensions.length === 0}
            >
              {dimensions.map(dim => (
                <Option key={dim} value={dim}>{dim}</Option>
              ))}
            </Select>
            <div style={{ fontSize: 12, color: '#8c8c8c', marginTop: 4 }}>
              选择要分析的维度
            </div>
          </Form.Item>
        </Col>

        <Col xs={24} sm={12} md={8} lg={6}>
          <Form.Item
            label={
              <Space>
                Matrix Profile 窗口大小
                <Tooltip title="窗口大小决定了检测异常子序列的长度，建议设置为预期异常模式长度的1-2倍">
                  <InfoCircleOutlined style={{ color: '#8c8c8c' }} />
                </Tooltip>
              </Space>
            }
            style={{ marginBottom: 0 }}
          >
            <Slider
              min={10}
              max={500}
              step={10}
              value={windowSize}
              onChange={setWindowSize}
              marks={{
                50: '50',
                100: '100',
                200: '200',
                300: '300',
                400: '400',
                500: '500',
              }}
            />
            <div style={{ textAlign: 'center', fontSize: 14, fontWeight: 600, color: '#667eea' }}>
              {windowSize} 点
            </div>
          </Form.Item>
        </Col>

        <Col xs={24} sm={12} md={8} lg={6}>
          <Form.Item
            label={
              <Space>
                异常阈值 (σ)
                <Tooltip title="Matrix Profile 值超过 mean + k*std 时判定为异常，默认 3σ">
                  <InfoCircleOutlined style={{ color: '#8c8c8c' }} />
                </Tooltip>
              </Space>
            }
            style={{ marginBottom: 0 }}
          >
            <Slider
              min={1}
              max={6}
              step={0.1}
              value={anomalyThreshold || 3}
              onChange={(value) => setAnomalyThreshold(value)}
              marks={{
                1: '1σ',
                2: '2σ',
                3: '3σ',
                4: '4σ',
                5: '5σ',
                6: '6σ',
              }}
            />
            <div style={{ textAlign: 'center', fontSize: 14, fontWeight: 600, color: '#ff4d4f' }}>
              {anomalyThreshold || 3}σ (自动)
            </div>
          </Form.Item>
        </Col>
      </Row>

      <div style={{ marginTop: 20, textAlign: 'center' }}>
        <Space size="large">
          <Button
            type="primary"
            icon={<PlayCircleOutlined />}
            onClick={onGenerate}
            loading={loading}
            size="large"
          >
            生成模拟数据
          </Button>
          <Button
            type="danger"
            icon={<AlertOutlined />}
            onClick={onDetect}
            loading={loading}
            disabled={dimensions.length === 0}
            size="large"
          >
            检测异常 (Matrix Profile)
          </Button>
        </Space>
      </div>

      <div className="info-card" style={{ marginTop: 20 }}>
        <h4>💡 Matrix Profile 算法说明</h4>
        <p>
          Matrix Profile 是一种高效的时间序列数据挖掘算法，可以在 O(n log n) 时间复杂度下计算所有子序列与其最近邻的距离。
          高 Matrix Profile 值表示该子序列是异常模式（Discord），低 Matrix Profile 值表示该子序列是重复出现的模式（Motif）。
        </p>
        <p>
          <strong>使用方法：</strong>点击"检测异常"后，在图表上框选异常区域，系统会自动推荐最相似的正常模式，并进行根因定位分析。
        </p>
      </div>
    </div>
  );
}

export default ControlPanel;
