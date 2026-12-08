// «مختبر البرمجة | C++ Playground»: free experimentation. Loaded lazily (dynamic import) only when the route is opened.
// Free-run goes through /api/run (Judge0). The AI helper uses the existing /api/ai endpoint with extra modes.
import { h, clear, para, toast, confirmDialog, renderMarkdown } from './ui.js';
import { createEditor } from './editor.js';

const KEY = 'cppacademy.playground';
const DEFAULT_CODE = '#include <iostream>\nusing namespace std;\n\nint main() {\n    int n;\n    cout << "Enter a number: ";\n    cin >> n;\n    cout << "Double = " << n * 2 << endl;\n    return 0;\n}\n';
const DEFAULT_INPUT = '21\n';
const MAX_CODE = 20000;
const MAX_STDIN = 4000;

const AI_KINDS = [
    { mode: 'err_explain', label: 'شرح الخطأ', icon: '🔍' },
    { mode: 'err_hint', label: 'تلميح', icon: '💡' },
    { mode: 'err_fix', label: 'اقتراح التصحيح', icon: '🛠' },
    { mode: 'code_analyze', label: 'تحليل الكود', icon: '📖' },
    { mode: 'code_improve', label: 'تحسين الكود', icon: '✨' },
];

const STATUS_AR = {
    ok: 'اكتمل التشغيل بنجاح',
    compile_error: 'فشلت الترجمة',
    runtime_error: 'حدث خطأ أثناء التشغيل',
    timeout: 'انتهى وقت التنفيذ (Time Limit)',
    internal: 'تعذّر تشغيل الكود',
};

function load() {
    try {
        const v = JSON.parse(localStorage.getItem(KEY) || 'null');
        if (v && typeof v.code === 'string') return { code: v.code.slice(0, MAX_CODE), stdin: typeof v.stdin === 'string' ? v.stdin.slice(0, MAX_STDIN) : '' };
    } catch {
        /* ignore */
    }
    return { code: DEFAULT_CODE, stdin: DEFAULT_INPUT };
}

let saveTimer;
function save(code, stdin) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        try {
            localStorage.setItem(KEY, JSON.stringify({ code, stdin }));
        } catch {
            /* storage blocked: the editor still works, just without persistence */
        }
    }, 400);
}

/** Extracts "file.cpp:LINE:COL: error: message" entries from GCC output. */
export function parseProblems(text) {
    const out = [];
    const re = /^[^\s:]*\.cpp:(\d+):(?:(\d+):)?\s*(fatal error|error|warning|note):\s*(.*)$/gm;
    let m;
    while ((m = re.exec(String(text || '')))) {
        if (m[3] === 'note') continue;
        out.push({ line: Number(m[1]), col: m[2] ? Number(m[2]) : 0, severity: m[3] === 'warning' ? 'warning' : 'error', message: m[4] });
    }
    return out;
}

async function post(url, body, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: controller.signal });
        let data = null;
        try {
            data = await res.json();
        } catch {
            data = null;
        }
        if (res.ok && data && data.ok) return { data };
        if (data && data.error && data.error.message) return { error: data.error.message, code: data.error.code };
        if (res.status === 404) return { error: 'الخدمة غير متاحة في هذه البيئة (تعمل بعد النشر على Cloudflare Pages).' };
        if (res.status === 429) return { error: 'طلبات كثيرة خلال وقت قصير. انتظر قليلاً ثم حاول مرة أخرى.' };
        return { error: 'حدث خطأ غير متوقع. حاول مرة أخرى.' };
    } catch (e) {
        if (e && e.name === 'AbortError') return { error: 'استغرق الرد وقتاً طويلاً. حاول مرة أخرى.' };
        return { error: navigator.onLine === false ? 'لا يوجد اتصال بالإنترنت. تحقق من الاتصال ثم أعد المحاولة.' : 'تعذّر الاتصال بالخادم. حاول مرة أخرى.' };
    } finally {
        clearTimeout(timer);
    }
}

