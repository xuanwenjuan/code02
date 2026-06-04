from fastapi import APIRouter, HTTPException
from typing import List, Dict
from ..models.schemas import RootCauseRequest, RootCauseResponse
from ..services.root_cause_service import root_cause_service

router = APIRouter()


@router.post("/analyze", response_model=RootCauseResponse)
async def analyze_root_cause(request: RootCauseRequest):
    try:
        if request.anomaly_start >= request.anomaly_end:
            raise HTTPException(
                status_code=400,
                detail="anomaly_start must be less than anomaly_end"
            )
        
        if request.normal_start is not None and request.normal_end is not None:
            if request.normal_start >= request.normal_end:
                raise HTTPException(
                    status_code=400,
                    detail="normal_start must be less than normal_end"
                )
        
        result = root_cause_service.analyze_root_cause(
            multi_dim_data=request.multi_dim_data,
            anomaly_start=request.anomaly_start,
            anomaly_end=request.anomaly_end,
            normal_start=request.normal_start,
            normal_end=request.normal_end,
            top_k=request.top_k
        )
        return result
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/correlation")
async def analyze_correlation(
    multi_dim_data: Dict[str, List[float]],
    target_dimension: str,
    anomaly_start: int,
    anomaly_end: int
):
    try:
        if anomaly_start >= anomaly_end:
            raise HTTPException(
                status_code=400,
                detail="anomaly_start must be less than anomaly_end"
            )
        
        if target_dimension not in multi_dim_data:
            raise HTTPException(
                status_code=400,
                detail=f"target_dimension '{target_dimension}' not found in data"
            )
        
        result = root_cause_service.analyze_dimension_correlation(
            multi_dim_data=multi_dim_data,
            target_dimension=target_dimension,
            anomaly_start=anomaly_start,
            anomaly_end=anomaly_end
        )
        return result
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
