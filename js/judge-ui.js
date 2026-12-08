// Compiler integration for lesson exercises / stage challenges (used by quizzes.js).
// - judgeReady(id): true only when the server has Judge0 configured AND tests for this exercise.
//   Otherwise quizzes.js keeps using the original structural check, so nothing regresses.
// - judgeVerdict(id, code): runs the server-side Test Cases (public + hidden) via /api/check.
// - runPanel(textarea): "Run" button + Input + Output for trying the code (via /api/run).
import { h, clear, codeBlock } from './ui.js';

const st = { checkReady: false, runReady: false, ids: new Set() };

const probe = (async () => {
    const get = async (url) => {
        try {
            const r = await fetch(url, { headers: { Accept: 'application/json' } });
            return r.ok ? await r.json() : null;
        } catch {
            return null;
        }
    };
    const [c, r] = await Promise.all([get('/api/check'), get('/api/run')]);
    if (c && c.configured && Array.isArray(c.ids)) {
        st.checkReady = true;
        st.ids = new Set(c.ids);
    }
    st.runReady = Boolean(r && r.configured);
})();

export const judgeReady = (id) => st.checkReady && st.ids.has(id);

const STATUS_TEXT = {
    compile_error: 'خطأ في الترجمة (Compilation Error)',
    runtime_error: 'خطأ أثناء التشغيل (Runtime Error)',
    timeout: 'انتهى وقت التنفيذ (Time Limit): ربما توجد حلقة لا تنتهي أو عملية بطيئة جداً',
    wrong: 'المخرجات لا تطابق المتوقع',
    internal: 'تعذّر تشغيل الاختبار',
};

async function post(url, body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    try {
        const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: controller.signal });
        let data = null;
        try {
            data = await res.json();
        } catch {
            data = null;
        }
        if (res.ok && data && data.ok) return { data };
        if (data && data.error && data.error.message) return { error: data.error.message };
        if (res.status === 429) return { error: 'طلبات كثيرة خلال وقت قصير. انتظر قليلاً ثم حاول مرة أخرى.' };
        return { error: 'حدث خطأ غير متوقع. حاول مرة أخرى.' };
    } catch (e) {
        return { error: e && e.name === 'AbortError' ? 'استغرق التشغيل وقتاً طويلاً. حاول مرة أخرى.' : navigator.onLine === false ? 'لا يوجد اتصال بالإنترنت.' : 'تعذّر الاتصال بالخادم. تحقق من اتصالك ثم حاول مرة أخرى.' };
    } finally {
        clearTimeout(timer);
    }
}

function verdictNote(d) {
    const box = h('div', { class: 'judge-result' });
    if (d.status === 'compile_error') {
        box.append(h('p', { class: 'bad' }, '✕ ' + STATUS_TEXT.compile_error), codeBlock(d.compile_output || '(لا توجد تفاصيل)', { title: 'compiler', output: true }));
        return box;
    }
    box.append(h('p', { class: d.passed ? 'ok' : 'bad' }, `${d.passed ? '✓' : '✕'} نجح ${d.passedCount} من ${d.total} اختبارات`));
    const list = h('ul', { class: 'judge-tests' });
    for (const r of d.results) {
        const li = h('li', { class: r.passed ? 'ok' : 'bad' }, h('span', { 'aria-hidden': 'true' }, r.passed ? '✓ ' : '✕ '), r.hidden ? `اختبار مخفي ${r.index}` : `اختبار ${r.index}`, r.passed ? '' : ` — ${STATUS_TEXT[r.status] || r.status}`);
        if (!r.hidden && !r.passed) {
            const det = h('div', { class: 'judge-detail' });
            if (r.input) det.append(h('span', { class: 'io-label' }, 'المدخلات'), codeBlock(r.input.replace(/\n$/, ''), { title: 'input', output: true }));
            det.append(h('span', { class: 'io-label' }, 'المتوقع'), codeBlock(String(r.expected).replace(/\n$/, ''), { title: 'expected', output: true }));
            det.append(h('span', { class: 'io-label' }, 'ناتج كودك'), codeBlock(String(r.actual || '').replace(/\n$/, '') || '(لا شيء)', { title: 'yours', output: true }));
            if (r.stderr) det.append(codeBlock(r.stderr, { title: 'stderr', output: true }));
            li.append(det);
        }
        list.append(li);
    }
    box.append(list);
    if (!d.passed) box.append(h('p', { class: 'muted small' }, 'الاختبارات المخفية لا تُعرض تفاصيلها؛ جرّب حالات مختلفة (قيماً صغيرة وكبيرة وصفراً وسالبة) وتأكد من تنسيق المخرجات.'));
    return box;
}

/** Returns { passed, note } or { error }. */
export async function judgeVerdict(id, code) {
    const r = await post('/api/check', { id, code });
    if (r.error) return { error: r.error };
    return { passed: Boolean(r.data.passed), note: verdictNote(r.data) };
}

/** "Run" panel for exercises. Stays hidden (and adds no elements) when the compiler is not configured. */
export function runPanel(ta) {
    const host = h('div', { class: 'run-panel', hidden: true });
    probe.then(() => {
        if (!st.runReady) return;
        const stdin = h('textarea', { class: 'input run-input', rows: '2', dir: 'ltr', spellcheck: 'false', placeholder: 'مدخلات البرنامج (stdin)، مثل: 5', 'aria-label': 'مدخلات البرنامج' });
        const out = h('pre', { class: 'code run-output', dir: 'ltr', 'aria-live': 'polite' });
        const meta = h('span', { class: 'muted small' });
        let busy = false;
        const btn = h(
            'button',
            {
                type: 'button',
                class: 'btn btn-ghost',
                onClick: async () => {
                    if (busy) return;
                    busy = true;
                    btn.disabled = true;
                    btn.textContent = '⏳ جارٍ التشغيل…';
                    const r = await post('/api/run', { code: ta.value, stdin: stdin.value });
                    busy = false;
                    btn.disabled = false;
                    btn.textContent = '▶ شغّل';
                    clear(out);
                    if (r.error) {
                        out.textContent = r.error;
                        meta.textContent = '';
                        return;
                    }
                    const d = r.data;
                    out.textContent = d.status === 'compile_error' ? d.compile_output : [d.stdout, d.stderr || d.message].filter(Boolean).join('\n') || '(لا مخرجات)';
                    meta.textContent = [STATUS_TEXT[d.status], d.time != null ? `${d.time}s` : '', d.memory != null ? `${Math.round(d.memory / 1024)}MB` : ''].filter(Boolean).join(' · ');
                },
            },
            '▶ شغّل',
        );
        host.append(h('label', { class: 'field-label' }, 'تجربة الكود (اختياري)'), stdin, h('div', { class: 'q-actions' }, btn, meta), out);
        host.hidden = false;
    });
    return host;
}
