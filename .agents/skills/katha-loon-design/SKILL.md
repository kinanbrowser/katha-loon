---
name: katha-loon-design
description: نظام تصميم KTHA LOON المنقول من next-shadcn-dashboard-starter — السمات الثلاث المختارة (زمردي/طيني/أحادي — قيم WhatsApp/Claude/Vercel من الستارتر حرفيًا، والأسماء المعروضة وصفية لا أسماء مواقع) + سمة كذا لون الافتراضية، الدارك مود، خريطة التوكنز، أنماط الأزرار والمكونات، وكتالوج قدرات الستارتر غير المركّبة للاستخدام لاحقًا. اقرأها قبل أي تعديل على واجهة البرنامج أو ألوانه.
---

# KTHA LOON — مهارة/مرجع نظام التصميم

برنامج سطح مكتب Electron (عربي RTL افتراضيًا + إنجليزي، فاتح/داكن) لإدارة مطبعة
دعاية وإعلان. الواجهة Vanilla ES modules بدون إطار، ولا اتصال بالإنترنت وقت التشغيل:
الخطوط والأيقونات وكل الأصول مضمّنة. الشكل منقول من
[Kiranism/next-shadcn-dashboard-starter](https://github.com/Kiranism/next-shadcn-dashboard-starter)
(MIT — الإسناد في `THIRD_PARTY_NOTICES.md`) كقيم وتوكنز وأنماط، **لا** ككود React/Next.

> **قاعدة ثابتة من سامي:** كل تعديل يطلبه يُعمَّم على البرنامج كله، لا على
> الموضع المعروض في اللقطة فقط («في كل البرنامج التعديلات اللي اطلبها
> تكون معممه لكل البرنامج»). قبل التسليم دقّق كل المواضع المشابهة.

## قواعد لا تُكسر (قرارات المالك)

1. **الخطوط ثابتة**: Cairo (SIL OFL 1.1, OFL-Cairo.txt) المضمّن (`src/renderer/fonts/`)، لا خطوط
   السمات من الستارتر ولا أي خط خارجي.
2. **الحسابات والمنطق لا تُلمس** عند تغيير الشكل: لا تعديل على `src/core/`
   (محاسبة/قيود/مستندات) ولا IPC ولا البيانات. الاستثناء الوحيد المعروف:
   قائمة تفضيلات المستخدم في `savePrefs` (`src/core/masters.js`).
3. **لا ألوان صريحة خارج التوكنز** في واجهة البرنامج أو المطبوعات: كل لون عبر
   `var(--…)` (وفي الطباعة `--p-*` من `printTheme`). الاستثناءات المقصودة:
   ألوان الشعار CMYK نفسها، زر إغلاق النافذة الأحمر (Windows)، QR أسود/أبيض
   (قابلية المسح)، الطباعة الحرارية أسود فقط (طابعة حرارية)، خلفيات معاينة
   الصفحات/QR البيضاء، وختم «ملغي/مسودة» الأحمر الشفاف.
4. **RTL أولًا**: خصائص منطقية (`inset-inline-start`, `margin-inline`) لا `left/right`.
5. السمات المعروضة للمستخدم **ثلاث فقط** بأسماء وصفية: **زمردي** (`whatsapp`) · **طيني** (`claude`) · **أحادي** (`vercel`) + الافتراضية
   «كذا لون». بقية سمات الستارتر موثّقة أسفل كمرجع، لا تُعرض إلا بطلب المالك.
6. **لا طبقة لون تمييز فوق السمات** (قرار المالك بعد معاينة مرفوضة): الأزرار
   والنشط والروابط وحلقات التركيز تستخدم `--primary` الخاص بالسمة نفسها كما
   في الستارتر. ألوان شعار CMYK تبقى في علامة الشعار فقط ولمسات الهوية
   الافتراضية الصغيرة. لا تُعد إدخال منتقي لون تمييز.

## كيف تعمل السمات والدارك مود

محوران مستقلان على عنصر `<html>` تنطبق على **كل الأسطح**: شاشة الدخول
ومعالج الإعداد وقفل الشاشة واللوحة الجانبية وكل الصفحات والحوارات والقوائم
والتنبيهات ومعاينة الطباعة والمطبوعات. تُحفظ في **الإعدادات العامة**
(`settings.palette`، تحقق في `src/main/api/settings.js`
و`methods/session.js` مثل مفتاح `theme`) فتظهر من أول شاشة قبل الدخول،
وتُحفظ أيضًا في تفضيلات المستخدم (`users.prefs` عبر `app.userPrefs`)؛
تفضيل المستخدم يقدَّم بعد الدخول، والتغيير من الإعدادات يزامن الاثنين
حتى لا تختلف شاشة الدخول عن الداخل. عند الإقلاع يمرّر `main.js` القيم
`?t=&p=` ويطبّقها `theme-boot.js` قبل تحميل التطبيق (بلا وميض).

| المحور | السمة | القيم | أين تُختار |
|---|---|---|---|
| السمة (palette) | `data-palette` | `katha-loon` (افتراضي) · `whatsapp` · `claude` · `vercel` | الإعدادات ← المظهر: بطاقات مرسومة بألوان كل سمة + قائمة في إعدادات المستخدم |
| الوضع | `data-theme` | `light` · `dark` (و`system` يُحسم قبل التطبيق) | زر الشمس/القمر في الشريط العلوي وقائمة المستخدم + مقطع فاتح/داكن/حسب النظام في الإعدادات |

- تعريفات السمات: `src/renderer/css/palettes.css` (قيم OKLCH من ملفات الستارتر
  `src/styles/themes/*.css` مُسقطة على توكنز هذا البرنامج، فاتح وداكن لكل سمة).
- قائمة السمات وألوان معاينة البطاقات: `src/renderer/js/lib/palettes.js`
  (`PALETTES`, `isPalette`).
- التحقق في الخادم: `PALETTES` في `src/core/masters.js` — قيمة غير
  معروفة تُرفض (`INVALID_CHOICE`) ولا تُحفظ.
- الطباعة: `printTheme(settings)` في `src/core/print.js` يشتق هوية الورق من
  أساسي السمة المختارة (ترويسات وجداول وخطوط وإجماليات)، بخلفيات فاتحة
  دائمًا حتى في الدارك مود. لون مصمم الطباعة (`print.accent`، ميزة طباعة
  سابقة مستقلة) يقدَّم إن عيّنه المستخدم.

## خريطة التوكنز (الستارتر ← هذا البرنامج)

التوكنز الأساسية في `src/renderer/css/tokens.css`، والمكونات في `css/app.css`
و`css/v2.css`. عند إضافة سمة جديدة اسقط قيم الستارتر هكذا:

| الستارتر | هنا | | الستارتر | هنا |
|---|---|---|---|---|
| `--background` | `--bg` | | `--primary` | `--accent` |
| `--card` | `--surface` | | `--primary-foreground` | `--accent-fg` |
| `--muted` | `--surface-2` / `--neutral-soft` | | `--accent` | `--accent-soft` / `--surface-3` |
| `--foreground` | `--text` | | `--accent-foreground` | `--accent-text` |
| `--muted-foreground` | `--text-3` | | `--destructive` | `--danger` (+`-soft` بمزج 12%) |
| `--border` | `--border` | | `--ring` | `--focus` (حلقة 3px بمزج 45%) |
| `--input` | `--border-strong` | | `--chart-1..4` | `--chart-a..d` |
| `--sidebar` | `--sidebar-bg` | | `--sidebar-accent` | `--sidebar-accent` (hover + النشط) |
| `--sidebar-foreground` | `--sidebar-fg` | | `--sidebar-accent-foreground` | `--sidebar-accent-fg` |
| `--sidebar-primary` | `--sidebar-primary` (+`-fg`) | | `--sidebar-ring` | `--sidebar-ring` |
| `--secondary` | `--secondary` (+`-fg`) | | `--popover` | `--popover` (+`-fg`) |
| `--chart-5` | `--chart-e` | | `--destructive-foreground` | `--danger-fg` |
| `--sidebar-border` | `--sidebar-border` | | `--radius` | `--r-md` وتدرّج حوله (`-sm/-lg/-xl`) |
| `--shadow-sm/md/lg` | `--shadow-1/2/3` | | `--font-*` | **يُتجاهل** (القاعدة 1) |

ألوان دلالية ثابتة عبر السمات (قابلة للقراءة في الوضعين): `--success/--warning/--info`
ومشتقات `-soft`. `--text-2` يُشتق بـ`color-mix` من النص، و`--accent-hover`
هو `primary/90` كما في زر shadcn (`hover:bg-primary/90`).

## الأزرار والمكونات (نمط shadcn الاحترافي)

نظام واحد في `css/app.css` — لا تنشئ أزرارًا بأسلوب محلي في الصفحات:

- الأنواع: `.btn-primary` (أساسي السمة) · `.btn-secondary` و`.btn-outline` (سطح + حد) ·
  `.btn-ghost` · `.btn-danger` (و`.solid` للمدمّر المؤكد) · `.btn-link` · `.btn-icon`.
- الأحجام: الافتراضي `--control-h` ‏(40px) · `.btn-sm` ‏(32px) · `.btn-lg` ‏(44px) ·
  `.btn-block` للعرض الكامل. الحواف `--r-sm` وتتغيّر مع سمة `--radius`.
- الحالات: hover عبر `--accent-hover` (primary/90) و`--accent-soft`، ضغط `translateY(1px)`،
  تركيز `:focus-visible` بحلقة `--focus`، معطّل/مشغول شفافية 55% + `.spin` للتحميل.
- البناء في الكود: `btn(label, { kind, icon, act, size })` من `js/lib/ui.js`،
  مثال: `btn(t('common.save'), { kind: 'primary', icon: 'save', type: 'submit' })`.
- بقية المكونات بنفس التوكنز: `.card` (+`.card-h/.card-b`)، `.input/.select`،
  `.seg` (مقطع اختيار)، `.chip` (حالات دلالية)، `.badge-n`، جداول `.tbl`،
  قوائم `.menu`، نوافذ/أدراج، تنبيهات toast، لوحة جانبية `.sidebar` + `.nav a.on`
  (خلفية `--sidebar-accent` ونص `--sidebar-accent-fg` ووزن 500، كما في الستارتر)، شريط علوي `.topbar` وبحث Ctrl+K.
- بطاقات اختيار السمة `.pal-card` في `css/palettes.css`.

## سمات الستارتر غير المعروضة (مرجع لاحق)

موجودة في الستارتر `src/styles/themes/` ولم يخترها المالك للواجهة الآن:
Discord (بنفسجي) · Supabase (أخضر) · Mono (رمادي حاد الحواف) · Notebook ·
Light Green · Zen (بيج دافئ) · Astro Vista (برتقالي/أزرق).
لإضافة أيٍّ منها لاحقًا: انسخ قيم ملفها، اسقطها بخريطة التوكنز أعلاه في
`css/palettes.css` (فاتح + `[data-theme="dark"]`)، أضفها إلى `PALETTES` في
`js/lib/palettes.js` وإلى قائمة التحقق في `src/core/masters.js`، وحدّث
`test/palettes.test.js`. لا حاجة لأي تغيير آخر — البطاقة تُرسم تلقائيًا.

## كتالوج قدرات الستارتر غير المركّبة (مرجع لاحق)

أشياء في الستارتر لا تنفع البرنامج الآن فلم تُركّب، موثّقة هنا حتى يجدها من يكمل.
المصدر: https://github.com/Kiranism/next-shadcn-dashboard-starter (MIT).
تنبيه: البرنامج Electron دون إنترنت وبياناته محلية؛ أي قدرة تحتاج خادمًا/حسابًا
خارجيًا تحتاج قرار مالك قبل تركيبها.

| القدرة | مصدرها في الستارتر | متى قد تُستخدم هنا |
|---|---|---|
| مصادقة ومنظمات وفوترة Clerk | `src/features/auth`, `docs/clerk_setup.md` | لو صار للبرنامج نسخة سحابية متعددة المنشآت (الحالي: مستخدمون محليون وصلاحيات داخلية) |
| تتبع أخطاء Sentry | `src/instrumentation*.ts` | لو أُتيح إرسال تقارير أعطال بموافقة المالك |
| لوحة Kanban بالسحب | `src/features/kanban` | عرض أوامر العمل كأعمدة حالة بالسحب والإفلات |
| محادثة ودردشة AI | `src/features/chat`, `src/features/ai-chat` | مراسلة داخلية أو مساعد داخل البرنامج |
| إشعارات | `src/features/notifications` | تنبيهات استحقاق/مخزون منخفض داخل البرنامج |
| جداول بيانات متقدمة (TanStack Table) | `src/components/data-table` | البرنامج يستخدم TanStack أصلًا في `js/lib/grid.js`؛ مرجع لأنماط فرز/أعمدة/تثبيت إضافية |
| نماذج TanStack Form + Zod | `src/components/forms`, `docs/forms.md` | مرجع لأنماط حقول وتحقق، لا تركيب مباشر (الواجهة Vanilla) |
| بحث أوامر kbar | `src/components/kbar` | البرنامج عنده لوحة أوامر Ctrl+K؛ مرجع لتحسيناتها |
| رفع ملفات | `src/components/file-uploader.tsx` | مرفقات أوامر العمل (موجودة) — مرجع لتجربة سحب وإفلات أغنى |
| صفحات حالات فارغة/خطأ | `src/components/status-states.tsx` | توحيد الحالات الفارغة في الصفحات |
| RBAC للتنقّل | `src/config/nav-config.ts`, `docs/nav-rbac.md` | البرنامج عنده صلاحيات؛ مرجع لتنظيم مجموعات التنقّل |
| React Query / nuqs (حالة URL) | `src/features/react-query-demo` | لا ينطبق (لا خادم)؛ مرجع مفاهيمي فقط |
| Docker / نشر Vercel | `Dockerfile*`, `docs/deployment.md` | لو ظهرت نسخة ويب لاحقًا |

## التحقق قبل التسليم

- `npm test` كاملًا (يشمل تطابق ar/en في i18n واختبار `test/palettes.test.js`).
- أي مفتاح i18n جديد يُضاف للغتين معًا.
- معاينة بصرية: كل سمة × فاتح/داكن، ولوحة جانبية وبطاقات وأزرار
  وجدول ومدخلات — قبل الرفع، ولا دمج دون قرار المالك.

## اللوحة الجانبية والأيقونات

- الأقسام مجموعات **فتح/طي فقط** (accordion): ترويسة بأيقونة المجموعة واسمها وسهم
  ونقطة تنبيه عند وجود شارة داخلها وهي مطوية، وعناصر فرعية مزاحة على خط عمودي
  رابط بلا أيقونات، والعنصر النشط كما في شريط الستارتر الجانبي: خلفية
  `--sidebar-accent` ونص `--sidebar-accent-fg` (لا حبة ممتلئة بالأساسي).
  ارتفاع العنصر 32px والفرعي 28px وحواف `--r-md`. حالة الفتح محفوظة (`nav.closed`)
  والطي الكلي لأيقونات مع قائمة منبثقة يبقى. لا صفحات وسيطة للأقسام.
  البنية: `js/nav.js` (المجموعات والعناصر) + `renderShell` في `js/app.js` +
  قسم «sidebar accordion» في `css/v2.css`.
- الأيقونات مجموعة واحدة: Lucide مضمّنة في `js/lib/icons.js` فقط (شبكة 24،
  سماكة `--icon-stroke` ‏1.75، زوايا دائرية، أحجام `--ic-sm/md/lg`)، وتُستدعى
  بـ`ic('name')`. لا SVG مبعثر في الصفحات ولا أيقونة بمعنى مكرر بشكل مختلف،
  وأيقونة المجموعة لا تكرر أيقونة أحد عناصرها. لإضافة أيقونة: أضف بياناتها
  واسم Lucide في `icons.js` فقط، واحذف ما لا يُستخدم.

## تقسيم الكود وحدود البيانات والربط

المشروع سيتوسع لاحقًا بقاعدة بيانات وربط (مزامنة/سحابة/خدمات)، فالحدود صريحة:

| الطبقة | أين تعيش | القاعدة |
|---|---|---|
| التوكنز والسمات | `css/tokens.css` (الأساس) + `css/palettes.css` (السمات وبطاقات الاختيار) | تعريف واحد لكل توكن؛ لا ألوان في الصفحات |
| قائمة السمات | `js/lib/palettes.js` | مصدر الواجهة الوحيد؛ التحقق المقابل في `src/core/masters.js` و`src/main/api/settings.js` |
| المكونات | `css/app.css` + `css/v2.css` وبنّاؤوها في `js/lib/ui.js` | نمط واحد لكل مكوّن، بلا نسخ محلية في الصفحات |
| اللوحة الجانبية | `js/nav.js` + `renderShell` في `js/app.js` | التنقّل بيانات وصفية فقط، لا منطق أعمال |
| الأيقونات | `js/lib/icons.js` | مجموعة واحدة مضمّنة، لا تحميل خارجي |
| إعدادات المظهر | الإعدادات العامة + تفضيلات المستخدم عبر `app.prefs`/`app.userPrefs` فقط | تمر عبر طبقة الإعدادات الحالية فتنتقل مع أي ربط لاحق دون إعادة كتابة |
| البيانات والمحاسبة والربط | `src/core/` و`src/main/` | التصميم لا يعرفها ولا يرتبط بها؛ الواجهة تطلب عبر IPC الحالي فقط |
| الطباعة | `src/core/print.js` + `print2.js` و`printTheme` | هوية الورق من إعدادات المظهر العامة، بلا منطق بيانات جديد |

ما استُبعد (سمات غير مختارة، طبقة لون التمييز الملغاة، قدرات ستارتر غير مركّبة) يعيش
**توثيقًا هنا فقط** — لا كود معطّل ولا بقايا في الواجهة. عند إضافة سمة أو
أيقونة أو مكوّن: موضع واحد واضح أعلاه، وحذف ما يستبدله في نفس التغيير.

## تأثيرات المكونات (مطابقة الستارتر، تدقيق 2026-12-27)

القاعدة: كل حالة من ملفات `starter/src/components/ui/*.tsx` نفسها، لا اجتهاد محلي.

- **الأزرار** (`button.tsx`): ارتفاع 32 (صغير 28، كبير 36)، حشو أفقي 10، فجوة 6،
  خط 14 وزن 500، حواف `--r-lg`، أيقونة 16. الأساسي hover = ‏primary/80،
  الثانوي hover = مزج secondary مع النص 5%، outline/ghost hover = ‏muted،
  destructive = ‏danger/10 وhover ‏/20 (داكن /20 و/30)، link خط سفلي عند
  hover فقط بإزاحة 4. ضغط `translateY(1px)` عدا أزرار القوائم
  (`aria-haspopup`)، معطّل شفافية 50% بلا أحداث، انتقال `all 150ms`.
- **التحديد/التركيز**: حلقة 3px بلون `--ring` بمزج 50% + حدّ `--ring`
  (`focus-visible:border-ring ring-3 ring-ring/50`) على الأزرار والمدخلات
  والبحث والمقاطع والتبويبات والمفتاح وخانة الاختيار. غير الصالح:
  حدّ destructive وحلقة destructive/20 (داكن: حدّ /50 وحلقة /40) عبر
  `aria-invalid="true"` (تضعه `showError` في `ui.js`) وكلاس `has-error`.
- **البحث** (`search-input.tsx`): زر بارتفاع 32، خلفية card (داكن input/30)،
  hover حدّ foreground/20 ونص foreground، تركيز بالحلقة أعلاه، و`Kbd`
  بخلفية muted ارتفاع 20. لوحة الأوامر Ctrl+K: عنصر محدد بخلفية accent.
- **المدخلات**: حدّ input، خلفية شفافة (داكن input/30)، placeholder بلون
  muted-foreground، معطّل خلفية input/50 وشفافية 50%. خانة اختيار وراديو
  16px، المفتاح 32×18.4 وإبهام 16.
- **القوائم والحوارات والتقويم**: سطح popover، حشو 4، حواف `--r-lg`،
  حلقة foreground/10 وظل، دخول fade+zoom-95+انزلاق 8px خلال 100ms؛
  عنصر القائمة حشو 6/8 وhover/focus بخلفية accent. الحوار: خلفية
  black/10 مع blur خفيف، محتوى zoom-95، تذييل muted/50. التقويم منتقٍ
  منبثق خاص بالبرنامج (ميلادي/هجري، اختصارات فترة) بنفس سطح popover؛
  اليوم الحالي نقطة، المحدد primary، تركيز اليوم بالحلقة.
- **الجداول**: صف hover ‏muted/50 لكل الصفوف، المحدد muted، ترويسة
  ارتفاع 40 وزن 500، خلية حشو 8. الشارة ارتفاع 20. الهيكل
  `animate-pulse` بخلفية muted. أشرطة التمرير رفيعة بلون border وhover
  muted-foreground. تبديل السمة/الوضع بموجة view-transition الدائرية
  (0.4s) كما في `globals.css`، وتُلغى مع تقليل الحركة.
- **شبكة المسافات**: مضاعفات 4px فقط (4/8/12/16/24). محتوى الصفحة حشو
  12 جانبيًا، فجوات البطاقات والداشبورد 16، الكانبان 12 وبطاقاته 8،
  شريط الأدوات حشو 12/16 وفجوة 8، عنوان الصفحة هامش سفلي 16. لا عناصر
  تتمدد بلا حد: `min-width:0` في الشبكات، نصوص القوائم `nowrap`،
  والأرقام tabular محاذاة لنهاية العمود.
- **الكانبان والسحب** (`js/lib/dnd.js` واحد للكانبان والداشبورد والفواتير):
  شبح مرفوع بظل وميلان خفيف، placeholder بنفس حجم البطاقة، FLIP للجيران،
  تمرير تلقائي عمودي وأفقي عند الحواف بسرعة متدرجة، Esc/pointercancel
  يعيد البطاقة لمكانها بحركة، لوحة مفاتيح (مسافة للإمساك، أسهم، Esc)،
  لمس عبر pointer events. `canDrop(to, el)` يمنع الإفلات بصريًا (أحمر)
  وفعليًا مع سبب يُنطق لقارئ الشاشة. أوامر العمل: الحالات الخمس الحقيقية
  (جديد/تصميم/طباعة/تركيب/تم التسليم) والإفلات يمر بـ`wo.move` بصلاحياته؛
  لا انتقالات ممنوعة بين الأعمدة في المنطق الحالي عدا الملغي (ليس عمودًا).
  بطاقات الكانبان والداشبورد تُسحب من أي مكان فيها (بلا نقاط/مقبض؛
  طلب سامي 2026-12-27) ومؤشر grab/grabbing، والعناصر التفاعلية داخلها
  (أزرار/روابط/مدخلات) تبقى قابلة للنقر لأن `dnd.js` يتجاهلها. مقبض
  `.grip` باقٍ فقط لأسطر الفواتير والقيود داخل الجداول.
- **قائمة الإعدادات الداخلية** (`.set-nav`): مقاييس قائمة shadcn الجانبية —
  صف 32px نص sm، عنوان مجموعة 28px يظهر لكل مجموعة (محاذاة واحدة)،
  النشط accent-soft، hover مثل النشط، تركيز بالحلقة. أزرار أقسام
  الإعدادات كلها من `btn()` الموحد.
- **مسار أمر العمل**: المراحل (`.pipeline`) مسار عمودي منسق: صف 40px،
  نقطة 22px بعلامة صح للمنجز والحالي، موصّل عمودي ملوّن حتى الحالي،
  الحالي بخلفية accent-soft. سجل الحالات (`.ht`) عقد متساوية العرض على
  خط تقدم ملوّن حتى العقدة الحالية، تمرير أفقي مع تلاشي الحواف.
- **اللغة حروف لا أيقونة**: زر الشريط العلوي يعرض لغة التبديل حروفًا
  (EN في العربي، ع في الإنجليزي)؛ أيقونة globe باقية في لوحة الأوامر
  وقائمة المستخدم فقط.
- **أكورديون اللوحة الجانبية**: قسم رئيسي واحد مفتوح فقط — فتح قسم يطوي
  السابق، ومجموعة الصفحة الحالية تبقى مفتوحة عند التنقل (`route()`
  يزامنها)، حركة ارتفاع ناعمة، والحالة في `nav.open` (لا `nav.closed`).
- **اختلافات مقصودة باقية**: لا ترقيم صفحات (قوائم طويلة تُمرّر)، التلميح
  بلا سهم، تحديد النص بلون accent-soft، منتقي التاريخ خاص لا أصلي،
  الطباعة ورق فاتح دائمًا، الخط Cairo (SIL OFL 1.1, OFL-Cairo.txt) ثابت.

## جولة 2026-12-27 (ملاحظات تجربة ويندوز)

- أسماء السمات المعروضة وصفية فقط (زمردي/طيني/أحادي، وبالإنجليزية
  Emerald/Clay/Mono عبر `paletteName` في `js/lib/palettes.js`)؛ المعرفات
  الداخلية `whatsapp/claude/vercel` ثابتة حتى لا تنكسر التفضيلات المحفوظة،
  والإسناد في `THIRD_PARTY_NOTICES.md` يبقى كما هو.
- البحث في الشريط العلوي زرّ مقصود التصميم: يفتح لوحة الأوامر
  (command palette) بالنقر أو Ctrl+K، وبحث الصفحات/الجداول حقول
  كتابة مباشرة داخل أشرطة أدواتها.
- التلميحات كلها بسطح popover وحدّ ملوّن بأساسي السمة المختارة.
- تلميح الرسوم البيانية منقول من `ChartTooltipContent` في الستارتر
  (مؤشر `dashed`): سطح popover مستدير، عنوان الفئة، صف لكل سلسلة
  بمؤشر عمودي متقطع بلون السلسلة (`--chart-a..e` من السمة)، تسمية
  باهتة وقيمة mono محاذاة للطرف. التنفيذ `ctip()` + `[data-ctip]` في
  `js/lib/kit.js`، ويشمل رسم المقبوضات/المصروفات (شريط مؤشر `.cband`
  لكل شهر يظلّل الفئة ويخفّت بقية الأعمدة، قابل للتركيز واللمس)،
  أشرطة حالات أوامر العمل، وأشرطة تصنيفات تقرير المصروفات. أي رسم
  جديد يستخدم `data-ctip` نفسه، لا تلميح نظام ولا `data-tip` نصيًا.
- سهم الاختيار (combobox/select) ظاهر دائمًا؛ زر المسح يظهر فقط عند وجود
  قيمة (`has-value`). الضغط على السهم أو الحقل يفتح القائمة فورًا في كل
  البرنامج — حتى لو كان الحقل مركّزًا أصلًا بعد اختيار قيمة (لا ينتظر
  الضغط خارجًا)؛ وخيارات القائمة تُحدَّد عند مرور الماوس بلون السمة. حقول التاريخ بخلفية سطح ونص واضح وزر تقويم مميز،
  والنقر على أي مكان في الحقل يفتح التقويم.
- النوافذ المنبثقة والأدراج تبدأ تحت شريط عنوان النافذة (`--winbar-h`)
  فلا يُقصّ عنوان الدرج؛ معاينة الطباعة بخلفية معتمة وحدّ وظل وترويسة/
  تذييل مميزين حتى لا تتداخل مع ما خلفها.
- مسار أمر العمل: التمييز الكامل للمرحلة الحالية فقط؛ مرور الماوس على
  مرحلة أخرى تظليل خفيف لا يشبه الحالي.
- سحب بطاقات الرئيسية بنفس محرك الكانبان (`js/lib/dnd.js`): البطاقة كلها
  قابلة للسحب بما فيها بطاقات KPI الرابطة، إدراج لأقرب بطاقة شاملًا
  الفراغات ونهاية الشبكة.
- الصلاحيات الافتراضية: اختيار الدور الأساسي (مستخدم/دور) يعلّم مصفوفته
  تلقائيًا من `js/lib/role-presets.js` (مرآة واجهة لـ`ROLE_DEFAULTS` في
  `src/core/auth.js` — التهيئة للعرض فقط، والفرض يبقى في core، ويمكن
  التعديل بعدها يدويًا).

- نمط جداول البيانات (من الستارتر، جولة 7): إجراءات الصف المتعددة تُجمَع
  في زر ⋯ واحد يفتح قائمة «إجراءات» بأيقونة+تسمية، والحذف/الإلغاء
  أحمر في النهاية بعد فاصل (إجراء وحيد يبقى زرًا مباشرًا)؛ فلاتر
  الأشرطة أزرار `facet()` متقطعة الحد بعلامة + وشارة قيمة، تفتح
  منبثقة بحث وخيارات بعلامة صح؛ زر «عرض» فوق الجدول يفتح أعمدة
  قابلة للبحث والإظهار/الإخفاء وإعادة الترتيب (تُحفظ لكل مستخدم)؛
  ترقيم صفحات أسفل الجدول (صفوف في الصفحة 10/20/50/100، صفحة س من
  ص، أولى/سابقة/تالية/أخيرة) والمجاميع دائمًا على كامل المجموعة
  المفلترة لا الصفحة؛ التنبيهات مكدّسة بسطح popover وأيقونة حالة،
  و`toastLoading()` يتحول في مكانه لنجاح/خطأ للعمليات غير المتزامنة.

## Round 7 additions (owner 2026-12-27)
- Data tables: row actions consolidate into one ⋯ Actions menu (destructive red, last, after separator); faceted filter buttons (dashed + badge + searchable checkmark popover); «عرض» column visibility; pagination footer (totals over full filtered set). Topbar search is a button opening the command palette (intentional).
- Selected = strong accent; hover clearly lighter; adjacent highlights separated by 1–2px gaps, program-wide.
- No auto text-selection in combobox/search fields on open/focus.
- Notifications center: topbar bell + badge, alerts derived live from real records only (overdue/due work orders, overdue invoices, low stock), per-user read state + category toggles in Settings → Notifications.
- Profile: avatar hover camera overlay, dirty-state save, email + phone fields (stored for future login methods; auth flow unchanged). Starter profile fields without backend (bio/website/connected accounts) are skipped, not invented.
- Every effect/radius/shadow derives from theme tokens (--r-*, --shadow-*, --accent*): switching palette changes roundness/sharpness everywhere; never hard-code radius or button styles.

## Round 8 rules (owner 2026-12-27)
- **NO floating text controls, ever.** Every action/filter/sort/print control is a real button component from the design system (`btn()` / `.btn` variants: border `--border-strong`, surface background, theme radius `--r-*`, shadow, hover lighter than selected, focus ring). Bare clickable text in toolbars is a defect. Faceted filters are dashed-border pills (`facet()`). Follow this skill's documented logic/tokens for every component; if a pattern is missing, add it here first, then implement consistently program-wide.
- Sorting lives on the column headers only (owner 2026-12-27: «هذا ماله داعي لان في السندات اسهم فرز»): every sortable header shows a visible sort arrow (faint when idle, accent + `aria-sort` when active, click toggles asc/desc). No «فرز حسب» toolbar button/menu and no column show/hide/reorder menu.
- Eye (فتح) and print icon buttons stay visible in table rows in their original ghost-icon shape; other row actions may live in the ⋯ menu.
- Profile opens from the avatar/user card at the BOTTOM of the sidebar (⋯ keeps theme/logout menu); it is not in the account group or settings. No sidebar account group (owner 2026-12-27: «الغاء قسم الحساب» — notifications duplicated profile, login entry nonsensical while logged in; bell topbar + profile notifications stay, lock/logout in user-card menu). الإعدادات (program settings) is a standalone sidebar item after التقارير, its original place (owner 2026-12-27: «الاعدادات مارجعتها مكانها»).
- User settings vs program settings are separate: إعدادات المستخدم (المظهر واللغة والسمات والكثافة والحركة، تخطيط لوحة التحكم، فئات الإشعارات) live with the account/profile area and need no settings permission; إعدادات البرنامج (المنشأة، الضريبة والترقيم، الطباعة، النسخ الاحتياطي، المستخدمون والأدوار) stay permission-gated. Same storage keys, no duplication (the old user-settings dialog is gone; density/motion live in المظهر).
- **Theme radius is law (owner 2026-12-27: «يرجى مراعاة استدارة كل ثيم وعمل كل شي على اساسه»).** Every border-radius derives from theme tokens (`--r-*`); no hard-coded px radius anywhere (UI, print `--p-radius*` per palette, palette previews, scrollbars). Nested elements are concentric: inner radius = outer radius − inset (result-count pill in search box: 4px inset, `max(2px, calc(var(--r-lg) - 4px))`; menu/combobox/palette items in 4px-padded popovers: `--r-lg - 4px`; seg/tabs buttons in 3px-padded tracks: `--r-lg - 3px`; combobox chevron inside 1px input border: `--r-lg - 1px`). Rounded زمردي (1rem) and sharp أحادي (0.5rem) must both nest cleanly, light and dark. Applies to EVERYTHING (owner: «في كل صغيره وكبيره من التحديد عند المرور الى الازرار وللنوافذ وكل شي»): hover/selected highlights, buttons, inputs, cards, windows/dialogs/drawers (start corners `--r-xl`), popovers/menus/toasts/tooltips, badges/chips (`--r-pill` itself = `var(--r-lg)`, so pill shapes sharpen with the theme), scrollbar thumbs. Only exceptions: true circles (`--r-round`: avatar, dots, radio, spinner, switch knob), logo mark, QR/print paper identity (`--p-radius*` per palette), flush edge corners (window buttons, palette search strip, date-range middle days).
- Result-count pill («نتيجة») inside the search box is fully visible: concentric radius per theme (above), nowrap, max-content width, never clipped by the input.
- Page rounding (owner 2026-12-27): the main content area is a rounded inset panel (`--r-xl` theme radius, border, `--shadow-1`, `--bg` surface) separated by a gap from the distinct sidebar surface and the topbar, program-wide incl. collapsed sidebar and narrow widths; print unaffected. This is the starter layout rounding he pointed at — dashboard widgets were NOT redesigned.
- Account page follows the Clerk layout exactly: split card, account sidebar (الحساب/إدارة معلومات حسابك، الملف الشخصي، الصلاحيات، إعدادات المستخدم), label+content rows with hairlines, bordered profile update card, email/phone identical rows (Primary badge, ⋯, + add hover row with sliding arrow, expanding add card), password row expanding form. Themed radius is the only adaptation.

## Cloud sync architecture (owner 2026-12-27)
- **Main local device is the database source of truth** («الجهاز المحلي الاساسي هو الاساس لقاعدة البيانات»). The cloud hub (Worker/DO or Node, `cloud/`) is relay/cache/queue only: it pulls the encrypted snapshot + numbered change log from main, serves mirrors to clients, queues clients' encrypted write envelopes while main is offline. Main applies writes in order through the same API table (single-writer queue shared with local UI): numbering, permissions, accounting enforced once, on main.
- Encryption everywhere («مع حمايه وتشفير»): AES-256-GCM payloads/snapshots with the pairing sync key (hub holds ciphertext only), Ed25519 device signatures, scrypt passwords, hashed 30-day session tokens, DB + mirror encrypted at rest (DPAPI-wrapped key), sync key/tokens wrapped by OS keychain. No secrets in repo/logs; pairing secret is a Worker secret.
- Offline: main offline → clients read/print mirror, writes queue on hub with clear CLOUD_QUEUED status; client offline → mirror reads, writes blocked CLOUD_OFFLINE. Never silent divergence. Conflicts: baseSeq + entity check → CONFLICT. Idempotency keys on every write.
- UI: Settings → المزامنة السحابية (role main/client/off, hub URL, direct URL, pairing), topbar sync dot. Guide: `cloud/README.ar.md`. Tests: `test/cloud-sync.test.js`.

## Calendar + tasks + appointments (owner 2026-12-27)
- Reference: Studio Admin calendar/tasks (shadcn family), ported to existing themes/tokens/radius only — no fixed colors/radius; event colors derive from theme tokens, user-chosen task/appointment/type colors are the only stored hex.
- Every dated entity surfaces live from its source record (no duplicated dates): invoice issue/supply/due, quotation + validity, work order + delivery, receipt/customer payment + cheque, payment/supplier/salary + cheque, supplier bill + supplier-invoice date + due, expense, advance + monthly installments, payroll + unpaid salary lines, journal, transfer, opening, stock doc, employee hire, fiscal period/year end, ZATCA cert expiry, VAT return deadline, Saudi official holidays, tasks, appointments. Visibility gated by each source module's permission.
- Calendar month/week/day + today. DEFAULT VIEW = ONLY what Sami explicitly scheduled (appointments + tasks) + automatic VAT return + Saudi holidays. Derived document dates (due/delivery/validity/salary/issue…) NEVER appear automatically; they sit behind the off-by-default «أحداث تلقائية من المستندات» toggle (persisted). Dashboard mini-cards same rule. Mini-cards auto-shrink with count/widget width: 3 large · 4 medium · 5–6 compact 2 rows · 7–9 smallest · >9 last slot «+N»; ResizeObserver re-layouts on S/M/L/window resize; widget height stays the fixed large-card height. Same record+day dedupes to one chip (tooltip lists parts), short chip label (type · party, number in tooltip), max 2 chips/month cell + «+N» opening the day list. ONE calm theme-token color per category (plan/pay/ops/salary/vat/holiday/issue), user color override kept; legend = category filters (persisted), Alt+click category = set its color (theme palette + custom), click event opens record (task opens its form), click date = create menu prefilled with that date, drag reschedules ONLY safe dates (task due, work-order delivery, quotation validity, invoice/bill due, draft payroll date, open appointment) with confirmation + audit; issued/posted dates refuse (IMMUTABLE).
- Tasks table (Studio Admin): status backlog/todo/in-progress/done/canceled, priority, assignee (user), due date/time, labels, color, comment, reminder days, optional record link; search, faceted status/priority filters, «مهامي», bulk select, header-arrow sort, pagination 10/20/30/40/50. Tasks appear on calendar + dashboard mini-calendar; due/overdue via notifications.
- Appointments (مواعيد) section inside relevant forms program-wide (invoice payment/delivery, quotation follow-up, work-order delivery, supplier bill payment, vouchers, payroll salary, expense due, advance, journal, transfer, opening): kind/date/time/color/comment/remind-days, saved linked to the record, editable from form and calendar (drag), closed when record deleted/cancelled/delivered. Saving on a Saudi holiday warns but does not block.
- Dashboard widget = variant 3 (owner chose 2026-12-27): abbreviated smart info cards row on top (overdue + next due, amount + date/party, hover tooltip = full info, click opens record), then bordered day cells with LARGE day numbers + small Hijri, today accent-soft/accent border, one event chip per day (+N), click day → calendar date. Same large-number bordered-cell style on full calendar month/week cells. ALL large dashboard panel cards share ONE fixed height (`--dash-panel-h` = chart card height) so moving/reordering widgets never breaks layout; content fits/scrolls inside, no text overflow.
- VAT return: quarterly by default (settings.vat_filing='monthly' switches), deadline end of month after period, amount from existing vatData, reminder 7 days before, click opens tax report for that period, «تعليم كمقدّم» on the report page stores filed status.
- Saudi official holidays only: Founding Day 22 Feb, National Day 23 Sep, Eid al-Fitr 1–3 Shawwal, Day of Arafah 9 Dhu al-Hijjah, Eid al-Adha 10–12 Dhu al-Hijjah — Hijri via offline Umm al-Qura (Intl), moon sighting may shift ±1 (tooltip says so). Islamic New Year/Mawlid are NOT official Saudi public holidays and are not marked. Holiday = theme `--success` + flag icon, filterable via legend.
- Data: migration v6 (tasks + appointments), API methods in the same table so cloud sync carries them (verified in cloud-sync test: client task/appointment applied on main, mirrored to other device); same code serves Windows local mode. Permissions: calendar + tasks modules.
- Popovers/menus/faceted filters/combobox/date/color/tooltips size to content (`fit-content`, min 168px menus, facet max 280px, search input must not stretch the popover); no huge empty popovers (owner 2026-12-27).
- Dialogs/drawers align to the app shell panel padding (`--s3`, below winbar), centered, no detached top gap; drawer fully rounded inset.
- Color picker (task/appointment/category, one component): curated filled swatches (theme first, never near-white tints), selected ring+check, name+hex tooltip, custom color as rainbow swatch button opening hidden native picker with hex + sample-event preview + use button, «بدون لون خاص» real button.
- Forms: field controls 38px, section/stack gaps `--s3`, grid gaps `--s3/--s4`, labels aligned; appointments section collapses to header-only when empty.
- Party picker (owner 2026-12-27 «اربطها بعميل بياناته موجود عندي»): ONE customer component `js/lib/party.js` program-wide — searchable combobox over existing customers (name/code/phone/VAT in sub), pick fills phone/VAT and links `customer_id`, typing a new name stays walk-in (free-text combo in kit.js `free:true`, typing unlinks), «إنشاء عميل جديد» creates + links without leaving the form. Used in work order, quotation (single field, no separate link+name), invoice; voucher supplier/customer/employee selects are the same searchable combo (`select()` in ui.js) with phone in sub. Backend `customer_id` already existed (workorders.js customerFields) — accounting untouched.
- Compact forms (owner 2026-12-27 «لسى الفراغات كبيره»): page max-width 1320, form/appt cards max 1060, card padding `--s3`, grid gaps `--s25/--s3`, field gap `--s1`, labels `--fs-xs` tight, notes textarea min-height 52. Appointments empty class is `is-empty` (never `empty` — collides with global empty-state padding).

## تحديث 2026-12-27 — خط Cairo، استدارة موحدة، ربط أمر العمل، ملف شخصي
- الخط: **Cairo** مضمّن محليًا (`src/renderer/fonts/Cairo-*.woff2` 400/500/600/700، عربي+لاتيني، SIL OFL 1.1 في `OFL-Cairo.txt`) للواجهة والطباعة، بلا شبكة. سلم أحجام واحد عربي/إنجليزي (`--fs-*`).
- الاستدارة: سلم واحد لكل سمة من `--radius` (زمردي 16، طيني 8، أحادي 6، افتراضي 14) وأدوار `--r-control/--r-item/--r-card/--r-window/--r-chip`، تعشيش متناسق (item = window − 4)، لا قيم px ثابتة إلا دوائر/شعار/QR. طباعة: 12/6/4/10.
- أمر العمل يرتبط بعرض سعر/فاتورة موجودين (منتقي بحث، تعبئة عميل/عنوان/بنود عند الفراغ، شارة مرتبطة + فتح + فك ربط)، تعارضات مرفوضة برسائل واضحة.
- الملف الشخصي: صفوف متقاربة، «تحديث الملف الشخصي» يتوسع للأسفل ببطاقة مؤطرة، البريد و«رقم الجوال» بنفس الطريقة (قيمة + أساسي + ⋯ تعديل/حذف، +إضافة بسهم منزلق، بطاقة إضافة/تعديل مؤطرة).
