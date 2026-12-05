// XP, levels, badges, progress and stage unlocking. No DOM code here: UI listens to events.

import { getState, update } from './storage.js';

export const XP = {
    lessonComplete: 20,
    lessonQuiz: 10,
    exercise: 20,
    byType: { mcq: 10, tf: 10, output: 15, error: 15, complete: 15, program: 25 },
    stagePass: 50,
    perfectTest: 25,
};

export const PASS_PERCENT = 70;

export const LEVELS = [
    { min: 0, title: 'مبتدئ' },
    { min: 80, title: 'مستكشف' },
    { min: 200, title: 'متعلّم' },
    { min: 380, title: 'ممارس' },
    { min: 620, title: 'كاتب أكواد' },
    { min: 920, title: 'حلّال مسائل' },
    { min: 1300, title: 'مبرمج واعد' },
    { min: 1750, title: 'محترف C++' },
];

const handlers = {};
export function on(event, fn) {
    (handlers[event] ||= []).push(fn);
}
function emit(event, payload) {
    for (const fn of handlers[event] || []) {
        try {
            fn(payload);
        } catch (e) {
            console.error(e);
        }
    }
}

export function levelInfo(xp) {
    let idx = 0;
    for (let i = 0; i < LEVELS.length; i++) if (xp >= LEVELS[i].min) idx = i;
    const cur = LEVELS[idx];
    const next = LEVELS[idx + 1] || null;
    const span = next ? next.min - cur.min : 1;
    return {
        level: idx + 1,
        title: cur.title,
        xp,
        min: cur.min,
        next: next ? next.min : null,
        percent: next ? Math.min(100, Math.round(((xp - cur.min) / span) * 100)) : 100,
        toNext: next ? next.min - xp : 0,
    };
}

// --------------------------------------------------------------------------- XP
/** Grants XP once per key. Returns the amount actually granted (0 if already granted). */
export function awardOnce(key, amount, reason = '') {
    const s = getState();
    if (s.awarded[key] !== undefined || amount <= 0) return 0;
    const before = levelInfo(s.xp);
    update((st) => {
        st.awarded[key] = amount;
        st.xp += amount;
    });
    const after = levelInfo(getState().xp);
    emit('xp', { amount, reason });
    if (after.level > before.level) emit('levelup', after);
    return amount;
}

export function questionXp(type) {
    return XP.byType[type] || 10;
}

// ------------------------------------------------------------- curriculum progress
/** stages: array of curriculum stage objects, sorted by order. */
export function lessonDone(id) {
    const l = getState().lessons[id];
    return Boolean(l && l.done);
}

export function stagePassed(stageId) {
    const t = getState().tests[stageId];
    return Boolean(t && t.passed);
}

export function stageLessonsDone(stage) {
    return stage.lessons.filter((l) => lessonDone(l.id)).length;
}

export function stageLessonsComplete(stage) {
    return stageLessonsDone(stage) === stage.lessons.length;
}

export function isStageUnlocked(stages, index) {
    if (index === 0) return true;
    const prev = stages[index - 1];
    return stageLessonsComplete(prev) && stagePassed(prev.id);
}

export function isLessonUnlocked(stages, stageIndex, lessonIndex) {
    if (!isStageUnlocked(stages, stageIndex)) return false;
    if (lessonIndex === 0) return true;
    return lessonDone(stages[stageIndex].lessons[lessonIndex - 1].id);
}

export function isTestUnlocked(stages, stageIndex) {
    return isStageUnlocked(stages, stageIndex) && stageLessonsComplete(stages[stageIndex]);
}

/** Human readable reason why a stage is locked (Arabic). */
export function unlockRequirement(stages, index) {
    if (index === 0) return '';
    const prev = stages[index - 1];
    const parts = [];
    const done = stageLessonsDone(prev);
    if (done < prev.lessons.length) parts.push(`أكمل دروس «${prev.title}» (${done}/${prev.lessons.length})`);
    if (!stagePassed(prev.id)) parts.push(`انجح في اختبار «${prev.title}» بنسبة ${PASS_PERCENT}% أو أكثر`);
    if (index >= 2 && !isStageUnlocked(stages, index - 1)) return 'أكمل المرحلة السابقة أولاً.';
    return parts.join(' ثم ');
}

export function totals(stages) {
    const totalLessons = stages.reduce((n, s) => n + s.lessons.length, 0);
    const doneLessons = stages.reduce((n, s) => n + stageLessonsDone(s), 0);
    const passedTests = stages.filter((s) => stagePassed(s.id)).length;
    const solved = Object.keys(getState().solved).length;
    const totalChallenges = stages.reduce((n, s) => n + s.challenges.length, 0);
    const percent = Math.round(((doneLessons + passedTests) / (totalLessons + stages.length)) * 100);
    return { totalLessons, doneLessons, passedTests, totalStages: stages.length, solved, totalChallenges, percent };
}

export function nextLesson(stages) {
    for (let si = 0; si < stages.length; si++) {
        if (!isStageUnlocked(stages, si)) return null;
        for (let li = 0; li < stages[si].lessons.length; li++) {
            const l = stages[si].lessons[li];
            if (!lessonDone(l.id)) return { stage: stages[si], lesson: l, stageIndex: si, lessonIndex: li };
        }
        if (!stagePassed(stages[si].id)) return { stage: stages[si], lesson: null, test: true, stageIndex: si };
    }
    return null;
}

