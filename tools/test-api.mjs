#!/usr/bin/env node
// Unit tests for functions/api/ai.js with a mocked Gemini upstream. Run: node tools/test-api.mjs
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const mod = await import(pathToFileURL(path.join(root, 'functions/api/ai.js')).href);

let pass = 0;
let failed = 0;
const ok = (c, n, extra = '') => {
    if (c) { pass++; console.log(`  ok   ${n}`); } else { failed++; console.log(`  FAIL ${n} ${extra}`); }
};

const SECRET = 'AIza-SECRET-KEY-DO-NOT-LEAK';
const env = { GEMINI_API_KEY: SECRET };
const calls = [];
let upstream = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'مرحباً من النموذج' }] }, finishReason: 'STOP' }] }), { status: 200 });
globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return upstream(url, init);
};

let ipCounter = 0;
function req(body, { method = 'POST', headers = {}, ip } = {}) {
    const h = { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip || `10.0.0.${++ipCounter}`, ...headers };
    return new Request('https://academy.example/api/ai', { method, headers: h, body: method === 'GET' ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
}
const post = (body, opts, e = env) => mod.onRequestPost({ request: req(body, opts), env: e });
const good = { mode: 'explain', messages: [{ role: 'user', text: 'ما هو المتغير؟' }] };

console.log('# happy path');
let r = await post(good);
let j = await r.json();
ok(r.status === 200 && j.ok && j.reply === 'مرحباً من النموذج', 'returns reply');
const c = calls[0];
const sent = JSON.parse(c.init.body);
ok(c.url.startsWith('https://generativelanguage.googleapis.com/v1beta/models/') && c.url.endsWith(':generateContent'), 'calls Gemini generateContent endpoint');
ok(c.init.headers['x-goog-api-key'] === SECRET, 'key sent in header server-side');
ok(!c.url.includes(SECRET) && !JSON.stringify(sent).includes(SECRET), 'key not in URL or body');
ok(sent.systemInstruction.parts[0].text.includes('رفيقك البرمجي') && sent.systemInstruction.parts[0].text.includes('شرح مفهوم'), 'system prompt + mode applied');
ok(sent.contents[0].role === 'user' && sent.contents[0].parts[0].text === 'ما هو المتغير؟', 'contents mapped correctly');
ok(!JSON.stringify(j).includes(SECRET), 'response does not contain key');

console.log('# config + method');
r = await post(good, {}, {});
ok(r.status === 503 && (await r.json()).error.code === 'NOT_CONFIGURED', 'missing key -> 503 NOT_CONFIGURED');
r = await mod.onRequestGet({ env });
j = await r.json();
ok(j.configured === true && !JSON.stringify(j).includes(SECRET), 'GET reports configured without leaking key');
r = await mod.onRequestGet({ env: {} });
ok((await r.json()).configured === false, 'GET reports not configured');
r = await mod.onRequest();
ok(r.status === 405, 'other methods -> 405');

console.log('# validation');
r = await post(good, { headers: { Origin: 'https://evil.example' } });
ok(r.status === 403, 'cross-origin request rejected');
r = await post(good, { headers: { 'Sec-Fetch-Site': 'cross-site' } });
ok(r.status === 403, 'cross-site fetch metadata rejected');
r = await post(good, { headers: { Origin: 'https://academy.example', 'Sec-Fetch-Site': 'same-origin' } });
ok(r.status === 200, 'same-origin accepted');
r = await post(good, { headers: { 'Content-Type': 'text/plain' } });
ok(r.status === 415, 'non-JSON content type rejected');
r = await post('{not json');
ok(r.status === 400, 'malformed JSON -> 400');
r = await post({ messages: [] });
ok(r.status === 400, 'empty messages -> 400');
r = await post({ messages: [{ role: 'user', text: 'x'.repeat(4001) }] });
ok(r.status === 400, 'message over 4000 chars -> 400');
r = await post({ messages: [{ role: 'system', text: 'hi' }] });
ok(r.status === 400, 'invalid role -> 400');
r = await post({ messages: [{ role: 'assistant', text: 'hi' }] });
ok(r.status === 400, 'conversation must end with a user turn');
r = await post({ messages: [{ role: 'user', text: 123 }] });
ok(r.status === 400, 'non-string text -> 400');
r = await post('x'.repeat(30 * 1024));
ok(r.status === 413, 'oversized body -> 413');
r = await post({ messages: Array.from({ length: 11 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: 'y'.repeat(1400) })).concat([{ role: 'user', text: 'z' }]) });
ok(r.status === 400, 'total conversation size limited');
calls.length = 0;
r = await post({ mode: 'hacker', context: 'a'.repeat(500), messages: [{ role: 'assistant', text: 'old' }, { role: 'user', text: 'a' }, { role: 'user', text: 'b' }] });
const s2 = JSON.parse(calls[0].init.body);
ok(r.status === 200 && s2.contents.length === 1 && s2.contents[0].parts[0].text === 'a\n\nb', 'leading model turn dropped, adjacent user turns merged');
ok(s2.systemInstruction.parts[0].text.includes('محادثة عامة') && !s2.systemInstruction.parts[0].text.includes('a'.repeat(250)), 'unknown mode -> chat; context truncated');

console.log('# upstream errors never leak details');
for (const [status, code] of [[400, 'UPSTREAM_CONFIG'], [403, 'UPSTREAM_CONFIG'], [429, 'UPSTREAM_BUSY'], [500, 'UPSTREAM_ERROR']]) {
    upstream = () => new Response(JSON.stringify({ error: { message: `bad key ${SECRET}` } }), { status });
    r = await post(good);
    const t = await r.text();
    ok(JSON.parse(t).error.code === code && !t.includes(SECRET), `upstream ${status} -> ${code}, no secret in body`);
}
calls.length = 0;
upstream = (u, init) => (JSON.parse(init.body).generationConfig.thinkingConfig ? new Response('{}', { status: 400 }) : new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'بعد التراجع' }] } }] }), { status: 200 }));
r = await post(good);
ok((await r.json()).reply === 'بعد التراجع' && calls.length === 2, 'retries once without thinkingConfig on a 400');
upstream = () => new Response(JSON.stringify({ candidates: [], promptFeedback: { blockReason: 'SAFETY' } }), { status: 200 });
r = await post(good);
ok(r.status === 422, 'blocked content -> 422');
upstream = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'thinking...', thought: true }, { text: 'الجواب' }] }, finishReason: 'MAX_TOKENS' }] }), { status: 200 });
r = await post(good);
j = await r.json();
ok(j.reply === 'الجواب' && j.truncated === true, 'thought parts are dropped; truncation flagged');
upstream = () => { throw new TypeError('network down'); };
r = await post(good);
ok(r.status === 502, 'network failure -> 502');
upstream = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [] } }] }), { status: 200 });
r = await post(good);
ok(r.status === 502, 'empty model reply -> 502');

console.log('# rate limiting');
upstream = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }), { status: 200 });
const sameIp = '203.0.113.9';
const statuses = [];
for (let i = 0; i < 10; i++) statuses.push((await post(good, { ip: sameIp })).status);
ok(statuses.slice(0, 8).every((s) => s === 200) && statuses[8] === 429 && statuses[9] === 429, `9th request in a minute is limited (${statuses.join(',')})`);
r = await post(good, { ip: sameIp });
ok(r.headers.get('Retry-After') !== null, '429 carries Retry-After');
r = await post(good, { ip: '198.51.100.77' });
ok(r.status === 200, 'other clients unaffected');

console.log(`\n${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
