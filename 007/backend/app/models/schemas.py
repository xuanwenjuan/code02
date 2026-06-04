from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any
from datetime import datetime


class TimeSeriesData(BaseModel):
    timestamps: List[datetime] = Field(..., description="时间戳列表")
    values: List[float] = Field(..., description="时间序列值")
    dimension: str = Field(..., description="维度名称")


class AnomalyDetectionRequest(BaseModel):
    data: List[float] = Field(..., description="输入时间序列数据")
    window_size: int = Field(100, description="Matrix Profile窗口大小", ge=10, le=1000)
    threshold: Optional[float] = Field(None, description="异常检测阈值，默认使用3σ原则")
    threshold_sigma: float = Field(3.0, description="异常阈值倍数，默认3σ", ge=1.0, le=10.0)
    top_k: int = Field(10, description="返回Top K异常点", ge=1, le=100)
    use_local_threshold: bool = Field(True, description="使用自适应局部阈值")
    local_window_size: int = Field(500, description="局部阈值计算窗口大小", ge=50, le=5000)
    detrend: bool = Field(True, description="去除线性趋势")
    deseasonalize: bool = Field(True, description="去除季节性成分")
    max_seasonal_period: int = Field(1000, description="最大季节性周期检测", ge=10, le=5000)
    use_adaptive_norm: bool = Field(False, description="使用自适应标准化")
    adaptive_window_size: int = Field(100, description="自适应标准化窗口大小", ge=20, le=1000)


class AnomalyPoint(BaseModel):
    index: int = Field(..., description="异常点索引")
    value: float = Field(..., description="异常点值")
    matrix_profile_value: float = Field(..., description="Matrix Profile值")
    z_score: Optional[float] = Field(None, description="Z-score值（兼容旧API）")
    z_score_global: Optional[float] = Field(None, description="全局Z-score")
    z_score_local: Optional[float] = Field(None, description="局部/组合Z-score")
    threshold: Optional[float] = Field(None, description="该位置的阈值（全局或局部）")
    is_anomaly: bool = Field(..., description="是否为异常点")


class AnomalyDetectionResponse(BaseModel):
    success: bool = Field(..., description="是否成功")
    matrix_profile: List[float] = Field(..., description="Matrix Profile结果")
    profile_index: List[int] = Field(..., description="Matrix Profile索引")
    anomalies: List[AnomalyPoint] = Field(..., description="检测到的异常点")
    threshold: float = Field(..., description="全局阈值")
    local_thresholds: Optional[List[float]] = Field(None, description="局部阈值序列（如果使用）")
    z_scores_global: Optional[List[float]] = Field(None, description="全局Z-score序列")
    z_scores_combined: Optional[List[float]] = Field(None, description="组合Z-score序列（如果使用局部阈值）")
    preprocessing_info: Optional[Dict[str, Any]] = Field(None, description="预处理信息")
    use_local_threshold: bool = Field(True, description="是否使用局部阈值")
    window_size: int = Field(..., description="窗口大小")
    data_length: int = Field(..., description="数据长度")
    processing_time_ms: float = Field(..., description="处理时间(毫秒)")


class SimilarPatternRequest(BaseModel):
    data: List[float] = Field(..., description="完整时间序列数据")
    anomaly_start: int = Field(..., description="异常区间起始索引", ge=0)
    anomaly_end: int = Field(..., description="异常区间结束索引", ge=0)
    window_size: int = Field(100, description="窗口大小", ge=10, le=1000)
    top_k: int = Field(5, description="返回最相似的K个模式", ge=1, le=20)
    exclude_nearby: int = Field(200, description="排除异常点附近的点数", ge=0)


class SimilarPattern(BaseModel):
    start_index: int = Field(..., description="模式起始索引")
    end_index: int = Field(..., description="模式结束索引")
    distance: float = Field(..., description="与异常模式的距离")
    similarity: float = Field(..., description="相似度 (0-1)")
    values: List[float] = Field(..., description="模式数据值")


class SimilarPatternResponse(BaseModel):
    success: bool = Field(..., description="是否成功")
    anomaly_pattern: List[float] = Field(..., description="异常模式数据")
    similar_patterns: List[SimilarPattern] = Field(..., description="相似模式列表")
    processing_time_ms: float = Field(..., description="处理时间(毫秒)")


class RootCauseRequest(BaseModel):
    multi_dim_data: Dict[str, List[float]] = Field(..., description="多维度时间序列数据，key为维度名")
    anomaly_start: int = Field(..., description="异常区间起始索引", ge=0)
    anomaly_end: int = Field(..., description="异常区间结束索引", ge=0)
    normal_start: Optional[int] = Field(None, description="正常区间起始索引")
    normal_end: Optional[int] = Field(None, description="正常区间结束索引")
    top_k: int = Field(3, description="返回差异最大的K个维度", ge=1, le=10)


