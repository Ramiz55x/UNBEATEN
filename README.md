# ♜ UNBEATEN

شطرنج احترافي يعمل **بدون إنترنت** على الهاتف (APK) والكمبيوتر (EXE) والمتصفح (PWA)، بمحرك **Stockfish 19** (WASM) وتسعة مستويات من القوة، آخرها **UNBEATEN** — القوة الكاملة بدون أي تحديد.

Offline chess for Android (APK), Windows (EXE) and the browser, powered by Stockfish 19 — nine levels, the last one is **UNBEATEN**.

## ✨ ما الجديد في هذا الإصدار

- **أسلوب هادئ**: ألوان رمادية-زرقاء هادئة بدون ذهبي أو زخارف، وأيقونة جديدة (القلعة البيضاء).
- **شاشة واحدة بدون تمرير**: القائمة والمباراة ومراجعة المباراة تتسع لشاشة الهاتف والكمبيوتر دون نزول أو صعود.
- **شريط الهاتف العلوي مخفي** (البطارية والشبكة): في APK بوضع Immersive، وفي المتصفح/PWA بوضع ملء الشاشة.
- **بدون رموز المربعات** (a–h / 1–8) على اللوحة، ولا قائمة نقلات مكتوبة في المباراة أو المراجعة.
- **القائمة الرئيسية** جديدة مع نافذة **إعدادات** (4 أشكال للوحة، الصوت، اللغة).
- **أصوات شطرنج** مُركّبة (نقرة خشب للقطعة، صوت أقوى للأكل، تبييت، كش، ترقية، فوز/خسارة/تعادل) مع اهتزاز خفيف على الجوال.
- **مراجعة المباراة**: زر في نافذة نهاية المباراة وفي القائمة («مراجعة آخر مباراة») — يحلل Stockfish كل نقلة ويصنّفها (الأفضل / ممتازة / جيدة / دقة ضعيفة / خطأ / خطأ فادح)، مع **دقة اللاعبين** ومنحنى التقييم والتنقل بين النقلات (أزرار + لوحة المفاتيح) وسهم لأفضل نقلة.
- **أمان**: نسخة Release موقّعة، CSP، تحديثات موثّقة بـ SHA-256 — التفاصيل في [`SECURITY.md`](SECURITY.md).

## الجديد: اللعب ضد الذكاء الاصطناعي + ساعة الأونلاين

- **العب ضد الذكاء الاصطناعي** (زر في القائمة الرئيسية): اختر لونك (أبيض / أسود / عشوائي) ثم حرّك شريط **ELO** من 400 إلى ∞ (أقصى قوة) — أو استخدم أزرار − و +. يُحفظ اختيارك للمرة القادمة. المنطق في `src/engine/levels.ts` (`customLevel`): من 1350 فما فوق يستخدم محدّد Elo الأصلي في Stockfish، ودونه يستخدم Skill Level + عمق محدود (+ نقلات عشوائية أحياناً تحت 600).
- **ساعة الأونلاين**: لكل لاعب **15 دقيقة** للمباراة كلها؛ من ينتهي وقته أولاً **يخسر**. الثابت `CLOCK_MS` في `src/components/OnlineGame.tsx`. الساعة تعمل عند الطرفين (وضع الكود ووضع نفس الشبكة) بدون أي تعديل على السيرفر.

## كيف تنشره على GitHub (مرة واحدة فقط)

1. أنشئ مستودعاً جديداً على GitHub وارفع **كل** ملفات المشروع (بما فيها `package-lock.json` و `.github/`).
2. من **Settings → Pages → Build and deployment → Source** اختر **GitHub Actions**.
3. من **Settings → Actions → General → Workflow permissions** اختر **Read and write permissions**.
4. ادفع إلى الفرع `main`. سيعمل تلقائياً:
   - `pages.yml` ← ينشر النسخة الويب + `version.json` + `bundle.zip` (تحديث الأندرويد).
   - `release.yml` ← يبني `UNBEATEN-Setup-x.y.z.exe` و `UNBEATEN.apk` (موقّع Release) و `UNBEATEN.aab` وينشرها في **Releases**. أضف مفتاح التوقيع الدائم أولاً — اقرأ [`SECURITY.md`](SECURITY.md).
5. حمّل الـ `.exe` أو الـ `.apk` من صفحة **Releases** وثبّتهما.

## صفحة التحديث (جديد)

