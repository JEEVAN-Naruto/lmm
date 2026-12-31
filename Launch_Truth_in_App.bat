@echo off
title Truth_in - Verify every label
cd /d "%~dp0"

echo ============================================================================
echo   Truth_in - LEGAL METROLOGY ^& FSSAI LABEL INSPECTION
echo ============================================================================

if not exist "dist\server.cjs" (
  if not exist "node_modules" (
    echo [0/2] Installing dependencies ^(first-time build setup^)...
    call npm install
  )
  echo [1/2] Building production offline application bundle...
  call npm run build
)

echo [2/2] Starting 100%% offline local application engine on http://localhost:3000 ...
netstat -ano | findstr /R /C:":3000 .*LISTENING" >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
  start "Truth_in Offline Server" /min cmd /c "cd /d ""%~dp0"" && set NODE_ENV=production&& set OFFLINE_MODE=true&& node dist\server.cjs"
  timeout /t 2 /nobreak >nul
) else (
  echo       Local server is already running on http://localhost:3000
)

:: Open in standalone frameless Desktop App Window (Edge or Chrome)
where msedge >nul 2>nul
if %ERRORLEVEL% EQU 0 (
  start "" msedge --app=http://localhost:3000
  exit /b 0
)

where chrome >nul 2>nul
if %ERRORLEVEL% EQU 0 (
  start "" chrome --app=http://localhost:3000
  exit /b 0
)

if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" (
  start "" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" --app=http://localhost:3000
  exit /b 0
)

if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" --app=http://localhost:3000
  exit /b 0
)

start "" http://localhost:3000
