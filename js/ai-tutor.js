// «رفيقك البرمجي»: chat UI for the /api/ai endpoint. The API key never reaches the browser.

import { h, rich, clear, codeBlock, toast } from './ui.js';

const CHAT_KEY = 'cppacademy.chat';
const CTX_KEY = 'cppacademy.aictx';
const PREFILL_KEY = 'cppacademy.prefill';
const MAX_CHARS = 4000;
const REQUEST_TIMEOUT_MS = 40000;

export const MODES = [
    { id: 'explain', label: 'اشرح لي مفهوماً', icon: '📖', placeholder: 'اسأل عن أي مفهوم في C++، مثل: ما الفرق بين while و do while؟', suggestions: ['ما الفرق بين while و do while؟', 'لماذا يبدأ فهرس المصفوفة من الصفر؟', 'ما الفرق بين المعامل والقيمة المرسلة في الدوال؟'] },
    { id: 'analyze', label: 'حلّل الكود', icon: '🔍', placeholder: 'الصق الكود هنا ليشرحه لك سطراً بسطر', template: 'اشرح لي هذا الكود سطراً بسطر:\n```cpp\n\n```', cursorOffset: -4 },
    { id: 'debug', label: 'اكتشف الخطأ', icon: '🐞', placeholder: 'الصق الكود واذكر الخطأ الذي يظهر لك (إن وُجد)', template: 'ما الخطأ في هذا الكود؟\n```cpp\n\n```', cursorOffset: -4 },
    { id: 'hint', label: 'أعطني تلميحاً', icon: '💡', placeholder: 'صف المسألة التي تحاول حلها وما وصلت إليه', suggestions: ['أريد برنامجاً يطبع مجموع الأعداد الزوجية من 1 إلى n، من أين أبدأ؟', 'كيف أفكر في إيجاد أكبر عدد في مصفوفة؟'] },
    { id: 'quiz', label: 'اختبر معلوماتي', icon: '🎯', placeholder: 'اكتب الموضوع الذي تريد أن يختبرك فيه', suggestions: ['اختبرني في الحلقات for و while', 'اختبرني في الدوال', 'اختبرني في المصفوفات'] },
];

const state = { mode: 'explain', messages: [], busy: false, context: '', configured: null };

function loadSession() {
    try {
        const raw = sessionStorage.getItem(CHAT_KEY);
        state.messages = raw ? JSON.parse(raw).filter((m) => m && typeof m.text === 'string' && (m.role === 'user' || m.role === 'assistant')) : [];
        state.context = sessionStorage.getItem(CTX_KEY) || '';
    } catch {
        state.messages = [];
    }
}

function saveSession() {
    try {
        sessionStorage.setItem(CHAT_KEY, JSON.stringify(state.messages.slice(-40)));
        if (state.context) sessionStorage.setItem(CTX_KEY, state.context);
        else sessionStorage.removeItem(CTX_KEY);
    } catch {
        /* ignore */
    }
}

/** Opens the tutor with a draft message (not sent automatically). */
export function prefillTutor({ mode = 'explain', text = '', context = '' }) {
    try {
        sessionStorage.setItem(PREFILL_KEY, JSON.stringify({ mode, text, context }));
    } catch {
        /* ignore */
    }
    if (location.hash === '#/ai') window.dispatchEvent(new HashChangeEvent('hashchange'));
    else location.hash = '#/ai';
}

// ------------------------------------------------------------------ markdown-lite


