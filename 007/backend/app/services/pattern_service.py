import numpy as np
from typing import List, Dict, Any, Optional
import time
from .matrix_profile import MatrixProfile, _zscore


def _euclidean(u: np.ndarray, v: np.ndarray) -> float:
    return np.sqrt(np.sum((u - v) ** 2))


class PatternMatchingService:
    @staticmethod
    def find_similar_patterns(
        data: List[float],
        anomaly_start: int,
        anomaly_end: int,
        window_size: int = 100,
        top_k: int = 5,
        exclude_nearby: int = 200
    ) -> Dict[str, Any]:
        start_time = time.time()
        
        time_series = np.asarray(data, dtype=np.float64)
        n = len(time_series)
        
        pattern_length = anomaly_end - anomaly_start
        if pattern_length < window_size:
            pattern_length = window_size
            anomaly_end = anomaly_start + pattern_length
        
        anomaly_pattern = time_series[anomaly_start:anomaly_end]
        
        anomaly_pattern_norm = _zscore(anomaly_pattern)
        
        n_candidates = n - pattern_length + 1
        
        distances = np.full(n_candidates, np.inf, dtype=np.float64)
        
        for i in range(n_candidates):
            if abs(i - anomaly_start) < exclude_nearby:
                continue
            
            candidate = time_series[i:i + pattern_length]
            
            if len(candidate) != len(anomaly_pattern):
                continue
            
            candidate_norm = _zscore(candidate)
            
            distance = _euclidean(anomaly_pattern_norm, candidate_norm)
            distances[i] = distance / np.sqrt(pattern_length)
        
        valid_indices = np.where(np.isfinite(distances))[0]
        
        if len(valid_indices) == 0:
            return {
                'success': True,
                'anomaly_pattern': anomaly_pattern.tolist(),
                'similar_patterns': [],
                'processing_time_ms': (time.time() - start_time) * 1000
            }
        
        sorted_indices = valid_indices[np.argsort(distances[valid_indices])]
        
        similar_patterns = []
        seen = set()
        min_gap = pattern_length // 2
        
        for idx in sorted_indices:
            if len(similar_patterns) >= top_k:
                break
            
            if not any(abs(idx - seen_idx) < min_gap for seen_idx in seen):
                seen.add(idx)
                
                distance = distances[idx]
                similarity = 1.0 / (1.0 + distance)
                
                similar_patterns.append({
                    'start_index': int(idx),
                    'end_index': int(idx + pattern_length),
                    'distance': float(distance),
                    'similarity': float(similarity),
                    'values': time_series[idx:idx + pattern_length].tolist()
                })
        
        return {
            'success': True,
            'anomaly_pattern': anomaly_pattern.tolist(),
            'similar_patterns': similar_patterns,
            'processing_time_ms': (time.time() - start_time) * 1000
        }

    @staticmethod
    def find_motifs(
        data: List[float],
        window_size: int = 100,
        top_k: int = 3
    ) -> Dict[str, Any]:
        start_time = time.time()
        
        time_series = np.asarray(data, dtype=np.float64)
        
        mp_calculator = MatrixProfile(window_size)
        matrix_profile, profile_index = mp_calculator.compute(time_series)
        
        sorted_indices = np.argsort(matrix_profile)
        
        motifs = []
        seen = set()
        min_gap = window_size * 2
        
        for idx in sorted_indices:
            if len(motifs) >= top_k:
                break
            
            if matrix_profile[idx] == np.inf:
                continue
            
            if not any(abs(idx - seen_idx) < min_gap for seen_idx in seen):
                seen.add(idx)
                match_idx = profile_index[idx]
                seen.add(match_idx)
                
                motifs.append({
                    'motif_index': int(idx),
                    'match_index': int(match_idx),
                    'distance': float(matrix_profile[idx]),
                    'motif_values': time_series[idx:idx + window_size].tolist(),
                    'match_values': time_series[match_idx:match_idx + window_size].tolist()
                })
        
        return {
            'success': True,
            'motifs': motifs,
            'matrix_profile': matrix_profile.tolist(),
            'processing_time_ms': (time.time() - start_time) * 1000
        }


pattern_service = PatternMatchingService()
