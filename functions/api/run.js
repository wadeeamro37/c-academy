// POST /api/run  — free-run for the Playground (and the "Run" button inside exercises).
// GET  /api/run  — status probe: { configured }.
import { json, fail, originGuard, readJson, rateLimit, limited } from '../_lib/common.js';
import { CODE_LIMITS, judgeConfigured, runOnJudge, REASON_MESSAGES } from '../_lib/judge0.js';

export async function onRequestGet({ env }) {
    return json(200, { ok: true, configured: judgeConfigured(env), language: 'C++17' });
}

export async function onRequestPost({ request, env }) {
    const bad = originGuard(request);
    if (bad) return bad;
    if (!judgeConfigured(env)) return fail(...REASON_MESSAGES.not_configured);
    const lim = rateLimit('run', request, 10);
    if (lim.limited) return limited(lim);

    const parsed = await readJson(request, 40 * 1024);
    if (parsed.response) return parsed.response;
    const { code, stdin } = parsed.payload;
    if (typeof code !== 'string' || !code.trim()) return fail(400, 'BAD_REQUEST', 'اكتب كوداً أولاً.');
    if (code.length > CODE_LIMITS.maxCode) return fail(400, 'BAD_REQUEST', `الكود طويل جداً (الحد الأقصى ${CODE_LIMITS.maxCode} حرفاً).`);
    if (stdin !== undefined && typeof stdin !== 'string') return fail(400, 'BAD_REQUEST', 'صيغة المدخلات غير صالحة.');
    if ((stdin || '').length > CODE_LIMITS.maxStdin) return fail(400, 'BAD_REQUEST', `المدخلات طويلة جداً (الحد الأقصى ${CODE_LIMITS.maxStdin} حرفاً).`);

    const r = await runOnJudge(env, { code, stdin: stdin || '' });
    if (!r.ok) return fail(...REASON_MESSAGES[r.reason]);
    return json(200, {
        ok: true,
        status: r.status,
        stdout: r.stdout,
        stderr: r.stderr,
        compile_output: r.compile_output,
        message: r.message,
        time: r.time,
        memory: r.memory,
    });
}

export async function onRequest() {
    return fail(405, 'METHOD_NOT_ALLOWED', 'الطريقة غير مسموحة.', { Allow: 'GET, POST' });
}
