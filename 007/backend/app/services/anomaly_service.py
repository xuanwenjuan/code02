import numpy as np
from typing import List, Dict, Any, Optional
import time
from datetime import datetime, timedelta
from .matrix_profile_v2 import MatrixProfile


class AnomalyDetectionService:
    @staticmethod
    def detect_anomalies(
        data: List[float],
        window_size: int = 100,
        threshold: Optional[float] = None,
        threshold_sigma: float = 3.0,
        top_k: int = 10,
        use_local_threshold: bool = True,
        local_window_size: int = 500,
        detrend: bool = True,
        deseasonalize: bool = True,
        max_seasonal_period: int = 1000,
        use_adaptive_norm: bool = False,
        adaptive_window_size: int = 100
    ) -> Dict[str, Any]:
        start_time = time.time()
        
        time_series = np.asarray(data, dtype=np.float64)
        
        if len(time_series) < 2 * window_size:
            window_size = max(10, len(time_series) // 4)
        
        mp_calculator = MatrixProfile(window_size)
        result = mp_calculator.find_anomalies_improved(
            time_series,
            threshold=threshold,
            threshold_sigma=threshold_sigma,
            top_k=top_k,
            use_local_threshold=use_local_threshold,
            local_window_size=local_window_size,
            detrend=detrend,
            deseasonalize=deseasonalize,
            max_seasonal_period=max_seasonal_period,
            adaptive_norm=use_adaptive_norm,
            adaptive_window=adaptive_window_size
        )
        
        for anomaly in result['anomalies']:
            anomaly['z_score'] = anomaly.get('z_score_local', anomaly.get('z_score_global', 0.0))
        
        return {
            'success': True,
            'matrix_profile': result['matrix_profile'].tolist(),
            'profile_index': result['profile_index'].tolist(),
            'anomalies': result['anomalies'],
            'threshold': result['global_threshold'],
            'local_thresholds': result['local_thresholds'],
            'z_scores_global': result['z_scores_global'],
            'z_scores_combined': result['z_scores_combined'],
            'preprocessing_info': result['preprocessing_info'],
            'use_local_threshold': result['use_local_threshold'],
            'window_size': window_size,
            'data_length': len(time_series),
            'processing_time_ms': result['processing_time_ms']
        }


class DataGenerationService:
    @staticmethod
    def generate_multidimensional_timeseries(
        num_points: int = 10000,
        num_dimensions: int = 5,
        anomaly_count: int = 5,
        anomaly_length: int = 100,
        seed: Optional[int] = None
    ) -> Dict[str, Any]:
        start_time = time.time()
        
        rng = np.random.RandomState(seed)
        
        timestamps = []
        base_time = datetime.now() - timedelta(seconds=num_points)
        
        for i in range(num_points):
            timestamps.append(base_time + timedelta(seconds=i))
        
        data = {}
        dimension_names = [f"metric_{i+1}" for i in range(num_dimensions)]
        
        for dim_name in dimension_names:
            pattern_type = rng.choice(['trend', 'seasonal', 'random_walk', 'complex'])
            t = np.arange(num_points)
            
            if pattern_type == 'trend':
                base_series = np.linspace(rng.uniform(0, 10), rng.uniform(20, 50), num_points)
            elif pattern_type == 'seasonal':
                period = rng.randint(100, 500)
                base_series = 5 * np.sin(2 * np.pi * t / period) + 10 * np.sin(2 * np.pi * t / (period * 7))
            elif pattern_type == 'random_walk':
                base_series = np.cumsum(rng.randn(num_points) * 0.1)
            else:
                base_series = (
                    np.linspace(rng.uniform(0, 5), rng.uniform(10, 25), num_points) +
                    3 * np.sin(2 * np.pi * t / 200) +
                    rng.randn(num_points) * 0.5
                )
            
            base_series += rng.randn(num_points) * 0.3
            data[dim_name] = base_series
        
        anomaly_regions = []
        for _ in range(anomaly_count):
            anomaly_start = rng.randint(0, num_points - anomaly_length - 100) + 50
            anomaly_end = anomaly_start + anomaly_length
            
            num_affected = rng.randint(1, max(2, num_dimensions // 2 + 1))
            affected_dimensions = rng.choice(dimension_names, size=num_affected, replace=False)
            
            anomaly_type = rng.choice(['spike', 'level_shift', 'trend_change'])
            anomaly_magnitude = rng.uniform(3, 8)
            
            for dim_name in affected_dimensions:
                direction = rng.choice([-1, 1])
                
                if anomaly_type == 'spike':
                    spike = np.zeros(anomaly_length)
                    peak_pos = anomaly_length // 2
                    spike[peak_pos] = anomaly_magnitude * direction
                    kernel = np.exp(-np.linspace(0, 3, 10))
                    spike = np.convolve(spike, kernel, mode='same')
                    data[dim_name][anomaly_start:anomaly_end] += spike
                elif anomaly_type == 'level_shift':
                    shift = anomaly_magnitude * direction
                    data[dim_name][anomaly_start:anomaly_end] += shift
                else:
                    trend = np.linspace(0, anomaly_magnitude * direction, anomaly_length)
                    data[dim_name][anomaly_start:anomaly_end] += trend
            
            anomaly_regions.append({
                'start': int(anomaly_start),
                'end': int(anomaly_end),
                'dimensions': list(affected_dimensions),
                'type': anomaly_type,
                'magnitude': float(anomaly_magnitude)
            })
        
        for dim_name in dimension_names:
            series = data[dim_name]
            mean = np.mean(series)
            std = np.std(series)
            data[dim_name] = (series - mean) / (std + 1e-10)
        
        result = {
            'success': True,
            'timestamps': timestamps,
            'data': {k: v.tolist() for k, v in data.items()},
            'anomaly_regions': anomaly_regions,
            'num_points': num_points,
            'num_dimensions': num_dimensions,
            'processing_time_ms': (time.time() - start_time) * 1000
        }
        
        return result


anomaly_service = AnomalyDetectionService()
data_service = DataGenerationService()
