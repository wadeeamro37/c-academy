// Application bootstrap: routing, rendering views and wiring gamification events to the UI.

import { h, clear, para, rich, highlight, initTheme, toggleTheme, celebrate, toast, setTitle, $ } from './ui.js';
import { getState, subscribe } from './storage.js';
import { on, levelInfo, nextLesson, isStageUnlocked, isTestUnlocked, stageLessonsDone, unlockRequirement, totals, evaluateBadges } from './gamification.js';
import { initNavigation, parseRoute } from './navigation.js';
import { loadCurriculum, renderLesson, renderPath, renderHomeStages } from './lessons.js';
import { renderTest, renderChallengesPage } from './quizzes.js';
import { renderTutor } from './ai-tutor.js';

const home = document.getElementById('view-home');
const view = document.getElementById('view');
let stages = null;
let loadError = null;

// ---------------------------------------------------------- gamification events
let xpBuffer = 0;
let xpTimer = null;
on('xp', ({ amount }) => {
    xpBuffer += amount;
    clearTimeout(xpTimer);
    xpTimer = setTimeout(() => {
        toast(`+${xpBuffer} XP`, 'xp', 2600);
        xpBuffer = 0;
    }, 350);
});
on('levelup', (lv) => celebrate({ icon: '🚀', title: `وصلت إلى المستوى ${lv.level}: ${lv.title}`, text: 'استمر، كل درس يقرّبك من الاحتراف!', tone: 'level' }));
on('badge', (b) => celebrate({ icon: b.icon, title: `إنجاز جديد: ${b.title}`, text: b.desc, tone: 'badge' }));
on('test', ({ stage, passed, firstPass }) => {
    if (!passed || !firstPass || !stages) return;
    celebrate({ icon: '🏅', title: `اجتزت المرحلة ${stage.order}: ${stage.title}`, text: 'عمل رائع!', tone: 'stage' });
    const idx = stages.findIndex((s) => s.id === stage.id);
    const next = stages[idx + 1];
    if (next && isStageUnlocked(stages, idx + 1)) {
        setTimeout(() => celebrate({ icon: '🔓', title: `انفتحت المرحلة ${next.order}`, text: next.title, tone: 'unlock' }), 700);
    }
});

// ------------------------------------------------------------------- header chip
function updateHeaderChip() {
    const chip = document.getElementById('nav-xp');
    if (!chip) return;
    const s = getState();
    const lv = levelInfo(s.xp);
    chip.textContent = '';
    chip.append(h('span', { class: 'xp-star', 'aria-hidden': 'true' }, '✦'), h('span', null, `${s.xp} XP`), h('span', { class: 'xp-lv' }, `م${lv.level}`));
    chip.setAttribute('aria-label', `نقاطك ${s.xp} XP، المستوى ${lv.level}: ${lv.title}`);
}
subscribe(updateHeaderChip);
window.addEventListener('academy:name', updateHeaderChip);

