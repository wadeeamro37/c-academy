# مخطط ملفات المنهج (Curriculum Schema)

كل مرحلة = ملف ES module واحد في `js/data/stageN.js` يصدّر كائناً افتراضياً (`export default {...}`).
تحقق من الملف دائماً بـ: `node tools/check-curriculum.mjs stageN.js` (يترجم كل مثال بـ g++ ويقارن المخرجات).

## كائن المرحلة

```js
export default {
  id: 'stage1',                 // stageN
  order: 1,
  title: 'أساسيات C++ والإدخال والإخراج',
  subtitle: 'جملة قصيرة تصف المرحلة',
  icon: '🚀',
  summary: 'فقرة من 2-3 جمل تشرح ما سيتعلمه الطالب',
  goals: ['هدف تعليمي 1', 'هدف 2', 'هدف 3'],   // 3-5 أهداف
  lessons: [ /* دروس */ ],
  challenges: [ /* 8-10 تحديات للاختبار الختامي */ ],
};
```

## الدرس (كل الحقول إلزامية ما لم يُذكر أنها اختيارية)

```js
{
  id: 's1-l1',                  // s{stage}-l{n}
  title: 'عنوان الدرس',
  minutes: 12,                  // وقت تقريبي
  intro: 'مقدمة مبسطة (فقرة واحدة).',
  explanation: ['فقرة 1', 'فقرة 2', ...],       // شرح الفكرة: 3-6 فقرات
  visuals: [ /* اختياري: رسوم توضيحية، انظر الأسفل */ ],
  terms: [ { term: 'int', meaning: 'شرح المصطلح' } ],   // 3-8 مصطلحات
  example: {
    title: 'اسم المثال',
    code: '#include <iostream>\nusing namespace std;\n\nint main() {\n    ...\n    return 0;\n}\n',
    input: '5\n7\n',            // اختياري: stdin يستخدم للاختبار ويُعرض كـ "المدخلات"
    output: 'Hello\n',          // المخرجات الفعلية (تُقارن مع ناتج g++ حرفياً بعد حذف المسافات الزائدة في نهاية الأسطر)
    walkthrough: [              // شرح سطراً بسطر: كل code يجب أن يكون سطراً (أو جزءاً) موجوداً في code
      { code: '#include <iostream>', note: 'شرح هذا السطر' },
    ],
  },
  moreExamples: [               // اختياري، 0-2 أمثلة إضافية (تُترجم وتُختبر أيضاً)
    { title: '...', code: '...', input: '...', output: '...', note: 'ملاحظة قصيرة' },
  ],
  mistakes: [                   // أخطاء شائعة: 2-4
    { title: 'نسيان الفاصلة المنقوطة', wrong: 'cout << "Hi"', right: 'cout << "Hi";', why: 'السبب' },
    // wrong/right اختياريان (قصاصات قصيرة، لا تُترجم)
  ],
  tips: ['نصيحة 1', 'نصيحة 2'],  // 2-4
  quiz: { /* سؤال قصير من أي نوع تحدٍّ ما عدا program */ },
  exercise: {
    title: 'عنوان التمرين',
    description: 'نص المطلوب بوضوح، مع مثال على المدخلات والمخرجات إن لزم.',
    hint: 'تلميح لا يكشف الحل كاملاً',
    solution: 'كود كامل يترجم ويعمل',
    stdin: '...',               // اختياري: مدخلات لاختبار الحل
    expectedOutput: '...',      // اختياري: إن وُجد يقارن بمخرجات الحل
    checks: [ { re: 'cin\\s*>>', msg: 'استخدم cin لقراءة المدخلات' } ],  // تحقق بنيوي بسيط على كود الطالب
  },
}
```

## الرسوم التوضيحية `visuals` (اختيارية)

- `{ type: 'array', title, cells: ['10','20','30'], caption, highlight?: 1, indexes?: false }` — خلايا مع فهارس 0..n-1 فوقها (`indexes:false` لإخفائها).
- `{ type: 'grid', title, rows: [['1','2'],['3','4']], caption, matrix?: true }` — جدول عادي (الصف الأول عناوين الأعمدة)، أو مصفوفة ثنائية مع فهارس الصفوف والأعمدة إذا `matrix:true`.
- `{ type: 'flow', title, steps: ['خطوة 1','خطوة 2'], caption }` — مخطط تدفق أفقي/رأسي بسهم بين الخطوات.
- `{ type: 'vars', title, items: [{ name:'age', type:'int', value:'20' }], caption }` — صناديق متغيرات في الذاكرة.

