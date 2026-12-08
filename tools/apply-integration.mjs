#!/usr/bin/env node
// Applies the small edits to EXISTING files that hook the new modules in.
// Safe by design: every edit must match exactly once, otherwise nothing is written for that file.
// Re-running is harmless (already-applied edits are skipped). Works with LF or CRLF files.
// Usage (from the project root):  node tools/apply-integration.mjs [--dry]
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dry = process.argv.includes('--dry');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const EDITS = {
    'index.html': [
        ['<link rel="stylesheet" href="css/responsive.css">', '<link rel="stylesheet" href="css/responsive.css">\n    <link rel="stylesheet" href="css/playground.css">'],
        ['<li><a data-nav href="#/challenges">التحديات</a></li>', '<li><a data-nav href="#/challenges">التحديات</a></li>\n                    <li><a data-nav href="#/playground">مختبر البرمجة</a></li>'],
        ['<li><a href="#/challenges">التحديات</a></li>', '<li><a href="#/challenges">التحديات</a></li>\n                    <li><a href="#/playground">مختبر البرمجة</a></li>'],
    ],
    'js/navigation.js': [
        ["    ai: '#/ai',", "    ai: '#/ai',\n    playground: '#/playground',"],
        ["    if (a === 'ai') return { name: 'ai' };", "    if (a === 'ai') return { name: 'ai' };\n    if (a === 'playground') return { name: 'playground' };"],
    ],
    'js/app.js': [
        [
            "        case 'ai':",
            "        case 'playground': {\n            titleText = 'مختبر البرمجة';\n            renderLoading(view);\n            const pg = await import('./playground.js');\n            pg.renderPlayground(view);\n            break;\n        }\n        case 'ai':",
        ],
    ],
    'js/lessons.js': [
        ["{ ...lesson.exercise, type: 'program', prompt: lesson.exercise.description }", "{ ...lesson.exercise, type: 'program', prompt: lesson.exercise.description, testId: `${lesson.id}:exercise` }"],
    ],
    'js/quizzes.js': [
        ["import { prefillTutor } from './ai-tutor.js';", "import { prefillTutor } from './ai-tutor.js';\nimport { judgeReady, judgeVerdict, runPanel } from './judge-ui.js';"],
        [
            "const check = () => {\n            const code = ta.value;",
            "let forced = null; // verdict coming from the server-side Test Cases\n        const check = async () => {\n            const tid = q.testId || q.id;\n            if (!forced && judgeReady(tid)) {\n                checkBtn.disabled = true;\n                const v = await judgeVerdict(tid, ta.value);\n                checkBtn.disabled = false;\n                if (v.error) {\n                    clear(box);\n                    box.className = 'q-feedback is-wrong';\n                    box.append(h('p', { class: 'fb-title' }, h('span', { 'aria-hidden': 'true' }, '⚠ '), v.error));\n                    return;\n                }\n                forced = { correct: v.passed, note: v.note };\n                try {\n                    await check();\n                } finally {\n                    forced = null;\n                }\n                return;\n            }\n            const code = ta.value;",
        ],
        ['const correct = results.every((r) => r.ok);', 'const correct = forced ? forced.correct : results.every((r) => r.ok);'],
        ["const note = h('div', null, list, ", "const note = forced ? forced.note : h('div', null, list, "],
        ["return [info, ta, h('div', { class: 'q-actions wrap' }, checkBtn, hintBtn, solBtn, skipBtn, askBtn), extras, box];", "return [info, ta, runPanel(ta), h('div', { class: 'q-actions wrap' }, checkBtn, hintBtn, solBtn, skipBtn, askBtn), extras, box];"],
    ],
    'functions/api/ai.js': [
        [
            "    chat: 'الوضع الحالي: محادثة عامة حول C++.',",
            [
                "    err_explain: 'الوضع الحالي: شرح خطأ في مختبر البرمجة. تصلك رسالة فيها إصدار C++ وحالة آخر تشغيل وكود الطالب ورسالة المترجم أو التنفيذ. اشرح سبب المشكلة بلغة مبسطة، وحدّد رقم السطر عندما يكون ممكناً، وصنّف الخطأ (Syntax أو Logic أو Runtime). لا تعدّل الكود ولا تكتب الحل الكامل. لا تدّعِ أن الكود صحيح لمجرد أنه قابل للترجمة، وإن لم يظهر خطأ فنبّه إلى الأخطاء المنطقية المحتملة.',",
                "    err_hint: 'الوضع الحالي: تلميح لخطأ في مختبر البرمجة. قدّم تلميحاً واحداً أو اثنين متدرجين وسؤالاً يوجّه تفكير الطالب. لا تكشف الحل ولا تكتب الكود المصحح، ولا تذكر السطر الكامل المصحح. وضّح رقم السطر المشتبه به إن أمكن.',",
                "    err_fix: 'الوضع الحالي: اقتراح تصحيح. اعرض الكود بعد التصحيح (كاملاً إن كان قصيراً وإلا الجزء المتغير فقط) داخل كتلة cpp، ثم اشرح كل تغيير ولماذا هو ضروري، مع تمييز نوع كل خطأ (Syntax أو Logic أو Runtime).',",
                "    code_analyze: 'الوضع الحالي: تحليل كود. اشرح طريقة عمل الكود خطوة بخطوة بإيجاز، وتوقّع مخرجاته، وحدّد المشاكل المحتملة (حدود المصفوفات، قسمة على صفر، متغيرات غير مهيأة، تجاوز السعة). لا تدّعِ أنه صحيح لمجرد أنه يُترجم.',",
                "    code_improve: 'الوضع الحالي: تحسين كود. اقترح تحسينات في الوضوح والتنظيم والكفاءة مناسبة لمبتدئ فقط، واشرح لماذا كل تحسين أفضل. لا تستخدم ميزات متقدمة لم يتعلمها المبتدئ دون أن تنبّه أنها متقدمة.',",
                "    chat: 'الوضع الحالي: محادثة عامة حول C++.',",
            ].join('\n'),
        ],
    ],
};

let failed = 0;
for (const [file, edits] of Object.entries(EDITS)) {
    const p = path.join(root, file);
    let text;
    try {
        text = readFileSync(p, 'utf8');
    } catch {
        console.log(`MISSING ${file}`);
        failed++;
        continue;
    }
    const crlf = text.includes('\r\n');
    const eol = (s) => (crlf ? s.replace(/\n/g, '\r\n') : s);
    let next = text;
    let applied = 0;
    let bad = false;
    for (const [oldS, newS] of EDITS[file]) {
        const o = eol(oldS);
        const n = eol(newS);
        if (next.includes(n) && !(n.includes(o) && next.split(o).length - 1 > next.split(n).length - 1)) {
            console.log(`  skip (already applied) ${file}: ${oldS.slice(0, 50).replace(/\n/g, ' ')}...`);
            continue;
        }
        const count = next.split(o).length - 1;
        if (count !== 1) {
            console.log(`  FAIL ${file}: expected exactly 1 match, found ${count} for: ${oldS.slice(0, 70).replace(/\n/g, ' ')}...`);
            bad = true;
            failed++;
            continue;
        }
        next = next.replace(o, () => n);
        applied++;
    }
    if (bad) console.log(`NOT WRITTEN ${file}`);
    else if (applied && !dry) writeFileSync(p, next);
    if (!bad) console.log(`${dry ? 'DRY ' : ''}OK ${file} (${applied} edit(s))`);
}
process.exit(failed ? 1 : 0);
