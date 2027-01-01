@echo off
setlocal
cd /d "%~dp0"
set "npm_config_cache=%CD%\cache\npm"
set "ELECTRON_CACHE=%CD%\cache\electron"
set "ELECTRON_BUILDER_CACHE=%CD%\cache\electron-builder"
where npm >nul 2>nul || (
 echo Install Node.js 22+ for first-run Electron setup.
 pause
 exit /b 1
)
if not exist node_modules\.bin\electron.cmd (
 call npm install
 if errorlevel 1 (
  pause
  exit /b 1
 )
)
call npm start
if errorlevel 1 pause
endlocal
