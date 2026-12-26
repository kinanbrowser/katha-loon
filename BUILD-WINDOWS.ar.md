# بناء KTHA LOON 2.1.2 على ويندوز

المتطلبات:
1. Node.js 20 أو أحدث: https://nodejs.org
2. اتصال بالإنترنت (لتنزيل الحزم و Electron و NSIS مرة واحدة).

الطريقة السهلة: فك الضغط، ثم دبل كلك على `build.bat`.
- يطلع المثبّت `dist\KTHA-LOON-Setup-2.1.2-x64.exe`.
- وتطلع النسخة المحمولة `dist\KTHA-LOON-2.1.2-win-x64.zip` والمجلد `dist\win-unpacked` (وفيه `KTHA LOON.exe`).
- السكربت يستخدم NSIS إذا كان مثبتاً على الجهاز، وإلا يستخدم NSIS الموجود في مخزن electron-builder (يُنزّل تلقائياً عند أول بناء).

للتشغيل مباشرة بدون بناء: `npm ci` ثم `npm start`.
