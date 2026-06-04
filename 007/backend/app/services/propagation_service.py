import numpy as np
from typing import List, Dict, Any, Optional, Tuple
import time


def _xcorr(x: np.ndarray, y: np.ndarray, maxlags: int) -> Tuple[np.ndarray, np.ndarray]:
    n = len(x)
    x_norm = (x - np.mean(x)) / (np.std(x) * n)
    y_norm = (y - np.mean(y)) / np.std(y)
    
    result = np.correlate(x_norm, y_norm, mode='full')
    
    mid = len(result) // 2
    lags = np.arange(-maxlags, maxlags + 1)
    
    valid_start = max(0, mid - maxlags)
    valid_end = min(len(result), mid + maxlags + 1)
    corr = result[valid_start:valid_end]
    
    if len(corr) < len(lags):
        pad_front = max(0, maxlags - mid)
        pad_back = max(0, (mid + maxlags + 1) - len(result))
        corr = np.pad(corr, (pad_front, pad_back), mode='constant')
    
    return lags, corr


def _granger_causality_test(x: np.ndarray, y: np.ndarray, max_lag: int = 10) -> Dict[str, Any]:
    n = len(x)
    best_lag = 0
    best_score = 0
    p_values = []
    
    for lag in range(1, max_lag + 1):
        if n <= lag * 2 + 10:
            continue
        
        y_lagged = y[lag:]
        X_lagged = np.zeros((n - lag, lag + 1))
        X_lagged[:, 0] = 1
        for i in range(lag):
            X_lagged[:, i + 1] = y[i:n - lag + i]
        
        beta_full = np.linalg.lstsq(X_lagged, y_lagged, rcond=None)[0]
        y_pred_full = X_lagged @ beta_full
        resid_full = y_lagged - y_pred_full
        rss_full = np.sum(resid_full ** 2)
        
        X_restricted = np.zeros((n - lag, lag + 1))
        X_restricted[:, 0] = 1
        for i in range(lag):
            X_restricted[:, i + 1] = y[i:n - lag + i]
        
        X_restricted[:, 1] = x[:n - lag]
        
        beta_rest = np.linalg.lstsq(X_restricted[:, :2], y_lagged, rcond=None)[0]
        y_pred_rest = X_restricted[:, :2] @ beta_rest
        resid_rest = y_lagged - y_pred_rest
        rss_rest = np.sum(resid_rest ** 2)
        
        df1 = lag
        df2 = n - lag * 2 - 1
        
        if df2 > 0 and rss_full > 0:
            f_stat = ((rss_rest - rss_full) / df1) / (rss_full / df2)
            
            if f_stat > 0:
                p_value = 1.0 / (1.0 + f_stat * df1 / df2)
            else:
                p_value = 1.0
        else:
            f_stat = 0
            p_value = 1.0
        
        p_values.append(p_value)
        
        if (1 - p_value) > best_score:
            best_score = 1 - p_value
            best_lag = lag
    
    min_p = min(p_values) if p_values else 1.0
    
    return {
        'granger_score': float(best_score),
        'best_lag': int(best_lag),
        'f_statistic': float(0),
        'p_value': float(min_p),
        'causal_strength': float(best_score * (1 - min_p))
    }


