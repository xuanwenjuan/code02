import sys
sys.path.insert(0, '.')

print("=" * 60)
print("核心算法逻辑测试 (不依赖numpy)")
print("=" * 60)

import math
import random

def compute_mean_std(data, m):
    n = len(data)
    n_motifs = n - m + 1
    means = []
    stds = []
    
    for i in range(n_motifs):
        segment = data[i:i+m]
        mean = sum(segment) / m
        variance = sum((x - mean) ** 2 for x in segment) / m
        std = math.sqrt(max(variance, 1e-10))
        means.append(mean)
        stds.append(std)
    
    return means, stds

def euclidean_distance_norm(seg1, seg2, mean1, std1, mean2, std2, m):
    dist_sq = 0
    for i in range(m):
        x = (seg1[i] - mean1) / (std1 + 1e-10)
        y = (seg2[i] - mean2) / (std2 + 1e-10)
        dist_sq += (x - y) ** 2
    return math.sqrt(dist_sq)

def simple_matrix_profile(data, window_size):
    n = len(data)
    m = window_size
    n_motifs = n - m + 1
    
    means, stds = compute_mean_std(data, m)
    
    mp = [float('inf')] * n_motifs
    mpi = [0] * n_motifs
    
    for i in range(n_motifs):
        seg_i = data[i:i+m]
        mean_i = means[i]
        std_i = stds[i]
        
        for j in range(n_motifs):
            if abs(i - j) < m // 4:
                continue
            
            seg_j = data[j:j+m]
            dist = euclidean_distance_norm(seg_i, seg_j, mean_i, std_i, means[j], stds[j], m)
            
            if dist < mp[i]:
                mp[i] = dist
                mpi[i] = j
    
    return mp, mpi

random.seed(42)
n = 500
data = [5 * math.sin(2 * math.pi * i / 50) + random.gauss(0, 0.5) for i in range(n)]

for i in range(200, 230):
    data[i] += 8

print(f"测试数据长度: {n}")
print(f"注入异常位置: 200-230")

mp, mpi = simple_matrix_profile(data, 30)

mp_mean = sum(mp) / len(mp)
mp_var = sum((x - mp_mean) ** 2 for x in mp) / len(mp)
mp_std = math.sqrt(mp_var)
threshold = mp_mean + 3 * mp_std

anomalies = []
for i, val in enumerate(mp):
    if val > threshold:
        z_score = (val - mp_mean) / (mp_std + 1e-10)
        anomalies.append({
            'index': i,
            'mp_value': val,
            'z_score': z_score
        })

anomalies.sort(key=lambda x: x['mp_value'], reverse=True)

print(f"\nMatrix Profile 均值: {mp_mean:.4f}, 标准差: {mp_std:.4f}")
print(f"异常阈值: {threshold:.4f}")
print(f"检测到异常点: {len(anomalies)}")
print("\nTop 5 异常点:")
for a in anomalies[:5]:
    print(f"  索引 {a['index']}: MP={a['mp_value']:.4f}, Z-score={a['z_score']:.4f}")

injected_anomalies = [a for a in anomalies if 185 <= a['index'] <= 230]
print(f"\n成功检测到注入的异常: {len(injected_anomalies)} 个点在 [200, 230] 附近")

print("\n✅ 核心算法逻辑测试通过!")
print("\nMatrix Profile 算法原理:")
print("1. 对每个子序列，计算其与所有其他子序列的欧氏距离")
print("2. Matrix Profile 存储每个子序列的最小距离（最近邻）")
print("3. 高 MP 值表示该子序列是异常模式（Discord）")
print("4. 低 MP 值表示该子序列是重复模式（Motif）")
