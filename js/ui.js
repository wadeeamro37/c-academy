// Shared UI helpers: DOM builder, safe rich text, C++ highlighting, toasts, dialogs, theme.

import { getTheme, saveTheme } from './storage.js';

// ------------------------------------------------------------------ DOM builder
export function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) {
        for (const [k, v] of Object.entries(attrs)) {
            if (v === undefined || v === null || v === false) continue;
            if (k === 'class') el.className = v;
            else if (k === 'text') el.textContent = v;
            else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
            else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'hidden') el[k] = v;
            else el.setAttribute(k, v === true ? '' : String(v));
        }
    }
    append(el, children);
    return el;
}

export function append(el, children) {
    for (const c of children.flat(Infinity)) {
        if (c === null || c === undefined || c === false) continue;
        el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
}

export function clear(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
    return el;
}

export function $(sel, root = document) {
    return root.querySelector(sel);
}

export function $$(sel, root = document) {
    return [...root.querySelectorAll(sel)];
}

// --------------------------------------------------------------------- rich text

/** Inline Markdown: bold, italic, inline code, and safe links. */
export function rich(text) {
    const frag = document.createDocumentFragment();

    const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g;

    String(text ?? '').split(pattern).forEach((part) => {
        if (!part) return;

        if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
            frag.append(
                h('code', { class: 'inline-code', dir: 'ltr' }, part.slice(1, -1))
            );
        } else if (part.startsWith('**') && part.endsWith('**')) {
            frag.append(h('strong', null, part.slice(2, -2)));
        } else if (part.startsWith('*') && part.endsWith('*')) {
            frag.append(h('em', null, part.slice(1, -1)));
        } else if (part.startsWith('[') && part.includes('](')) {
            const match = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);

            if (match) {
                frag.append(
                    h('a', {
                        href: match[2],
                        target: '_blank',
                        rel: 'noopener noreferrer'
                    }, match[1])
                );
            } else {
                frag.append(document.createTextNode(part));
            }
        } else {
            frag.append(document.createTextNode(part));
        }
    });

    return frag;
}

/** A paragraph with inline Markdown. Used by lessons and quizzes. */
export function para(text, cls) {
    return h('p', cls ? { class: cls } : null, rich(text));
}

// ------------------------------------------------------------------ C++ highlight
const KEYWORDS = new Set(
    'if else for while do switch case default break continue return const using namespace true false void auto struct class new delete sizeof static inline'.split(' '),
);
const TYPES = new Set('int double float char bool string long short unsigned signed size_t'.split(' '));
const TOKEN_RE =
    /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(#\s*include\s*<[^>\n]+>|#\s*\w+)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])')|(\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?[fFlLuU]*\b)|([A-Za-z_]\w*)|(\s+)|([\s\S])/g;

export function highlight(code) {
    const frag = document.createDocumentFragment();
    let m;
    TOKEN_RE.lastIndex = 0;
    const src = String(code);
    while ((m = TOKEN_RE.exec(src))) {
        const [tok, comment, pp, str, num, ident] = m;
        let cls = '';
        if (comment) cls = 'tok-comment';
        else if (pp) cls = 'tok-pp';
        else if (str) cls = 'tok-str';
        else if (num) cls = 'tok-num';
        else if (ident) {
            if (KEYWORDS.has(ident)) cls = 'tok-kw';
            else if (TYPES.has(ident)) cls = 'tok-type';
            else if (src[m.index + tok.length] === '(') cls = 'tok-fn';
            else if (ident === 'cout' || ident === 'cin' || ident === 'endl' || ident === 'std') cls = 'tok-io';
        }
        if (cls) frag.append(h('span', { class: cls }, tok));
        else frag.append(document.createTextNode(tok));
    }
    return frag;
}

export async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        try {
            const ta = h('textarea', { 'aria-hidden': 'true', tabindex: '-1', class: 'sr-offscreen' });
            ta.value = text;
            document.body.append(ta);
            ta.select();
            const ok = document.execCommand('copy');
            ta.remove();
            return ok;
        } catch {
            return false;
        }
    }
}

