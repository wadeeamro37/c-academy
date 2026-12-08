// Curriculum loading and the views built from it: roadmap, dashboard, lesson pages.

import { h, rich, para, clear, codeBlock, highlight, progressBar, timeAgo, toast, confirmDialog, $ } from './ui.js';
import { getState, update, reset, exportJson, importJson, isPersistent } from './storage.js';
import {
    levelInfo,
    BADGES,
    totals,
    nextLesson,
    lessonDone,
    stagePassed,
    stageLessonsDone,
    isStageUnlocked,
    isLessonUnlocked,
    isTestUnlocked,
    unlockRequirement,
    completeLessonQuiz,
    completeExercise,
    recordLast,
    evaluateBadges,
    PASS_PERCENT,
} from './gamification.js';
import { questionView } from './quizzes.js';
import { prefillTutor } from './ai-tutor.js';

const STAGE_FILES = ['stage1', 'stage2', 'stage3', 'stage4', 'stage5', 'stage6', 'stage7'];
let cache = null;

export async function loadCurriculum() {
    if (cache) return cache;
    const mods = await Promise.all(STAGE_FILES.map((f) => import(`./data/${f}.js`)));
    cache = mods.map((m) => m.default).sort((a, b) => a.order - b.order);
    return cache;
}

export function findLesson(stages, id) {
    for (let si = 0; si < stages.length; si++) {
        const li = stages[si].lessons.findIndex((l) => l.id === id);
        if (li !== -1) return { stage: stages[si], stageIndex: si, lesson: stages[si].lessons[li], lessonIndex: li };
    }
    return null;
}

// ------------------------------------------------------------------ visuals
function visual(v) {
    const caption = v.caption ? h('figcaption', { class: 'viz-caption' }, rich(v.caption)) : null;
    const title = v.title ? h('div', { class: 'viz-title' }, rich(v.title)) : null;
    let body;
    if (v.type === 'array') {
        const showIdx = v.indexes !== false;
        body = h(
            'div',
            { class: 'viz-array', dir: 'ltr', role: 'img', 'aria-label': `${v.title || 'مصفوفة'}: ${v.cells.map((c, i) => (showIdx ? `[${i}] ${c}` : c)).join('، ')}` },
            v.cells.map((c, i) =>
                h(
                    'div',
                    { class: `cell${v.highlight === i ? ' is-hl' : ''}`, 'aria-hidden': 'true' },
                    showIdx ? h('span', { class: 'cell-idx' }, String(i)) : null,
                    h('span', { class: 'cell-val', dir: 'auto' }, c),
                ),
            ),
        );
    } else if (v.type === 'grid') {
        if (v.matrix) {
            const cols = Math.max(...v.rows.map((r) => r.length));
            body = h(
                'div',
                { class: 'table-wrap', dir: 'ltr' },
                h(
                    'table',
                    { class: 'viz-table matrix' },
                    h('thead', null, h('tr', null, h('th', { scope: 'col', class: 'corner' }, ''), Array.from({ length: cols }, (_, c) => h('th', { scope: 'col' }, `[${c}]`)))),
                    h('tbody', null, v.rows.map((r, ri) => h('tr', null, h('th', { scope: 'row' }, `[${ri}]`), r.map((c) => h('td', null, c))))),
                ),
            );
        } else {
            const [head, ...rest] = v.rows;
            body = h(
                'div',
                { class: 'table-wrap' },
                h(
                    'table',
                    { class: 'viz-table' },
                    h('thead', null, h('tr', null, head.map((c) => h('th', { scope: 'col' }, h('bdi', null, c))))),
                    h('tbody', null, rest.map((r) => h('tr', null, r.map((c, i) => (i === 0 ? h('th', { scope: 'row' }, h('bdi', null, c)) : h('td', null, h('bdi', null, c))))))),
                ),
            );
        }
    } else if (v.type === 'flow') {
        body = h('ol', { class: 'viz-flow' }, v.steps.map((s) => h('li', null, rich(s))));
    } else if (v.type === 'vars') {
        body = h(
            'div',
            { class: 'viz-vars' },
            v.items.map((it) => h('div', { class: 'var-box' }, h('span', { class: 'var-name', dir: 'auto' }, it.name), h('span', { class: 'var-value', dir: 'ltr' }, it.value), h('span', { class: 'var-type', dir: 'ltr' }, it.type))),
        );
    } else {
        return null;
    }
    return h('figure', { class: `viz viz-${v.type} card` }, title, body, caption);
}

