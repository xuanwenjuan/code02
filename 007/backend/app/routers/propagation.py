from fastapi import APIRouter, HTTPException
from typing import Dict, Any, List
import numpy as np

from app.models.schemas import (
    PropagationRequest,
    PropagationResponse,
    CrossCorrelationRequest
)
from app.services.propagation_service import propagation_service

router = APIRouter(tags=["传播分析"])


@router.post("/analyze", response_model=PropagationResponse)
async def analyze_propagation(request: PropagationRequest):
    try:
        result = propagation_service.analyze_full_propagation(
            multi_dim_data=request.multi_dim_data,
            anomaly_regions=request.anomaly_regions,
            max_lag=request.max_lag,
            correlation_threshold=request.correlation_threshold,
            granger_threshold=request.granger_threshold
        )
        
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/cross-correlation")
async def cross_correlation(request: CrossCorrelationRequest):
    try:
        series1 = np.asarray(request.series1, dtype=np.float64)
        series2 = np.asarray(request.series2, dtype=np.float64)
        
        result = propagation_service.analyze_cross_correlation(
            series1, series2, request.max_lag
        )
        
        return {
            "success": True,
            **result
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/delay-heatmap")
async def get_delay_heatmap(
    dim1: str,
    dim2: str,
    data_source: str = "simulated"
):
    try:
        from app.services.anomaly_service import data_generation_service
        
        gen_result = data_generation_service.generate_multidimensional_timeseries(
            num_points=2000,
            num_dimensions=2,
            anomaly_count=3,
            anomaly_length=50,
            seed=42
        )
        
        series1 = np.asarray(gen_result['data']['metric_1'], dtype=np.float64)
        series2 = np.asarray(gen_result['data']['metric_2'], dtype=np.float64)
        
        series2 = np.roll(series2, 15)
        
        result = propagation_service.analyze_cross_correlation(
            series1, series2, max_lag=50
        )
        
        return {
            "success": True,
            "dimension1": dim1,
            "dimension2": dim2,
            "cross_correlation": result
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