class DimensionDifference(BaseModel):
    dimension: str = Field(..., description="维度名称")
    difference_score: float = Field(..., description="差异分数")
    anomaly_mean: float = Field(..., description="异常区间均值")
    normal_mean: float = Field(..., description="正常区间均值")
    anomaly_std: float = Field(..., description="异常区间标准差")
    normal_std: float = Field(..., description="正常区间标准差")
    ks_statistic: float = Field(..., description="KS检验统计量")
    ks_pvalue: float = Field(..., description="KS检验p值")
    effect_size: float = Field(0.0, description="效应量")
    mean_absolute_diff: float = Field(0.0, description="均值绝对差异")
    histogram_distance: float = Field(0.0, description="直方图距离")


class RootCauseResponse(BaseModel):
    success: bool = Field(..., description="是否成功")
    root_causes: List[DimensionDifference] = Field(..., description="根因维度列表，按差异度排序")
    all_dimensions: List[DimensionDifference] = Field(default_factory=list, description="所有维度差异列表")
    analysis_method: str = Field(..., description="分析方法")
    anomaly_range: Optional[Dict[str, Any]] = Field(None, description="异常区间范围")
    normal_range: Optional[Any] = Field(None, description="正常区间范围")
    processing_time_ms: float = Field(..., description="处理时间(毫秒)")


class DataGenerationRequest(BaseModel):
    num_points: int = Field(10000, description="生成数据点数", ge=1000, le=2000000)
    num_dimensions: int = Field(5, description="维度数量", ge=1, le=20)
    anomaly_count: int = Field(5, description="注入异常数量", ge=0, le=20)
    anomaly_length: int = Field(100, description="异常长度", ge=10, le=500)
    seed: Optional[int] = Field(42, description="随机种子")


class DataGenerationResponse(BaseModel):
    success: bool = Field(..., description="是否成功")
    timestamps: List[datetime] = Field(..., description="时间戳列表")
    data: Dict[str, List[float]] = Field(..., description="多维度数据")
    anomaly_regions: List[Dict[str, Any]] = Field(..., description="注入的异常区域信息")
    num_points: int = Field(..., description="生成数据点数")
    num_dimensions: int = Field(..., description="维度数量")


class PropagationNode(BaseModel):
    id: str = Field(..., description="节点ID")
    name: str = Field(..., description="节点名称")
    category: str = Field(..., description="节点类型：source/sink/intermediate/anomaly_source")
    score: float = Field(..., description="节点重要度分数")
    out_degree: int = Field(..., description="出度")
    in_degree: int = Field(..., description="入度")
    anomaly_count: int = Field(..., description="关联异常数量")
    symbolSize: int = Field(..., description="节点大小")


class PropagationEdge(BaseModel):
    from_: str = Field(..., alias="from", description="源节点")
    to: str = Field(..., description="目标节点")
    delay_samples: int = Field(..., description="传播延迟（样本点数）")
    weight: float = Field(..., description="边权重")
    correlation: Optional[float] = Field(None, description="交叉相关系数")
    granger_score: Optional[float] = Field(None, description="格兰杰因果分数")
    supported_by: Optional[str] = Field(None, description="支持证据类型")


class PropagationPath(BaseModel):
    path: List[str] = Field(..., description="传播路径节点列表")
    length: int = Field(..., description="路径长度")
    total_delay: int = Field(..., description="总延迟")
    avg_weight: float = Field(..., description="平均权重")
    score: float = Field(..., description="路径分数")


class PropagationRequest(BaseModel):
    multi_dim_data: Dict[str, List[float]] = Field(..., description="多维度时间序列数据")
    anomaly_regions: Optional[List[Dict[str, Any]]] = Field(None, description="已检测到的异常区域")
    max_lag: int = Field(50, description="最大延迟分析窗口", ge=10, le=500)
    correlation_threshold: float = Field(0.3, description="相关系数阈值", ge=0.1, le=0.9)
    granger_threshold: float = Field(0.3, description="格兰杰因果阈值", ge=0.1, le=0.9)


class PropagationResponse(BaseModel):
    success: bool = Field(..., description="是否成功")
    nodes: List[PropagationNode] = Field(..., description="节点列表")
    edges: List[PropagationEdge] = Field(..., description="边列表")
    propagation_paths: List[PropagationPath] = Field(default_factory=list, description="主要传播路径")
    summary: Dict[str, Any] = Field(..., description="分析摘要")
    analysis_params: Dict[str, Any] = Field(..., description="分析参数")
    processing_time_ms: float = Field(..., description="处理时间(毫秒)")


class CrossCorrelationRequest(BaseModel):
    series1: List[float] = Field(..., description="时间序列1")
    series2: List[float] = Field(..., description="时间序列2")
    max_lag: int = Field(50, description="最大延迟", ge=10, le=500)