export function renderMarkdown(text) {
    const frag = document.createDocumentFragment();
    const parts = String(text ?? '').split(/```/);

    parts.forEach((part, i) => {
        if (i % 2 === 1) {
            const nl = part.indexOf('\n');

            const lang = (nl === -1 ? part : part.slice(0, nl))
                .replace(/\*\*نسخ\*\*/g, '')
                .replace(/نسخ/g, '')
                .trim();

            const body = nl === -1 ? '' : part.slice(nl + 1);

            frag.append(
                codeBlock(body.replace(/\n+$/, ''), {
                    title: lang || 'code'
                })
            );
        } else {
            frag.append(...blocks(part));
        }
    });

    return frag;
}



function blocks(text) {
    const out = [];
    let list = null;
    let para = [];
    let tableRows = [];

    // إصلاح علامات Markdown التي قد يرسلها النموذج بشكل غير صحيح.
    const normalized = String(text ?? '')
    .replace(/\\\|/g, '|')
    // فصل صفوف الجدول حتى لو أرسلها النموذج في سطر واحد
    .replace(/\|\s+\|(?=\s*(?:[-:]|\|))/g, '|\n|')
    .replace(/\|\s*\|\s*/g, '|\n|')
    .replace(/[ \t]+/g, ' ');
    const flushPara = () => {
        if (para.length) {
            out.push(h('p', null, rich(para.join(' '))));
        }
        para = [];
    };

    const flushList = () => {
        if (list) out.push(list);
        list = null;
    };

    const flushTable = () => {
        if (!tableRows.length) return;

        const parseRow = row =>
            row.trim()
                .replace(/^\|/, '')
                .replace(/\|$/, '')
                .split('|')
                .map(cell => cell.trim());

        // تجاهل صف الفواصل الذي يحدد رؤوس الجدول.
        const rows = tableRows.filter(row =>
            !/^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(row)
        );

        if (rows.length) {
            const headers = parseRow(rows[0]);

            const table = h('table', {
                class: 'md-table'
            });

            const thead = h('thead');
            const headerRow = h('tr');

            headers.forEach(cell => {
                headerRow.append(h('th', null, rich(cell)));
            });

            thead.append(headerRow);
            table.append(thead);

            const tbody = h('tbody');

            rows.slice(1).forEach(row => {
                const cells = parseRow(row);
                const tr = h('tr');

                headers.forEach((_, index) => {
                    tr.append(
                        h('td', null, rich(cells[index] || ''))
                    );
                });

                tbody.append(tr);
            });

            table.append(tbody);

            out.push(
                h('div', { class: 'md-table-wrap' }, table)
            );
        }

        tableRows = [];
    };

   const isTableRow = line => {
    const trimmed = line.trim();
    return trimmed.startsWith('|') &&
           trimmed.endsWith('|') &&
           trimmed.split('|').length >= 3;
};

    for (const raw of normalized.split('\n')) {
        const line = raw.trim();

        const bullet = /^[-*•]\s+(.*)$/.exec(line);
        const numbered = /^(\d+)[.)]\s+(.*)$/.exec(line);
        const heading = /^(#{1,4})\s+(.*)$/.exec(line);

        if (/^---+$/.test(line)) {
            flushPara();
            flushList();
            flushTable();
            out.push(h('hr'));
            continue;
        }

        if (isTableRow(line)) {
            flushPara();
            flushList();
            tableRows.push(line);
            continue;
        }

        flushTable();

        if (!line) {
            flushPara();
            flushList();
        } else if (heading) {
            flushPara();
            flushList();

            const level = heading[1].length + 1;

            out.push(
                h(`h${level}`, { class: 'md-h' }, rich(heading[2]))
            );
        } else if (bullet || numbered) {
            flushPara();

            const tag = numbered ? 'ol' : 'ul';

            if (!list || list.tagName.toLowerCase() !== tag) {
                flushList();
                list = h(tag, { class: 'md-list' });
            }

            list.append(
                h('li', null, rich(bullet ? bullet[1] : numbered[2]))
            );
        } else {
            flushList();
            para.push(line);
        }
    }

    flushPara();
    flushList();
    flushTable();

    return out;
}



// -------------------------------------------------------------------- view
export function renderTutor(container) {
    loadSession();
    clear(container);

    // pick up a draft sent from a lesson / challenge
    let prefill = null;
    try {
        const raw = sessionStorage.getItem(PREFILL_KEY);
        if (raw) {
            prefill = JSON.parse(raw);
            sessionStorage.removeItem(PREFILL_KEY);
        }
    } catch {
        prefill = null;
    }
    if (prefill) {
        if (MODES.some((m) => m.id === prefill.mode)) state.mode = prefill.mode;
        if (typeof prefill.context === 'string') state.context = prefill.context.slice(0, 200);
    }

    const banner = h('div', { class: 'banner', hidden: true, role: 'status' });
    const log = h('div', { class: 'chat-log', role: 'log', 'aria-live': 'polite', 'aria-relevant': 'additions', tabindex: '0', 'aria-label': 'سجل المحادثة' });
    const input = h('textarea', { class: 'chat-input', rows: '3', maxlength: String(MAX_CHARS), 'aria-label': 'اكتب رسالتك', dir: 'auto' });
    const counter = h('span', { class: 'muted small', 'aria-hidden': 'true' }, `0 / ${MAX_CHARS}`);
    const sendBtn = h('button', { type: 'submit', class: 'btn btn-primary' }, h('span', null, 'إرسال'), h('span', { 'aria-hidden': 'true' }, ' ➤'));
    const modeBar = h('div', { class: 'mode-bar', role: 'radiogroup', 'aria-label': 'وضع المساعد' });
    const suggestions = h('div', { class: 'chips suggestions', 'aria-label': 'اقتراحات' });
    const ctxChip = h('div', { class: 'ctx-chip', hidden: true });

    function renderContext() {
        clear(ctxChip);
        ctxChip.hidden = !state.context;
        if (state.context) {
            ctxChip.append(
                h('span', null, `السياق: ${state.context}`),
                h(
                    'button',
                    {
                        type: 'button',
                        class: 'btn btn-ghost btn-sm',
                        'aria-label': 'إزالة السياق',
                        onClick: () => {
                            state.context = '';
                            saveSession();
                            renderContext();
                        },
                    },
                    '✕',
                ),
            );
        }
    }

    function applyMode(id, { fill = false } = {}) {
        state.mode = id;
        const m = MODES.find((x) => x.id === id);
        input.placeholder = m.placeholder;
        $modeButtons.forEach((b) => {
            const on = b.dataset.mode === id;
            b.setAttribute('aria-checked', String(on));
            b.classList.toggle('is-active', on);
            b.tabIndex = on ? 0 : -1;
        });
        clear(suggestions);
        (m.suggestions || []).forEach((sug) =>
            suggestions.append(
                h(
                    'button',
                    {
                        type: 'button',
                        class: 'chip-btn',
                        onClick: () => {
                            input.value = sug;
                            onInput();
                            input.focus();
                        },
                    },
                    sug,
                ),
            ),
        );
        if (fill && m.template && !input.value.trim()) {
            input.value = m.template;
            onInput();
            input.focus();
            const pos = input.value.length + (m.cursorOffset || 0);
            input.setSelectionRange(pos, pos);
        }
    }

    const $modeButtons = MODES.map((m) =>
        h(
            'button',
            {
                type: 'button',
                role: 'radio',
                class: 'mode-btn',
                'data-mode': m.id,
                'aria-checked': 'false',
                onClick: () => applyMode(m.id, { fill: true }),
                onKeydown: (e) => {
                    const i = MODES.findIndex((x) => x.id === state.mode);
                    let n = null;
                    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') n = (i + 1) % MODES.length;
                    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') n = (i - 1 + MODES.length) % MODES.length;
                    if (n !== null) {
                        e.preventDefault();
                        applyMode(MODES[n].id);
                        $modeButtons[n].focus();
                    }
                },
            },
            h('span', { 'aria-hidden': 'true' }, m.icon + ' '),
            m.label,
        ),
    );
    modeBar.append(...$modeButtons);

    function scrollDown() {
        log.scrollTop = log.scrollHeight;
    }

    function bubble(role, content, extraClass = '') {
        const el = h('div', { class: `msg msg-${role} ${extraClass}` }, h('div', { class: 'msg-who', 'aria-hidden': 'true' }, role === 'user' ? 'أنت' : 'رفيقك البرمجي'), h('div', { class: 'msg-body' }, content));
        log.append(el);
        scrollDown();
        return el;
    }

    function drawHistory() {
        clear(log);
        bubble(
            'assistant',
            h(
                'div',
                null,
                h('p', null, 'أهلاً بك! أنا «رفيقك البرمجي»، مساعدك في تعلم C++. أشرح المفاهيم بالتدريج، وأحلل الأكواد، وأساعدك في اكتشاف الأخطاء، وأعطيك تلميحات دون كشف الحل عندما تطلب ذلك.'),
                h('p', { class: 'muted' }, 'اختر وضعاً من الأعلى أو اكتب سؤالك مباشرة. تذكّر أنني قد أخطئ أحياناً، فراجع المعلومة المهمة مع دروس المنصة.'),
            ),
            'welcome',
        );
        for (const m of state.messages) bubble(m.role, m.role === 'user' ? h('p', { class: 'user-text', dir: 'auto' }, m.text) : renderMarkdown(m.text));
    }

    function errorMessage(status, body) {
        if (body && body.error && body.error.message) return body.error.message;
        if (status === 404) return 'خدمة المساعد غير متاحة في هذه البيئة (تعمل بعد نشر الموقع على Cloudflare Pages).';
        if (status === 429) return 'طلبات كثيرة خلال وقت قصير. انتظر قليلاً ثم حاول مرة أخرى.';
        if (status === 0) return 'تعذّر الاتصال بالخادم. تحقق من اتصالك بالإنترنت ثم حاول مرة أخرى.';
        return 'حدث خطأ غير متوقع. حاول مرة أخرى.';
    }

    async function send() {
        const text = input.value.trim();
        if (!text || state.busy) return;
        if (text.length > MAX_CHARS) {
            toast(`الرسالة أطول من ${MAX_CHARS} حرفاً`, 'warn');
            return;
        }
        state.messages.push({ role: 'user', text });
        saveSession();
        bubble('user', h('p', { class: 'user-text', dir: 'auto' }, text));
        input.value = '';
        onInput();
        await request();
    }

    async function request() {
        state.busy = true;
        sendBtn.disabled = true;
        input.disabled = true;
        const typing = bubble('assistant', h('span', { class: 'typing', role: 'status', 'aria-label': 'رفيقك البرمجي يكتب الآن' }, h('i'), h('i'), h('i')), 'is-typing');
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
        try {
            const res = await fetch('/api/ai', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ mode: state.mode, context: state.context, messages: state.messages.slice(-12).map((m) => ({ role: m.role, text: m.text })) }),
                signal: controller.signal,
            });
            let body = null;
            try {
                body = await res.json();
            } catch {
                body = null;
            }
            typing.remove();
            if (res.ok && body && body.ok && typeof body.reply === 'string') {
                state.messages.push({ role: 'assistant', text: body.reply });
                saveSession();
                bubble('assistant', renderMarkdown(body.reply));
                if (body.truncated) toast('الرد طويل وقد يكون مقطوعاً، اطلب منه المتابعة', 'info');
            } else {
                showError(errorMessage(res.status, body), res.status === 503 && body && body.error && body.error.code === 'NOT_CONFIGURED');
            }
        } catch (e) {
            typing.remove();
            showError(e && e.name === 'AbortError' ? 'استغرق الرد وقتاً طويلاً. حاول مرة أخرى بسؤال أقصر.' : errorMessage(0));
        } finally {
            clearTimeout(timer);
            state.busy = false;
            sendBtn.disabled = false;
            input.disabled = false;
            input.focus();
        }
    }

    function showError(message, notConfigured = false) {
        const retry = notConfigured
            ? null
            : h(
                  'button',
                  {
                      type: 'button',
                      class: 'btn btn-ghost btn-sm',
                      onClick: () => {
                          el.remove();
                          request();
                      },
                  },
                  'إعادة المحاولة',
              );
        const el = bubble('assistant', h('div', null, h('p', null, h('span', { 'aria-hidden': 'true' }, '⚠ '), message), retry), 'is-error');
    }

    function onInput() {
        counter.textContent = `${input.value.length} / ${MAX_CHARS}`;
        input.style.height = 'auto';
        input.style.height = `${Math.min(input.scrollHeight, 220)}px`;
    }

    input.addEventListener('input', onInput);
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
            e.preventDefault();
            send();
        }
    });

    const form = h(
        'form',
        {
            class: 'composer',
            onSubmit: (e) => {
                e.preventDefault();
                send();
            },
        },
        input,
        h('div', { class: 'composer-bar' }, counter, h('span', { class: 'muted small' }, 'Enter للإرسال، وShift+Enter لسطر جديد'), sendBtn),
    );

    container.append(
        h(
            'header',
            { class: 'page-head' },
            h('h1', { tabindex: '-1', id: 'view-title' }, 'رفيقك البرمجي'),
            h('p', { class: 'lead' }, 'مساعد ذكي متخصص في تعليم C++ بالعربية، متصل بنموذج Google Gemini عبر خادم الموقع.'),
        ),
        banner,
        h(
            'div',
            { class: 'chat card' },
            h('div', { class: 'chat-top' }, modeBar, h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => {
                if (state.busy) return;
                state.messages = [];
                saveSession();
                drawHistory();
                toast('بدأت محادثة جديدة', 'ok');
            } }, '🗑 محادثة جديدة')),
            ctxChip,
            log,
            suggestions,
            form,
        ),
        h('p', { class: 'muted small disclaimer' }, 'لا يُنفَّذ أي كود تكتبه على الخادم؛ يُرسل إلى النموذج كنص للشرح فقط. لا تشارك معلومات شخصية أو كلمات مرور في المحادثة.'),
    );

    renderContext();
    drawHistory();
    applyMode(state.mode);
    if (prefill && prefill.text) {
        input.value = String(prefill.text).slice(0, MAX_CHARS);
        toast('جهّزت لك الرسالة، راجعها ثم اضغط إرسال', 'info');
    }
    onInput();
    container.querySelector('#view-title').focus({ preventScroll: true });

    // Is the server ready? (GET returns only a boolean, never the key)
    fetch('/api/ai', { method: 'GET', headers: { Accept: 'application/json' } })
        .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
        .then((b) => {
            state.configured = Boolean(b && b.configured);
            if (!state.configured) {
                banner.hidden = false;
                banner.className = 'banner banner-warn';
                banner.textContent = 'المساعد الذكي غير مفعّل بعد: لم يُضبط مفتاح GEMINI_API_KEY على الخادم. إن كنت مشرف الموقع فاتبع تعليمات README لتفعيله.';
            }
        })
        .catch(() => {
            banner.hidden = false;
            banner.className = 'banner banner-warn';
            banner.textContent = 'خدمة المساعد (/api/ai) غير متاحة في هذه البيئة. تعمل بعد نشر الموقع على Cloudflare Pages أو تشغيله محلياً عبر wrangler.';
        });
}

export function setTutorContext(text) {
    state.context = String(text || '').slice(0, 200);
    try {
        if (state.context) sessionStorage.setItem(CTX_KEY, state.context);
        else sessionStorage.removeItem(CTX_KEY);
    } catch {
        /* ignore */
    }
}
