// Thin Judge0 client. The student's code is compiled and executed ONLY on the Judge0 service (isolated sandbox),
// never on the site's own server. Everything service-specific comes from environment variables:
//   JUDGE0_URL          base URL, e.g. https://judge0-ce.p.rapidapi.com  or your own server (no trailing slash needed)
//   JUDGE0_API_KEY      secret (optional for servers without auth)
//   JUDGE0_API_HOST     only for RapidAPI, e.g. judge0-ce.p.rapidapi.com  (switches to X-RapidAPI-* headers)
//   JUDGE0_AUTH_HEADER  header name for self-hosted auth (default X-Auth-Token)
//   JUDGE0_LANGUAGE_ID  numeric language id of "C++ (GCC ...)" on YOUR instance (default 54)

export const CODE_LIMITS = {
    maxCode: 20000,
    maxStdin: 4000,
    maxOutput: 20000,
    cpuSeconds: 3,
    wallSeconds: 8,
    memoryKb: 128000,
    requestTimeoutMs: 30000,
};

export function judgeConfigured(env) {
    return Boolean(env && env.JUDGE0_URL && /^https?:\/\//i.test(env.JUDGE0_URL));
}

function enc(s) {
    const bytes = new TextEncoder().encode(String(s));
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin);
}

function dec(s) {
    if (!s) return '';
    try {
        const bin = atob(String(s).replace(/\s+/g, ''));
        return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    } catch {
        return '';
    }
}

function headers(env) {
    const h = { 'Content-Type': 'application/json' };
    if (env.JUDGE0_API_HOST) {
        h['X-RapidAPI-Host'] = env.JUDGE0_API_HOST;
        if (env.JUDGE0_API_KEY) h['X-RapidAPI-Key'] = env.JUDGE0_API_KEY;
    } else if (env.JUDGE0_API_KEY) {
        h[/^[A-Za-z0-9-]{1,40}$/.test(env.JUDGE0_AUTH_HEADER || '') ? env.JUDGE0_AUTH_HEADER : 'X-Auth-Token'] = env.JUDGE0_API_KEY;
    }
    return h;
}

function cut(s) {
    return s.length > CODE_LIMITS.maxOutput ? s.slice(0, CODE_LIMITS.maxOutput) + '\n... (تم اقتطاع المخرجات الطويلة)' : s;
}

function statusOf(id) {
    if (id === 3) return 'ok';
    if (id === 6) return 'compile_error';
    if (id === 5) return 'timeout';
    if ((id >= 7 && id <= 12) || id === 14) return 'runtime_error';
    if (id === 1 || id === 2) return 'pending';
    return 'internal';
}

function normalize(d) {
    const id = d && d.status && d.status.id;
    return {
        ok: true,
        status: statusOf(id),
        stdout: cut(dec(d.stdout)),
        stderr: cut(dec(d.stderr)),
        compile_output: cut(dec(d.compile_output)),
        message: dec(d.message),
        time: d.time === null || d.time === undefined ? null : Number(d.time),
        memory: d.memory === null || d.memory === undefined ? null : Number(d.memory),
    };
}

async function call(env, path, init, signal) {
    const base = env.JUDGE0_URL.replace(/\/+$/, '');
    return fetch(base + path, { ...init, headers: headers(env), signal });
}

/** Runs one program. Returns a normalized result, or { ok:false, reason } for infrastructure problems. */
export async function runOnJudge(env, { code, stdin = '' }) {
    if (!judgeConfigured(env)) return { ok: false, reason: 'not_configured' };
    const langId = Number(env.JUDGE0_LANGUAGE_ID) > 0 ? Number(env.JUDGE0_LANGUAGE_ID) : 54;
    const body = JSON.stringify({
        source_code: enc(code),
        language_id: langId,
        stdin: enc(stdin),
        cpu_time_limit: CODE_LIMITS.cpuSeconds,
        wall_time_limit: CODE_LIMITS.wallSeconds,
        memory_limit: CODE_LIMITS.memoryKb,
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CODE_LIMITS.requestTimeoutMs);
    try {
        let res = await call(env, '/submissions?base64_encoded=true&wait=true&fields=*', { method: 'POST', body }, controller.signal);
        if (res.status === 400) {
            // Some instances disable wait=true: create then poll.
            res = await call(env, '/submissions?base64_encoded=true&fields=token', { method: 'POST', body }, controller.signal);
            if (res.ok) {
                const { token } = await res.json();
                for (let i = 0; i < 12 && token; i++) {
                    await new Promise((r) => setTimeout(r, 800));
                    const r2 = await call(env, `/submissions/${encodeURIComponent(token)}?base64_encoded=true&fields=*`, { method: 'GET' }, controller.signal);
                    if (!r2.ok) break;
                    const d = await r2.json();
                    if (d && d.status && d.status.id > 2) return normalize(d);
                }
                return { ok: false, reason: 'timeout' };
            }
        }
        if (!res.ok) {
            console.error('Judge0 upstream error:', res.status, (await res.text()).slice(0, 300));
            if (res.status === 429) return { ok: false, reason: 'busy' };
            if (res.status === 401 || res.status === 403 || res.status === 404) return { ok: false, reason: 'config' };
            return { ok: false, reason: 'error' };
        }
        const d = await res.json();
        if (!d || !d.status) return { ok: false, reason: 'error' };
        const out = normalize(d);
        if (out.status === 'pending') return { ok: false, reason: 'timeout' };
        return out;
    } catch (e) {
        console.error('Judge0 request failed', e && e.name);
        return { ok: false, reason: e && e.name === 'AbortError' ? 'timeout' : 'unreachable' };
    } finally {
        clearTimeout(timer);
    }
}

export const REASON_MESSAGES = {
    not_configured: [503, 'NOT_CONFIGURED', 'خدمة تشغيل الأكواد غير مفعّلة بعد على الخادم.'],
    busy: [503, 'UPSTREAM_BUSY', 'خدمة التشغيل مزدحمة الآن. حاول بعد قليل.'],
    config: [502, 'UPSTREAM_CONFIG', 'يوجد خلل في إعداد خدمة تشغيل الأكواد على الخادم. أخبر مشرف الموقع.'],
    timeout: [504, 'TIMEOUT', 'استغرقت خدمة التشغيل وقتاً أطول من المتوقع. حاول مرة أخرى.'],
    unreachable: [502, 'UPSTREAM_UNREACHABLE', 'تعذّر الوصول إلى خدمة تشغيل الأكواد حالياً. حاول لاحقاً.'],
    error: [502, 'UPSTREAM_ERROR', 'حدث خطأ في خدمة تشغيل الأكواد. حاول مرة أخرى.'],
};