export function codeBlock(code, { title = 'C++', output = false } = {}) {
    const text = String(code).replace(/\n$/, '');
    const btn = h(
        'button',
        {
            type: 'button',
            class: 'btn btn-ghost btn-sm copy-btn',
            'aria-label': 'نسخ الكود',
            onClick: async () => {
                const ok = await copyText(text);
                toast(ok ? 'تم نسخ الكود' : 'تعذّر النسخ، حدّد الكود وانسخه يدوياً', ok ? 'ok' : 'warn');
                if (ok) {
                    btn.textContent = 'تم النسخ ✓';
                    setTimeout(() => (btn.textContent = 'نسخ'), 1600);
                }
            },
        },
        'نسخ',
    );
    return h(
        'figure',
        { class: 'code-block' + (output ? ' is-output' : '') },
        h('figcaption', { class: 'code-head' }, h('span', { class: 'code-title', dir: 'ltr' }, title), btn),
        h('pre', { class: 'code', dir: 'ltr', tabindex: '0' }, h('code', null, output ? text : highlight(text))),
    );
}

// ------------------------------------------------------------ block-level Markdown
// Safe renderer for AI replies: builds DOM nodes only (never innerHTML), so no
// external library and no XSS risk. Supports headings, paragraphs, bullet and
// numbered lists, tables, quotes, horizontal rules and fenced code blocks.

const MD_FENCE = /^\s*```\s*([\w+#.-]*)\s*$/;
const MD_HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const MD_HR = /^\s*([-*_])(?:\s*\1){2,}\s*$/;
const MD_LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const MD_QUOTE = /^\s*>\s?(.*)$/;
const MD_TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function mdSplitRow(line) {
    let s = line.trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
    return s.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim());
}

function mdStartsBlock(line, next) {
    return (
        MD_FENCE.test(line) ||
        MD_HEADING.test(line) ||
        MD_HR.test(line) ||
        MD_LIST.test(line) ||
        MD_QUOTE.test(line) ||
        (line.includes('|') && next !== undefined && MD_TABLE_SEP.test(next))
    );
}

function mdInline(text) {
    return rich(text);
}

export function renderMarkdown(src) {
    const root = document.createDocumentFragment();

    const text = String(src ?? '')
        .replace(/\r\n?/g, '\n')
        // stray "نسخ" / "cpp" lines pasted before a code fence
        .replace(/^[ \t]*(?:نسخ|cpp|c\+\+)(?:[ \t]*(?:نسخ|cpp|c\+\+))*[ \t]*\n(?=[ \t]*```)/gim, '');

    const lines = text.split('\n');
    let i = 0;

    while (i < lines.length) {
        const line = lines[i];

        if (!line.trim()) {
            i++;
            continue;
        }

        // fenced code
        let m = line.match(MD_FENCE);
        if (m) {
            const lang = (m[1] || '').toLowerCase();
            const buf = [];
            i++;
            while (i < lines.length && !MD_FENCE.test(lines[i])) buf.push(lines[i++]);
            i++; // closing fence (or end of text)
            const isCpp = !lang || ['cpp', 'c++', 'cc', 'cxx', 'c', 'h', 'hpp'].includes(lang);
            root.append(
                codeBlock(buf.join('\n'), {
                    title: isCpp ? 'C++' : lang,
                    output: !isCpp,
                }),
            );
            continue;
        }

        // heading
        m = line.match(MD_HEADING);
        if (m) {
            root.append(h(`h${Math.min(m[1].length + 2, 6)}`, { class: 'md-heading' }, mdInline(m[2])));
            i++;
            continue;
        }

        // horizontal rule
        if (MD_HR.test(line)) {
            root.append(h('hr', { class: 'md-hr' }));
            i++;
            continue;
        }

        // table
        if (line.includes('|') && i + 1 < lines.length && MD_TABLE_SEP.test(lines[i + 1])) {
            const head = mdSplitRow(line);
            i += 2;
            const rows = [];
            while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
                rows.push(mdSplitRow(lines[i]));
                i++;
            }
            const cols = head.length;
            root.append(
                h(
                    'div',
                    { class: 'md-table-wrap' },
                    h(
                        'table',
                        { class: 'md-table' },
                        h('thead', null, h('tr', null, head.map((c) => h('th', null, mdInline(c))))),
                        h(
                            'tbody',
                            null,
                            rows.map((r) =>
                                h(
                                    'tr',
                                    null,
                                    Array.from({ length: cols }, (_, k) => h('td', null, mdInline(r[k] ?? ''))),
                                ),
                            ),
                        ),
                    ),
                ),
            );
            continue;
        }

        // blockquote
        if (MD_QUOTE.test(line)) {
            const buf = [];
            while (i < lines.length && MD_QUOTE.test(lines[i])) {
                buf.push(lines[i].match(MD_QUOTE)[1]);
                i++;
            }
            root.append(h('blockquote', { class: 'md-quote' }, renderMarkdown(buf.join('\n'))));
            continue;
        }

        // list (flat; nested items are shown as items of the same list)
        m = line.match(MD_LIST);
        if (m) {
            const ordered = /\d/.test(m[2]);
            const items = [];
            while (i < lines.length) {
                const lm = lines[i].match(MD_LIST);
                if (!lm || /\d/.test(lm[2]) !== ordered) break;
                items.push(lm[3]);
                i++;
            }
            root.append(h(ordered ? 'ol' : 'ul', { class: 'md-list' }, items.map((it) => h('li', null, mdInline(it)))));
            continue;
        }

        // paragraph
        const buf = [];
        while (i < lines.length && lines[i].trim() && (buf.length === 0 || !mdStartsBlock(lines[i], lines[i + 1]))) {
            buf.push(lines[i]);
            i++;
        }
        const kids = [];
        buf.forEach((l, idx) => {
            if (idx) kids.push(h('br'));
            kids.push(mdInline(l.trim()));
        });
        root.append(h('p', { class: 'md-p' }, kids));
    }

    return root;
}

