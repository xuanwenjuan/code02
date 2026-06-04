import axios from 'axios';

const API_BASE_URL = process.env.REACT_APP_API_URL || 'http://localhost:8001/api';

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 300000,
  headers: {
    'Content-Type': 'application/json',
  },
});

export const anomalyAPI = {
  detect: (data, windowSize = 100, threshold = null, topK = 10) =>
    api.post('/anomaly/detect', {
      data,
      window_size: windowSize,
      threshold,
      top_k: topK,
    }),

  generateData: (numPoints = 10000, numDimensions = 5, anomalyCount = 5, anomalyLength = 100, seed = 42) =>
    api.post('/anomaly/generate', {
      num_points: numPoints,
      num_dimensions: numDimensions,
      anomaly_count: anomalyCount,
      anomaly_length: anomalyLength,
      seed,
    }),
};

export const patternAPI = {
  findSimilar: (data, anomalyStart, anomalyEnd, windowSize = 100, topK = 5, excludeNearby = 200) =>
    api.post('/patterns/similar', {
      data,
      anomaly_start: anomalyStart,
      anomaly_end: anomalyEnd,
      window_size: windowSize,
      top_k: topK,
      exclude_nearby: excludeNearby,
    }),

  findMotifs: (data, windowSize = 100, topK = 3) =>
    api.post('/patterns/motifs', {
      data,
      window_size: windowSize,
      top_k: topK,
    }),
};

export const rootCauseAPI = {
  analyze: (multiDimData, anomalyStart, anomalyEnd, normalStart = null, normalEnd = null, topK = 3) =>
    api.post('/root-cause/analyze', {
      multi_dim_data: multiDimData,
      anomaly_start: anomalyStart,
      anomaly_end: anomalyEnd,
      normal_start: normalStart,
      normal_end: normalEnd,
      top_k: topK,
    }),

  analyzeCorrelation: (multiDimData, targetDimension, anomalyStart, anomalyEnd) =>
    api.post('/root-cause/correlation', {
      multi_dim_data: multiDimData,
      target_dimension: targetDimension,
      anomaly_start: anomalyStart,
      anomaly_end: anomalyEnd,
    }),
};

export const propagationAPI = {
  analyze: (multiDimData, anomalyRegions = null, maxLag = 50, correlationThreshold = 0.3, grangerThreshold = 0.3) =>
    api.post('/propagation/analyze', {
      multi_dim_data: multiDimData,
      anomaly_regions: anomalyRegions,
      max_lag: maxLag,
      correlation_threshold: correlationThreshold,
      granger_threshold: grangerThreshold,
    }),

  crossCorrelation: (series1, series2, maxLag = 50) =>
    api.post('/propagation/cross-correlation', {
      series1,
      series2,
      max_lag: maxLag,
    }),
};

export default api;
