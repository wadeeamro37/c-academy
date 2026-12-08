// Question components (6 challenge types), stage tests and the challenges page.

import { h, rich, para, codeBlock, highlight, clear, shuffle, progressBar, toast } from './ui.js';
import { getState } from './storage.js';
import {
    awardOnce,
    questionXp,
    markQuestionSolved,
    recordTest,
    evaluateBadges,
    recordLast,
    isStageUnlocked,
    isTestUnlocked,
    stagePassed,
    stageLessonsDone,
    unlockRequirement,
    PASS_PERCENT,
    XP,
} from './gamification.js';
import { prefillTutor } from './ai-tutor.js';
import { judgeReady, judgeVerdict, runPanel } from './judge-ui.js';

export const TYPE_LABELS = {
    mcq: 'اختيار من متعدد',
    tf: 'صح أو خطأ',
    output: 'توقّع الناتج',
    error: 'اكتشف الخطأ',
    complete: 'أكمل الكود',
    program: 'تحدٍّ برمجي',
};

const STARTER = '#include <iostream>\nusing namespace std;\n\nint main() {\n    \n    return 0;\n}\n';

let uid = 0;
const nextId = (p) => `${p}-${++uid}`;

function stripComments(code) {
    return code.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
}

function normalizeAnswer(s) {
    return String(s).replace(/\s+/g, '');
}

/**
 * Mounts one interactive question.
 * opts: { number, total, mode: 'lesson' | 'test', onAnswer(correct, info) => xpGained, onNext?, nextLabel? }
 */
