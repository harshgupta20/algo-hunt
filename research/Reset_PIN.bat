@echo off
cd /d "%~dp0"
node reset_pin.js
node build.js
echo.
echo Done - reload the dashboard page.
pause
