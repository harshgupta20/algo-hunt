@echo off
REM Opens the dashboard through a small local server so the "Refresh" button inside the page works.
cd /d "%~dp0"
start "Nifty 50 Universe server" /min node server.js
timeout /t 2 /nobreak >nul
start "" http://127.0.0.1:8765/