export function questionView(q, opts = {}) {
    const mode = opts.mode || 'lesson';
    const root = h('section', { class: 'question card', 'aria-label': 'سؤال' });
    const state = { revealed: false, answered: false, passedOnce: false };

    function head() {
        return h(
            'div',
            { class: 'q-meta' },
            h('span', { class: `chip chip-${q.type}` }, TYPE_LABELS[q.type] || q.type),
            opts.number ? h('span', { class: 'q-count' }, `السؤال ${opts.number} من ${opts.total}`) : null,
        );
    }

    function showFeedback(box, correct, { gained = 0, extra, showExplanation = true, revealed = false } = {}) {
        clear(box);
        box.className = `q-feedback ${correct ? 'is-correct' : 'is-wrong'}`;
        box.append(
            h('p', { class: 'fb-title' }, h('span', { 'aria-hidden': 'true' }, correct ? '✓ ' : '✕ '), correct ? 'إجابة صحيحة، أحسنت!' : revealed ? 'تم عرض الحل، حاول فهمه ثم جرّب سؤالاً آخر.' : 'الإجابة غير صحيحة.'),
        );
        if (extra) box.append(extra);
        if (showExplanation && q.explanation) box.append(h('div', { class: 'fb-explain' }, h('strong', null, 'الشرح: '), rich(q.explanation)));
        if (correct) {
            box.append(h('p', { class: 'fb-xp' }, gained > 0 ? `+${gained} XP` : 'سبق أن حصلت على نقاط هذا السؤال، فلا تُمنح نقاط مكررة.'));
        } else if (mode === 'lesson' && !revealed) {
            box.append(h('p', { class: 'fb-xp muted' }, 'لا بأس بالخطأ، هو جزء من التعلم. أعد المحاولة بعد قراءة الشرح.'));
        }
    }

    function finishButtons(box, correct) {
        const row = h('div', { class: 'q-actions' });
        if (mode === 'lesson' && !correct) {
            row.append(h('button', { type: 'button', class: 'btn btn-primary', onClick: () => render() }, 'أعد المحاولة'));
        }
        if (opts.onNext) row.append(h('button', { type: 'button', class: 'btn btn-primary', onClick: opts.onNext }, opts.nextLabel || 'التالي'));
        box.after(row);
        const first = row.querySelector('button');
        if (first) first.focus();
    }

    // ------------------------------------------------------------ choice types
    function renderChoice() {
        const name = nextId('opt');
        const isTf = q.type === 'tf';
        const items = isTf
            ? [
                  { text: 'صح', idx: 0 },
                  { text: 'خطأ', idx: 1 },
              ]
            : shuffle(q.options.map((text, idx) => ({ text, idx })));
        const correctIdx = isTf ? (q.answer ? 0 : 1) : q.answer;
        const mono = q.type === 'output';

        const labels = items.map((it) => {
            const input = h('input', { type: 'radio', name, value: String(it.idx) });
            return h('label', { class: 'opt', 'data-idx': it.idx }, input, h('span', { class: `opt-text${mono ? ' mono' : ''}`, dir: mono ? 'ltr' : 'auto' }, it.text), h('span', { class: 'opt-mark', 'aria-hidden': 'true' }));
        });
        const fieldset = h('fieldset', { class: 'options' }, h('legend', { class: 'sr-only' }, 'اختر إجابة واحدة'), labels);
        const box = h('div', { class: 'q-feedback', role: 'status', 'aria-live': 'polite' });
        const checkBtn = h(
            'button',
            {
                type: 'button',
                class: 'btn btn-primary',
                disabled: true,
                onClick: () => {
                    const chosen = fieldset.querySelector('input:checked');
                    if (!chosen) return;
                    const correct = Number(chosen.value) === correctIdx;
                    state.answered = true;
                    fieldset.disabled = true;
                    checkBtn.hidden = true;
                    labels.forEach((l) => {
                        const idx = Number(l.dataset.idx);
                        const mark = l.querySelector('.opt-mark');
                        if (idx === Number(chosen.value)) {
                            l.classList.add(correct ? 'is-correct' : 'is-wrong');
                            mark.textContent = correct ? '✓' : '✕';
                        } else if (!correct && mode === 'test' && idx === correctIdx) {
                            l.classList.add('is-correct');
                            mark.textContent = '✓';
                        }
                    });
                    const gained = opts.onAnswer ? opts.onAnswer(correct, {}) || 0 : 0;
                    showFeedback(box, correct, { gained });
                    finishButtons(box, correct);
                },
            },
            'تحقق من الإجابة',
        );
        fieldset.addEventListener('change', () => (checkBtn.disabled = false));
        return [fieldset, h('div', { class: 'q-actions' }, checkBtn), box];
    }

    // ---------------------------------------------------------------- complete
    function renderComplete() {
        const [pre, post] = q.code.split('____');
        const input = h('input', { type: 'text', class: 'blank', dir: 'ltr', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off', 'aria-label': 'الجزء الناقص من الكود', size: '8' });
        const codeEl = h('pre', { class: 'code complete-code', dir: 'ltr' }, h('code', null, highlight(pre), input, highlight(post.replace(/\n$/, ''))));
        const box = h('div', { class: 'q-feedback', role: 'status', 'aria-live': 'polite' });
        const chips =
            Array.isArray(q.options) && q.options.length
                ? h(
                      'div',
                      { class: 'chips', role: 'group', 'aria-label': 'اقتراحات' },
                      shuffle(q.options).map((o) =>
                          h(
                              'button',
                              {
                                  type: 'button',
                                  class: 'chip-btn',
                                  dir: 'ltr',
                                  onClick: () => {
                                      input.value = o;
                                      input.focus();
                                  },
                              },
                              o,
                          ),
                      ),
                  )
                : null;
        const check = () => {
            if (!input.value.trim()) {
                toast('اكتب الجزء الناقص أولاً', 'warn');
                input.focus();
                return;
            }
            const given = normalizeAnswer(input.value);
            const correct = q.answers.some((a) => normalizeAnswer(a) === given);
            state.answered = true;
            input.disabled = true;
            checkBtn.hidden = true;
            input.classList.add(correct ? 'is-correct' : 'is-wrong');
            const gained = opts.onAnswer ? opts.onAnswer(correct, {}) || 0 : 0;
            showFeedback(box, correct, { gained, extra: correct ? null : mode === 'test' ? h('p', null, 'الإجابة الصحيحة: ', h('code', { class: 'inline-code', dir: 'ltr' }, q.answers[0])) : null });
            finishButtons(box, correct);
        };
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                check();
            }
        });
        const checkBtn = h('button', { type: 'button', class: 'btn btn-primary', onClick: check }, 'تحقق من الإجابة');
        return [codeEl, chips, h('div', { class: 'q-actions' }, checkBtn), box];
    }

    // ----------------------------------------------------------------- program
    function renderProgram() {
        const ta = h('textarea', { class: 'code-editor', dir: 'ltr', rows: '12', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', 'aria-label': 'اكتب كود C++ هنا' });
        ta.value = STARTER;
        ta.addEventListener('keydown', (e) => {
            if (e.key === 'Tab' && !e.shiftKey) {
                // Tab inserts spaces; Escape then Tab leaves the field for keyboard users.
                if (ta.dataset.escaped === '1') return;
                e.preventDefault();
                const { selectionStart: s, selectionEnd: en } = ta;
                ta.setRangeText('    ', s, en, 'end');
            } else if (e.key === 'Escape') {
                ta.dataset.escaped = '1';
                setTimeout(() => delete ta.dataset.escaped, 1500);
            }
        });
        const box = h('div', { class: 'q-feedback', role: 'status', 'aria-live': 'polite' });
        const extras = h('div', { class: 'q-extras' });

        const info = [];
        if (q.stdin) info.push(h('div', { class: 'io-pair' }, h('span', { class: 'io-label' }, 'مدخلات الاختبار'), codeBlock(q.stdin.replace(/\n$/, ''), { title: 'input', output: true })));
        if (q.expectedOutput) info.push(h('div', { class: 'io-pair' }, h('span', { class: 'io-label' }, 'المخرجات المتوقعة'), codeBlock(q.expectedOutput.replace(/\n$/, ''), { title: 'output', output: true })));

        let forced = null; // verdict coming from the server-side Test Cases
        const check = async () => {
            const tid = q.testId || q.id;
            if (!forced && judgeReady(tid)) {
                checkBtn.disabled = true;
                const v = await judgeVerdict(tid, ta.value);
                checkBtn.disabled = false;
                if (v.error) {
                    clear(box);
                    box.className = 'q-feedback is-wrong';
                    box.append(h('p', { class: 'fb-title' }, h('span', { 'aria-hidden': 'true' }, '⚠ '), v.error));
                    return;
                }
                forced = { correct: v.passed, note: v.note };
                try {
                    await check();
                } finally {
                    forced = null;
                }
                return;
            }
            const code = ta.value;
            const clean = stripComments(code);
            const results = [];
            results.push({ ok: /int\s+main\s*\(/.test(clean), msg: 'يحتوي البرنامج على الدالة int main()' });
            results.push({ ok: /return\s+0\s*;/.test(clean) || !/return/.test(clean), msg: 'ينتهي main بـ return 0; (أو بدون return)' });
            for (const c of q.checks || []) {
                let ok = false;
                try {
                    ok = new RegExp(c.re, c.flags || '').test(clean);
                } catch {
                    ok = false;
                }
                results.push({ ok, msg: c.msg });
            }
            // balanced braces / parentheses sanity check
            const bal = (o, c) => (clean.split(o).length === clean.split(c).length);
            results.push({ ok: bal('{', '}') && bal('(', ')'), msg: 'الأقواس {} و () متوازنة' });
            const correct = forced ? forced.correct : results.every((r) => r.ok);
            const list = h(
                'ul',
                { class: 'check-list' },
                results.map((r) => h('li', { class: r.ok ? 'ok' : 'bad' }, h('span', { 'aria-hidden': 'true' }, r.ok ? '✓ ' : '✕ '), r.msg)),
            );
            const note = forced ? forced.note : h('div', null, list, h('p', { class: 'muted small' }, 'يفحص الموقع بنية الكود فقط ولا يشغّله. للتأكد الكامل جرّبه على جهازك أو اطلب مراجعته من رفيقك البرمجي.'));
            if (mode === 'test') {
                // One graded result per question: only a pass (or skipping) ends it; failed checks can be retried.
                if (correct) {
                    state.answered = true;
                    const gained = opts.onAnswer ? opts.onAnswer(true, { revealed: state.revealed }) || 0 : 0;
                    ta.readOnly = true;
                    checkBtn.hidden = true;
                    skipBtn.hidden = true;
                    showFeedback(box, true, { gained, extra: note });
                    finishButtons(box, true);
                } else {
                    clear(box);
                    box.className = 'q-feedback is-wrong';
                    box.append(h('p', { class: 'fb-title' }, h('span', { 'aria-hidden': 'true' }, '✕ '), 'الكود لا يحقق كل الشروط بعد. عدّله وجرّب مرة أخرى.'), note);
                }
                return;
            }
            let gained = 0;
            if (opts.onAnswer && !state.revealed) gained = opts.onAnswer(correct, { revealed: false }) || 0;
            showFeedback(box, correct, { gained, extra: note, showExplanation: correct });
            if (state.revealed && correct) box.append(h('p', { class: 'fb-xp muted' }, 'لا تُمنح نقاط بعد عرض الحل.'));
            if (correct && opts.onNext && !state.passedOnce) {
                state.passedOnce = true;
                box.after(h('div', { class: 'q-actions' }, h('button', { type: 'button', class: 'btn btn-primary', onClick: opts.onNext }, opts.nextLabel || 'التالي')));
            }
        };

        const checkBtn = h('button', { type: 'button', class: 'btn btn-primary', onClick: check }, 'تحقق من الكود');
        const hintBtn = h(
            'button',
            {
                type: 'button',
                class: 'btn btn-ghost',
                onClick: () => {
                    hintBtn.disabled = true;
                    extras.append(h('div', { class: 'hint-box' }, h('strong', null, 'تلميح: '), rich(q.hint)));
                },
            },
            '💡 تلميح',
        );
        const solBtn = h(
            'button',
            {
                type: 'button',
                class: 'btn btn-ghost',
                onClick: () => {
                    state.revealed = true;
                    solBtn.disabled = true;
                    extras.append(h('div', { class: 'solution-box' }, h('strong', null, 'الحل النموذجي:'), codeBlock(q.solution, { title: 'solution.cpp' }), h('p', { class: 'muted small' }, mode === 'test' ? 'بعد عرض الحل يُحتسب هذا السؤال غير محلول.' : 'بعد عرض الحل لا تُمنح نقاط لهذا التمرين.')));
                    if (mode === 'test') endUnsolved(true);
                },
            },
            'عرض الحل',
        );
        const skipBtn = h('button', { type: 'button', class: 'btn btn-ghost', hidden: mode !== 'test', onClick: () => endUnsolved(false) }, 'تخطَّ السؤال');
        function endUnsolved(revealed) {
            if (state.answered) return;
            state.answered = true;
            checkBtn.hidden = true;
            skipBtn.hidden = true;
            hintBtn.disabled = true;
            solBtn.disabled = true;
            ta.readOnly = true;
            if (opts.onAnswer) opts.onAnswer(false, { revealed: true });
            showFeedback(box, false, { revealed, showExplanation: true });
            finishButtons(box, false);
        }
        const askBtn = h(
            'button',
            {
                type: 'button',
                class: 'btn btn-ghost',
                onClick: () => prefillTutor({ mode: 'debug', text: `راجع محاولتي في هذه المسألة:\n${q.prompt || q.description}\n\nكودي:\n\`\`\`cpp\n${ta.value}\n\`\`\``, context: q.title || 'تحدٍّ برمجي' }),
            },
            '🤖 راجع كودي مع رفيقك',
        );
        return [info, ta, runPanel(ta), h('div', { class: 'q-actions wrap' }, checkBtn, hintBtn, solBtn, skipBtn, askBtn), extras, box];
    }

    function render() {
        clear(root);
        state.answered = false;
        state.passedOnce = false;
        root.append(head(), para(q.prompt || q.description, 'q-prompt'));
        if (q.code && q.type !== 'complete') root.append(codeBlock(q.code.replace(/\n$/, ''), { title: q.type === 'error' ? 'code.cpp' : 'program.cpp' }));
        if (q.type === 'output' && q.stdin) root.append(h('div', { class: 'io-pair' }, h('span', { class: 'io-label' }, 'مدخلات البرنامج'), codeBlock(q.stdin.replace(/\n$/, ''), { title: 'input', output: true })));
        const body = q.type === 'complete' ? renderComplete() : q.type === 'program' ? renderProgram() : renderChoice();
        root.append(...body.flat().filter(Boolean));
    }
    render();
    return root;
}

// ------------------------------------------------------------------ stage test
export function renderTest(container, stage, ctx) {
    const { stages, index, navigate } = ctx;
    const questions = stage.challenges;
    const best = (getState().tests[stage.id] || {}).best;

    function intro() {
        clear(container);
        const types = [...new Set(questions.map((q) => q.type))];
        container.append(
            h(
                'header',
                { class: 'page-head' },
                h('a', { class: 'back-link', href: '#/path' }, '← المسار التعليمي'),
                h('h1', { tabindex: '-1', id: 'view-title' }, `اختبار المرحلة ${stage.order}: ${stage.title}`),
                para(`${questions.length} أسئلة متنوعة. تحتاج إلى ${PASS_PERCENT}% على الأقل لتجتاز المرحلة وتفتح التالية، ويمكنك إعادة المحاولة بلا حد.`, 'lead'),
            ),
            h(
                'div',
                { class: 'card test-intro' },
                h('ul', { class: 'meta-list' }, h('li', null, `عدد الأسئلة: ${questions.length}`), h('li', null, `أنواع الأسئلة: ${types.map((t) => TYPE_LABELS[t]).join('، ')}`), h('li', null, best !== undefined ? `أفضل نتيجة سابقة: ${best}%` : 'لم تحاول هذا الاختبار بعد'), h('li', null, 'تُمنح نقاط XP عن كل سؤال تجيب عليه صحيحاً لأول مرة فقط، فلا تتكرر النقاط عند الإعادة.')),
                h('button', { type: 'button', class: 'btn btn-primary btn-lg', onClick: () => run(0, { correct: 0, gained: 0 }) }, best !== undefined ? 'أعد المحاولة' : 'ابدأ الاختبار'),
            ),
        );
        container.querySelector('#view-title').focus();
    }

    function run(i, tally) {
        clear(container);
        const q = questions[i];
        container.append(
            h('header', { class: 'page-head compact' }, h('a', { class: 'back-link', href: '#/path' }, '← خروج من الاختبار'), h('h1', { tabindex: '-1', id: 'view-title' }, `اختبار: ${stage.title}`)),
            progressBar(Math.round((i / questions.length) * 100), `تقدم الاختبار: ${i} من ${questions.length}`),
        );
        const view = questionView(q, {
            mode: 'test',
            number: i + 1,
            total: questions.length,
            nextLabel: i + 1 < questions.length ? 'السؤال التالي' : 'عرض النتيجة',
            onAnswer: (correct, info) => {
                let gained = 0;
                if (correct && !info.revealed) {
                    markQuestionSolved(q.id);
                    gained = awardOnce(`q:${q.id}`, questionXp(q.type), 'تحدٍّ');
                    tally.correct += 1;
                    tally.gained += gained;
                }
                return gained;
            },
            onNext: () => (i + 1 < questions.length ? run(i + 1, tally) : finish(tally)),
        });
        container.append(view);
        container.querySelector('#view-title').focus({ preventScroll: true });
        view.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }

    function finish(tally) {
        const res = recordTest(stage, tally.correct, questions.length, tally.gained);
        recordLast('test', stage.id, `اختبار ${stage.title}`);
        evaluateBadges(stages);
        clear(container);
        const nextStage = stages[index + 1];
        const nextUnlocked = nextStage && isStageUnlocked(stages, index + 1);
        container.append(
            h(
                'header',
                { class: 'page-head' },
                h('h1', { tabindex: '-1', id: 'view-title' }, res.passed ? 'أحسنت! اجتزت الاختبار' : 'لم تصل إلى حد النجاح هذه المرة'),
            ),
            h(
                'div',
                { class: `card result-card ${res.passed ? 'is-pass' : 'is-fail'}` },
                h('div', { class: 'score', 'aria-label': `النتيجة ${res.percent} بالمئة` }, h('span', { class: 'score-num' }, `${res.percent}%`), h('span', { class: 'score-sub' }, `${tally.correct} من ${questions.length} إجابات صحيحة`)),
                para(
                    res.passed
                        ? res.perfect
                            ? 'درجة كاملة! فهمت المرحلة فهماً ممتازاً.'
                            : 'نتيجة جيدة. راجع الأسئلة التي أخطأت فيها إن أردت إتقان المرحلة أكثر.'
                        : `تحتاج إلى ${PASS_PERCENT}% على الأقل. راجع دروس المرحلة ثم أعد المحاولة، فالتكرار طريق الإتقان.`,
                ),
                h('p', { class: 'fb-xp' }, res.gained > 0 ? `حصلت في هذه المحاولة على ${res.gained} XP` : 'لم تُمنح نقاط جديدة في هذه المحاولة (النقاط تُمنح لمرة واحدة لكل سؤال).'),
                h(
                    'div',
                    { class: 'q-actions wrap' },
                    h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => run(0, { correct: 0, gained: 0 }) }, 'أعد الاختبار'),
                    res.passed && nextStage && nextUnlocked ? h('a', { class: 'btn btn-primary', href: `#/lesson/${nextStage.lessons[0].id}` }, `ابدأ المرحلة ${nextStage.order}`) : null,
                    res.passed && !nextStage ? h('a', { class: 'btn btn-primary', href: '#/path' }, 'عرض إنجازاتك') : null,
                    !res.passed ? h('a', { class: 'btn btn-primary', href: `#/lesson/${stage.lessons[0].id}` }, 'راجع الدروس') : null,
                    h('a', { class: 'btn btn-ghost', href: '#/path' }, 'العودة للمسار'),
                ),
            ),
        );
        container.querySelector('#view-title').focus();
        window.scrollTo({ top: 0 });
    }

    intro();
    void navigate;
}

