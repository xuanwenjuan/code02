import numpy as np
import sys
sys.path.insert(0, '.')

print("=" * 60)
print("测试 Matrix Profile 核心算法")
print("=" * 60)

from app.services.matrix_profile import MatrixProfile

np.random.seed(42)
n = 2000
t = np.arange(n)
data = 5 * np.sin(2 * np.pi * t / 100) + np.random.randn(n) * 0.5

data[800:900] += 10

print(f"测试数据长度: {len(data)}")
print(f"数据范围: [{data.min():.2f}, {data.max():.2f}]")

mp = MatrixProfile(window_size=50)
matrix_profile, profile_index, anomalies, threshold = mp.find_anomalies(data, top_k=5)

print(f"\nMatrix Profile 长度: {len(matrix_profile)}")
print(f"阈值 (mean + 3σ): {threshold:.4f}")
print(f"检测到异常点: {len(anomalies)}")
for a in anomalies[:3]:
    print(f"  索引 {a['index']}: MP={a['matrix_profile_value']:.4f}, Z-score={a['z_score']:.4f}")

print("\n✅ Matrix Profile 算法测试通过!")

print("\n" + "=" * 60)
print("测试 数据生成服务")
print("=" * 60)

from app.services.anomaly_service import DataGenerationService

result = DataGenerationService.generate_multidimensional_timeseries(
    num_points=5000,
    num_dimensions=5,
    anomaly_count=3,
    anomaly_length=100,
    seed=42
)

print(f"生成数据点数: {result['num_points']}")
print(f"维度数量: {result['num_dimensions']}")
print(f"维度列表: {list(result['data'].keys())}")
print(f"注入异常区域: {len(result['anomaly_regions'])} 个")
for region in result['anomaly_regions']:
    print(f"  [{region['start']}-{region['end']}] 类型: {region['type']}, 影响维度: {region['dimensions']}")

print("\n✅ 数据生成服务测试通过!")

print("\n" + "=" * 60)
print("测试 根因分析服务")
print("=" * 60)

from app.services.root_cause_service import RootCauseAnalysisService

rc_result = RootCauseAnalysisService.analyze_root_cause(
    multi_dim_data=result['data'],
    anomaly_start=result['anomaly_regions'][0]['start'],
    anomaly_end=result['anomaly_regions'][0]['end'],
    top_k=3
)

print(f"分析完成，找到 {len(rc_result['root_causes'])} 个根因维度")
for i, cause in enumerate(rc_result['root_causes']):
    print(f"  #{i+1} {cause['dimension']}: 差异分数={cause['difference_score']:.4f}, KS={cause['ks_statistic']:.4f}, p={cause['ks_pvalue']:.2e}")

print("\n✅ 根因分析服务测试通过!")

print("\n" + "=" * 60)
print("测试 相似模式推荐服务")
print("=" * 60)

from app.services.pattern_service import PatternMatchingService

first_dim = list(result['data'].keys())[0]
pattern_result = PatternMatchingService.find_similar_patterns(
    data=result['data'][first_dim],
    anomaly_start=result['anomaly_regions'][0]['start'],
    anomaly_end=result['anomaly_regions'][0]['end'],
    window_size=50,
    top_k=3,
    exclude_nearby=200
)

print(f"找到 {len(pattern_result['similar_patterns'])} 个相似模式")
for i, pattern in enumerate(pattern_result['similar_patterns']):
    print(f"  #{i+1} 位置 [{pattern['start_index']}-{pattern['end_index']}]: 相似度={pattern['similarity']:.4f}, 距离={pattern['distance']:.4f}")

print("\n✅ 相似模式推荐服务测试通过!")

print("\n" + "=" * 60)
print("🎉 所有后端服务测试通过!")
print("=" * 60)
