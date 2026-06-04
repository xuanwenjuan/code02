import numpy as np
from typing import Tuple, List, Optional, Dict, Any
import time


def _zscore(a: np.ndarray, axis: int = 0) -> np.ndarray:
    mean = np.mean(a, axis=axis, keepdims=True)
    std = np.std(a, axis=axis, keepdims=True)
    std = np.where(std < 1e-10, 1.0, std)
    return (a - mean) / std


class TimeSeriesPreprocessor:
    @staticmethod
    def linear_detrend(series: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
        n = len(series)
        x = np.arange(n)
        X = np.column_stack([np.ones(n), x])
        
        try:
            beta = np.linalg.lstsq(X, series, rcond=None)[0]
            trend = X @ beta
            detrended = series - trend
            return detrended, trend
        except np.linalg.LinAlgError:
            return series.copy(), np.zeros(n)

    @staticmethod
    def detect_seasonality(series: np.ndarray, max_period: int = 1000, min_period: int = 20) -> int:
        n = len(series)
        if n < 3 * min_period:
            return 0
        
        max_period = min(max_period, n // 3)
        if max_period <= min_period:
            return 0
        
        centered = series - np.mean(series)
        n_fft = 1
        while n_fft < 2 * n - 1:
            n_fft <<= 1
        
        f_series = np.fft.fft(centered, n_fft)
        acf = np.real(np.fft.ifft(f_series * np.conj(f_series)))
        acf = acf[:n]
        acf /= acf[0]
        
        candidate_peaks = []
        for period in range(min_period, max_period + 1):
            if period - 2 >= 0 and period + 2 < len(acf):
                if (acf[period] > acf[period - 1] and acf[period] > acf[period + 1] and
                    acf[period] > acf[period - 2] and acf[period] > acf[period + 2]):
                    candidate_peaks.append((period, acf[period]))
        
        if not candidate_peaks:
            return 0
        
        candidate_peaks.sort(key=lambda x: -x[1])
        
        threshold = 0.5
        for period, corr in candidate_peaks[:3]:
            if corr > threshold:
                return int(period)
        
        return 0

    @staticmethod
    def remove_seasonality(series: np.ndarray, period: int) -> Tuple[np.ndarray, np.ndarray]:
        if period <= 0 or period >= len(series):
            return series.copy(), np.zeros(len(series))
        
        n = len(series)
        seasonal = np.zeros(n)
        
        for i in range(period):
            indices = np.arange(i, n, period)
            if len(indices) > 0:
                seasonal[indices] = np.mean(series[indices])
        
        deseasonalized = series - seasonal
        return deseasonalized, seasonal

    @staticmethod
    def differencing(series: np.ndarray, order: int = 1) -> Tuple[np.ndarray, np.ndarray]:
        if order == 0:
            return series.copy(), series[:0]
        
        result = series.copy()
        initial_values = []
        
        for _ in range(order):
            initial_values.append(result[0])
            result = np.diff(result)
        
        return result, np.array(initial_values)

    @staticmethod
    def adaptive_normalization(series: np.ndarray, window_size: int = 100) -> np.ndarray:
        n = len(series)
        result = np.zeros(n)
        
        half_window = window_size // 2
        
        for i in range(n):
            start = max(0, i - half_window)
            end = min(n, i + half_window + 1)
            window = series[start:end]
            
            if len(window) > 1:
                mean = np.mean(window)
                std = np.std(window)
                if std > 1e-10:
                    result[i] = (series[i] - mean) / std
                else:
                    result[i] = 0.0
            else:
                result[i] = 0.0
        
        return result

    @staticmethod
    def preprocess_for_mp(
        series: np.ndarray,
        detrend: bool = True,
        deseasonalize: bool = True,
        max_seasonal_period: int = 1000,
        adaptive_norm: bool = False,
        adaptive_window: int = 100
    ) -> Dict[str, Any]:
        result = {
            'original': series.copy(),
            'processed': series.copy(),
            'components': {},
            'preprocessing_steps': []
        }
        
        if detrend:
            detrended, trend = TimeSeriesPreprocessor.linear_detrend(result['processed'])
            result['processed'] = detrended
            result['components']['trend'] = trend
            result['preprocessing_steps'].append('detrending')
        
        if deseasonalize:
            period = TimeSeriesPreprocessor.detect_seasonality(result['processed'], max_seasonal_period)
            if period > 0:
                deseasonalized, seasonal = TimeSeriesPreprocessor.remove_seasonality(result['processed'], period)
                result['processed'] = deseasonalized
                result['components']['seasonal'] = seasonal
                result['components']['seasonal_period'] = period
                result['preprocessing_steps'].append(f'deseasonalization (period={period})')
        
        if adaptive_norm:
            normalized = TimeSeriesPreprocessor.adaptive_normalization(result['processed'], adaptive_window)
            result['processed'] = normalized
            result['preprocessing_steps'].append(f'adaptive_normalization (window={adaptive_window})')
        
        return result


class MatrixProfile:
    def __init__(self, window_size: int):
        self.window_size = window_size

    def compute(
        self,
        time_series: np.ndarray,
        use_stumpy: bool = True,
        detrend: bool = True,
        deseasonalize: bool = True,
        max_seasonal_period: int = 1000,
        adaptive_norm: bool = False,
        adaptive_window: int = 100
    ) -> Tuple[np.ndarray, np.ndarray, Dict[str, Any]]:
        time_series = np.asarray(time_series, dtype=np.float64)
        n = len(time_series)
        
        if n < 2 * self.window_size:
            raise ValueError(f"Time series length ({n}) must be at least twice the window size ({self.window_size})")
        
        preprocessing_info = {
            'detrend': detrend,
            'deseasonalize': deseasonalize,
            'adaptive_norm': adaptive_norm
        }
        
        if detrend or deseasonalize or adaptive_norm:
            preprocess_result = TimeSeriesPreprocessor.preprocess_for_mp(
                time_series,
                detrend=detrend,
                deseasonalize=deseasonalize,
                max_seasonal_period=max_seasonal_period,
                adaptive_norm=adaptive_norm,
                adaptive_window=adaptive_window
            )
            processed_series = preprocess_result['processed']
            preprocessing_info['steps'] = preprocess_result['preprocessing_steps']
            preprocessing_info['components'] = preprocess_result['components']
        else:
            processed_series = time_series
            preprocessing_info['steps'] = []
        
        if use_stumpy:
            try:
                import stumpy
                mp = stumpy.stump(processed_series, m=self.window_size)
                matrix_profile = mp[:, 0].astype(np.float64)
                profile_index = mp[:, 1].astype(np.int64)
                return matrix_profile, profile_index, preprocessing_info
            except ImportError:
                pass
        
        matrix_profile, profile_index = self._compute_numpy(processed_series)
        return matrix_profile, profile_index, preprocessing_info

    def _compute_numpy(self, time_series: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
        n = len(time_series)
        m = self.window_size
        n_subs = n - m + 1
        
        max_subs = 5000
        if n_subs > max_subs:
            step = n_subs // max_subs
            sampled_indices = np.arange(0, n_subs, step)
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

    def find_anomalies_improved(
        self,
        time_series: np.ndarray,
        threshold: Optional[float] = None,
        threshold_sigma: float = 3.0,
        top_k: int = 10,
        use_local_threshold: bool = True,
        local_window_size: int = 500,
        detrend: bool = True,
        deseasonalize: bool = True,
        max_seasonal_period: int = 1000,
        adaptive_norm: bool = False,
        adaptive_window: int = 100
    ) -> Dict[str, Any]:
        start_time = time.time()
        
        matrix_profile, profile_index, preprocessing_info = self.compute(
            time_series,
            detrend=detrend,
            deseasonalize=deseasonalize,
            max_seasonal_period=max_seasonal_period,
            adaptive_norm=adaptive_norm,
            adaptive_window=adaptive_window
        )
        
        mp_mean = np.mean(matrix_profile)
        mp_std = np.std(matrix_profile)
        
        if mp_std < 1e-10:
            mp_std = 1.0
        
        z_scores_global = (matrix_profile - mp_mean) / mp_std
        
        if use_local_threshold:
            n = len(matrix_profile)
            local_z_scores = np.zeros(n)
            
            half_window = local_window_size // 2
            
            for i in range(n):
                start = max(0, i - half_window)
                end = min(n, i + half_window + 1)
                local_mp = matrix_profile[start:end]
                
                if len(local_mp) > 5:
                    local_mean = np.mean(local_mp)
                    local_std = np.std(local_mp)
                    if local_std > 1e-10:
                        local_z_scores[i] = (matrix_profile[i] - local_mean) / local_std
                    else:
                        local_z_scores[i] = 0.0
                else:
                    local_z_scores[i] = z_scores_global[i]
            
            combined_z_scores = 0.3 * z_scores_global + 0.7 * local_z_scores
            z_scores = combined_z_scores
        else:
            z_scores = z_scores_global
        
        if threshold is None:
            threshold = mp_mean + threshold_sigma * mp_std
        
        global_threshold = threshold
        global_anomaly_mask = matrix_profile > global_threshold
        
        if use_local_threshold:
            n = len(matrix_profile)
            local_thresholds = np.zeros(n)
            half_window = local_window_size // 2
            exclusion_half = self.window_size // 2
            
            for i in range(n):
                start = max(0, i - half_window)
                end = min(n, i + half_window + 1)
                
                ez_start = max(0, i - exclusion_half)
                ez_end = min(n, i + exclusion_half + 1)
                
                left_part = matrix_profile[start:ez_start]
                right_part = matrix_profile[ez_end:end]
                local_mp = np.concatenate([left_part, right_part])
                
                if len(local_mp) > 10:
                    median = np.median(local_mp)
                    mad = np.median(np.abs(local_mp - median))
                    if mad < 1e-10:
                        mad = np.std(local_mp)
                    if mad < 1e-10:
                        mad = 1.0
                    local_sigma = threshold_sigma + 0.3
                    local_thresholds[i] = median + local_sigma * 1.4826 * mad
                else:
                    local_thresholds[i] = global_threshold
            
            final_anomaly_mask = (matrix_profile > local_thresholds) & (matrix_profile > global_threshold)
            thresholds_used = np.maximum(local_thresholds, global_threshold)
        else:
            final_anomaly_mask = global_anomaly_mask
            thresholds_used = np.full(len(matrix_profile), global_threshold)
        
        anomalies = []
        if np.any(final_anomaly_mask):
            anomaly_indices = np.where(final_anomaly_mask)[0]
            
            sorted_idx = anomaly_indices[np.argsort(-z_scores[anomaly_indices])]
            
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
                        'z_score_global': float(z_scores_global[idx]),
                        'z_score_local': float(z_scores[idx]) if use_local_threshold else float(z_scores_global[idx]),
                        'threshold': float(thresholds_used[idx]),
                        'is_anomaly': True
                    })
        
        processing_time = (time.time() - start_time) * 1000
        
        return {
            'matrix_profile': matrix_profile,
            'profile_index': profile_index,
            'anomalies': anomalies,
            'global_threshold': global_threshold,
            'local_thresholds': thresholds_used.tolist() if use_local_threshold else None,
            'z_scores_global': z_scores_global.tolist(),
            'z_scores_combined': z_scores.tolist() if use_local_threshold else None,
            'preprocessing_info': preprocessing_info,
            'processing_time_ms': processing_time,
            'use_local_threshold': use_local_threshold,
            'window_size': self.window_size
        }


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
        matrix_profile, profile_index, _ = mp_calculator.compute(time_series)
    
    processing_time = (time.time() - start_time) * 1000
    
    return matrix_profile, profile_index, processing_time
