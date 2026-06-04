import sys
import os
base_dir = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, base_dir)
pkgs_dir = os.path.join(base_dir, 'pkgs')
if os.path.exists(pkgs_dir):
    sys.path.insert(0, pkgs_dir)

print('Testing imports...')
import numpy as np
print('numpy:', np.__version__)
import pandas as pd
print('pandas:', pd.__version__)
import scipy
print('scipy:', scipy.__version__)
from fastapi import FastAPI
print('fastapi: OK')
import pydantic
print('pydantic:', pydantic.__version__)
import sklearn
print('sklearn:', sklearn.__version__)

print('\nTesting Matrix Profile...')
from app.services.matrix_profile import MatrixProfile

np.random.seed(42)
n = 1000
t = np.arange(n)
data = 5 * np.sin(2 * np.pi * t / 100) + np.random.randn(n) * 0.5
data[400:450] += 8

mp = MatrixProfile(window_size=30)
matrix_profile, profile_index, anomalies, threshold = mp.find_anomalies(data, top_k=5)
print(f'Matrix Profile length: {len(matrix_profile)}')
print(f'Threshold: {threshold:.4f}')
print(f'Anomalies found: {len(anomalies)}')
for a in anomalies[:3]:
    print(f'  Index {a["index"]}: MP={a["matrix_profile_value"]:.4f}')

print('\nTesting Data Generation...')
from app.services.anomaly_service import DataGenerationService
result = DataGenerationService.generate_multidimensional_timeseries(
    num_points=2000,
    num_dimensions=3,
    anomaly_count=2,
    anomaly_length=50,
    seed=42
)
print(f'Generated {result["num_points"]} points, {result["num_dimensions"]} dimensions')
print(f'Anomaly regions: {len(result["anomaly_regions"])}')

print('\nTesting Root Cause Analysis...')
from app.services.root_cause_service import RootCauseAnalysisService
rc_result = RootCauseAnalysisService.analyze_root_cause(
    multi_dim_data=result['data'],
    anomaly_start=result['anomaly_regions'][0]['start'],
    anomaly_end=result['anomaly_regions'][0]['end'],
    top_k=3
)
print(f'Root causes found: {len(rc_result["root_causes"])}')
for i, cause in enumerate(rc_result['root_causes']):
    print(f'  #{i+1} {cause["dimension"]}: score={cause["difference_score"]:.4f}')

print('\nTesting Pattern Matching...')
from app.services.pattern_service import PatternMatchingService
first_dim = list(result['data'].keys())[0]
pattern_result = PatternMatchingService.find_similar_patterns(
    data=result['data'][first_dim],
    anomaly_start=result['anomaly_regions'][0]['start'],
    anomaly_end=result['anomaly_regions'][0]['end'],
    window_size=30,
    top_k=3,
    exclude_nearby=100
)
print(f'Similar patterns found: {len(pattern_result["similar_patterns"])}')

print('\n' + '=' * 60)
print('All backend tests passed!')
print('=' * 60)
