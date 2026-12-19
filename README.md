<div dir="rtl">

# مكتبة المذاكرة

مكتبة ملفات دراسية لطالب علمي علوم تعمل **بدون إنترنت**. تحط فيها الكتب والملازم مقسّمة على المواد، وكل ملف يفتح في عارض مناسب لنوعه ويتذكر آخر مكان وصلت له.

| شاشة البداية | المكتبة | القارئ |
|---|---|---|
| ![splash](docs/screenshots/splash.png) | ![library](docs/screenshots/library.png) | ![reader](docs/screenshots/reader.png) |

## المزايا

- **المواد:** عربي، إنجليزي، لغة ثانية، أحياء، كيمياء، فيزياء، جيولوجيا، دين، وأخرى. تقدر تضيف أي مادة جديدة.
- **رفع سريع:** اختيار الملفات أو سحبها وإفلاتها. اقتراح المادة من اسم الملف، وصورة مصغّرة لغلاف كل كتاب.
- **قارئ PDF:** تمرير متصل، تكبير بالأصابع أو بالأزرار، عرض الصفحة أو صفحة كاملة، فهرس الكتاب، علامات على الصفحات، شريط تنقل سريع، تحديد النص.
- **رفوف حسب المادة:** كل مادة في صف، وغلاف يشبه الكتاب، وعلامة «جديد» و«خلصته»، وتبديل لعرض الشبكة.
- **واجبات:** إضافة واجب، تأجيله بضغطة (لبكرة، أو «لبعدين» للاختياري)، وبدون أي تنبيه أحمر على المتأخر.
- **تشجيع هادئ:** ترحيب قصير عند فتح التطبيق، ورسالة «أحسنت» بعد القراءة أو إنهاء كتاب أو واجب.
- **يتذكر آخر صفحة** لكل ملف، مع زر «كمّل من حيث وقفت».
- **وضع القراءة:** عادي، ليلي، ورقي، وملء الشاشة.
- **أنواع أخرى:** صور (تكبير وتدوير)، صوت وفيديو (سرعة التشغيل و±10 ثواني)، ملفات Word `.docx`، ونصوص `.txt` `.md` `.csv`.
- **يعمل أوف لاين:** المكتبات والخطوط محلية داخل المشروع، وفيه Service Worker يحفظ التطبيق كله. ويتثبّت كتطبيق على الموبايل والكمبيوتر (PWA).
- **الخصوصية:** الملفات تتخزن في متصفحك (IndexedDB) ولا تُرفع لأي خادم.

## التشغيل محليًا

```bash
npm start          # يفتح الموقع على http://localhost:8080
```

أو شغّل أي خادم ملفات ثابتة على مجلد `src/` (الـ Service Worker يحتاج `http://localhost` أو `https`، ولا يعمل من `file://`).

## النشر على GitHub Pages

1. أنشئ مستودعًا جديدًا وارفع المشروع على الفرع `main`.
2. من **Settings ← Pages** اختر **Source: GitHub Actions**.
3. أي `push` على `main` ينشر مجلد `src/` تلقائيًا عبر `.github/workflows/pages.yml`.
4. افتح الرابط مرة واحدة وأنت متصل بالإنترنت، وبعدها يشتغل بدون إنترنت.

## هيكل المشروع

```
src/                      الموقع نفسه (هو اللي يتنشر)
  index.html
  manifest.webmanifest    إعدادات التثبيت كتطبيق
  sw.js                   Service Worker للعمل أوف لاين
  css/                    style.css و fonts.css
  js/app.js               منطق التطبيق (التخزين، المكتبة، القارئ)
  fonts/                  خطوط Cairo وReem Kufi وAref Ruqaa (محلية)
  vendor/                 pdf.js وmammoth (محلية)
  icons/                  أيقونات التطبيق
scripts/vendor.mjs        يحدّث vendor/ و fonts/ من node_modules
docs/screenshots/         صور الشرح
```

## ملاحظات للمطوّر

- **تحديث الإصدار:** عدّل `VERSION` في `src/sw.js` عند أي تغيير في ملفات `src/` حتى يصل التحديث للمستخدمين.
- **تحديث المكتبات:** غيّر الإصدارات في `package.json` ثم `npm install && npm run vendor`.
- **التخزين:** المتصفح قد يمسح بيانات المواقع عند ضيق المساحة. التطبيق يطلب تخزينًا دائمًا (`storage.persist`)، لكن احتفظ بنسخ أصلية من ملفاتك.
- **غير مدعوم حاليًا:** PowerPoint وExcel (حوّلها PDF قبل الرفع).

## الرخصة

MIT. المكتبات الخارجية لها رخصها داخل `src/vendor/`: pdf.js (Apache-2.0)، mammoth (BSD-2-Clause)، والخطوط (SIL OFL).

</div>

---

### English summary

**Mozakra Library** is an offline-first, installable PWA that stores study books and files by subject and opens each one in a suitable reader (PDF with outline, bookmarks and zoom; images; audio/video; Word; text). It remembers the last page per file, and all data stays in the browser (IndexedDB). All dependencies (pdf.js, mammoth, fonts) are vendored, so no network is needed after the first load. Run `npm start`, deploy `src/` to GitHub Pages with the included workflow. MIT licensed.
