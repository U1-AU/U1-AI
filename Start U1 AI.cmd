@echo off
setlocal
cd /d "%~dp0"
node -e "if(Number(process.versions.node.split('.')[0]) < 22) process.exit(1)"
if errorlevel 1 (
  echo Install Node.js 22 LTS or newer, then try again.
  pause
  exit /b 1
)
set "AETHER_DATA_DIR=%LOCALAPPDATA%\U1 AI\data"
if not exist "dist-server\server\index.js" goto build
if not exist "dist\index.html" goto build
if not exist "node_modules\express" goto build
goto run
:build
call npm ci
if errorlevel 1 goto failed
call npm run build
if errorlevel 1 goto failed
:run
set "U1_OPEN_BROWSER=1"
node dist-server/server/index.js
if errorlevel 1 goto failed
exit /b 0
:failed
echo U1 AI could not start. Check the error above.
pause
exit /b 1
