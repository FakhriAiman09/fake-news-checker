@echo off
REM Runs the accuracy benchmark with real API calls (costs money). Default: 3 claims.
REM More: run_benchmark.bat --limit 10    All: run_benchmark.bat --all
cd /d "%~dp0"
set ARGS=%*
if "%ARGS%"=="" set ARGS=--limit 3
if "%ARGS%"=="--all" set ARGS=
backend\.venv\Scripts\python.exe benchmark\run_benchmark.py %ARGS%
pause