- **مع إنترنت + يوجد تحديث** ← تظهر عند فتح اللعبة صفحة تحديث كاملة: حجم التحديث، شريط تقدم، `55 كيلوبايت / 500 كيلوبايت` ونسبة `%` (والسرعة على الويندوز/المتصفح).
- أثناء الانتظار تُعرض **مباراة شطرنج بين ذكاءين اصطناعيين** (مباراة مختلفة كل مرة: افتتاح عشوائي + شخصيتان مختلفتان). عند انتهاء المباراة وإذا لم يكتمل التحديث تبدأ مباراة جديدة.
- المباراة تُوقَف تماماً عندما تكون اللعبة مصغّرة/في الخلفية/مغلقة لتقليل الاستهلاك، ولا تتوقف عملية التنزيل نفسها.
- **بدون إنترنت** ← لا فحص ولا صفحة تحديث ولا تحديث: اللعبة تفتح مباشرة وتعمل أوفلاين.
- **لا يعلق**: مراقب توقف (60 ثانية بدون بيانات ← إلغاء وإعادة المحاولة)، إعادة محاولة تلقائية بفواصل متزايدة، ويستأنف عند عودة الإنترنت. إذا تكرر الفشل يظهر زر «متابعة اللعب» والتحديث يكمل في الخلفية.
- **الخروج من اللعبة أثناء التحديث**: على الويندوز يختفي الشباك ويبقى التنزيل شغّالاً في الخلفية (أيقونة في شريط المهام لإظهاره أو الإلغاء) ثم يُثبَّت التحديث بصمت ويُغلق. على أندرويد التنزيل يعمل في الطبقة الأصلية (native) ويُستكمل/يُعاد عند الفتح القادم إن أنهى النظام العملية.
- لمعاينة الصفحة بدون خادم: افتح `index.html?update-demo=1` (أو `?update-demo=fail` لمحاكاة انقطاع في منتصف التنزيل).

## التحديث التلقائي

| المنصة | الآلية |
| --- | --- |
| Windows (.exe) | `electron-updater` يفحص آخر Release على GitHub، ينزّل التحديث في الخلفية ويثبّته تلقائياً |
| Android (.apk) | عند وجود إنترنت يقارن `version.json` من GitHub Pages ثم ينزّل `bundle.zip` ويطبّقه (Capgo OTA) بدون إعادة تثبيت |
| المتصفح / PWA | Service Worker + فحص `version.json` ثم إعادة تحميل تلقائية |

أي تعديل في الكود أو الملفات ← `git push` ← يتم تحديث كل التطبيقات المثبّتة عند توفر إنترنت. بدون إنترنت يبقى التطبيق يعمل كامل.

> تحديثات الأندرويد تغطي كود الواجهة والمحرك (JS/WASM). لو غيّرت شيئاً أصلياً (أذونات / Capacitor plugins) ثبّت الـ APK الجديد من Releases.

## ضبط قوة المحرك

كل شيء في `src/engine/levels.ts`. مستوى **UNBEATEN**:

```ts
{ id: 9, limitStrength: false, skill: 20, movetime: 7000, hash: 128, unbeatable: true }
```

- ارفع `movetime` لتفكير أطول (أقوى وأبطأ على الهواتف الضعيفة).
- في هذا المستوى التراجع والتلميحات معطّلة.
- المحرك المرفق هو `lite-single` (1.8MB، سريع التحميل، ما زال أقوى من أي بطل عالم بكثير). لو أردت النسخة الكاملة (99MB) انسخ `stockfish-19-single.js/.wasm` من `node_modules/stockfish/bin/` إلى `public/stockfish/` بالاسم `stockfish.js` و `stockfish.wasm`.

## الأيقونة

`resources/icon.svg` (+ `icon-background.svg` و `icon-foreground.svg`) ← `node scripts/make-icons.mjs` يولّد كل الأحجام. أو استبدل `resources/icon-only.png` (1024×1024) بصورتك الأصلية (واستبدل أيضاً `desktop/build/icon.png` و `public/icons/*.png`).

## تشغيل محلي

```bash
npm install
npm run dev           # تطوير
npm run build         # بناء
# Windows محلياً:
npx vite build --base=./ && cp -r dist desktop/app && cd desktop && npm install && npm run dist
```

## تراخيص

Stockfish مرخّص GPLv3 (`public/stockfish/COPYING.txt`) — لذلك يجب أن يبقى هذا المشروع مفتوح المصدر عند توزيعه.

## اللعب أونلاين (سيرفر Wispbyte)
- السيرفر في مجلد [`server/`](server/README.md). ضع عنوانه في `online.config.json` (`wss://...`).
- تبويب **عبر الكود**: العب مع أي صديق بإدخال نفس الكود (الحركات تمر عبر السيرفر).
- تبويب **نفس الشبكة**: يعرض اللاعبين المتصلين بنفس الراوتر، والمباراة تجري مباشرة بين الهاتفين عبر الراوتر.

## Player profile (new)

Tap your name/photo chip at the top of the main menu to open the profile:

- **Photo** – pick any picture from the device, drag + zoom to crop it. Default = a chess pawn. Shown in games vs the AI and online (the opponent receives a small 160 px JPEG through the match link, no server change needed).
- **Name** – 2–16 characters, replaces "You" everywhere (game cards, review, lobby, online matches).
- **Friends** – every player has a permanent 6-digit code. Add a friend by code (name optional), or tap *Add player as friend* after an online match. *Play* opens the lobby inside the friend's room; they appear there while they are on the online screen, then press *Invite*.
- **Delete account** – confirmation dialog, then every key of `localStorage`, `sessionStorage` and IndexedDB is wiped and the app restarts like a fresh install.

Everything is stored on the device only (`unbeaten.profile` in `localStorage`). Code: `src/lib/profile.ts`, `src/components/ProfileView.tsx`, `src/components/Avatar.tsx`.