// ------------------------------------------------------------------ recording
export function recordLast(kind, id, title) {
    update((s) => {
        s.last = { kind, id, title, at: Date.now() };
    });
}

export function markQuestionSolved(id) {
    if (!getState().solved[id]) {
        update((s) => {
            s.solved[id] = true;
        });
    }
}

/** Mark lesson quiz done; completes the lesson. Returns XP granted. */
export function completeLessonQuiz(lesson) {
    const was = lessonDone(lesson.id);
    update((s) => {
        const l = (s.lessons[lesson.id] ||= {});
        l.quizOk = true;
        l.done = true;
        l.doneAt = l.doneAt || Date.now();
    });
    let gained = awardOnce(`q:${lesson.quiz.id}`, XP.lessonQuiz, 'اختبار الدرس');
    gained += awardOnce(`lesson:${lesson.id}`, XP.lessonComplete, 'إكمال الدرس');
    if (!was) emit('lesson', lesson);
    return gained;
}

export function completeExercise(lesson) {
    update((s) => {
        const l = (s.lessons[lesson.id] ||= {});
        l.exerciseOk = true;
    });
    return awardOnce(`ex:${lesson.id}`, XP.exercise, 'التمرين التطبيقي');
}

/** Record a finished stage test. Returns { passed, firstPass, perfect, gained }. */
export function recordTest(stage, correct, total, gainedInRun) {
    const percent = Math.round((correct / total) * 100);
    const passed = percent >= PASS_PERCENT;
    const prev = getState().tests[stage.id];
    const firstPass = passed && !(prev && prev.passed);
    update((s) => {
        const t = (s.tests[stage.id] ||= { best: 0, passed: false, attempts: 0 });
        t.attempts += 1;
        t.best = Math.max(t.best, percent);
        if (passed && !t.passed) {
            t.passed = true;
            t.passedAt = Date.now();
        }
    });
    let gained = gainedInRun;
    if (firstPass) gained += awardOnce(`stage:${stage.id}`, XP.stagePass, 'اجتياز اختبار المرحلة');
    const perfect = percent === 100;
    if (perfect) gained += awardOnce(`perfect:${stage.id}`, XP.perfectTest, 'درجة كاملة');
    emit('test', { stage, percent, passed, firstPass });
    return { percent, passed, firstPass, perfect, gained };
}

// ----------------------------------------------------------------------- badges
export const BADGES = [
    { id: 'first-lesson', icon: '🌱', title: 'البداية', desc: 'أكملت أول درس', test: (c) => c.doneLessons >= 1 },
    { id: 'five-lessons', icon: '📘', title: 'قارئ نشيط', desc: 'أكملت 5 دروس', test: (c) => c.doneLessons >= 5 },
    { id: 'half-way', icon: '🧭', title: 'منتصف الطريق', desc: 'أكملت نصف دروس المنهج', test: (c) => c.doneLessons >= Math.ceil(c.totalLessons / 2) },
    { id: 'all-lessons', icon: '🎓', title: 'خريج المنهج', desc: 'أكملت كل الدروس', test: (c) => c.doneLessons === c.totalLessons },
    { id: 'first-challenge', icon: '⚡', title: 'أول تحدٍّ', desc: 'حللت أول تحدٍّ في اختبار مرحلة', test: (c) => c.solved >= 1 },
    { id: 'ten-challenges', icon: '🎯', title: 'قنّاص الأسئلة', desc: 'حللت 10 تحديات', test: (c) => c.solved >= 10 },
    { id: 'thirty-challenges', icon: '🏹', title: 'سيد التحديات', desc: 'حللت 30 تحدياً', test: (c) => c.solved >= 30 },
    { id: 'first-exercise', icon: '⌨️', title: 'يد على الكيبورد', desc: 'أنجزت أول تمرين تطبيقي', test: (c) => c.exercises >= 1 },
    { id: 'first-stage', icon: '🏅', title: 'اجتزت مرحلة', desc: 'نجحت في اختبار مرحلة', test: (c) => c.passedTests >= 1 },
    { id: 'perfect', icon: '💯', title: 'درجة كاملة', desc: 'حصلت على 100% في اختبار مرحلة', test: (c) => c.perfect >= 1 },
    { id: 'all-stages', icon: '🏆', title: 'مبرمج C++', desc: 'اجتزت كل المراحل السبع', test: (c) => c.passedTests === c.totalStages },
    { id: 'level-5', icon: '🚀', title: 'المستوى الخامس', desc: 'وصلت إلى المستوى 5', test: (c) => c.level >= 5 },
    { id: 'named', icon: '👤', title: 'هوية خاصة', desc: 'اخترت اسماً مستعاراً', test: (c) => c.named },
];

export function evaluateBadges(stages) {
    const s = getState();
    const t = totals(stages);
    const ctx = {
        ...t,
        exercises: Object.values(s.lessons).filter((l) => l.exerciseOk).length,
        perfect: Object.keys(s.awarded).filter((k) => k.startsWith('perfect:')).length,
        level: levelInfo(s.xp).level,
        named: Boolean(s.name),
    };
    const fresh = [];
    for (const b of BADGES) {
        if (!s.badges[b.id] && b.test(ctx)) fresh.push(b);
    }
    if (fresh.length) {
        update((st) => {
            for (const b of fresh) st.badges[b.id] = Date.now();
        });
        for (const b of fresh) emit('badge', b);
    }
    return fresh;
}
