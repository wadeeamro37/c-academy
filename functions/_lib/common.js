// Shared helpers for the compiler endpoints (/api/run, /api/check).
// Kept separate from functions/api/ai.js so the working AI tutor is not touched.

export const JSON_HEADERS = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
};

export function json(status, body, extra = {}) {
    return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...extra } });
}

export function fail(status, code, message, extra) {
    return json(status, { ok: false, error: { code, message } }, extra);
}

/** Same-origin guard (Origin + Fetch Metadata). Returns a Response when rejected, otherwise null. */
export function originGuard(request) {
    const origin = request.headers.get('Origin');
    if (origin) {
        let same = false;
        try {
            same = new URL(origin).host === new URL(request.url).host;
        } catch {
            same = false;
        }
        if (!same) return fail(403, 'FORBIDDEN_ORIGIN', 'الطلب مرفوض لأنه صادر من نطاق مختلف.');
    }
    const site = request.headers.get('Sec-Fetch-Site');
    if (site && site !== 'same-origin' && site !== 'none') return fail(403, 'FORBIDDEN_ORIGIN', 'الطلب مرفوض لأنه صادر من نطاق مختلف.');
    return null;
}

/** Reads and parses a JSON body with a hard size cap. Returns { payload } or { response }. */
export async function readJson(request, maxBytes) {
    const type = (request.headers.get('Content-Type') || '').toLowerCase();
    if (!type.includes('application/json')) return { response: fail(415, 'BAD_CONTENT_TYPE', 'نوع المحتوى يجب أن يكون JSON.') };
    const declared = Number(request.headers.get('Content-Length'));
    if (Number.isFinite(declared) && declared > maxBytes) return { response: fail(413, 'TOO_LARGE', 'حجم الطلب كبير جداً.') };
    const chunks = [];
    let total = 0;
    if (request.body) {
        const reader = request.body.getReader();
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > maxBytes) {
                try {
                    await reader.cancel();
                } catch {
                    /* ignore */
                }
                return { response: fail(413, 'TOO_LARGE', 'حجم الطلب كبير جداً.') };
            }
            chunks.push(value);
        }
    }
    const all = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) {
        all.set(c, off);
        off += c.byteLength;
    }
    try {
        const payload = JSON.parse(new TextDecoder().decode(all));
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('shape');
        return { payload };
    } catch {
        return { response: fail(400, 'BAD_JSON', 'تعذّرت قراءة الطلب.') };
    }
}

// Best-effort per-isolate rate limit (same caveats as ai.js: add a Cloudflare WAF rule for hard limits).
const buckets = new Map();
export function rateLimit(name, request, perMinute) {
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const key = `${name}:${ip}`;
    const now = Date.now();
    if (buckets.size > 5000) buckets.clear();
    const hits = (buckets.get(key) || []).filter((t) => now - t < 60000);
    if (hits.length >= perMinute) {
        buckets.set(key, hits);
        return { limited: true, retryAfter: Math.max(1, Math.ceil((60000 - (now - hits[0])) / 1000)) };
    }
    hits.push(now);
    buckets.set(key, hits);
    return { limited: false };
}

export function limited(l) {
    return fail(429, 'RATE_LIMITED', 'أرسلت طلبات كثيرة خلال وقت قصير. انتظر قليلاً ثم حاول مرة أخرى.', { 'Retry-After': String(l.retryAfter || 30) });
}
