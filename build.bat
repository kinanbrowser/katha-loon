@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo [!] ثبّت Node.js 20 او احدث من https://nodejs.org ثم اعد التشغيل & pause & exit /b 1)
echo [1/3] تثبيت الحزم...
call npm ci || (pause & exit /b 1)
echo [2/3] الاختبارات...
call npm test || (pause & exit /b 1)
where makensis >nul 2>nul
if errorlevel 1 (
  echo [3/3] NSIS غير مثبت: سأبني نسخة بدون مثبّت في dist\win-unpacked
  call npx electron-builder --win dir --x64 --publish never || (pause & exit /b 1)
  echo تم. شغّل dist\win-unpacked\AdShop.exe
) else (
  echo [3/3] بناء المثبّت...
  call node scripts\build-win.js || (pause & exit /b 1)
  echo تم. المثبّت في مجلد dist
)
pause
