# بناء AdShop 2.1.2 على ويندوز

المتطلبات:
1. Node.js 20 أو أحدث: https://nodejs.org
2. (اختياري للمثبّت) NSIS 3: https://nsis.sourceforge.io ثم أضف مجلده لـ PATH.

الطريقة السهلة: فك الضغط، ثم دبل كلك على `build.bat`.
- مع NSIS: يطلع المثبّت `dist\AdShop-Setup-2.1.2-x64.exe`.
- بدون NSIS: يطلع البرنامج جاهز في `dist\win-unpacked\AdShop.exe`.

للتشغيل مباشرة بدون بناء: `npm ci` ثم `npm start`.
