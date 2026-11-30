@echo off
REM One-time setup for Siasat (Windows). Needs Python 3.10+ and Node 18+.
cd /d "%~dp0"
echo === Backend ===
cd backend
if not exist .venv ( py -m venv .venv || python -m venv .venv )
call .venv\Scripts\activate.bat
python -m pip install -q -r requirements.txt
if not exist .env ( copy .env.example .env >nul & echo Created backend\.env - open it and paste your ANTHROPIC_API_KEY )
cd ..
echo === Frontend ===
cd frontend
if not exist .env copy .env.example .env >nul
call npm install --no-audit --no-fund
cd ..
echo.
echo Done. 1) Put ANTHROPIC_API_KEY in backend\.env   2) Double-click start.bat
echo Optional: video-file transcription ^> backend\.venv\Scripts\pip install -r backend\requirements-whisper.txt
pause
