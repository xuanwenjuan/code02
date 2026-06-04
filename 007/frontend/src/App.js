import React, { useState, useEffect } from 'react';
import { Layout, Button, Space, Card, Row, Col, Statistic, message, Tabs } from 'antd';
import { PlayCircleOutlined, BarChartOutlined, AlertOutlined, ReloadOutlined, ForkOutlined, LineChartOutlined, SearchOutlined, BulbOutlined } from '@ant-design/icons';
import ControlPanel from './components/ControlPanel';
import TimeSeriesChart from './components/TimeSeriesChart';
import MatrixProfileChart from './components/MatrixProfileChart';
import SimilarPatterns from './components/SimilarPatterns';
import RootCauseAnalysis from './components/RootCauseAnalysis';
import PropagationGraph from './components/PropagationGraph';
import { anomalyAPI, propagationAPI } from './services/api';

const { Header, Content } = Layout;

function App() {
  const [loading, setLoading] = useState(false);
  const [timeSeriesData, setTimeSeriesData] = useState(null);
  const [timestamps, setTimestamps] = useState([]);
  const [dimensions, setDimensions] = useState([]);
  const [selectedDimension, setSelectedDimension] = useState('metric_1');
  const [anomalyResult, setAnomalyResult] = useState(null);
  const [selectedRegion, setSelectedRegion] = useState(null);
  const [similarPatterns, setSimilarPatterns] = useState(null);
  const [rootCauseResult, setRootCauseResult] = useState(null);
  const [injectedAnomalies, setInjectedAnomalies] = useState([]);
  const [activeTab, setActiveTab] = useState('detection');
  const [windowSize, setWindowSize] = useState(100);
  const [anomalyThreshold, setAnomalyThreshold] = useState(null);
  const [dataConfig, setDataConfig] = useState({
    numPoints: 10000,
    numDimensions: 5,
    anomalyCount: 5,
    anomalyLength: 100,
    seed: 42,
  });

  const generateData = async () => {
    setLoading(true);
    try {
      const response = await anomalyAPI.generateData(
        dataConfig.numPoints,
        dataConfig.numDimensions,
        dataConfig.anomalyCount,
        dataConfig.anomalyLength,
        dataConfig.seed
      );
      const data = response.data;
      setTimeSeriesData(data.data);
      setTimestamps(data.timestamps);
      setDimensions(Object.keys(data.data));
      setSelectedDimension(Object.keys(data.data)[0]);
      setInjectedAnomalies(data.anomaly_regions || []);
      setAnomalyResult(null);
      setSelectedRegion(null);
      setSimilarPatterns(null);
      setRootCauseResult(null);
      message.success(`成功生成 ${data.num_points} 个数据点，${data.num_dimensions} 个维度`);
    } catch (error) {
      message.error('数据生成失败: ' + (error.response?.data?.detail || error.message));
    } finally {
      setLoading(false);
    }
  };

  const detectAnomalies = async () => {
    if (!timeSeriesData || !selectedDimension) {
      message.warning('请先生成数据');
      return;
    }
    setLoading(true);
    try {
      const data = timeSeriesData[selectedDimension];
      const response = await anomalyAPI.detect(
        data,
        windowSize,
        anomalyThreshold,
        10
      );
      setAnomalyResult(response.data);
      setSimilarPatterns(null);
      setRootCauseResult(null);
      message.success(`检测完成，发现 ${response.data.anomalies.length} 个异常点，耗时 ${response.data.processing_time_ms.toFixed(2)}ms`);
    } catch (error) {
      message.error('异常检测失败: ' + (error.response?.data?.detail || error.message));
    } finally {
      setLoading(false);
    }
  };

  const handleRegionSelect = (region) => {
    setSelectedRegion(region);
    setSimilarPatterns(null);
    setRootCauseResult(null);
  };

  const runFullAnalysis = async () => {
    if (!timeSeriesData || !selectedDimension) {
      message.warning('请先生成数据');
      return;
    }

    setLoading(true);
    try {
      await generateData();
      await new Promise(resolve => setTimeout(resolve, 100));
      await detectAnomalies();
    } catch (error) {
      console.error('Full analysis error:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleAnalyzePropagation = async (multiDimData, anomalyRegions, maxLag, corrThreshold, grangerThreshold) => {
    try {
      const allAnomalies = anomalyRegions && anomalyRegions.length > 0
        ? anomalyRegions
        : injectedAnomalies.map(a => ({
            ...a,
            index: a.start,
            z_score: a.intensity || 3.0,
          }));

      const response = await propagationAPI.analyze(
        multiDimData,
        allAnomalies,
        maxLag,
        corrThreshold,
        grangerThreshold
      );
      return response.data;
    } catch (error) {
      message.error('传播分析失败: ' + (error.response?.data?.detail || error.message));
      return null;
    }
  };

  const handlePathSelect = (path) => {
    console.log('Selected propagation path:', path);
    message.info(`已选中传播路径: ${path.path.join(' → ')}`);
  };

  useEffect(() => {
    generateData();
  }, []);

  return (
    <Layout className="app-container">
      <Header className="app-header" style={{ background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h1 style={{ color: 'white', margin: 0 }}>
              <BarChartOutlined style={{ marginRight: 12 }} />
              大规模时序异常检测与根因定位系统
            </h1>
            <div className="subtitle">基于 Matrix Profile 算法 | 支持百万级数据处理</div>
          </div>
          <Space>
            <Button
              type="primary"
              icon={<PlayCircleOutlined />}
              onClick={runFullAnalysis}
              loading={loading}
              size="large"
            >
              一键分析
            </Button>
            <Button
              icon={<ReloadOutlined />}
              onClick={generateData}
              loading={loading}
              size="large"
            >
              重新生成数据
            </Button>
          </Space>
        </div>
      </Header>

      <Content className="app-content">
        <ControlPanel
          dataConfig={dataConfig}
          setDataConfig={setDataConfig}
          windowSize={windowSize}
          setWindowSize={setWindowSize}
          anomalyThreshold={anomalyThreshold}
          setAnomalyThreshold={setAnomalyThreshold}
          dimensions={dimensions}
          selectedDimension={selectedDimension}
          setSelectedDimension={setSelectedDimension}
          onGenerate={generateData}
          onDetect={detectAnomalies}
          loading={loading}
        />

        {timeSeriesData && (
          <>
            <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
              <Col span={6}>
                <Card>
                  <Statistic
                    title="数据点数"
                    value={dataConfig.numPoints}
                    formatter={(value) => `${value.toLocaleString()} 点`}
                  />
                </Card>
              </Col>
              <Col span={6}>
                <Card>
                  <Statistic
                    title="维度数量"
                    value={dimensions.length}
                    prefix={<span style={{ color: '#667eea' }}>📊</span>}
                  />
                </Card>
              </Col>
              <Col span={6}>
                <Card>
                  <Statistic
                    title="检测到异常"
                    value={anomalyResult?.anomalies?.length || 0}
                    prefix={<AlertOutlined style={{ color: '#ff4d4f' }} />}
                    valueStyle={{ color: anomalyResult?.anomalies?.length > 0 ? '#ff4d4f' : '#52c41a' }}
                  />
                </Card>
              </Col>
              <Col span={6}>
                <Card>
                  <Statistic
                    title="处理耗时"
                    value={anomalyResult?.processing_time_ms || 0}
                    precision={2}
                    suffix="ms"
                  />
                </Card>
              </Col>
            </Row>

            <Tabs
              activeKey={activeTab}
              onChange={setActiveTab}
              type="card"
              style={{ marginBottom: 16 }}
              items={[
                {
                  key: 'detection',
                  label: (
                    <Space>
                      <LineChartOutlined />
                      异常检测
                    </Space>
                  ),
                  children: (
                    <>
                      <TimeSeriesChart
                        data={timeSeriesData[selectedDimension]}
                        timestamps={timestamps}
                        dimension={selectedDimension}
                        anomalies={anomalyResult?.anomalies || []}
                        selectedRegion={selectedRegion}
                        onRegionSelect={handleRegionSelect}
                        loading={loading}
                      />

                      <MatrixProfileChart
                        matrixProfile={anomalyResult?.matrix_profile || []}
                        threshold={anomalyResult?.threshold || 0}
                        anomalies={anomalyResult?.anomalies || []}
                        loading={loading}
                      />

                      <SimilarPatterns
                        data={timeSeriesData[selectedDimension]}
                        timestamps={timestamps}
                        selectedRegion={selectedRegion}
                        similarPatterns={similarPatterns}
                        setSimilarPatterns={setSimilarPatterns}
                        windowSize={windowSize}
                        loading={loading}
                      />

                      <RootCauseAnalysis
                        multiDimData={timeSeriesData}
                        selectedRegion={selectedRegion}
                        rootCauseResult={rootCauseResult}
                        setRootCauseResult={setRootCauseResult}
                        loading={loading}
                      />
                    </>
                  ),
                },
                {
                  key: 'propagation',
                  label: (
                    <Space>
                      <ForkOutlined />
                      传播图分析
                    </Space>
                  ),
                  children: (
                    <PropagationGraph
                      multiDimData={timeSeriesData}
                      anomalyRegions={injectedAnomalies}
                      onAnalyze={handleAnalyzePropagation}
                      onPathSelect={handlePathSelect}
                      loading={loading}
                    />
                  ),
                },
              ]}
            />
          </>
        )}
      </Content>
    </Layout>
  );
}

export default App;
