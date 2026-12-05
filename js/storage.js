// LocalStorage persistence with an in-memory fallback (private mode, blocked storage, etc.)

const KEY = 'cppacademy.v1';
const THEME_KEY = 'cppacademy.theme';

let memoryFallback = null;
let storageWorks = true;
let state = null;
const listeners = new Set();

export function defaultState() {
    return {
        v: 1,
        name: '',
        xp: 0,
        lessons: {}, // id -> { done, quizOk, exerciseOk, doneAt }
        awarded: {}, // questionId / key -> xp already granted (prevents duplicate XP)
        solved: {}, // challenge question id -> true (answered correctly at least once)
        tests: {}, // stageId -> { best, passed, attempts, passedAt }
        badges: {}, // badgeId -> timestamp
        last: null, // { kind: 'lesson'|'test', id, title, at }
        createdAt: Date.now(),
    };
}

function read() {
    try {
        const raw = window.localStorage.getItem(KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
        storageWorks = false;
        return memoryFallback;
    }
}

function write(value) {
    memoryFallback = value;
    try {
        window.localStorage.setItem(KEY, JSON.stringify(value));
        storageWorks = true;
    } catch {
        storageWorks = false;
    }
}

function normalize(s) {
    const base = defaultState();
    const out = { ...base, ...(s || {}) };
    for (const k of ['lessons', 'awarded', 'solved', 'tests', 'badges']) {
        if (!out[k] || typeof out[k] !== 'object' || Array.isArray(out[k])) out[k] = {};
    }
    out.xp = Number.isFinite(out.xp) && out.xp > 0 ? Math.floor(out.xp) : 0;
    out.name = typeof out.name === 'string' ? out.name.slice(0, 24) : '';
    return out;
}

export function load() {
    if (!state) state = normalize(read());
    return state;
}

export function getState() {
    return load();
}

export function update(mutator) {
    const s = load();
    mutator(s);
    write(s);
    for (const fn of listeners) {
        try {
            fn(s);
        } catch (e) {
            console.error(e);
        }
    }
    return s;
}

export function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
}

export function isPersistent() {
    return storageWorks;
}

export function reset() {
    state = defaultState();
    write(state);
    for (const fn of listeners) fn(state);
}

export function exportJson() {
    return JSON.stringify(load(), null, 2);
}

export function importJson(text) {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || parsed.v !== 1) throw new Error('bad file');
    state = normalize(parsed);
    write(state);
    for (const fn of listeners) fn(state);
}

// Theme is stored separately so it applies before the rest of the app loads.
export function getTheme() {
    try {
        const t = window.localStorage.getItem(THEME_KEY);
        return t === 'light' || t === 'dark' ? t : null;
    } catch {
        return null;
    }
}

export function saveTheme(theme) {
    try {
        window.localStorage.setItem(THEME_KEY, theme);
    } catch {
        /* ignore */
    }
}
