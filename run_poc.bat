@echo off
chcp 65001 >nul
echo ====================================================
echo       AI Kiosk PoC Web Application Starter
echo ====================================================

set "PROJECT_ROOT=%~dp0"
cd /d "%PROJECT_ROOT%"

echo [1] Launching FastAPI Backend Server...
start "Backend Server" cmd /c ".\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 0.0.0.0 --port 8000"

echo [2] Waiting for backend initialization (3s)...
ping 127.0.0.1 -n 4 >nul

echo [3] Launching Chrome Browser in App Mode...
start chrome --app="http://localhost:8000/kiosk/" --start-maximized

echo Setup complete. Do not close the backend console window.
pause
