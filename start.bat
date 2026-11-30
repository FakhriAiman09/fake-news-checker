@echo off
cd /d "%~dp0"
start "Siasat backend" cmd /k "cd backend && call .venv\Scripts\activate.bat && python server.py"
start "Siasat frontend" cmd /k "cd frontend && npm run dev"
timeout /t 4 >nul
start http://localhost:5173