// ------------------------------------------------------------- lesson sections
function section(num, title, ...children) {
    const id = `sec-${num}`;
    return h('section', { class: 'lesson-section', id, 'aria-labelledby': `${id}-h` }, h('h2', { id: `${id}-h` }, h('span', { class: 'sec-num', 'aria-hidden': 'true' }, String(num)), title), ...children);
}

function ioBlocks(example) {
    const out = [];
    if (example.input) out.push(h('div', { class: 'io-pair' }, h('span', { class: 'io-label' }, 'المدخلات (ما يكتبه المستخدم)'), codeBlock(example.input.replace(/\n$/, ''), { title: 'input', output: true })));
    out.push(h('div', { class: 'io-pair' }, h('span', { class: 'io-label' }, 'المخرجات (ما يطبعه البرنامج)'), codeBlock(example.output.replace(/\n$/, ''), { title: 'output', output: true })));
    return out;
}

export function renderLesson(container, stages, lessonId) {
    const found = findLesson(stages, lessonId);
    clear(container);
    if (!found) {
        container.append(h('header', { class: 'page-head' }, h('h1', { tabindex: '-1', id: 'view-title' }, 'الدرس غير موجود'), para('تعذّر العثور على هذا الدرس. ارجع إلى المسار التعليمي واختر درساً من القائمة.'), h('a', { class: 'btn btn-primary', href: '#/path' }, 'المسار التعليمي')));
        return null;
    }
    const { stage, stageIndex, lesson, lessonIndex } = found;

    if (!isLessonUnlocked(stages, stageIndex, lessonIndex)) {
        const reason = !isStageUnlocked(stages, stageIndex) ? unlockRequirement(stages, stageIndex) : `أكمل الدرس السابق «${stage.lessons[lessonIndex - 1].title}» أولاً`;
        container.append(
            h(
                'header',
                { class: 'page-head' },
                h('h1', { tabindex: '-1', id: 'view-title' }, '🔒 هذا الدرس مقفل'),
                para(`لفتح «${lesson.title}»: ${reason}.`, 'lead'),
                h('a', { class: 'btn btn-primary', href: '#/path' }, 'العودة إلى المسار'),
            ),
        );
        return lesson;
    }

    recordLast('lesson', lesson.id, lesson.title);

    const done = lessonDone(lesson.id);
    const prev = lessonIndex > 0 ? stage.lessons[lessonIndex - 1] : null;
    const next = lessonIndex + 1 < stage.lessons.length ? stage.lessons[lessonIndex + 1] : null;
    const nextBar = h('div', { class: 'next-bar card', 'aria-live': 'polite' });

    function renderNextBar() {
        clear(nextBar);
        const isDone = lessonDone(lesson.id);
        nextBar.classList.toggle('is-done', isDone);
        if (!isDone) {
            nextBar.append(h('p', null, 'أجب عن سؤال «اختبر نفسك» بشكل صحيح لإكمال الدرس وفتح ما بعده.'));
            return;
        }
        nextBar.append(h('p', { class: 'next-title' }, '✓ اكتمل هذا الدرس'));
        const row = h('div', { class: 'q-actions wrap' });
        if (next) row.append(h('a', { class: 'btn btn-primary', href: `#/lesson/${next.id}` }, `الدرس التالي: ${next.title}`));
        else row.append(h('a', { class: 'btn btn-primary', href: `#/test/${stage.id}` }, `اختبار المرحلة ${stage.order}`));
        row.append(h('a', { class: 'btn btn-ghost', href: '#/path' }, 'المسار التعليمي'));
        nextBar.append(row);
    }

    const toc = [];
    const secs = [];
    const add = (num, title, ...ch) => {
        toc.push({ num, title });
        secs.push(section(num, title, ...ch));
    };

    add(1, 'مقدمة', para(lesson.intro, 'lead-p'));
    add(2, 'شرح الفكرة', lesson.explanation.map((p) => para(p)), (lesson.visuals || []).map(visual));
    add(3, 'شرح المصطلحات', h('dl', { class: 'terms' }, lesson.terms.map((t) => [h('dt', { dir: 'auto' }, t.term), h('dd', null, rich(t.meaning))])));
    const ex = lesson.example;
    add(4, `مثال: ${ex.title}`, codeBlock(ex.code, { title: 'main.cpp' }));
    add(5, 'شرح الكود سطراً بسطر', h('ol', { class: 'walk' }, ex.walkthrough.map((w) => h('li', null, h('code', { class: 'walk-code', dir: 'ltr' }, highlightInline(w.code)), h('p', null, rich(w.note))))));
    const more = (lesson.moreExamples || []).map((m) => h('div', { class: 'more-example' }, h('h3', null, m.title), codeBlock(m.code, { title: 'main.cpp' }), ioBlocks(m), m.note ? para(m.note, 'muted') : null));
    add(6, 'النتيجة المتوقعة', ex.input ? para('عند تشغيل المثال بالمدخلات الموضحة تحصل على المخرجات التالية. في الطرفية الحقيقية سترى أيضاً ما تكتبه أنت بجانب الرسائل؛ نعرضه هنا منفصلاً للتوضيح.', 'muted') : null, ioBlocks(ex), more);
    add(
        7,
        'أخطاء شائعة',
        h(
            'div',
            { class: 'mistakes' },
            lesson.mistakes.map((m) =>
                h(
                    'article',
                    { class: 'mistake card' },
                    h('h3', null, h('span', { 'aria-hidden': 'true' }, '⚠ '), rich(m.title)),
                    m.wrong ? h('div', { class: 'mk-pair' }, h('div', null, h('span', { class: 'tag tag-bad' }, '✕ خطأ'), codeBlock(m.wrong, { title: 'wrong' })), m.right ? h('div', null, h('span', { class: 'tag tag-good' }, '✓ صحيح'), codeBlock(m.right, { title: 'right' })) : null) : null,
                    para(m.why),
                ),
            ),
        ),
    );
    add(8, 'نصائح مهمة', h('ul', { class: 'tips' }, lesson.tips.map((t) => h('li', null, rich(t)))));

    const quizHost = h('div');
    quizHost.append(
        questionView(lesson.quiz, {
            mode: 'lesson',
            onAnswer: (correct) => {
                if (!correct) return 0;
                const gained = completeLessonQuiz(lesson);
                evaluateBadges(stages);
                renderNextBar();
                return gained;
            },
        }),
    );
    add(9, 'اختبر نفسك', quizHost);

    const exerciseHost = h('div');
    exerciseHost.append(
        h('h3', { class: 'ex-title' }, lesson.exercise.title),
        questionView(
            { ...lesson.exercise, type: 'program', prompt: lesson.exercise.description, testId: `${lesson.id}:exercise` },
            {
                mode: 'lesson',
                onAnswer: (correct, info) => {
                    if (!correct || info.revealed) return 0;
                    const gained = completeExercise(lesson);
                    evaluateBadges(stages);
                    return gained;
                },
            },
        ),
    );
    add(10, 'تمرين تطبيقي', exerciseHost);

    const tocNav = h(
        'nav',
        { class: 'lesson-toc card', 'aria-label': 'محتويات الدرس' },
        h('strong', null, 'في هذا الدرس'),
        h(
            'ol',
            null,
            toc.map((t) =>
                h('li', null, h('button', { type: 'button', class: 'link-btn', onClick: () => document.getElementById(`sec-${t.num}`).scrollIntoView({ behavior: 'smooth', block: 'start' }) }, t.title)),
            ),
        ),
    );

    container.append(
        h(
            'header',
            { class: 'page-head lesson-head' },
            h('nav', { class: 'breadcrumb', 'aria-label': 'مسار التنقل' }, h('a', { href: '#/path' }, 'المسار التعليمي'), h('span', { 'aria-hidden': 'true' }, ' / '), h('span', null, `المرحلة ${stage.order}: ${stage.title}`)),
            h('h1', { tabindex: '-1', id: 'view-title' }, lesson.title),
            h('div', { class: 'meta-row' }, h('span', { class: 'chip' }, `الدرس ${lessonIndex + 1} من ${stage.lessons.length}`), h('span', { class: 'chip' }, `⏱ ${lesson.minutes} دقيقة تقريباً`), done ? h('span', { class: 'chip chip-done' }, '✓ مكتمل') : null),
            h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => prefillTutor({ mode: 'explain', text: '', context: `${stage.title} - ${lesson.title}` }) }, '🤖 اسأل رفيقك البرمجي عن هذا الدرس'),
        ),
        h('div', { class: 'lesson-layout' }, tocNav, h('div', { class: 'lesson-body' }, secs, nextBar)),
        h(
            'nav',
            { class: 'lesson-pager', 'aria-label': 'التنقل بين الدروس' },
            prev ? h('a', { class: 'btn btn-ghost', href: `#/lesson/${prev.id}` }, `→ ${prev.title}`) : h('span'),
            next && done ? h('a', { class: 'btn btn-ghost', href: `#/lesson/${next.id}` }, `${next.title} ←`) : h('span'),
        ),
    );
    renderNextBar();
    return lesson;
}