export function renderPlayground(container) {
    clear(container);
    const saved = load();
    const last = { code: '', status: '', stdout: '', stderr: '', compile: '' };
    let busy = false;
    let aiBusy = false;

    const banner = h('div', { class: 'banner', hidden: true, role: 'status' });
    const statusLine = h('p', { class: 'pg-status', role: 'status', 'aria-live': 'polite' });
    const meta = h('span', { class: 'muted small pg-meta' });
    const stdin = h('textarea', { class: 'input pg-stdin', rows: '5', dir: 'ltr', spellcheck: 'false', maxlength: String(MAX_STDIN), 'aria-label': 'مدخلات البرنامج', placeholder: 'اكتب هنا ما يقرؤه البرنامج بـ cin، كل قيمة في سطر أو تفصل بينها مسافة' });
    stdin.value = saved.stdin;
    const output = h('pre', { class: 'code pg-output', dir: 'ltr', tabindex: '0', 'aria-label': 'المخرجات' });
    const problems = h('div', { class: 'pg-problems' });
    const aiOut = h('div', { class: 'pg-ai-out', 'aria-live': 'polite' });

    const editor = createEditor({
        value: saved.code,
        label: 'محرر كود C++',
        onChange: (v) => save(v, stdin.value),
        onRun: () => run(),
    });
    stdin.addEventListener('input', () => save(editor.getValue(), stdin.value));

    const runBtn = h('button', { type: 'button', class: 'btn btn-primary', onClick: () => run() }, '▶ تشغيل');
    const clearBtn = h(
        'button',
        {
            type: 'button',
            class: 'btn btn-ghost',
            onClick: async () => {
                if (!editor.getValue().trim()) return;
                if (await confirmDialog({ title: 'مسح الكود؟', message: 'سيُمسح الكود الحالي من المحرر.', okLabel: 'نعم، امسح', danger: true })) {
                    editor.setValue('');
                    editor.clearMarks();
                }
            },
        },
        '🧹 مسح',
    );
    const resetBtn = h(
        'button',
        {
            type: 'button',
            class: 'btn btn-ghost',
            onClick: async () => {
                if (await confirmDialog({ title: 'إعادة الكود الافتراضي؟', message: 'سيُستبدل الكود الحالي بالمثال الافتراضي.', okLabel: 'نعم، أعد الضبط' })) {
                    editor.setValue(DEFAULT_CODE);
                    stdin.value = DEFAULT_INPUT;
                    save(DEFAULT_CODE, DEFAULT_INPUT);
                    editor.clearMarks();
                    showProblems([], null);
                    output.textContent = '';
                    statusLine.textContent = '';
                }
            },
        },
        '↺ إعادة الضبط',
    );

    function setStatus(text, kind = '') {
        statusLine.textContent = text;
        statusLine.className = `pg-status ${kind}`;
    }

    function showProblems(list, d) {
        clear(problems);
        if (!list.length && !(d && d.status !== 'ok')) {
            problems.append(h('p', { class: 'muted' }, 'لا توجد مشاكل ظاهرة.'));
            return;
        }
        const ul = h('ul', { class: 'pg-problem-list' });
        for (const p of list) {
            ul.append(
                h(
                    'li',
                    { class: `is-${p.severity}` },
                    h('button', { type: 'button', class: 'link-btn', onClick: () => editor.gotoLine(p.line) }, `السطر ${p.line}`),
                    h('span', { class: 'pg-sev' }, p.severity === 'warning' ? '⚠' : '✕'),
                    h('span', { class: 'pg-msg', dir: 'ltr' }, p.message),
                ),
            );
        }
        if (d && (d.status === 'runtime_error' || d.status === 'timeout')) ul.append(h('li', { class: 'is-error' }, h('span', { class: 'pg-sev' }, '✕'), h('span', { class: 'pg-msg' }, STATUS_AR[d.status] + (d.stderr || d.message ? ': ' + (d.stderr || d.message).split('\n')[0] : ''))));
        problems.append(ul);
        if (d && d.compile_output) problems.append(h('details', null, h('summary', null, 'مخرجات المترجم الكاملة'), h('pre', { class: 'code pg-raw', dir: 'ltr' }, d.compile_output)));
        if (d && d.status !== 'ok') problems.append(h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => askAi('err_explain') }, '🤖 حلّل الخطأ باستخدام AI'));
    }

    async function run() {
        if (busy) return;
        const code = editor.getValue();
        if (!code.trim()) return setStatus('اكتب كوداً أولاً.', 'warn');
        if (code.length > MAX_CODE) return setStatus(`الكود طويل جداً (الحد الأقصى ${MAX_CODE} حرفاً).`, 'warn');
        if (navigator.onLine === false) return setStatus('لا يوجد اتصال بالإنترنت. تحقق من الاتصال ثم أعد المحاولة.', 'warn');
        busy = true;
        runBtn.disabled = true;
        runBtn.textContent = '⏳ جارٍ الترجمة والتشغيل…';
        setStatus('جارٍ الترجمة والتشغيل…');
        editor.clearMarks();
        const r = await post('/api/run', { code, stdin: stdin.value }, 45000);
        busy = false;
        runBtn.disabled = false;
        runBtn.textContent = '▶ تشغيل';
        if (r.error) {
            setStatus(r.error, 'bad');
            meta.textContent = '';
            return;
        }
        const d = r.data;
        Object.assign(last, { code, status: d.status, stdout: d.stdout, stderr: d.stderr || d.message || '', compile: d.compile_output });
        output.textContent = d.status === 'compile_error' ? '' : [d.stdout, d.stderr].filter(Boolean).join(d.stdout && d.stderr ? '\n' : '') || (d.status === 'ok' ? '(البرنامج لم يطبع شيئاً)' : '');
        const list = d.status === 'compile_error' ? parseProblems(d.compile_output) : [];
        editor.markLines(list);
        showProblems(list, d);
        meta.textContent = [d.time != null ? `⏱ ${d.time} ث` : '', d.memory != null ? `💾 ${(d.memory / 1024).toFixed(1)} MB` : '', 'C++17'].filter(Boolean).join(' · ');
        setStatus(STATUS_AR[d.status] || 'انتهى التشغيل', d.status === 'ok' ? 'ok' : 'bad');
    }

    function aiMessage(mode) {
        const code = editor.getValue().slice(0, 2400);
        const kind = { ok: 'لم يظهر خطأ في الترجمة أو التشغيل (قد توجد أخطاء منطقية)', compile_error: 'خطأ ترجمة (Syntax/Compilation)', runtime_error: 'خطأ أثناء التشغيل (Runtime)', timeout: 'تجاوز وقت التنفيذ', internal: 'غير معروف', '': 'لم يُشغَّل الكود بعد' }[last.status] || 'غير معروف';
        const err = (last.status === 'compile_error' ? last.compile : last.stderr).slice(0, 1200);
        const same = last.code === editor.getValue();
        return [
            'إصدار C++: C++17',
            `حالة آخر تشغيل: ${same ? kind : 'تغيّر الكود بعد آخر تشغيل'}`,
            '',
            'كود الطالب:',
            '```cpp',
            code,
            '```',
            err && same ? `\nرسالة المترجم/التنفيذ:\n\`\`\`\n${err}\n\`\`\`` : '',
            same && last.stdout ? `\nمخرجات البرنامج (مقتطع):\n\`\`\`\n${last.stdout.slice(0, 300)}\n\`\`\`` : '',
            '',
            'المطلوب منك حسب الوضع الحالي.',
        ].join('\n');
    }

    async function askAi(mode) {
        if (aiBusy) return;
        if (!editor.getValue().trim()) return toast('اكتب كوداً أولاً', 'warn');
        aiBusy = true;
        aiButtons.forEach((b) => (b.disabled = true));
        clear(aiOut);
        aiOut.append(h('span', { class: 'typing', role: 'status', 'aria-label': 'المساعد يكتب الآن' }, h('i'), h('i'), h('i')));
        const r = await post('/api/ai', { mode, context: 'مختبر البرمجة', messages: [{ role: 'user', text: aiMessage(mode) }] }, 40000);
        aiBusy = false;
        aiButtons.forEach((b) => (b.disabled = false));
        clear(aiOut);
        if (r.error || typeof r.data.reply !== 'string') {
            aiOut.append(h('p', { class: 'banner banner-warn' }, '⚠ ' + (r.error || 'لم يصل رد من المساعد.')));
            return;
        }
        aiOut.append(h('div', { class: 'msg-body' }, renderMarkdown(r.data.reply)));
        if (r.data.truncated) aiOut.append(h('p', { class: 'muted small' }, 'الرد طويل وقد يكون مقطوعاً.'));
    }

    const aiButtons = AI_KINDS.map((k) => h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => askAi(k.mode) }, h('span', { 'aria-hidden': 'true' }, k.icon + ' '), k.label));

    container.append(
        h('header', { class: 'page-head' }, h('h1', { tabindex: '-1', id: 'view-title' }, 'مختبر البرمجة | C++ Playground'), para('اكتب كود C++17 وشغّله فعلياً، جرّب المدخلات، واطلب من مساعدك البرمجي الذكي شرح الأخطاء. الكود يُحفظ في متصفحك تلقائياً.', 'lead')),
        banner,
        h(
            'section',
            { class: 'card pg' },
            h('div', { class: 'pg-toolbar' }, runBtn, clearBtn, resetBtn, h('span', { class: 'chip', dir: 'ltr' }, 'C++17'), meta),
            editor.el,
            statusLine,
            h('p', { class: 'muted small' }, 'Ctrl + Enter للتشغيل السريع. يُنفَّذ الكود على خادم معزول، وليس على جهازك.'),
            h(
                'div',
                { class: 'pg-panels' },
                h('div', null, h('h2', { class: 'pg-h' }, 'Input'), stdin),
                h('div', null, h('h2', { class: 'pg-h' }, 'Output'), output),
            ),
            h('h2', { class: 'pg-h' }, 'Problems'),
            problems,
            h('h2', { class: 'pg-h' }, '🤖 مساعدك البرمجي الذكي'),
            h('div', { class: 'pg-ai-bar' }, aiButtons),
            aiOut,
        ),
        h('p', { class: 'muted small disclaimer' }, 'قد يخطئ المساعد أحياناً؛ راجع المعلومة المهمة مع دروس المنصة. لا تشارك معلومات شخصية في الكود.'),
    );
    showProblems([], null);

    // Is the compiler service available?
    fetch('/api/run', { headers: { Accept: 'application/json' } })
        .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
        .then((b) => {
            if (!b.configured) {
                banner.hidden = false;
                banner.className = 'banner banner-warn';
                banner.textContent = 'خدمة تشغيل الأكواد غير مفعّلة بعد: لم تُضبط متغيرات Judge0 على الخادم. إن كنت مشرف الموقع فاتبع ملف SETUP-COMPILER.md.';
            }
        })
        .catch(() => {
            banner.hidden = false;
            banner.className = 'banner banner-warn';
            banner.textContent = 'خدمة التشغيل (/api/run) غير متاحة في هذه البيئة. تعمل بعد نشر الموقع على Cloudflare Pages أو تشغيله عبر wrangler.';
        });
    container.querySelector('#view-title').focus({ preventScroll: true });
}
