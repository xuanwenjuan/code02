from fastapi import APIRouter, HTTPException
from typing import Optional
from datetime import datetime, timedelta
from ..core.influxdb import influx_service

router = APIRouter()


@router.get("/list")
async def list_measurements():
    try:
        if not influx_service.client:
            return {
                "success": False,
                "message": "InfluxDB not connected",
                "measurements": []
            }
        
        query = '''
        import "influxdata/influxdb/schema"
        schema.measurements(bucket: "metrics")
        '''
        result = influx_service.query_api.query(query)
        measurements = [record.values["_value"] for table in result for record in table.records]
        
        return {
            "success": True,
            "measurements": measurements
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/query")
async def query_data(
    measurement: str,
    start_time: Optional[str] = None,
    end_time: Optional[str] = None,
    hours: int = 24
):
    try:
        if not influx_service.client:
            return {
                "success": False,
                "message": "InfluxDB not connected",
                "data": []
            }
        
        if end_time is None:
            end_dt = datetime.now()
        else:
            end_dt = datetime.fromisoformat(end_time)
        
        if start_time is None:
            start_dt = end_dt - timedelta(hours=hours)
        else:
            start_dt = datetime.fromisoformat(start_time)
        
        result = influx_service.query_data(measurement, start_dt, end_dt)
        
        if not result or (hasattr(result, 'empty') and result.empty):
            return {
                "success": True,
                "data": [],
                "count": 0
            }
        
        if hasattr(result, 'to_dict'):
            data = result.to_dict('records')
            return {
                "success": True,
                "data": data,
                "count": len(data),
                "columns": list(result.columns)
            }
        
        return {
            "success": True,
            "data": result,
            "count": len(result) if isinstance(result, list) else 0
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