function highlightInline(code) {
    return highlight(code);
}

// ---------------------------------------------------------------- dashboard
function statBox(label, value, sub) {
    return h('div', { class: 'stat' }, h('span', { class: 'stat-value' }, String(value)), h('span', { class: 'stat-label' }, label), sub ? h('span', { class: 'stat-sub' }, sub) : null);
}

export function renderDashboard(stages) {
    const s = getState();
    const lv = levelInfo(s.xp);
    const t = totals(stages);
    const nl = nextLesson(stages);
    const earned = BADGES.filter((b) => s.badges[b.id]);

    const nameInput = h('input', { type: 'text', id: 'nick', class: 'input', maxlength: '24', autocomplete: 'nickname', value: s.name, placeholder: 'مثال: سارة' });
    const saveName = () => {
        const v = nameInput.value.trim().slice(0, 24);
        if (v === getState().name) return;
        update((st) => {
            st.name = v;
        });
        evaluateBadges(stages);
        window.dispatchEvent(new CustomEvent('academy:name'));
        toast(v ? `أهلاً بك يا ${v}` : 'تم حذف الاسم المستعار', 'ok');
    };
    nameInput.addEventListener('change', saveName);
    nameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            saveName();
            nameInput.blur();
        }
    });

    const last = s.last;
    let lastEl;
    if (last) {
        const href = last.kind === 'test' ? `#/test/${last.id}` : `#/lesson/${last.id}`;
        lastEl = h('p', null, last.kind === 'test' ? 'آخر نشاط: ' : 'آخر درس: ', h('a', { href }, last.title), h('span', { class: 'muted' }, ` · ${timeAgo(last.at)}`));
    } else {
        lastEl = h('p', { class: 'muted' }, 'لم تبدأ أي نشاط بعد. ابدأ بالدرس الأول الآن!');
    }

    const cta = nl
        ? nl.test
            ? h('a', { class: 'btn btn-primary btn-lg', href: `#/test/${nl.stage.id}` }, `اختبار المرحلة ${nl.stage.order}`)
            : h('a', { class: 'btn btn-primary btn-lg', href: `#/lesson/${nl.lesson.id}` }, s.xp > 0 || Object.keys(s.lessons).length ? 'متابعة التعلم' : 'ابدأ الدرس الأول')
        : h('p', { class: 'next-title' }, '🏆 أنهيت كل المراحل. يمكنك مراجعة أي درس في أي وقت.');

    const badgeList = h(
        'ul',
        { class: 'badges' },
        BADGES.map((b) => {
            const got = s.badges[b.id];
            return h('li', { class: `badge ${got ? 'is-earned' : 'is-locked'}` }, h('span', { class: 'badge-icon', 'aria-hidden': 'true' }, got ? b.icon : '🔒'), h('span', { class: 'badge-text' }, h('strong', null, b.title), h('small', null, b.desc), h('small', { class: 'badge-state' }, got ? `✓ مكتسبة ${timeAgo(got)}` : 'لم تُكتسب بعد')));
        }),
    );

    const fileInput = h('input', {
        type: 'file',
        accept: 'application/json,.json',
        class: 'sr-only',
        id: 'import-file',
        onChange: async (e) => {
            const f = e.target.files && e.target.files[0];
            if (!f) return;
            try {
                if (f.size > 200 * 1024) throw new Error('large');
                importJson(await f.text());
                toast('تم استيراد التقدم', 'ok');
                window.dispatchEvent(new HashChangeEvent('hashchange'));
            } catch {
                toast('الملف غير صالح لاستيراد التقدم', 'err');
            }
        },
    });

    return h(
        'section',
        { class: 'dashboard', 'aria-labelledby': 'dash-h' },
        h(
            'div',
            { class: 'card dash-main' },
            h('div', { class: 'dash-top' },
                h('div', { class: 'avatar', 'aria-hidden': 'true' }, (s.name || '؟').slice(0, 1).toUpperCase()),
                h('div', { class: 'dash-name' }, h('h2', { id: 'dash-h' }, s.name ? `أهلاً يا ${s.name}` : 'لوحة الطالب'), h('label', { class: 'field-label', for: 'nick' }, 'اسمك المستعار (يُحفظ على جهازك فقط، دون حساب)'), nameInput),
                h('div', { class: 'level-badge', 'aria-label': `المستوى ${lv.level}: ${lv.title}` }, h('span', { class: 'level-num' }, String(lv.level)), h('span', { class: 'level-title' }, lv.title)),
            ),
            h('div', { class: 'xp-row' }, h('strong', null, `${lv.xp} XP`), h('span', { class: 'muted' }, lv.next ? `تبقّى ${lv.toNext} XP للمستوى ${lv.level + 1}` : 'وصلت إلى أعلى مستوى!')),
            progressBar(lv.percent, 'التقدم نحو المستوى التالي'),
            h('div', { class: 'xp-row' }, h('strong', null, 'التقدم في المنهج'), h('span', { class: 'muted' }, `${t.percent}%`)),
            progressBar(t.percent, 'نسبة التقدم في المنهج'),
            h('div', { class: 'stats' }, statBox('الدروس المكتملة', `${t.doneLessons}/${t.totalLessons}`), statBox('المراحل المجتازة', `${t.passedTests}/${t.totalStages}`), statBox('التحديات المحلولة', `${t.solved}/${t.totalChallenges}`), statBox('الإنجازات', `${earned.length}/${BADGES.length}`)),
            lastEl,
            h('div', { class: 'q-actions wrap' }, cta),
            isPersistent() ? null : h('p', { class: 'banner banner-warn' }, 'تنبيه: المتصفح يمنع حفظ البيانات (ربما بسبب الوضع الخاص)، لذلك سيضيع التقدم عند إغلاق الصفحة.'),
        ),
        h('div', { class: 'card dash-badges' }, h('h2', null, 'الإنجازات'), badgeList),
        h(
            'details',
            { class: 'card data-tools' },
            h('summary', null, 'إدارة بياناتي'),
            h('p', { class: 'muted' }, 'تُحفظ كل بياناتك في متصفحك فقط. يمكنك حفظ نسخة منها أو نقلها إلى جهاز آخر.'),
            h(
                'div',
                { class: 'q-actions wrap' },
                h(
                    'button',
                    {
                        type: 'button',
                        class: 'btn btn-ghost',
                        onClick: () => {
                            const url = URL.createObjectURL(new Blob([exportJson()], { type: 'application/json' }));
                            const a = h('a', { href: url, download: 'cpp-academy-progress.json' });
                            document.body.append(a);
                            a.click();
                            a.remove();
                            setTimeout(() => URL.revokeObjectURL(url), 1000);
                        },
                    },
                    '⬇ حفظ نسخة من تقدمي',
                ),
                h('label', { class: 'btn btn-ghost', for: 'import-file', tabindex: '0', onKeydown: (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), fileInput.click()) }, '⬆ استيراد تقدم'),
                fileInput,
                h(
                    'button',
                    {
                        type: 'button',
                        class: 'btn btn-danger',
                        onClick: async () => {
                            const ok = await confirmDialog({ title: 'مسح التقدم؟', message: 'سيتم حذف نقاطك ودروسك المكتملة وإنجازاتك نهائياً من هذا المتصفح. لا يمكن التراجع.', okLabel: 'نعم، امسح كل شيء', danger: true });
                            if (!ok) return;
                            reset();
                            toast('تم مسح التقدم', 'ok');
                            window.dispatchEvent(new HashChangeEvent('hashchange'));
                        },
                    },
                    '🗑 مسح التقدم',
                ),
            ),
        ),
    );
}