// ------------------------------------------------------------ challenges page
export function renderChallengesPage(container, stages) {
    clear(container);
    container.append(
        h(
            'header',
            { class: 'page-head' },
            h('h1', { tabindex: '-1', id: 'view-title' }, 'التحديات'),
            para('في نهاية كل مرحلة اختبار من التحديات المتنوعة: اختيار من متعدد، توقّع الناتج، اكتشاف الخطأ، إكمال الكود، صح أو خطأ، ومسائل برمجية. ينفتح الاختبار بعد إكمال دروس المرحلة.', 'lead'),
        ),
    );
    const grid = h('div', { class: 'stage-grid' });
    stages.forEach((s, i) => {
        const t = getState().tests[s.id];
        const unlocked = isTestUnlocked(stages, i);
        const stageOpen = isStageUnlocked(stages, i);
        const done = stageLessonsDone(s);
        const types = [...new Set(s.challenges.map((q) => q.type))];
        const status = stagePassed(s.id) ? { cls: 'ok', text: `✓ ناجح (أفضل نتيجة ${t.best}%)` } : unlocked ? { cls: 'ready', text: t ? `أفضل نتيجة ${t.best}%` : 'جاهز للتجربة' } : { cls: 'locked', text: '🔒 مقفل' };
        grid.append(
            h(
                'article',
                { class: `card stage-card ${status.cls}` },
                h('div', { class: 'stage-icon', 'aria-hidden': 'true' }, s.icon),
                h('h2', null, `المرحلة ${s.order}: ${s.title}`),
                h('p', { class: 'muted' }, `${s.challenges.length} تحديات`),
                h('div', { class: 'chips' }, types.map((tp) => h('span', { class: `chip chip-${tp}` }, TYPE_LABELS[tp]))),
                h('p', { class: `status status-${status.cls}` }, status.text),
                unlocked
                    ? h('a', { class: 'btn btn-primary', href: `#/test/${s.id}` }, t ? 'أعد الاختبار' : 'ابدأ الاختبار')
                    : h('p', { class: 'muted small' }, stageOpen ? `أكمل دروس المرحلة أولاً (${done}/${s.lessons.length})` : unlockRequirement(stages, i)),
            ),
        );
    });
    container.append(grid);

    container.append(
        h(
            'section',
            { class: 'card xp-table' },
            h('h2', null, 'كيف تُحسب النقاط؟'),
            h(
                'table',
                null,
                h('caption', { class: 'sr-only' }, 'جدول نقاط XP'),
                h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'النشاط'), h('th', { scope: 'col' }, 'النقاط'))),
                h(
                    'tbody',
                    null,
                    [
                        ['إكمال درس (اجتياز سؤاله القصير)', `${XP.lessonComplete + XP.lessonQuiz}`],
                        ['تمرين تطبيقي (أول نجاح بدون عرض الحل)', `${XP.exercise}`],
                        ['اختيار من متعدد / صح أو خطأ', `${XP.byType.mcq}`],
                        ['توقّع الناتج / اكتشاف الخطأ / إكمال الكود', `${XP.byType.output}`],
                        ['تحدٍّ برمجي', `${XP.byType.program}`],
                        ['اجتياز اختبار المرحلة لأول مرة', `${XP.stagePass}`],
                        ['درجة كاملة 100%', `${XP.perfectTest}`],
                    ].map(([a, b]) => h('tr', null, h('td', null, a), h('td', null, `+${b}`))),
                ),
            ),
            h('p', { class: 'muted small' }, 'تُمنح النقاط لمرة واحدة فقط لكل سؤال أو درس، فلا فائدة من تكرار الإجابة نفسها للحصول على نقاط إضافية.'),
        ),
    );
    container.querySelector('#view-title').focus({ preventScroll: true });
}
