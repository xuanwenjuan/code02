import sys
import os

base_dir = os.path.dirname(os.path.abspath(__file__))
pkgs_dir = os.path.join(base_dir, 'backend', 'pkgs')
sys.path.insert(0, pkgs_dir)
sys.path.insert(0, os.path.join(base_dir, 'backend'))

import numpy as np
from app.services.matrix_profile_v2 import MatrixProfile


def debug_anomaly_detection():
    rng = np.random.RandomState(42)
    n = 3000
    t = np.arange(n)
    
    trend = 0.02 * t + 0.00001 * t ** 2
    period1 = 150
    seasonal = 8 * np.sin(2 * np.pi * t / period1) + 4 * np.sin(2 * np.pi * t / (period1 * 3))
    noise = rng.randn(n) * 0.5
    series = trend + seasonal + noise
    
    true_anomalies = []
    anomaly_positions = [800, 1600, 2400]
    for pos in anomaly_positions:
        anomaly_len = 60
        anomaly_pattern = rng.randn(anomaly_len) * 3.0 + 5.0 * np.sin(np.linspace(0, 3 * np.pi, anomaly_len))
        series[pos:pos + anomaly_len] += anomaly_pattern
        true_anomalies.append({
            'start': pos,
            'end': pos + anomaly_len,
            'center': pos + anomaly_len // 2
        })
    
    print("真实异常位置:")
    for ta in true_anomalies:
        print(f"  {ta}")
    print()
    
    window_size = 100
    mp_calc = MatrixProfile(window_size=window_size)
    
    print("=" * 60)
    print("无预处理:")
    print("=" * 60)
    
    result_no_pp = mp_calc.find_anomalies_improved(
        series,
        top_k=50,
        detrend=False,
        deseasonalize=False,
        use_local_threshold=False,
        threshold_sigma=1.5
    )
    
    mp_no_pp = result_no_pp['matrix_profile']
    print(f"MP范围: [{np.min(mp_no_pp):.2f}, {np.max(mp_no_pp):.2f}]")
    print(f"全局阈值: {result_no_pp['global_threshold']:.2f}")
    print()
    
    for ta in true_anomalies:
        center_mp_idx = ta['center']
        if center_mp_idx < len(mp_no_pp):
            print(f"异常中心{center_mp_idx}的MP值: {mp_no_pp[center_mp_idx]:.2f}")
    print()
    
    print("检测到的异常:")
    for i, a in enumerate(result_no_pp['anomalies'][:10]):
        is_true = any(ta['start'] <= a['index'] <= ta['end'] for ta in true_anomalies)
        label = " [TP]" if is_true else " [FP]"
        print(f"  {i+1}. 索引{a['index']}, MP={a['matrix_profile_value']:.2f}{label}")
    
    print()
    print("=" * 60)
    print("有预处理:")
    print("=" * 60)
    
    result_with_pp = mp_calc.find_anomalies_improved(
        series,
        top_k=50,
        detrend=True,
        deseasonalize=True,
        use_local_threshold=True,
        local_window_size=300,
        threshold_sigma=2.0,
        max_seasonal_period=1000
    )
    
    mp_with_pp = result_with_pp['matrix_profile']
    print(f"预处理步骤: {result_with_pp.get('preprocessing_info', {}).get('steps', [])}")
    print(f"MP范围: [{np.min(mp_with_pp):.2f}, {np.max(mp_with_pp):.2f}]")
    print(f"全局阈值: {result_with_pp['global_threshold']:.2f}")
    
    local_thresholds = result_with_pp.get('local_thresholds', [])
    if local_thresholds is not None and len(local_thresholds) > 0:
        print(f"局部阈值范围: [{np.min(local_thresholds):.2f}, {np.max(local_thresholds):.2f}]")
    print()
    
    for ta in true_anomalies:
        center_mp_idx = ta['center']
        if center_mp_idx < len(mp_with_pp):
            mp_val = mp_with_pp[center_mp_idx]
            lt_val = local_thresholds[center_mp_idx] if (local_thresholds is not None and center_mp_idx < len(local_thresholds)) else result_with_pp['global_threshold']
            print(f"异常中心{center_mp_idx}: MP={mp_val:.2f}, 局部阈值={lt_val:.2f}, 超过阈值={mp_val > lt_val}")
    
    print()
    print("检测到的异常:")
    for i, a in enumerate(result_with_pp['anomalies'][:10]):
        is_true = any(ta['start'] <= a['index'] <= ta['end'] for ta in true_anomalies)
        label = " [TP]" if is_true else " [FP]"
        print(f"  {i+1}. 索引{a['index']}, MP={a['matrix_profile_value']:.2f}{label}")


if __name__ == "__main__":
    debug_anomaly_detection()
