from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from .core.config import settings
from .routers import anomaly, patterns, root_cause, data, propagation

app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="大规模时序异常检测与根因定位系统（基于Matrix Profile）"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(anomaly.router, prefix="/api/anomaly", tags=["异常检测"])
app.include_router(patterns.router, prefix="/api/patterns", tags=["相似模式"])
app.include_router(root_cause.router, prefix="/api/root-cause", tags=["根因定位"])
app.include_router(data.router, prefix="/api/data", tags=["数据管理"])
app.include_router(propagation.router, prefix="/api/propagation", tags=["传播分析"])


@app.get("/")
async def root():
    return {
        "app": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "status": "running",
        "endpoints": {
            "anomaly_detection": "/api/anomaly/detect",
            "similar_patterns": "/api/patterns/similar",
            "root_cause": "/api/root-cause/analyze",
            "data_generation": "/api/data/generate",
            "propagation_analysis": "/api/propagation/analyze"
        }
    }


@app.get("/health")
async def health_check():
    return {"status": "healthy"}
