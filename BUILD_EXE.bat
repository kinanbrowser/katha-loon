@echo off
chcp 65001 >nul
title KTHA LOON - Build
cd /d "%~dp0"
echo Building KTHA LOON: portable + installer...
where node >nul 2>nul || (echo Node.js not found. Install LTS from https://nodejs.org & pause & exit /b 1)
if not exist node_modules (
  echo Installing dependencies...
  call npm install || (echo npm install failed & pause & exit /b 1)
)
call npx electron-builder --win nsis portable --x64
if errorlevel 1 (echo Build failed & pause & exit /b 1)
echo.
echo Done. Files are in the dist folder:
dir /b dist\*.exe
start "" "%~dp0dist"
pause
