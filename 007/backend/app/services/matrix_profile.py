import numpy as np
from typing import Tuple, List, Optional, Dict, Any
import time


def _zscore(a: np.ndarray) -> np.ndarray:
    mean = np.mean(a)
    std = np.std(a)
    if std < 1e-10:
        return np.zeros_like(a)
    return (a - mean) / std


class MatrixProfile:
    def __init__(self, window_size: int):
        self.window_size = window_size

    def compute(self, time_series: np.ndarray, use_stumpy: bool = True) -> Tuple[np.ndarray, np.ndarray]:
        time_series = np.asarray(time_series, dtype=np.float64)
        n = len(time_series)
        
        if n < 2 * self.window_size:
            raise ValueError(f"Time series length ({n}) must be at least twice the window size ({self.window_size})")
        
        if use_stumpy:
            try:
                import stumpy
                mp = stumpy.stump(time_series, m=self.window_size)
                matrix_profile = mp[:, 0].astype(np.float64)
                profile_index = mp[:, 1].astype(np.int64)
                return matrix_profile, profile_index
            except ImportError:
                pass
        
        return self._compute_numpy(time_series)

    def _compute_numpy(self, time_series: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
        n = len(time_series)
        m = self.window_size
        n_subs = n - m + 1
        
        max_subs = 5000
        if n_subs > max_subs:
            step = n_subs // max_subs
            sampled_indices = np.arange(0, n_subs, step)
            sampled_ts = time_series
            sampled_n_subs = len(sampled_indices)
            
            matrix_profile = np.full(sampled_n_subs, np.inf, dtype=np.float64)
            profile_index = np.full(sampled_n_subs, -1, dtype=np.int64)
            
            means_full, stds_full = self._compute_mean_std(time_series, m)
            means = means_full[sampled_indices]
            stds = stds_full[sampled_indices]
            
            for i, orig_i in enumerate(sampled_indices):
                qt = self._sliding_dot_product(time_series[orig_i:orig_i + m], time_series)
                qt_sampled = qt[sampled_indices]
                
                dist_profile = self._compute_distance_profile(
                    qt_sampled, means, stds, means[i], stds[i], m, sampled_n_subs
                )
                
                exclusion_zone = max(1, m // 4)
                ez_start = max(0, i - exclusion_zone // step)
                ez_end = min(sampled_n_subs, i + exclusion_zone // step + 1)
                dist_profile[ez_start:ez_end] = np.inf
                
                valid_mask = np.isfinite(dist_profile)
                if np.any(valid_mask):
                    min_idx = np.argmin(dist_profile)
                    matrix_profile[i] = dist_profile[min_idx]
                    profile_index[i] = int(sampled_indices[min_idx])
            
            full_mp = np.full(n_subs, np.inf, dtype=np.float64)
            full_pi = np.full(n_subs, -1, dtype=np.int64)
            for i, orig_i in enumerate(sampled_indices):
                if i < len(sampled_indices) - 1:
                    next_orig_i = sampled_indices[i + 1]
                    for j in range(orig_i, next_orig_i):
                        if j < n_subs:
                            full_mp[j] = matrix_profile[i]
                            full_pi[j] = profile_index[i]
                else:
                    for j in range(orig_i, n_subs):
                        full_mp[j] = matrix_profile[i]
                        full_pi[j] = profile_index[i]
            
            return full_mp, full_pi
        
        matrix_profile = np.full(n_subs, np.inf, dtype=np.float64)
        profile_index = np.full(n_subs, -1, dtype=np.int64)
        
        means, stds = self._compute_mean_std(time_series, m)
        
        for i in range(n_subs):
            qt = self._sliding_dot_product(time_series[i:i + m], time_series)
            
            dist_profile = self._compute_distance_profile(qt, means, stds, means[i], stds[i], m, n_subs)
            
            exclusion_zone = max(1, m // 4)
            ez_start = max(0, i - exclusion_zone)
            ez_end = min(n_subs, i + exclusion_zone + 1)
            dist_profile[ez_start:ez_end] = np.inf
            
            valid_mask = np.isfinite(dist_profile)
            if np.any(valid_mask):
                min_idx = np.argmin(dist_profile)
                matrix_profile[i] = dist_profile[min_idx]
                profile_index[i] = int(min_idx)
        
        return matrix_profile, profile_index

    @staticmethod
    def _sliding_dot_product(query: np.ndarray, series: np.ndarray) -> np.ndarray:
        m = len(query)
        n = len(series)
        n_subs = n - m + 1
        
        result = np.zeros(n_subs, dtype=np.float64)
        
        n_fft = 1
        conv_len = n + m - 1
        while n_fft < conv_len:
            n_fft <<= 1
        
        query_rev = query[::-1]
        f_query = np.fft.fft(query_rev, n_fft)
        f_series = np.fft.fft(series, n_fft)
        conv = np.real(np.fft.ifft(f_query * f_series))
        
        for i in range(n_subs):
            result[i] = conv[i + m - 1]
        
        return result

    @staticmethod
    def _compute_mean_std(time_series: np.ndarray, m: int) -> Tuple[np.ndarray, np.ndarray]:
        n = len(time_series)
        n_subs = n - m + 1
        
        cumsum = np.cumsum(np.insert(time_series, 0, 0))
        means = (cumsum[m:] - cumsum[:-m]) / m
        
        cumsum_sq = np.cumsum(np.insert(time_series ** 2, 0, 0))
        variances = (cumsum_sq[m:] - cumsum_sq[:-m]) / m - means ** 2
        variances = np.maximum(variances, 1e-10)
        stds = np.sqrt(variances)
        
        return means, stds

    @staticmethod
    def _compute_distance_profile(
        qt: np.ndarray,
        means_b: np.ndarray, stds_b: np.ndarray,
        mean_a: float, std_a: float,
        m: int, n_subs: int
    ) -> np.ndarray:
        denom = m * std_a * stds_b
        denom = np.where(np.abs(denom) < 1e-10, 1e-10, denom)
        
        distances_squared = 2 * m * (1 - (qt - m * mean_a * means_b) / denom)
        distances_squared = np.maximum(distances_squared, 0)
        
        result = np.sqrt(distances_squared)
        
        invalid = (stds_b < 1e-10) | (std_a < 1e-10)
        result[invalid] = np.inf
        
        return result

    def find_anomalies(
        self,
        time_series: np.ndarray,
        threshold: Optional[float] = None,
        top_k: int = 10
    ) -> Tuple[np.ndarray, np.ndarray, List[Dict[str, Any]], float]:
        start_time = time.time()
        
        matrix_profile, profile_index = self.compute(time_series)
        
        mp_mean = np.mean(matrix_profile)
        mp_std = np.std(matrix_profile)
        
        if mp_std < 1e-10:
            mp_std = 1.0
        
        z_scores = _zscore(matrix_profile)
        
        if threshold is None:
            threshold = mp_mean + 3 * mp_std
        
        anomaly_mask = matrix_profile > threshold
        
        anomalies = []
        if np.any(anomaly_mask):
            anomaly_indices = np.where(anomaly_mask)[0]
            
            sorted_idx = anomaly_indices[np.argsort(-matrix_profile[anomaly_indices])]
            
            seen = set()
            window_exclusion = max(1, self.window_size // 2)
            
            for idx in sorted_idx:
                if len(anomalies) >= top_k:
                    break
                
                if not any(abs(idx - seen_idx) < window_exclusion for seen_idx in seen):
                    seen.add(idx)
                    anomalies.append({
                        'index': int(idx),
                        'value': float(time_series[idx]),
                        'matrix_profile_value': float(matrix_profile[idx]),
                        'z_score': float(z_scores[idx]),
                        'is_anomaly': True
                    })
        
        processing_time = (time.time() - start_time) * 1000
        
        return matrix_profile, profile_index, anomalies, threshold


def compute_matrix_profile_fast(
    time_series: np.ndarray,
    window_size: int
) -> Tuple[np.ndarray, np.ndarray, float]:
    start_time = time.time()
    
    try:
        import stumpy
        mp = stumpy.stump(time_series, m=window_size)
        matrix_profile = mp[:, 0].astype(np.float64)
        profile_index = mp[:, 1].astype(np.int64)
    except ImportError:
        mp_calculator = MatrixProfile(window_size)
        matrix_profile, profile_index = mp_calculator._compute_numpy(time_series)
    
    processing_time = (time.time() - start_time) * 1000
    
    return matrix_profile, profile_index, processing_time