## التحديات / الأسئلة (تُستخدم في `lesson.quiz` وفي `stage.challenges`)

كل سؤال له: `id` فريد (`s1-c1`… للتحديات و`s1-l1-q` لاختبار الدرس)، `type`، `prompt`، `explanation` (يظهر بعد الإجابة).

| type | حقول إضافية | ملاحظات |
|---|---|---|
| `mcq` | `options` (3-4)، `answer` (فهرس)، `code?` | اختيار من متعدد |
| `tf` | `answer` (true/false)، `code?` | صح أو خطأ |
| `output` | `code` + `options` + `answer` + `stdin?` | **Predict the output** — يجب أن يساوي options[answer] ناتج تشغيل الكود فعلاً (المقارنة تتجاهل اختلاف المسافات، إلا إذا `exact: true`) |
| `error` | `code`، `options`، `answer`، `compileError?` | **Find the error** — إذا `compileError: true` فيجب أن يفشل الكود في الترجمة فعلاً |
| `complete` | `code` فيه `____` مرة واحدة بالضبط، `answers: ['<<']` (مقبولة، تُقارن بعد حذف المسافات)، `options?` | **Complete the code** — الكود بعد استبدال ____ بـ answers[0] يجب أن يترجم |
| `program` | `hint`، `solution`، `checks: [{re,msg}]`، `stdin?`، `expectedOutput?` | **Programming challenge** — الطالب يكتب الكود والتحقق بنيوي (regex) + عرض الحل. كل `checks` يجب أن تنطبق على `solution` نفسه |

- التحديات الختامية للمرحلة: 8-10 أسئلة بتنويع الأنواع (على الأقل 4 أنواع مختلفة، وسؤال `program` واحد على الأقل، وسؤال `output` واحد على الأقل).
- الخيارات في `output` يجوز أن تحتوي أسطراً متعددة باستخدام `\n`.

## نص مضمّن (inline markup)

في كل النصوص العربية: `` `code` `` للكود داخل السطر (يُعرض LTR)، و`**نص**` للتأكيد. لا HTML. لا Markdown آخر.

## قواعد الكود (إلزامية)

- يجب أن يترجم بـ `g++ -std=c++17 -Wall -Wextra` **بدون تحذيرات** (تُعتبر أخطاء في التحقق).
- استخدم `using namespace std;` (المنهج يعلّمها) و`int main()` و`return 0;`. ممنوع: `void main`، `system("pause")`، `conio.h`، `bits/stdc++.h`، `gets`، `using namespace` خارج ما سبق.
- ضمّن المكتبة الصحيحة لكل دالة (`<cmath>` لـ sqrt/pow، `<cstdlib>` لـ abs للأعداد الصحيحة، `<algorithm>` لـ sort/max/min/reverse، `<cctype>` لـ toupper…، `<string>` لـ stoi/getline).
- نصوص `cout` بالإنجليزية (ASCII) لأن طرفيات المبتدئين لا تعرض العربية جيداً؛ التعليقات داخل الكود بالإنجليزية القصيرة، ما عدا درس التعليقات حيث يُسمح بمثال بتعليق عربي.
- ترميز 4 مسافات، سطر واحد لكل جملة، لا أكواد مضغوطة.
- لا تستخدم ميزات متقدمة لم تُشرح في مراحل سابقة (لا vector، لا pointers، لا classes…).

## قواعد المحتوى

- عربية فصحى مبسطة وواضحة للمبتدئ، المصطلحات البرمجية بالإنجليزية.
- ممنوع Lorem ipsum أو "TODO" أو محتوى مختصر. كل درس يحتوي كل الحقول 1-11 فعلاً.
- لا تخترع دوال أو سلوكاً غير موجود في C++. إن لم تكن متأكداً فاختبر بـ g++.
- كل تنبيه عن سلوك غير معرّف (undefined behavior) يصاغ بدقة.
