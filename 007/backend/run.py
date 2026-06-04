#!/usr/bin/env python
import sys
import os

base_dir = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, base_dir)

pkgs_dir = os.path.join(base_dir, 'pkgs')
if os.path.exists(pkgs_dir):
    sys.path.insert(0, pkgs_dir)

import uvicorn
from app.main import app

if __name__ == "__main__":
    uvicorn.run(
        "app.main:app",
        host="0.0.0.0",
        port=8001,
        reload=True
    )