// ---------------------------------------------------------------- static pages
function renderAbout(container) {
    clear(container);
    const t = totals(stages);
    const card = (title, ...kids) => h('section', { class: 'card about-card' }, h('h2', null, title), ...kids);
    container.append(
        h('header', { class: 'page-head' }, h('h1', { tabindex: '-1', id: 'view-title' }, 'عن المشروع'), para('«ابدأ من الصفر، وفكّر كمبرمج»', 'lead')),
        card(
            'من أين جاءت الفكرة؟',
            para('كثير من طلاب علم الحاسوب يدخلون الجامعة دون خلفية برمجية كافية، فيصعب عليهم فهم الأكواد وتحويل المسألة إلى خطوات منطقية قابلة للبرمجة. «C++ أكاديمي» منصة عربية تفاعلية تأخذ الطالب خطوة بخطوة من أول سطر كود حتى المصفوفات.'),
        ),
        card(
            'ماذا تقدّم المنصة؟',
            h('ul', { class: 'tips' }, [
                `سبع مراحل متدرجة تضم ${t.totalLessons} درساً، لكل درس مقدمة وشرح ومصطلحات ومثال وشرح سطراً بسطر ونتيجة متوقعة وأخطاء شائعة ونصائح وسؤال وتمرين.`,
                'أكثر من 130 مقطع C++ في المنهج، جرى ترجمتها وتشغيلها فعلياً بمترجم g++ للتأكد من صحة المخرجات المعروضة.',
                `اختبار لكل مرحلة (${t.totalChallenges} تحدياً في المجموع) بستة أنواع من التحديات، ونقاط XP ومستويات وإنجازات.`,
                '«رفيقك البرمجي»: مساعد ذكاء اصطناعي متصل بـ Google Gemini يشرح ويحلل ويعطي تلميحات.',
            ].map((t) => h('li', null, rich(t)))),
        ),
        card(
            'ما الذي يجب أن تعرفه عن حدود المنصة؟',
            h('ul', { class: 'tips' }, [
                'التحديات البرمجية تُفحص **بنيوياً** (هل استخدمت الأدوات المطلوبة وهل البرنامج مكتمل)، ولا يُشغَّل كودك على الموقع. جرّب أكوادك على جهازك باستخدام g++ أو أي بيئة C++.',
                'قد يخطئ المساعد الذكي أحياناً؛ راجع المعلومات المهمة مع دروس المنصة.',
                'يُحفظ تقدمك في متصفحك فقط (LocalStorage) دون حساب أو خادم؛ فإذا مسحت بيانات المتصفح أو غيّرت الجهاز فاستخدم «حفظ نسخة من تقدمي» من لوحة الطالب.',
            ].map((t) => h('li', null, rich(t)))),
        ),
        card(
            'الأدوات المستخدمة',
            para('تم تطوير هذا الموقع باستخدام Claude AI وGoogle Gemini API وHTML وCSS وJavaScript وCloudflare Pages.'),
            h('div', { class: 'chips' }, ['HTML5', 'CSS3', 'JavaScript ES6+', 'Cloudflare Pages Functions', 'Google Gemini API', 'Claude AI'].map((t) => h('span', { class: 'chip', dir: 'ltr' }, t))),
        ),
        h('p', null, h('a', { class: 'btn btn-primary', href: '#/path' }, 'ابدأ التعلم الآن')),
    );
}

function renderNotFound(container) {
    clear(container);
    container.append(h('header', { class: 'page-head' }, h('h1', { tabindex: '-1', id: 'view-title' }, 'الصفحة غير موجودة'), para('لم نجد ما تبحث عنه.'), h('a', { class: 'btn btn-primary', href: '#/' }, 'العودة للرئيسية')));
}

