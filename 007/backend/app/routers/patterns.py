from fastapi import APIRouter, HTTPException
from typing import List
from ..models.schemas import SimilarPatternRequest, SimilarPatternResponse
from ..services.pattern_service import pattern_service

router = APIRouter()


@router.post("/similar", response_model=SimilarPatternResponse)
async def find_similar_patterns(request: SimilarPatternRequest):
    try:
        if request.anomaly_start >= request.anomaly_end:
            raise HTTPException(
                status_code=400,
                detail="anomaly_start must be less than anomaly_end"
            )
        
        result = pattern_service.find_similar_patterns(
            data=request.data,
            anomaly_start=request.anomaly_start,
            anomaly_end=request.anomaly_end,
            window_size=request.window_size,
            top_k=request.top_k,
            exclude_nearby=request.exclude_nearby
        )
        return result
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/motifs")
async def find_motifs(
    data: List[float],
    window_size: int = 100,
    top_k: int = 3
):
    try:
        result = pattern_service.find_motifs(
            data=data,
            window_size=window_size,
            top_k=top_k
        )
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
