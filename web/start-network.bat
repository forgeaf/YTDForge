@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || (
 echo ERROR: Install Node.js 18 or newer.
 pause
 exit /b 1
)
node network-launch.js
if errorlevel 1 pause
endlocal
