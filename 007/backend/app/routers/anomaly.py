from fastapi import APIRouter, HTTPException
from typing import List
from ..models.schemas import (
    AnomalyDetectionRequest, AnomalyDetectionResponse,
    DataGenerationRequest, DataGenerationResponse
)
from ..services.anomaly_service import anomaly_service, data_service

router = APIRouter()


@router.post("/detect", response_model=AnomalyDetectionResponse)
async def detect_anomalies(request: AnomalyDetectionRequest):
    try:
        result = anomaly_service.detect_anomalies(
            data=request.data,
            window_size=request.window_size,
            threshold=request.threshold,
            threshold_sigma=request.threshold_sigma,
            top_k=request.top_k,
            use_local_threshold=request.use_local_threshold,
            local_window_size=request.local_window_size,
            detrend=request.detrend,
            deseasonalize=request.deseasonalize,
            max_seasonal_period=request.max_seasonal_period,
            use_adaptive_norm=request.use_adaptive_norm,
            adaptive_window_size=request.adaptive_window_size
        )
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/generate", response_model=DataGenerationResponse)
async def generate_data(request: DataGenerationRequest):
    try:
        result = data_service.generate_multidimensional_timeseries(
            num_points=request.num_points,
            num_dimensions=request.num_dimensions,
            anomaly_count=request.anomaly_count,
            anomaly_length=request.anomaly_length,
            seed=request.seed
        )
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
