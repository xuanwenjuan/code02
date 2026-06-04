import numpy as np
from typing import List, Dict, Any, Optional
import time


def _ks_2samp(data1: np.ndarray, data2: np.ndarray) -> tuple:
    n1 = len(data1)
    n2 = len(data2)
    
    data1 = np.sort(data1)
    data2 = np.sort(data2)
    
    data_all = np.concatenate([data1, data2])
    
    cdf1 = np.searchsorted(data1, data_all, side='right') / n1
    cdf2 = np.searchsorted(data2, data_all, side='right') / n2
    
    d = np.max(np.abs(cdf1 - cdf2))
    
    en = np.sqrt(n1 * n2 / (n1 + n2))
    lam = (en + 0.12 + 0.11 / en) * d
    
    if lam < 0:
        pvalue = 1.0
    elif lam < 0.3:
        pvalue = 1.0
    elif lam < 1.0:
        pvalue = 2 * sum([(-1) ** (j - 1) * np.exp(-2 * lam ** 2 * j ** 2) for j in range(1, 101)])
    else:
        pvalue = 2 * sum([(-1) ** (j - 1) * np.exp(-2 * lam ** 2 * j ** 2) for j in range(1, 101)])
    
    pvalue = min(max(pvalue, 0.0), 1.0)
    
    return d, pvalue


def _euclidean(u: np.ndarray, v: np.ndarray) -> float:
    return np.sqrt(np.sum((u - v) ** 2))


def _pearsonr(x: np.ndarray, y: np.ndarray) -> tuple:
    n = len(x)
    if n < 2:
        return 0.0, 1.0
    
    x_mean = np.mean(x)
    y_mean = np.mean(y)
    
    x_centered = x - x_mean
    y_centered = y - y_mean
    
    numerator = np.sum(x_centered * y_centered)
    denominator = np.sqrt(np.sum(x_centered ** 2) * np.sum(y_centered ** 2))
    
    if denominator < 1e-10:
        return 0.0, 1.0
    
    r = numerator / denominator
    r = max(min(r, 1.0), -1.0)
    
    if abs(r) >= 1.0:
        pvalue = 0.0
    else:
        t = r * np.sqrt((n - 2) / (1 - r ** 2))
        pvalue = 2 * (1 - _t_cdf(abs(t), n - 2))
    
    return r, pvalue


def _t_cdf(t: float, df: int) -> float:
    if df <= 0:
        return 0.5
    
    t_squared = t * t
    beta = _regularized_incomplete_beta(df / (df + t_squared), df / 2, 0.5)
    
    if t > 0:
        return 1 - 0.5 * beta
    else:
        return 0.5 * beta


def _regularized_incomplete_beta(x: float, a: float, b: float) -> float:
    if x <= 0:
        return 0.0
    if x >= 1:
        return 1.0
    
    lbeta_ab = np.math.lgamma(a) + np.math.lgamma(b) - np.math.lgamma(a + b)
    front = np.exp(np.log(x) * a + np.log(1 - x) * b - lbeta_ab) / a
    
    f = 1.0
    c = 1.0
    d = 0.0
    
    for i in range(1, 201):
        m = i // 2
        numerator = None
        
        if i == 1:
            numerator = 1.0
        elif i % 2 == 0:
            numerator = m * (b - m) * x / ((a + i - 1) * (a + i))
        else:
            numerator = -(a + m) * (a + b + m) * x / ((a + i - 1) * (a + i))
        
        d = 1.0 + numerator * d
        if abs(d) < 1e-30:
            d = 1e-30
        d = 1.0 / d
        
        c = 1.0 + numerator / c
        if abs(c) < 1e-30:
            c = 1e-30
        
        f *= c * d
        
        if abs(c * d - 1.0) < 1e-15:
            break
    
    return front * (f - 1.0)


def _spearmanr(x: np.ndarray, y: np.ndarray) -> tuple:
    n = len(x)
    if n < 2:
        return 0.0, 1.0
    
    rank_x = _rankdata(x)
    rank_y = _rankdata(y)
    
    return _pearsonr(rank_x, rank_y)


def _rankdata(a: np.ndarray) -> np.ndarray:
    n = len(a)
    sorted_indices = np.argsort(a, kind='mergesort')
    inv = np.empty(n, dtype=np.int64)
    inv[sorted_indices] = np.arange(n)
    
    obs = np.concatenate([[True], a[sorted_indices[1:]] != a[sorted_indices[:-1]], [True]])
    counts = np.diff(np.where(obs)[0])
    
    arr = np.cumsum(np.concatenate([[0], counts]))
    return (arr[inv] + arr[inv + counts[inv] - 1] + 1) / 2.0


