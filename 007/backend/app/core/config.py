from pydantic_settings import BaseSettings
from typing import Optional


class Settings(BaseSettings):
    APP_NAME: str = "时序异常检测系统"
    APP_VERSION: str = "1.0.0"
    DEBUG: bool = True

    INFLUXDB_URL: str = "http://localhost:8086"
    INFLUXDB_TOKEN: str = "your-token-here"
    INFLUXDB_ORG: str = "your-org"
    INFLUXDB_BUCKET: str = "metrics"
    USE_INFLUXDB: bool = False

    CORS_ORIGINS: list = ["http://localhost:3000", "http://localhost:8080"]

    class Config:
        env_file = ".env"


settings = Settings()
