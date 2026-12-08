# إضافة المترجم ومختبر البرمجة — خطوات الدمج والإعداد

## 1) نسخ الملفات الجديدة إلى المستودع (لا تستبدل شيئاً موجوداً)
```
functions/_lib/common.js        functions/_lib/judge0.js
functions/api/run.js            functions/api/check.js
functions/_private/tests.js     (يُولَّد في الخطوة 3؛ الملف الموجود هنا مثال من 3 تمارين فقط)
js/editor.js   js/judge-ui.js   js/playground.js
css/playground.css
tools/gen-tests.mjs  tools/apply-integration.mjs  tools/test-judge.mjs
```

## 2) ربط التعديلات الصغيرة بالملفات القائمة (من جذر المشروع)
```bash
node tools/apply-integration.mjs --dry   # معاينة بلا كتابة
node tools/apply-integration.mjs         # تطبيق
```
يعدّل: index.html (رابط القائمة + CSS) · js/navigation.js · js/app.js · js/lessons.js · js/quizzes.js · functions/api/ai.js (أوضاع تحليل الأخطاء).
إن لم يتطابق أي تعديل مع ملفك تماماً فلن يكتب شيئاً في ذلك الملف ويخبرك بالسبب. يمكن إعادة تشغيله بأمان.

## 3) توليد الاختبارات (عامة + مخفية) من الحلول النموذجية
```bash
node tools/gen-tests.mjs        # يحتاج g++؛ يكتب functions/_private/tests.js
node tools/test-judge.mjs       # اختبار الخادم بـ Judge0 وهمي ومترجم حقيقي محلي
```
أول مُدخل لكل تمرين عام، وبقية المُدخلات مخفية. المخرجات المتوقعة تُحسب بتشغيل الحل النموذجي فعلاً.

## 4) المتغيرات (Cloudflare → Pages → Settings → Variables and Secrets)
| الاسم | النوع | ملاحظات |
|---|---|---|
| `JUDGE0_URL` | Variable | عنوان خدمة Judge0 (مثل عنوان RapidAPI أو خادمك) |
| `JUDGE0_API_KEY` | **Secret** | مفتاح الخدمة (اختياري إن لم تتطلب مفتاحاً) |
| `JUDGE0_API_HOST` | Variable | لـ RapidAPI فقط، مثل `judge0-ce.p.rapidapi.com` |
| `JUDGE0_AUTH_HEADER` | Variable | اختياري، لخادم ذاتي الاستضافة (الافتراضي `X-Auth-Token`) |
| `JUDGE0_LANGUAGE_ID` | Variable | رقم لغة «C++ (GCC)» في نسختك (الافتراضي 54، تأكد منه من `GET {JUDGE0_URL}/languages`) |
| `GEMINI_API_KEY` | **Secret** | موجود عندك (يعمل فعلياً مع Groq) — لا يتغير |
| `GROQ_MODEL` | Variable | اختياري |
| `TESTS_KV` | KV binding | اختياري، انظر الخطوة 6 |

لم أتحقق من خطط Judge0 الحالية وأسعارها وحدودها؛ راجع صفحة الخدمة التي ستختارها قبل الاعتماد عليها.
محلياً ضع القيم في `.dev.vars` (مستثنى من Git) وشغّل `npx wrangler pages dev .`

## 5) الرفع والنشر
```bash
git add -A && git commit -m "Add compiler, test cases and C++ Playground" && git push
```
Cloudflare Pages ينشر تلقائياً. أضف المتغيرات ثم أعد النشر (Retry deployment).

## 6) تحقق مهم بعد النشر: هل الاختبارات المخفية غير قابلة للتنزيل؟
مجلد النشر عندك هو الجذر `.`، فقد تُقدَّم بعض المجلدات كملفات ثابتة. افتح في المتصفح:
`https://موقعك/functions/_private/tests.js`
- إن ظهر **404** فكل شيء سليم.
- إن ظهر محتوى الملف فالاختبارات المخفية مكشوفة: احذف الملف من المستودع، ثم أنشئ KV namespace وابطله باسم `TESTS_KV`، وشغّل `node tools/gen-tests.mjs --kv tests-kv.json` ثم `npx wrangler kv bulk put tests-kv.json --binding TESTS_KV`. الخادم يقرأ من KV تلقائياً. (بعد حذف الملف أبقِ `export default {}` في `functions/_private/tests.js` ليبقى الاستيراد سليماً.)

## 7) اختبار الموقع بعد النشر
1. افتح #/playground: يجب ألا يظهر شريط التحذير. شغّل المثال الافتراضي فيظهر `Double = 42`.
2. احذف `;` وشغّل: يظهر الخطأ في Problems مع السطر المظلل، ثم «حلّل الخطأ باستخدام AI».
3. اكتب `while(true){}`: يجب أن تظهر رسالة انتهاء الوقت.
4. افتح تمريناً (مثل `#/lesson/s7-l1`): اكتب الحل الصحيح واضغط «تحقق من الكود»: يظهر «نجح N من N» وتُمنح XP مرة واحدة فقط (أعد الضغط ولاحظ عدم تكرار النقاط).
5. اكتب حلاً يطبع القيمة العامة فقط: يجب أن يفشل في الاختبارات المخفية دون كشف تفاصيلها.
6. أطفئ الإنترنت: تظهر رسالة اتصال واضحة. اختبره على الهاتف أيضاً.
7. حدّث الصفحة: يعود الكود المحفوظ.

## سلوك احتياطي
إن لم تُضبط `JUDGE0_URL`، أو لم يكن للتمرين اختبارات، يبقى الفحص البنيوي القديم كما هو، فلا تتعطل أي ميزة.

## ما لم أستطع تجربته فعلياً
- Judge0 الحقيقي (جربت الخادم مع Judge0 وهمي يشغّل g++ فعلياً).
- واجهة المتصفح (المحرر، الصفحة، ربط التمارين): فُحص تركيب الملفات (syntax) فقط، ولم أشغّلها في متصفح. جرّبها محلياً قبل النشر.
- تعمل الاختبارات المخفية لـ 36 مهمة فقط بعد تشغيل `gen-tests.mjs` على مشروعك الحقيقي (جربته على 3 حلول).