class RootCauseAnalysisService:
    @staticmethod
    def analyze_root_cause(
        multi_dim_data: Dict[str, List[float]],
        anomaly_start: int,
        anomaly_end: int,
        normal_start: Optional[int] = None,
        normal_end: Optional[int] = None,
        top_k: int = 3
    ) -> Dict[str, Any]:
        start_time = time.time()
        
        data = {k: np.asarray(v, dtype=np.float64) for k, v in multi_dim_data.items()}
        
        anomaly_data = {k: v[anomaly_start:anomaly_end] for k, v in data.items()}
        
        if normal_start is not None and normal_end is not None:
            normal_data = {k: v[normal_start:normal_end] for k, v in data.items()}
        else:
            normal_data = {}
            for k, v in data.items():
                normal_mask = np.ones(len(v), dtype=bool)
                exclusion_start = max(0, anomaly_start - 100)
                exclusion_end = min(len(v), anomaly_end + 100)
                normal_mask[exclusion_start:exclusion_end] = False
                normal_data[k] = v[normal_mask]
        
        results = []
        for dim_name in data.keys():
            anomaly_series = anomaly_data[dim_name]
            normal_series = normal_data[dim_name]
            
            if len(anomaly_series) < 10 or len(normal_series) < 10:
                continue
            
            anomaly_mean = np.mean(anomaly_series)
            anomaly_std = np.std(anomaly_series)
            normal_mean = np.mean(normal_series)
            normal_std = np.std(normal_series)
            
            ks_stat, ks_pvalue = _ks_2samp(anomaly_series, normal_series)
            
            mean_diff = abs(anomaly_mean - normal_mean)
            std_diff = abs(anomaly_std - normal_std)
            
            combined_std = np.sqrt((anomaly_std ** 2 + normal_std ** 2) / 2)
            effect_size = mean_diff / (combined_std + 1e-10)
            
            anomaly_quantiles = np.percentile(anomaly_series, [10, 25, 50, 75, 90])
            normal_quantiles = np.percentile(normal_series, [10, 25, 50, 75, 90])
            quantile_diff = np.mean(np.abs(anomaly_quantiles - normal_quantiles))
            
            anomaly_hist, _ = np.histogram(anomaly_series, bins=20, density=True)
            normal_hist, _ = np.histogram(normal_series, bins=20, density=True)
            hist_dist = _euclidean(anomaly_hist, normal_hist)
            
            difference_score = (
                0.3 * effect_size +
                0.25 * ks_stat +
                0.2 * quantile_diff / (combined_std + 1e-10) +
                0.25 * (1 - ks_pvalue)
            )
            
            results.append({
                'dimension': dim_name,
                'difference_score': float(difference_score),
                'anomaly_mean': float(anomaly_mean),
                'normal_mean': float(normal_mean),
                'anomaly_std': float(anomaly_std),
                'normal_std': float(normal_std),
                'ks_statistic': float(ks_stat),
                'ks_pvalue': float(ks_pvalue),
                'effect_size': float(effect_size),
                'mean_absolute_diff': float(mean_diff),
                'histogram_distance': float(hist_dist)
            })
        
        results.sort(key=lambda x: x['difference_score'], reverse=True)
        top_results = results[:top_k]
        
        return {
            'success': True,
            'root_causes': top_results,
            'all_dimensions': results,
            'analysis_method': 'Kolmogorov-Smirnov test + Effect size + Distribution comparison',
            'anomaly_range': {'start': anomaly_start, 'end': anomaly_end},
            'normal_range': {'start': normal_start, 'end': normal_end} if normal_start else 'auto',
            'processing_time_ms': (time.time() - start_time) * 1000
        }

    @staticmethod
    def analyze_dimension_correlation(
        multi_dim_data: Dict[str, List[float]],
        target_dimension: str,
        anomaly_start: int,
        anomaly_end: int
    ) -> Dict[str, Any]:
        start_time = time.time()
        
        data = {k: np.asarray(v, dtype=np.float64) for k, v in multi_dim_data.items()}
        
        target_series = data[target_dimension][anomaly_start:anomaly_end]
        
        correlations = {}
        for dim_name, series in data.items():
            if dim_name == target_dimension:
                continue
            
            dim_series = series[anomaly_start:anomaly_end]
            
            if len(target_series) != len(dim_series):
                continue
            
            corr, pvalue = _pearsonr(target_series, dim_series)
            
            spearman_corr, spearman_pvalue = _spearmanr(target_series, dim_series)
            
            correlations[dim_name] = {
                'pearson_correlation': float(corr),
                'pearson_pvalue': float(pvalue),
                'spearman_correlation': float(spearman_corr),
                'spearman_pvalue': float(spearman_pvalue),
                'absolute_correlation': float(abs(corr))
            }
        
        sorted_correlations = sorted(
            correlations.items(),
            key=lambda x: x[1]['absolute_correlation'],
            reverse=True
        )
        
        return {
            'success': True,
            'target_dimension': target_dimension,
            'correlations': [
                {'dimension': dim, **stats}
                for dim, stats in sorted_correlations
            ],
            'processing_time_ms': (time.time() - start_time) * 1000
        }


root_cause_service = RootCauseAnalysisService()
