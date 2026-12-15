@echo off
chcp 65001 >nul
cd /d "%~dp0"
title AI Trend Factory - Kostenloser Reel Worker
where py >nul 2>nul
if errorlevel 1 (
 echo Python 3 wurde nicht gefunden. Bitte Python 3.11 von https://www.python.org/downloads/windows/ installieren.
 echo Beim Setup unbedingt "Add Python to PATH" aktivieren.
 pause
 exit /b 1
)
if not exist .venv\Scripts\python.exe py -3 -m venv .venv
call .venv\Scripts\activate.bat
python -m pip install --upgrade pip
pip install -r requirements.txt
if errorlevel 1 (echo Installation fehlgeschlagen. & pause & exit /b 1)
echo.
echo Worker laeuft unter http://127.0.0.1:8765
 echo Dieses Fenster offen lassen, solange Reels erstellt werden.
python -m uvicorn worker:app --host 127.0.0.1 --port 8765
pause
