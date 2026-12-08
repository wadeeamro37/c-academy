// Lightweight C++ editor: a transparent <textarea> over a highlighted <pre> (reuses highlight() from ui.js),
// with a line-number gutter and error-line marks. No external library, so it works under the site's strict CSP
// and stays usable on phones.
import { h, clear, highlight } from './ui.js';

export function createEditor({ value = '', onChange, onRun, label = 'محرر C++' } = {}) {
    const gutter = h('pre', { class: 'ed-gutter', 'aria-hidden': 'true' });
    const code = h('code');
    const hl = h('pre', { class: 'ed-hl', 'aria-hidden': 'true' }, code);
    const marksIn = h('div', { class: 'ed-marks-in' });
    const marks = h('div', { class: 'ed-marks', 'aria-hidden': 'true' }, marksIn);
    const ta = h('textarea', { class: 'ed-input', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', wrap: 'off', dir: 'ltr', 'aria-label': label });
    const el = h('div', { class: 'editor', dir: 'ltr' }, gutter, h('div', { class: 'ed-body' }, marks, hl, ta));
    let flagged = new Map(); // line -> 'error' | 'warning'
    let lineCount = 0;

    const lineHeight = () => parseFloat(getComputedStyle(ta).lineHeight) || 24;

    function drawGutter() {
        clear(gutter);
        for (let i = 1; i <= lineCount; i++) gutter.append(h('span', { class: flagged.has(i) ? `ed-gn is-${flagged.get(i)}` : 'ed-gn' }, String(i)), '\n');
    }

    function drawMarks() {
        clear(marksIn);
        const lh = lineHeight();
        for (const [line, sev] of flagged) {
            const m = h('div', { class: `ed-mark is-${sev}` });
            m.style.top = `${(line - 1) * lh}px`;
            m.style.height = `${lh}px`;
            marksIn.append(m);
        }
    }

    function render() {
        const v = ta.value;
        clear(code);
        code.append(highlight(v), '\n');
        const n = v.split('\n').length;
        if (n !== lineCount) {
            lineCount = n;
            drawGutter();
        }
    }

    function syncScroll() {
        hl.scrollTop = ta.scrollTop;
        hl.scrollLeft = ta.scrollLeft;
        gutter.scrollTop = ta.scrollTop;
        marksIn.style.transform = `translateY(${-ta.scrollTop}px)`;
    }

    function insert(text) {
        ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, 'end');
        ta.dispatchEvent(new Event('input', { bubbles: true }));
    }

    ta.addEventListener('input', () => {
        render();
        syncScroll();
        if (onChange) onChange(ta.value);
    });
    ta.addEventListener('scroll', syncScroll);
    ta.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            if (onRun) onRun();
        } else if (e.key === 'Tab' && !e.shiftKey) {
            // Tab inserts spaces; press Escape first to move focus away with Tab (keyboard accessibility).
            if (ta.dataset.escaped === '1') return;
            e.preventDefault();
            insert('    ');
        } else if (e.key === 'Escape') {
            ta.dataset.escaped = '1';
            setTimeout(() => delete ta.dataset.escaped, 1500);
        } else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && ta.selectionStart === ta.selectionEnd) {
            // keep the indentation of the current line (+4 after an opening brace)
            const before = ta.value.slice(0, ta.selectionStart);
            const line = before.slice(before.lastIndexOf('\n') + 1);
            const indent = /^[ \t]*/.exec(line)[0];
            e.preventDefault();
            insert('\n' + indent + (/\{\s*$/.test(line) ? '    ' : ''));
        }
    });

    ta.value = value;
    render();
    // Metrics are only available once attached; redraw the marks when the editor first becomes visible.
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => drawMarks()).observe(el);

    return {
        el,
        textarea: ta,
        getValue: () => ta.value,
        setValue(v) {
            ta.value = v;
            render();
            syncScroll();
            if (onChange) onChange(ta.value);
        },
        /** lines: array of { line, severity } */
        markLines(lines) {
            flagged = new Map();
            for (const { line, severity } of lines) if (line >= 1 && !(flagged.get(line) === 'error')) flagged.set(line, severity === 'warning' ? 'warning' : 'error');
            drawGutter();
            drawMarks();
        },
        clearMarks() {
            flagged = new Map();
            drawGutter();
            drawMarks();
        },
        gotoLine(n) {
            const lines = ta.value.split('\n');
            const line = Math.max(1, Math.min(n, lines.length));
            const start = lines.slice(0, line - 1).reduce((s, l) => s + l.length + 1, 0);
            ta.focus();
            ta.setSelectionRange(start, start + lines[line - 1].length);
            ta.scrollTop = Math.max(0, (line - 1) * lineHeight() - ta.clientHeight / 3);
            syncScroll();
        },
        focus: () => ta.focus(),
    };
}
