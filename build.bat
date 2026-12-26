@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo [!] ثبّت Node.js 20 او احدث من https://nodejs.org ثم اعد التشغيل & pause & exit /b 1)
echo [1/3] تثبيت الحزم...
call npm ci || (pause & exit /b 1)
echo [2/3] الاختبارات...
call npm test || (pause & exit /b 1)
echo [3/3] بناء البرنامج والمثبّت...
call node scripts\build-win.js || (pause & exit /b 1)
echo تم. المثبّت في مجلد dist
pause
