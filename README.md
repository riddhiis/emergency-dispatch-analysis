# Emergency Dispatch Response Analysis

A local emergency operations analytics application for synthetic historical dispatch data.

## Technology

- React, Vite, Recharts, React Router, Lucide
- Flask, Flask-CORS, Pandas, NumPy
- SQLite

## Run locally

### 1. Backend

```powershell
cd C:\Users\Admin\Documents\emergency-dispatch-analysis\backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python app.py
```

The API runs at http://localhost:5000.

### 2. Frontend

Open a second terminal:

```powershell
cd C:\Users\Admin\Documents\emergency-dispatch-analysis\frontend
npm.cmd install
npm.cmd run dev -- --host 0.0.0.0
```

Open http://localhost:5173.

## Included data

The application imports `backend/data/emergency_calls.csv`, copied from `emergency_historical_sample_2007_2026.csv`. The records are synthetic sample data and are not real emergency-service data.
