# ♜ UNBEATEN

شطرنج احترافي يعمل **بدون إنترنت** على الهاتف (APK) والكمبيوتر (EXE) والمتصفح (PWA)، بمحرك **Stockfish 19** (WASM) وتسعة مستويات من القوة، آخرها **UNBEATEN** — القوة الكاملة بدون أي تحديد.

Offline chess for Android (APK), Windows (EXE) and the browser, powered by Stockfish 19 — nine levels, the last one is **UNBEATEN**.

## ✨ ما الجديد في هذا الإصدار

- **قطع شطرنج جديدة** بتصميم احترافي (تدرجات وظلال)، **بدون أي صلبان**: الملك يتوّج **بهلال ونجمة**، والفيل بقبّة بصلية.
- واجهة مُعاد تصميمها بالكامل: زخرفة إسلامية هندسية، ألوان ذهبية، أزرار وقوائم وأيقونات SVG موحّدة.
- **القائمة الرئيسية** جديدة مع نافذة **إعدادات** (4 أشكال للوحة، الصوت، اللغة).
- **أصوات** مُركّبة جديدة (خشب، كشّ، تحويل، فوز/خسارة…) مع صدى خفيف واهتزاز على الجوال.
- **مراجعة المباراة**: زر في نافذة نهاية المباراة وفي القائمة («مراجعة آخر مباراة») — يحلل Stockfish كل نقلة ويصنّفها (الأفضل / ممتازة / جيدة / دقة ضعيفة / خطأ / خطأ فادح)، مع **دقة اللاعبين** ومنحنى التقييم والتنقل بين النقلات (أزرار + لوحة المفاتيح) وسهم لأفضل نقلة.
- **أمان**: نسخة Release موقّعة، CSP، تحديثات موثّقة بـ SHA-256 — التفاصيل في [`SECURITY.md`](SECURITY.md).

## كيف تنشره على GitHub (مرة واحدة فقط)

1. أنشئ مستودعاً جديداً على GitHub وارفع **كل** ملفات المشروع (بما فيها `package-lock.json` و `.github/`).
2. من **Settings → Pages → Build and deployment → Source** اختر **GitHub Actions**.
3. من **Settings → Actions → General → Workflow permissions** اختر **Read and write permissions**.
4. ادفع إلى الفرع `main`. سيعمل تلقائياً:
   - `pages.yml` ← ينشر النسخة الويب + `version.json` + `bundle.zip` (تحديث الأندرويد).
   - `release.yml` ← يبني `UNBEATEN-Setup-x.y.z.exe` و `UNBEATEN.apk` (موقّع Release) و `UNBEATEN.aab` وينشرها في **Releases**. أضف مفتاح التوقيع الدائم أولاً — اقرأ [`SECURITY.md`](SECURITY.md).
5. حمّل الـ `.exe` أو الـ `.apk` من صفحة **Releases** وثبّتهما.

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