// ---------------------------------------------------------------- roadmap
export function renderPath(container, stages) {
    clear(container);
    container.append(
        h('header', { class: 'page-head' }, h('h1', { tabindex: '-1', id: 'view-title' }, 'المسار التعليمي'), para('سبع مراحل متدرجة من أول سطر كود حتى المصفوفات. تُفتح كل مرحلة بعد إكمال دروس السابقة والنجاح في اختبارها، ويمكنك العودة لأي درس سابق في أي وقت.', 'lead')),
        renderDashboard(stages),
        h('h2', { class: 'section-title' }, 'خريطة التعلم'),
    );
    const road = h('ol', { class: 'roadmap' });
    stages.forEach((st, si) => {
        const unlocked = isStageUnlocked(stages, si);
        const passed = stagePassed(st.id);
        const done = stageLessonsDone(st);
        const state = passed ? 'done' : unlocked ? 'open' : 'locked';
        const statusText = { done: '✓ مكتملة', open: done ? '▶ قيد التقدم' : '▶ متاحة الآن', locked: '🔒 مقفلة' }[state];

        const lessonList = h(
            'ol',
            { class: 'lesson-list' },
            st.lessons.map((l, li) => {
                const ld = lessonDone(l.id);
                const lu = isLessonUnlocked(stages, si, li);
                const icon = ld ? '✓' : lu ? '▶' : '🔒';
                const label = ld ? 'مكتمل' : lu ? 'متاح' : 'مقفل';
                return h(
                    'li',
                    { class: ld ? 'is-done' : lu ? 'is-open' : 'is-locked' },
                    lu
                        ? h('a', { href: `#/lesson/${l.id}` }, h('span', { class: 'li-icon', 'aria-hidden': 'true' }, icon), h('span', { class: 'li-title' }, l.title), h('span', { class: 'li-meta' }, `${label} · ${l.minutes} د`))
                        : h('span', { class: 'locked-item' }, h('span', { class: 'li-icon', 'aria-hidden': 'true' }, icon), h('span', { class: 'li-title' }, l.title), h('span', { class: 'li-meta' }, label)),
                );
            }),
        );
        const testUnlocked = isTestUnlocked(stages, si);
        const t = getState().tests[st.id];
        const testRow = h(
            'div',
            { class: `test-row ${passed ? 'is-done' : testUnlocked ? 'is-open' : 'is-locked'}` },
            h('span', { 'aria-hidden': 'true' }, passed ? '✓' : testUnlocked ? '🎯' : '🔒'),
            h('span', { class: 'li-title' }, `اختبار المرحلة (${st.challenges.length} تحديات)`),
            testUnlocked ? h('a', { class: 'btn btn-primary btn-sm', href: `#/test/${st.id}` }, t ? `أعد الاختبار (أفضل: ${t.best}%)` : 'ابدأ الاختبار') : h('span', { class: 'li-meta' }, unlocked ? `أكمل الدروس أولاً (${done}/${st.lessons.length})` : 'مقفل'),
        );

        const body = unlocked
            ? [para(st.summary, 'muted'), h('ul', { class: 'goals' }, st.goals.map((g) => h('li', null, rich(g)))), lessonList, testRow]
            : [para(st.subtitle, 'muted'), h('div', { class: 'unlock-req' }, h('strong', null, 'شرط الفتح: '), unlockRequirement(stages, si)), h('p', { class: 'muted small' }, `تتضمن ${st.lessons.length} دروس واختباراً من ${st.challenges.length} تحديات.`)];

        road.append(
            h(
                'li',
                { class: `road-item is-${state}` },
                h('div', { class: 'road-node', 'aria-hidden': 'true' }, st.icon),
                h(
                    'article',
                    { class: 'card road-card' },
                    h('header', { class: 'road-head' }, h('div', null, h('span', { class: 'stage-no' }, `المرحلة ${st.order}`), h('h3', null, st.title)), h('span', { class: `status status-${state}` }, statusText)),
                    unlocked ? progressBar(Math.round(((done + (passed ? 1 : 0)) / (st.lessons.length + 1)) * 100), `تقدم المرحلة ${st.order}`) : null,
                    ...body,
                ),
            ),
        );
    });
    container.append(road);
    $('#view-title', container).focus({ preventScroll: true });
}

// -------------------------------------------------------------- home preview
export function renderHomeStages(host, stages) {
    clear(host);
    stages.forEach((st) => {
        host.append(
            h(
                'article',
                { class: 'card stage-mini' },
                h('div', { class: 'stage-mini-top' }, h('span', { class: 'stage-icon', 'aria-hidden': 'true' }, st.icon), h('span', { class: 'stage-no' }, `المرحلة ${st.order}`)),
                h('h3', null, st.title),
                para(st.subtitle, 'muted'),
                h('p', { class: 'small muted' }, `${st.lessons.length} ${st.lessons.length > 2 ? 'دروس' : 'درسان'} · ${st.challenges.length} تحديات`),
            ),
        );
    });
}

export function passThresholdText() {
    return `${PASS_PERCENT}%`;
}
