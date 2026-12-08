// POST /api/check — grades an exercise by running the student's code on test cases.
// GET  /api/check — { configured, ids }  (ids of exercises that have server-side tests; never the tests themselves).
//
// Hidden tests never leave the server: the response only contains pass/fail for them.
// Tests come from functions/_private/tests.js (bundled into the Function) or, if the KV namespace
// TESTS_KV is bound, from KV (key = exercise id, plus key "__ids" = JSON array of ids).
import { json, fail, originGuard, readJson, rateLimit, limited } from '../_lib/common.js';
import { CODE_LIMITS, judgeConfigured, runOnJudge, REASON_MESSAGES } from '../_lib/judge0.js';
import BUNDLED from '../_private/tests.js';

const ID_RE = /^[A-Za-z0-9:_-]{1,40}$/;

async function loadTests(env, id) {
    if (env.TESTS_KV && typeof env.TESTS_KV.get === 'function') {
        try {
            const v = await env.TESTS_KV.get(id, 'json');
            if (v) return v;
        } catch {
            /* fall through to bundled */
        }
    }
    return Object.prototype.hasOwnProperty.call(BUNDLED, id) ? BUNDLED[id] : null;
}

async function listIds(env) {
    if (env.TESTS_KV && typeof env.TESTS_KV.get === 'function') {
        try {
            const v = await env.TESTS_KV.get('__ids', 'json');
            if (Array.isArray(v)) return v;
        } catch {
            /* ignore */
        }
    }
    return Object.keys(BUNDLED);
}

const lines = (s) => String(s).replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\s+$/, ''));
function trimmed(s) {
    const a = lines(s);
    while (a.length && a[a.length - 1] === '') a.pop();
    return a;
}
function sameOutput(actual, expected, mode) {
    if (mode === 'last') {
        const a = trimmed(actual).filter((l) => l.trim() !== '');
        const e = trimmed(expected).filter((l) => l.trim() !== '');
        // prompts printed without a newline end up on the same line, so the last line only has to END with the expected one
        return a.length > 0 && e.length > 0 && a[a.length - 1].trim().endsWith(e[e.length - 1].trim());
    }
    const a = trimmed(actual);
    const e = trimmed(expected);
    return a.length === e.length && a.every((l, i) => l === e[i]);
}

function verdictOf(r, test, mode) {
    if (r.status === 'compile_error') return 'compile_error';
    if (r.status === 'timeout') return 'timeout';
    if (r.status === 'runtime_error') return 'runtime_error';
    if (r.status !== 'ok') return 'internal';
    return sameOutput(r.stdout, test.output, mode) ? 'passed' : 'wrong';
}

function publicRow(i, test, r, verdict) {
    return {
        index: i + 1,
        hidden: false,
        passed: verdict === 'passed',
        status: verdict,
        input: test.input,
        expected: test.output,
        actual: r.stdout,
        stderr: verdict === 'runtime_error' ? r.stderr || r.message : '',
        time: r.time,
    };
}
const hiddenRow = (i, verdict) => ({ index: i + 1, hidden: true, passed: verdict === 'passed', status: verdict });

export async function onRequestGet({ env }) {
    return json(200, { ok: true, configured: judgeConfigured(env), ids: await listIds(env) });
}

export async function onRequestPost({ request, env }) {
    const bad = originGuard(request);
    if (bad) return bad;
    if (!judgeConfigured(env)) return fail(...REASON_MESSAGES.not_configured);
    const lim = rateLimit('check', request, 12);
    if (lim.limited) return limited(lim);

    const parsed = await readJson(request, 40 * 1024);
    if (parsed.response) return parsed.response;
    const { id, code } = parsed.payload;
    if (typeof id !== 'string' || !ID_RE.test(id)) return fail(400, 'BAD_REQUEST', 'معرّف التمرين غير صالح.');
    if (typeof code !== 'string' || !code.trim()) return fail(400, 'BAD_REQUEST', 'اكتب كوداً أولاً.');
    if (code.length > CODE_LIMITS.maxCode) return fail(400, 'BAD_REQUEST', `الكود طويل جداً (الحد الأقصى ${CODE_LIMITS.maxCode} حرفاً).`);

    const set = await loadTests(env, id);
    if (!set || !Array.isArray(set.tests) || !set.tests.length) return fail(404, 'NO_TESTS', 'لا توجد اختبارات لهذا التمرين.');
    const mode = set.compare === 'last' ? 'last' : 'lines';
    const tests = set.tests.slice(0, 8);

    // First test alone: catches compile errors and service problems without burning N submissions.
    const first = await runOnJudge(env, { code, stdin: tests[0].input || '' });
    if (!first.ok) return fail(...REASON_MESSAGES[first.reason]);
    if (first.status === 'compile_error') {
        return json(200, { ok: true, passed: false, status: 'compile_error', total: tests.length, passedCount: 0, compile_output: first.compile_output, results: [] });
    }
    const rest = await Promise.all(tests.slice(1).map((t) => runOnJudge(env, { code, stdin: t.input || '' })));
    if (rest.some((r) => !r.ok)) return fail(...REASON_MESSAGES[rest.find((r) => !r.ok).reason]);

    const all = [first, ...rest];
    const results = all.map((r, i) => {
        const v = verdictOf(r, tests[i], mode);
        return tests[i].hidden ? hiddenRow(i, v) : publicRow(i, tests[i], r, v);
    });
    const passedCount = results.filter((r) => r.passed).length;
    const passed = passedCount === results.length;
    const firstBad = results.find((r) => !r.passed);
    return json(200, {
        ok: true,
        passed,
        status: passed ? 'accepted' : firstBad.status,
        total: results.length,
        passedCount,
        compile_output: '',
        results,
    });
}

export async function onRequest() {
    return fail(405, 'METHOD_NOT_ALLOWED', 'الطريقة غير مسموحة.', { Allow: 'GET, POST' });
}
