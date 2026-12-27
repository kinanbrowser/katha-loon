# بناء مثبت كذا لون يدويًا على ويندوز

المثبت يستبدل النسخة المثبتة القديمة، وبياناتك وإعداداتك محفوظة.

## المتطلبات
- Node.js LTS من https://nodejs.org
- Git من https://git-scm.com

## الخطوات
افتح PowerShell ونفّذ:

```powershell
git clone https://github.com/kinanbrowser/katha-loon.git
cd katha-loon
git checkout hark/profile-rounding-preview
npm install
npm run dist:win
```

المثبت يظهر في مجلد `dist` باسم `KTHA-LOON-2.1.2-win-x64.exe`. شغّله واختر مجلد التثبيت، وسيستبدل النسخة القديمة. عند إلغاء التثبيت لا تُحذف بياناتك.