function renderLoading(container) {
    clear(container);
    container.append(h('div', { class: 'loading', role: 'status' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'جارٍ تحميل المنهج…'));
}

function renderLoadError(container) {
    clear(container);
    container.append(
        h('div', { class: 'card empty-state', role: 'alert' }, h('h2', null, 'تعذّر تحميل المنهج'), para('تحقق من اتصالك بالإنترنت ثم أعد المحاولة.'), h('button', { type: 'button', class: 'btn btn-primary', onClick: () => bootCurriculum().then(() => nav.run()) }, 'إعادة المحاولة')),
    );
}

// ------------------------------------------------------------------ home extras
function setupHome() {
    const hero = $('#hero-cta');
    if (hero && stages) {
        const s = getState();
        const started = s.xp > 0 || Object.keys(s.lessons).length > 0;
        const nl = nextLesson(stages);
        hero.textContent = started ? 'متابعة التعلم' : 'ابدأ التعلم الآن';
        hero.setAttribute('href', started && nl ? (nl.test ? `#/test/${nl.stage.id}` : `#/lesson/${nl.lesson.id}`) : '#/path');
    }
    const host = $('#home-stages');
    if (host && stages) renderHomeStages(host, stages);
    if (stages) {
        const t = totals(stages);
        const set = (id, v) => {
            const el = document.getElementById(id);
            if (el) el.textContent = String(v);
        };
        set('stat-stages', t.totalStages);
        set('stat-lessons', t.totalLessons);
        set('stat-challenges', t.totalChallenges);
    }
    document.querySelectorAll('pre[data-highlight] code').forEach((c) => {
        const src = c.textContent;
        clear(c);
        c.append(highlight(src));
    });
    setupVideo();
}

let videoReady = false;
async function setupVideo() {
    if (videoReady) return;
    const wrap = $('#promo');
    const video = $('#promo-video');
    const soon = $('#promo-soon');
    if (!wrap || !video || !soon) return;
    const showSoon = () => {
        video.hidden = true;
        soon.hidden = false;
    };
    video.addEventListener('error', showSoon);
    try {
        const res = await fetch('assets/promo.mp4', { method: 'HEAD', cache: 'no-cache' });
        const type = res.headers.get('content-type') || '';
        if (!res.ok || !type.startsWith('video/')) return showSoon();
        video.src = 'assets/promo.mp4';
        video.hidden = false;
        soon.hidden = true;
        videoReady = true;
    } catch {
        showSoon();
    }
}

// ------------------------------------------------------------------- routing
async function bootCurriculum() {
    try {
        stages = await loadCurriculum();
        loadError = null;
        evaluateBadges(stages);
    } catch (e) {
        console.error(e);
        loadError = e;
    }
}

async function onRoute(route) {
    const isHome = route.name === 'home';
    home.hidden = !isHome;
    view.hidden = isHome;
    document.body.dataset.route = route.name;

    if (isHome) {
        setTitle('');
        if (!stages && !loadError) await bootCurriculum();
        setupHome();
        window.scrollTo({ top: 0 });
        return;
    }

    if (!stages) {
        renderLoading(view);
        await bootCurriculum();
    }
    if (loadError || !stages) {
        renderLoadError(view);
        return;
    }

    let titleText = '';
    switch (route.name) {
        case 'path':
            titleText = 'المسار التعليمي';
            renderPath(view, stages);
            break;
        case 'lesson': {
            const l = renderLesson(view, stages, route.id);
            titleText = l ? l.title : 'درس';
            break;
        }
        case 'test': {
            const idx = stages.findIndex((s) => s.id === route.id);
            const stage = stages[idx];
            if (!stage) {
                renderNotFound(view);
                break;
            }
            titleText = `اختبار ${stage.title}`;
            renderTestRoute(stage, idx);
            break;
        }
        case 'challenges':
            titleText = 'التحديات';
            renderChallengesPage(view, stages);
            break;
        case 'playground': {
            titleText = 'مختبر البرمجة';
            renderLoading(view);
            const pg = await import('./playground.js');
            pg.renderPlayground(view);
            break;
        }
        case 'ai':
            titleText = 'رفيقك البرمجي';
            renderTutor(view);
            break;
        case 'about':
            titleText = 'عن المشروع';
            renderAbout(view);
            break;
        default:
            renderNotFound(view);
    }
    setTitle(titleText);
    window.scrollTo({ top: 0 });
    const t = $('#view-title', view);
    if (t) t.focus({ preventScroll: true });
}

function renderTestRoute(stage, idx) {
    if (isTestUnlocked(stages, idx)) {
        renderTest(view, stage, { stages, index: idx });
        return;
    }
    clear(view);
    const reason = isStageUnlocked(stages, idx) ? `أكمل دروس المرحلة أولاً (${stageLessonsDone(stage)}/${stage.lessons.length})` : unlockRequirement(stages, idx);
    view.append(h('header', { class: 'page-head' }, h('h1', { tabindex: '-1', id: 'view-title' }, '🔒 الاختبار مقفل'), para(`لفتح اختبار «${stage.title}»: ${reason}.`, 'lead'), h('a', { class: 'btn btn-primary', href: '#/path' }, 'العودة إلى المسار')));
}

// ---------------------------------------------------------------------- boot
initTheme();
document.getElementById('theme-toggle')?.addEventListener('click', toggleTheme);
const year = document.getElementById('year');
if (year) year.textContent = String(new Date().getFullYear());
updateHeaderChip();
const nav = initNavigation(onRoute);
nav.run();