// ------------------------------------------------------------------------ toasts
let toastHost;
export function toast(message, kind = 'info', ms = 3200) {
    toastHost ||= document.getElementById('toasts');
    if (!toastHost) return;
    const icon = { ok: '✓', warn: '!', info: 'ℹ', xp: '✦', err: '✕' }[kind] || 'ℹ';
    const el = h('div', { class: `toast toast-${kind}`, role: 'status' }, h('span', { class: 'toast-icon', 'aria-hidden': 'true' }, icon), h('span', null, message));
    toastHost.append(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => {
        el.classList.remove('show');
        setTimeout(() => el.remove(), 300);
    }, ms);
}

// ------------------------------------------------------------------ celebrations
const reducedMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function celebrate({ icon = '🎉', title, text, tone = 'badge' }) {
    const host = document.getElementById('celebrate');
    if (!host) return;
    const card = h(
        'div',
        { class: `celebrate-card tone-${tone}`, role: 'alert' },
        h('div', { class: 'celebrate-icon', 'aria-hidden': 'true' }, icon),
        h('div', null, h('strong', { class: 'celebrate-title' }, title), text ? h('p', { class: 'celebrate-text' }, text) : null),
        h('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'aria-label': 'إغلاق', onClick: () => card.remove() }, '✕'),
    );
    if (!reducedMotion()) {
        const colors = ['#8b5cf6', '#22d3ee', '#f59e0b', '#34d399', '#f472b6'];
        const burst = h('div', { class: 'confetti', 'aria-hidden': 'true' });
        for (let i = 0; i < 22; i++) {
            const p = h('i');
            p.style.setProperty('--x', `${Math.round((Math.random() - 0.5) * 360)}px`);
            p.style.setProperty('--y', `${Math.round(60 + Math.random() * 120)}px`);
            p.style.setProperty('--r', `${Math.round(Math.random() * 720)}deg`);
            p.style.setProperty('--d', `${Math.round(Math.random() * 250)}ms`);
            p.style.background = colors[i % colors.length];
            burst.append(p);
        }
        card.append(burst);
    }
    host.append(card);
    setTimeout(() => card.remove(), 5200);
}

// ---------------------------------------------------------------------- dialogs
export function confirmDialog({ title, message, okLabel = 'تأكيد', cancelLabel = 'إلغاء', danger = false }) {
    const dlg = document.getElementById('dialog');
    if (!dlg || typeof dlg.showModal !== 'function') return Promise.resolve(window.confirm(`${title}\n${message}`));
    clear(dlg);
    return new Promise((resolve) => {
        const close = (v) => {
            dlg.close();
            resolve(v);
        };
        dlg.append(
            h(
                'form',
                { method: 'dialog', class: 'dialog-body', onSubmit: (e) => e.preventDefault() },
                h('h2', { class: 'dialog-title' }, title),
                h('p', null, message),
                h(
                    'div',
                    { class: 'dialog-actions' },
                    h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => close(false) }, cancelLabel),
                    h('button', { type: 'button', class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, onClick: () => close(true) }, okLabel),
                ),
            ),
        );
        dlg.addEventListener('cancel', () => resolve(false), { once: true });
        dlg.showModal();
    });
}

