@echo off
echo ===================================================
echo Starting TruthLens Full-Stack Environment
echo ===================================================

echo [1/3] Starting Python FastAPI Microservice (Port 8000)...
start "TruthLens Python AI (Port 8000)" cmd /k "cd /d d:\myproject\nighthawksgenai\nighthawks\backend\fake_python && .venv\Scripts\python.exe -m uvicorn api:app --port 8000 --reload"

echo [2/3] Starting Node.js Express Backend (Port 4000)...
start "TruthLens Node Backend (Port 4000)" cmd /k "cd /d d:\myproject\nighthawksgenai\nighthawks\backend && npm run dev"

echo [3/3] Starting React Vite Frontend...
start "TruthLens React Frontend" cmd /k "cd /d d:\myproject\nighthawksgenai\nighthawks\frontend && npm run dev"

echo.
echo All services launched!
echo - Frontend: http://localhost:5173 or http://localhost:5174
echo - Node Backend: http://localhost:4000
echo - Python AI API: http://127.0.0.1:8000
echo ===================================================
