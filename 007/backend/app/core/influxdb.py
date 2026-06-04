from typing import Optional, List, Dict, Any
import numpy as np
from datetime import datetime, timedelta
from .config import settings


class InfluxDBService:
    _instance: Optional['InfluxDBService'] = None

    def __init__(self):
        self.client = None
        self.write_api = None
        self.query_api = None
        self._init_client()

    def _init_client(self):
        if settings.USE_INFLUXDB:
            try:
                from influxdb_client import InfluxDBClient, Point
                from influxdb_client.client.write_api import SYNCHRONOUS
                self._Point = Point
                self._SYNCHRONOUS = SYNCHRONOUS
                self.client = InfluxDBClient(
                    url=settings.INFLUXDB_URL,
                    token=settings.INFLUXDB_TOKEN,
                    org=settings.INFLUXDB_ORG
                )
                self.write_api = self.client.write_api(write_options=SYNCHRONOUS)
                self.query_api = self.client.query_api()
                print("InfluxDB connected successfully")
            except ImportError:
                print("InfluxDB client not installed, using memory storage")
                self.client = None
            except Exception as e:
                print(f"InfluxDB connection failed: {e}")
                self.client = None
        else:
            print("InfluxDB disabled, using memory storage")
            self.client = None

    @classmethod
    def get_instance(cls) -> 'InfluxDBService':
        if cls._instance is None:
            cls._instance = cls()
        return cls._instance

    def write_data(self, measurement: str, tags: Dict[str, str], 
                   fields: Dict[str, Any], time: Optional[datetime] = None):
        if not self.client or not hasattr(self, '_Point'):
            return
        point = self._Point(measurement)
        for k, v in tags.items():
            point = point.tag(k, v)
        for k, v in fields.items():
            point = point.field(k, v)
        if time:
            point = point.time(time)
        self.write_api.write(bucket=settings.INFLUXDB_BUCKET, record=point)

    def query_data(self, measurement: str, start_time: datetime, 
                   end_time: datetime, tags: Optional[Dict[str, str]] = None):
        if not self.client:
            return []
        
        try:
            import pandas as pd
            from pandas import concat as pd_concat
        except ImportError:
            return []
        
        tag_filter = ""
        if tags:
            tag_conditions = " and ".join([f'r["{k}"] == "{v}"' for k, v in tags.items()])
            tag_filter = f'|> filter(fn: (r) => {tag_conditions})'
        
        query = f'''
        from(bucket: "{settings.INFLUXDB_BUCKET}")
            |> range(start: {start_time.isoformat()}, stop: {end_time.isoformat()})
            |> filter(fn: (r) => r["_measurement"] == "{measurement}")
            {tag_filter}
            |> pivot(rowKey:["_time"], columnKey: ["_field"], valueColumn: "_value")
        '''
        
        result = self.query_api.query_data_frame(query)
        if isinstance(result, list):
            result = pd_concat(result) if result else pd.DataFrame()
        return result

    def close(self):
        if self.client:
            self.client.close()


influx_service = InfluxDBService.get_instance()