// ------------------------------------------------------------------------ theme
export function initTheme() {
    const saved = getTheme();
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(saved || (prefersDark ? 'dark' : 'light'), false);
}

export function applyTheme(theme, persist = true) {
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0b1020' : '#f8fafc');
    const btn = document.getElementById('theme-toggle');
    if (btn) {
        btn.setAttribute('aria-pressed', String(theme === 'dark'));
        btn.setAttribute('aria-label', theme === 'dark' ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي');
        btn.title = theme === 'dark' ? 'الوضع النهاري' : 'الوضع الليلي';
        const icon = btn.querySelector('.theme-icon');
        if (icon) icon.textContent = theme === 'dark' ? '☀️' : '🌙';
    }
    if (persist) saveTheme(theme);
}

export function toggleTheme() {
    applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
}

// ------------------------------------------------------------------------ misc
export function timeAgo(ts) {
    if (!ts) return '';
    const s = Math.max(1, Math.round((Date.now() - ts) / 1000));
    if (s < 60) return 'قبل لحظات';
    const m = Math.round(s / 60);
    if (m < 60) return m === 1 ? 'قبل دقيقة' : m === 2 ? 'قبل دقيقتين' : m <= 10 ? `قبل ${m} دقائق` : `قبل ${m} دقيقة`;
    const hr = Math.round(m / 60);
    if (hr < 24) return hr === 1 ? 'قبل ساعة' : hr === 2 ? 'قبل ساعتين' : hr <= 10 ? `قبل ${hr} ساعات` : `قبل ${hr} ساعة`;
    const d = Math.round(hr / 24);
    return d === 1 ? 'أمس' : d === 2 ? 'قبل يومين' : d <= 10 ? `قبل ${d} أيام` : `قبل ${d} يوماً`;
}

export function progressBar(percent, label) {
    const bar = h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(percent), 'aria-label': label }, h('span', { class: 'progress-fill' }));
    bar.firstChild.style.width = `${Math.max(0, Math.min(100, percent))}%`;
    return bar;
}

export function shuffle(arr, rnd = Math.random) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

export function setTitle(t) {
    document.title = t ? `${t} | C++ أكاديمي` : 'C++ أكاديمي | ابدأ من الصفر، وفكّر كمبرمج';
}
