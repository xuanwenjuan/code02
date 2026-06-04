import sys
import os

base_dir = os.path.dirname(os.path.abspath(__file__))
pkgs_dir = os.path.join(base_dir, 'backend', 'pkgs')
sys.path.insert(0, pkgs_dir)
sys.path.insert(0, os.path.join(base_dir, 'backend'))

import numpy as np
from app.services.matrix_profile_v2 import MatrixProfile


def debug_test():
    rng = np.random.RandomState(42)
    t = np.arange(2000)
    
    trend = 0.01 * t + 0.00001 * t ** 2
    period1 = 100
    period2 = 300
    seasonal = 5 * np.sin(2 * np.pi * t / period1) + 3 * np.sin(2 * np.pi * t / period2)
    noise = rng.randn(2000) * 0.5
    
    series = trend + seasonal + noise
    
    true_anomalies = []
    anomaly_positions = [500]
    for i, pos in enumerate(anomaly_positions):
        anomaly_len = 80
        anomaly_pattern = rng.randn(anomaly_len) * 3.0 + np.linspace(5, -5, anomaly_len)
        series[pos:pos + anomaly_len] += anomaly_pattern
        true_anomalies.append({
            'start': pos,
            'end': pos + anomaly_len,
            'center': pos + anomaly_len // 2
        })
    
    print("=" * 60)
    print("DEBUG: 无预处理的情况")
    print("=" * 60)
    
    mp_calc = MatrixProfile(window_size=80)
    
    result_no_pp = mp_calc.find_anomalies_improved(
        series,
        top_k=50,
        detrend=False,
        deseasonalize=False,
        use_local_threshold=False,
        threshold_sigma=2.0
    )
    
    mp = result_no_pp['matrix_profile']
    print(f"Matrix Profile shape: {mp.shape}")
    print(f"Matrix Profile mean: {np.mean(mp):.4f}")
    print(f"Matrix Profile std: {np.std(mp):.4f}")
    print(f"Matrix Profile min: {np.min(mp):.4f}")
    print(f"Matrix Profile max: {np.max(mp):.4f}")
    print(f"全局阈值: {result_no_pp['global_threshold']:.4f}")
    print(f"检测到异常数: {len(result_no_pp['anomalies'])}")
    
    print()
    print("无预处理 - 检测到的异常:")
    for a in result_no_pp['anomalies'][:10]:
        print(f"  索引: {a['index']}, MP: {a['matrix_profile_value']:.4f}")
    
    print()
    print("=" * 60)
    print("DEBUG: 有预处理的情况")
    print("=" * 60)
    
    result_with_pp = mp_calc.find_anomalies_improved(
        series,
        top_k=50,
        detrend=True,
        deseasonalize=True,
        use_local_threshold=True,
        local_window_size=200,
        threshold_sigma=2.0,
        max_seasonal_period=500
    )
    
    mp2 = result_with_pp['matrix_profile']
    print(f"Matrix Profile shape: {mp2.shape}")
    print(f"Matrix Profile mean: {np.mean(mp2):.4f}")
    print(f"Matrix Profile std: {np.std(mp2):.4f}")
    print(f"Matrix Profile min: {np.min(mp2):.4f}")
    print(f"Matrix Profile max: {np.max(mp2):.4f}")
    print(f"全局阈值: {result_with_pp['global_threshold']:.4f}")
    print(f"检测到异常数: {len(result_with_pp['anomalies'])}")
    print(f"预处理步骤: {result_with_pp.get('preprocessing_info', {}).get('steps', [])}")
    
    local_thresholds = result_with_pp.get('local_thresholds', [])
    if local_thresholds is not None and len(local_thresholds) > 0:
        print(f"局部阈值范围: [{np.min(local_thresholds):.4f}, {np.max(local_thresholds):.4f}]")
    
    print()
    print("有预处理 - 检测到的异常:")
    for a in result_with_pp['anomalies'][:10]:
        in_true = any(ta['start'] <= a['index'] <= ta['end'] for ta in true_anomalies)
        label = " [TP]" if in_true else " [FP]"
        print(f"  索引: {a['index']}, MP: {a['matrix_profile_value']:.4f}{label}")


if __name__ == "__main__":
    debug_test()
