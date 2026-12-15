@echo off
rem Collects the day's NSE filings, deals and news before NSE's feeds roll over at midnight, then rebuilds the dashboard.
cd /d "%~dp0"
node corp.js >> data\refresh.log 2>&1
node build.js >> data\refresh.log 2>&1
