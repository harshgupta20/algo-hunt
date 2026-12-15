@echo off
REM One click: download latest data, re-run all research + scanner, rebuild and open the dashboard.
REM "Refresh_Dashboard.bat quiet" (used by the daily scheduled task) runs silently and logs to data\refresh.log.
cd /d "%~dp0"
if /i "%~1"=="quiet" (
  echo ===== %date% %time% ===== >> data\refresh.log
  call :steps >> data\refresh.log 2>&1
  exit /b %errorlevel%
)
call :steps || goto :fail
start "" "%~dp0dashboard.html"
exit /b 0

:steps
echo Downloading latest NIFTY / SENSEX data...
node fetch.js || exit /b 1
echo Running time-cycle research...
node analysis.js data/nifty50_daily.csv || exit /b 1
node framework.js || exit /b 1
echo Scanner: world markets, indices, sectors, themes and all liquid NSE stocks...
node topdown.js || exit /b 1
node events.js
node corp.js
node build.js || exit /b 1
exit /b 0

:fail
echo.
echo Something failed (check internet connection). Opening last saved dashboard.
if exist "%~dp0dashboard.html" start "" "%~dp0dashboard.html"
pause