class PropagationAnalysisService:
    @staticmethod
    def analyze_cross_correlation(
        series1: np.ndarray,
        series2: np.ndarray,
        max_lag: int = 50
    ) -> Dict[str, Any]:
        series1 = np.asarray(series1, dtype=np.float64)
        series2 = np.asarray(series2, dtype=np.float64)
        
        n = min(len(series1), len(series2))
        series1 = series1[:n]
        series2 = series2[:n]
        
        if n < max_lag * 4:
            max_lag = n // 4
        
        lags, corr_values = _xcorr(series1, series2, max_lag)
        
        max_idx = np.argmax(np.abs(corr_values))
        best_lag = int(lags[max_idx])
        max_corr = float(corr_values[max_idx])
        
        pos_corr_idx = np.argmax(corr_values)
        neg_corr_idx = np.argmin(corr_values)
        
        return {
            'lags': lags.tolist(),
            'correlation': corr_values.tolist(),
            'best_lag': best_lag,
            'max_correlation': max_corr,
            'positive_max': {
                'lag': int(lags[pos_corr_idx]),
                'value': float(corr_values[pos_corr_idx])
            },
            'negative_max': {
                'lag': int(lags[neg_corr_idx]),
                'value': float(corr_values[neg_corr_idx])
            },
            'direction': 'series1_leads' if best_lag > 0 else 'series2_leads' if best_lag < 0 else 'synchronous',
            'delay_samples': abs(best_lag),
            'confidence': float(abs(max_corr))
        }

    @staticmethod
    def analyze_propagation_from_anomalies(
        multi_dim_data: Dict[str, List[float]],
        anomaly_regions: List[Dict[str, Any]],
        threshold: float = 0.3
    ) -> Dict[str, Any]:
        start_time = time.time()
        
        dimensions = list(multi_dim_data.keys())
        n_dims = len(dimensions)
        
        dim_anomalies = {}
        for dim in dimensions:
            dim_anomalies[dim] = []
        
        for anomaly in anomaly_regions:
            dim_name = anomaly.get('dimension', dimensions[0])
            if dim_name in dim_anomalies:
                dim_anomalies[dim_name].append(anomaly)
        
        propagation_edges = []
        
        for i, dim_from in enumerate(dimensions):
            for j, dim_to in enumerate(dimensions):
                if i == j:
                    continue
                
                anomalies_from = dim_anomalies.get(dim_from, [])
                anomalies_to = dim_anomalies.get(dim_to, [])
                
                if not anomalies_from or not anomalies_to:
                    continue
                
                delays = []
                for af in anomalies_from:
                    af_time = af.get('index', af.get('start', 0))
                    af_strength = af.get('z_score', af.get('matrix_profile_value', 1))
                    
                    for at in anomalies_to:
                        at_time = at.get('index', at.get('start', 0))
                        at_strength = at.get('z_score', at.get('matrix_profile_value', 1))
                        
                        delay = at_time - af_time
                        if abs(delay) < 1000:
                            strength = (af_strength + at_strength) / 2
                            delays.append({
                                'delay': delay,
                                'strength': strength
                            })
                
                if delays:
                    avg_delay = float(np.mean([d['delay'] for d in delays]))
                    avg_strength = float(np.mean([d['strength'] for d in delays]))
                    count = len(delays)
                    
                    direction = 'forward' if avg_delay > 0 else 'backward'
                    weight = min(1.0, avg_strength * count / max(1, max(len(anomalies_from), len(anomalies_to))))
                    
                    if weight > threshold:
                        propagation_edges.append({
                            'from': dim_from,
                            'to': dim_to,
                            'delay_samples': int(abs(avg_delay)),
                            'avg_delay': float(avg_delay),
                            'strength': float(avg_strength),
                            'weight': float(weight),
                            'direction': direction,
                            'anomaly_count': count,
                            'supported_by': 'anomaly_timing'
                        })
        
        processing_time = (time.time() - start_time) * 1000
        
        return {
            'edges': propagation_edges,
            'dimensions': dimensions,
            'anomaly_count_per_dim': {d: len(anoms) for d, anoms in dim_anomalies.items()},
            'processing_time_ms': processing_time
        }

    @staticmethod
    def analyze_full_propagation(
        multi_dim_data: Dict[str, List[float]],
        anomaly_regions: Optional[List[Dict[str, Any]]] = None,
        max_lag: int = 50,
        correlation_threshold: float = 0.3,
        granger_threshold: float = 0.3
    ) -> Dict[str, Any]:
        start_time = time.time()
        
        dimensions = list(multi_dim_data.keys())
        n_dims = len(dimensions)
        
        data = {k: np.asarray(v, dtype=np.float64) for k, v in multi_dim_data.items()}
        n_points = min([len(v) for v in data.values()])
        data = {k: v[:n_points] for k, v in data.items()}
        
        cross_corr_results = {}
        granger_results = {}
        all_edges = []
        
        for i, dim1 in enumerate(dimensions):
            for j, dim2 in enumerate(dimensions):
                if i >= j:
                    continue
                
                key = f"{dim1}<->{dim2}"
                
                cc_result = PropagationAnalysisService.analyze_cross_correlation(
                    data[dim1], data[dim2], max_lag
                )
                cross_corr_results[key] = cc_result
                
                gc_1to2 = _granger_causality_test(data[dim1], data[dim2], max_lag)
                gc_2to1 = _granger_causality_test(data[dim2], data[dim1], max_lag)
                granger_results[key] = {'1to2': gc_1to2, '2to1': gc_2to1}
                
                if abs(cc_result['max_correlation']) > correlation_threshold:
                    if cc_result['best_lag'] >= 0:
                        source, target = dim1, dim2
                        lag = cc_result['best_lag']
                    else:
                        source, target = dim2, dim1
                        lag = -cc_result['best_lag']
                    
                    cc_weight = abs(cc_result['max_correlation'])
                    
                    if source == dim1:
                        gc_score = gc_1to2['causal_strength']
                    else:
                        gc_score = gc_2to1['causal_strength']
                    
                    combined_weight = 0.6 * cc_weight + 0.4 * gc_score
                    
                    if combined_weight > min(correlation_threshold, granger_threshold):
                        all_edges.append({
                            'from': source,
                            'to': target,
                            'delay_samples': int(lag),
                            'correlation': cc_result['max_correlation'],
                            'granger_score': gc_score,
                            'weight': combined_weight,
                            'supported_by': 'cross_correlation'
                        })
        
        if anomaly_regions:
            anomaly_propagation = PropagationAnalysisService.analyze_propagation_from_anomalies(
                multi_dim_data, anomaly_regions, correlation_threshold
            )
            
            for edge in anomaly_propagation['edges']:
                found = False
                for existing in all_edges:
                    if existing['from'] == edge['from'] and existing['to'] == edge['to']:
                        existing['weight'] = max(existing['weight'], edge['weight'])
                        existing['supported_by'] = existing['supported_by'] + '+anomaly_timing'
                        existing['anomaly_support'] = edge
                        found = True
                        break
                
                if not found:
                    all_edges.append(edge)
        
        all_edges.sort(key=lambda x: x['weight'], reverse=True)
        
        node_scores = {dim: 0.0 for dim in dimensions}
        out_degree = {dim: 0 for dim in dimensions}
        in_degree = {dim: 0 for dim in dimensions}
        
        for edge in all_edges:
            out_degree[edge['from']] += 1
            in_degree[edge['to']] += 1
            node_scores[edge['from']] += edge['weight'] * 1.5
            node_scores[edge['to']] += edge['weight'] * 0.5
        
        nodes = []
        for dim in dimensions:
            score = node_scores[dim]
            anomaly_count = 0
            if anomaly_regions:
                anomaly_count = len([a for a in anomaly_regions if a.get('dimension') == dim or (not a.get('dimension'))])
            
            node_type = 'source' if out_degree[dim] > in_degree[dim] else 'sink' if in_degree[dim] > out_degree[dim] else 'intermediate'
            if anomaly_count > 0 and node_type == 'source':
                node_type = 'anomaly_source'
            
            nodes.append({
                'id': dim,
                'name': dim,
                'category': node_type,
                'score': float(score),
                'out_degree': out_degree[dim],
                'in_degree': in_degree[dim],
                'anomaly_count': anomaly_count,
                'symbolSize': int(20 + min(30, score * 30))
            })
        
        propagation_paths = PropagationAnalysisService._extract_propagation_paths(
            nodes, all_edges, max_depth=3
        )
        
        processing_time = (time.time() - start_time) * 1000
        
        return {
            'success': True,
            'nodes': nodes,
            'edges': all_edges,
            'cross_correlation': cross_corr_results,
            'granger_causality': granger_results,
            'propagation_paths': propagation_paths,
            'analysis_params': {
                'max_lag': max_lag,
                'correlation_threshold': correlation_threshold,
                'granger_threshold': granger_threshold
            },
            'summary': {
                'total_dimensions': n_dims,
                'total_edges': len(all_edges),
                'strongest_propagation': all_edges[0] if all_edges else None,
                'key_source_nodes': [n for n in nodes if n['category'] in ['source', 'anomaly_source']][:3]
            },
            'processing_time_ms': processing_time
        }

    @staticmethod
    def _extract_propagation_paths(
        nodes: List[Dict[str, Any]],
        edges: List[Dict[str, Any]],
        max_depth: int = 3
    ) -> List[Dict[str, Any]]:
        adjacency = {}
        for edge in edges:
            if edge['from'] not in adjacency:
                adjacency[edge['from']] = []
            adjacency[edge['from']].append(edge)
        
        source_nodes = [n['id'] for n in nodes if n['category'] in ['source', 'anomaly_source']]
        
        all_paths = []
        
        def dfs(current, node_path, edge_path, visited, depth):
            if depth > max_depth:
                return
            
            if len(node_path) >= 2:
                total_delay = sum([e.get('delay_samples', 0) for e in edge_path])
                avg_weight = float(np.mean([e.get('weight', 0) for e in edge_path])) if edge_path else 0.0
                
                all_paths.append({
                    'path': list(node_path),
                    'edges': list(edge_path),
                    'length': len(node_path) - 1,
                    'total_delay': int(total_delay),
                    'avg_weight': float(avg_weight),
                    'score': float(avg_weight / max(1, len(node_path) - 1))
                })
            
            if current in adjacency:
                for edge in adjacency[current]:
                    next_node = edge['to']
                    if next_node not in visited:
                        visited.add(next_node)
                        node_path.append(next_node)
                        edge_path.append(edge)
                        dfs(next_node, node_path, edge_path, visited, depth + 1)
                        edge_path.pop()
                        node_path.pop()
                        visited.remove(next_node)
        
        for source in source_nodes:
            dfs(source, [source], [], {source}, 0)
        
        all_paths.sort(key=lambda x: x['avg_weight'], reverse=True)
        
        return all_paths[:20]


propagation_service = PropagationAnalysisService()
