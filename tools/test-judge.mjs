#!/usr/bin/env node
// Tests functions/api/run.js and functions/api/check.js against a MOCK Judge0 that really compiles and runs
// the code with local g++ (so compile errors, wrong answers, runtime errors and time-outs are genuine).
// Run: node tools/test-judge.mjs     (needs g++; run tools/gen-tests.mjs first so tests.js exists)
import { pathToFileURL, fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (f) => import(pathToFileURL(path.join(root, f)).href);
const run = await load('functions/api/run.js');
const check = await load('functions/api/check.js');
const tests = (await load('functions/_private/tests.js')).default;

let pass = 0;
let failed = 0;
const ok = (c, n, extra = '') => {
    if (c) { pass++; console.log(`  ok   ${n}`); } else { failed++; console.log(`  FAIL ${n} ${extra}`); }
};

const SECRET = 'JUDGE0-SECRET-KEY';
const env = { JUDGE0_URL: 'https://judge.example', JUDGE0_API_KEY: SECRET };
const work = mkdtempSync(path.join(tmpdir(), 'mockj0-'));
const b64 = (s) => Buffer.from(String(s || ''), 'utf8').toString('base64');
const unb64 = (s) => Buffer.from(String(s || ''), 'base64').toString('utf8');
let mode = 'normal'; // normal | down | busy | badkey
let seen = [];
let n = 0;

globalThis.fetch = async (url, init) => {
    seen.push({ url: String(url), init });
    if (mode === 'down') throw new TypeError('network down');
    if (mode === 'busy') return new Response('{}', { status: 429 });
    if (mode === 'badkey') return new Response('{"error":"bad key ' + SECRET + '"}', { status: 401 });
    const body = JSON.parse(init.body);
    const src = path.join(work, `${n}.cpp`);
    const exe = path.join(work, `${n++}`);
    writeFileSync(src, unb64(body.source_code));
    const c = spawnSync('g++', ['-std=c++17', '-o', exe, src], { encoding: 'utf8' });
    const res = (status, o = {}) => new Response(JSON.stringify({ status: { id: status }, stdout: null, stderr: null, compile_output: null, message: null, time: '0.01', memory: 1024, ...o }), { status: 201 });
    if (c.status !== 0) return res(6, { compile_output: b64(c.stderr.replace(new RegExp(work.replace(/[/\\]/g, '.'), 'g'), '').replace(/\/?\d+\.cpp/g, 'main.cpp')) });
    const r = spawnSync(exe, [], { input: unb64(body.stdin), encoding: 'utf8', timeout: 2000 });
    if (r.error && r.error.code === 'ETIMEDOUT') return res(5, { message: b64('Time limit exceeded') });
    if (r.status !== 0) return res(11, { stdout: b64(r.stdout), stderr: b64(r.stderr || 'crashed'), message: b64('Runtime error') });
    return res(3, { stdout: b64(r.stdout) });
};

let ip = 0;
const call = (fn, body, { method = 'POST', headers = {}, e = env } = {}) =>
    fn({ request: new Request('https://academy.example/api/x', { method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `10.1.0.${++ip}`, ...headers }, body: method === 'GET' ? undefined : JSON.stringify(body) }), env: e });
const R = (code, stdin = '') => call(run.onRequestPost, { code, stdin }).then(async (r) => ({ r, j: await r.json() }));
const K = (id, code, opts) => call(check.onRequestPost, { id, code }, opts).then(async (r) => ({ r, j: await r.json(), t: null }));
const head = '#include <iostream>\nusing namespace std;\n';

console.log('# /api/run: sample programs');
let x = await R(head + 'int main() { cout << "Hello, World!" << endl; return 0; }');
console.log('DEBUG Hello:', x.j);
ok(x.j.ok && x.j.status === 'ok' && x.j.stdout.replace(/\r\n/g, '\n') === 'Hello, World!\n', '1. Hello World');ok(seen[0].init.body.includes('-std=c++17') && seen[0].init.headers['X-Auth-Token'] === SECRET, 'C++17 flag sent; key sent only server-side');
ok(!JSON.stringify(x.j).includes(SECRET), 'response does not contain the key');
x = await R(head + 'int main() { int a, b; cin >> a >> b; cout << a + b << endl; return 0; }', '3 4\n');
console.log('DEBUG cin:', x.j);
ok(x.j.stdout.replace(/\r\n/g, '\n') === '7\n', '2/8. cin + cout with multiple inputs');
x = await R(head + 'int main() { int n = 7; if (n % 2 == 0) cout << "even"; else cout << "odd"; return 0; }');
ok(x.j.stdout === 'odd', '3. if / else');
x = await R(head + 'int main() { int s = 0; for (int i = 1; i <= 4; i++) s += i; int j = 0; while (j < 3) { cout << j; j++; } cout << " " << s; return 0; }');
ok(x.j.stdout === '012 10', '4. for + while');
x = await R(head + 'int main() { int a[3] = {5, 6, 7}; for (int i = 0; i < 3; i++) cout << a[i]; return 0; }');
ok(x.j.stdout === '567', '5. arrays');
x = await R(head + 'int main() { cout << "x" return 0; }');
ok(x.j.status === 'compile_error' && /main\.cpp:\d+:\d+: error/.test(x.j.compile_output), '6. syntax error -> compile_error with line numbers', JSON.stringify(x.j.compile_output));
x = await R(head + 'int main() { int a = 3, b = 4; cout << a - b; return 0; }');
ok(x.j.status === 'ok' && x.j.stdout === '-1', '7. logic error still compiles and runs (success != correct)');
x = await R(head + 'int main() { while (true) { } return 0; }');
ok(x.j.status === 'timeout', '9. infinite loop -> timeout');
x = await R(head + 'int main() { int* p = nullptr; cout << *p; return 0; }');
ok(x.j.status === 'runtime_error', 'runtime crash -> runtime_error');

console.log('# /api/run: validation + failures');
let r = await call(run.onRequestPost, { code: 'x'.repeat(20001) });
ok(r.status === 400, 'code over limit -> 400');
r = await call(run.onRequestPost, { code: '' });
ok(r.status === 400, 'empty code -> 400');
r = await call(run.onRequestPost, { code: 'int main(){}', stdin: 5 });
ok(r.status === 400, 'non-string stdin -> 400');
r = await call(run.onRequestPost, { code: 'int main(){}' }, { headers: { Origin: 'https://evil.example' } });
ok(r.status === 403, 'cross-origin rejected');
r = await call(run.onRequestPost, { code: 'int main(){}' }, { e: {} });
ok(r.status === 503 && (await r.json()).error.code === 'NOT_CONFIGURED', 'not configured -> 503');
r = await call(run.onRequestGet, null, { method: 'GET' });
ok((await r.json()).configured === true, 'GET reports configured');
mode = 'down';
r = await call(run.onRequestPost, { code: 'int main(){}' });
let t = await r.text();
ok(r.status === 502 && JSON.parse(t).error.code === 'UPSTREAM_UNREACHABLE', '10. compiler service down -> clear 502');
mode = 'busy';
r = await call(run.onRequestPost, { code: 'int main(){}' });
ok((await r.json()).error.code === 'UPSTREAM_BUSY', 'upstream 429 -> UPSTREAM_BUSY');
mode = 'badkey';
r = await call(run.onRequestPost, { code: 'int main(){}' });
t = await r.text();
ok(JSON.parse(t).error.code === 'UPSTREAM_CONFIG' && !t.includes(SECRET), 'upstream 401 -> generic config error, no secret leaked');
mode = 'normal';
const sameIp = '203.0.113.50';
const st = [];
for (let i = 0; i < 12; i++) st.push((await call(run.onRequestPost, { code: head + 'int main(){return 0;}' }, { headers: { 'CF-Connecting-IP': sameIp } })).status);
ok(st.slice(0, 10).every((s) => s === 200) && st[10] === 429, `rate limit after 10/min (${st.join(',')})`);

console.log('# /api/check: Test Cases');
const ids = Object.keys(tests);
const id = 's1-l1:exercise';
const good = head + 'int main() { cout << "I am learning C++" << endl; cout << "This is my first program" << endl; return 0; }';
x = await K(id, good);
ok(x.j.passed === true && x.j.status === 'accepted', 'correct solution accepted');
x = await K(id, head + 'int main() { cout << "I am learning C++"; return 0; }');
ok(x.j.passed === false && x.j.status === 'wrong' && x.j.results[0].expected.includes('first program'), 'wrong output rejected, public test shows expected');
x = await K(id, head + 'int main() { cout << "x" return 0; }');
ok(x.j.status === 'compile_error' && x.j.compile_output.includes('error'), 'compile error reported');
x = await K(id, '');
ok(x.r.status === 400, 'empty code -> 400');
x = await K('../etc/passwd', good);
ok(x.r.status === 400, 'bad id -> 400');
x = await K('s9-zz:exercise', good);
ok(x.r.status === 404, 'unknown exercise -> 404');

const pid = 's6-c10';
const prime = (cond) => head + `bool isPrime(int n) { if (n < 2) return false; for (int i = 2; ${cond}; i++) if (n % i == 0) return false; return true; }\nint main() { int n; cin >> n; if (isPrime(n)) cout << n << " is prime" << endl; else cout << n << " is not prime" << endl; return 0; }`;
x = await K(pid, prime('i * i <= n'));
ok(x.j.passed && x.j.total === tests[pid].tests.length, 'prime solution passes ALL tests incl. hidden');
// passes the public test (29) but fails hidden ones (1, 2, 91, 97): the classic "hardcoded" cheat
x = await K(pid, head + 'int main() { int n; cin >> n; cout << n << " is prime" << endl; return 0; }');
const hiddenFail = x.j.results.filter((q) => q.hidden && !q.passed).length;
ok(x.j.passed === false && x.j.results[0].passed === true && hiddenFail > 0, 'solution that only fits the public test fails hidden tests');
const txt = JSON.stringify(x.j);
const hiddenInputs = tests[pid].tests.filter((q) => q.hidden).map((q) => q.input);
ok(hiddenInputs.every((inp) => !x.j.results.some((q) => q.hidden && ('input' in q || 'expected' in q || 'actual' in q))), 'hidden results expose no input/expected/actual');
ok(!txt.includes('91 is not prime') && !txt.includes('97 is prime'), 'hidden expected outputs not present anywhere in the response');
x = await K(pid, head + 'int main() { while (true) {} }');
ok(x.j.passed === false && x.j.status === 'timeout', 'timeout reported by check');
x = await K('s1-l4:exercise', head + '#include <string>\nint main() { string a; int b; cout << "Name? "; cin >> a; cout << "Age? "; cin >> b; cout << a << " is " << b << " years old" << endl; return 0; }');
ok(x.j.passed === true, 'free-text prompts allowed (last-line comparison)');
x = await K(id, good, { e: { JUDGE0_URL: 'https://judge.example', JUDGE0_API_KEY: SECRET, TESTS_KV: { get: async (k) => (k === id ? { compare: 'lines', tests: [{ input: '', output: 'zzz\n', hidden: false }] } : null) } } });
ok(x.j.passed === false, 'KV tests override bundled tests when TESTS_KV is bound');
r = await call(check.onRequestGet, null, { method: 'GET' });
const lst = await r.json();
ok(lst.ids.length === ids.length && !JSON.stringify(lst).includes('output'), 'GET lists ids only, never test data');

console.log('# frontend never contains hidden tests');

const hidden = ids.flatMap((k) =>
    tests[k].tests
        .filter((q) => q.hidden)
        .map((q) => q.output.trim())
        .filter((o) => o.length > 12)
);

let leaks = 0;

const scan = (dir) => {
    if (!existsSync(dir)) return;

    for (const f of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, f.name);

        if (f.isDirectory()) {
            scan(p);
        } else if (/\.(js|html|css)$/.test(f.name)) {
            const s = readFileSync(p, 'utf8');

            if (/_private|tests\.js/.test(s) && /js[\\/](?!.*judge)/.test(p.replace(/\\/g, '/'))) {
                console.log('DEBUG suspicious file:', p);
                leaks++;
            }

            for (const o of hidden) {
                const quotedValues = [`"${o}"`, `'${o}'`, `\`${o}\``];

                if (quotedValues.some((value) => s.includes(value))) {
                    console.log('DEBUG hidden output match in:', p);
                    leaks++;
                }
            }
        }
    }
};

scan(path.join(root, 'js'));

ok(leaks === 0, 'no hidden expected output or private-test import found under js/');

rmSync(work, { recursive: true, force: true });
console.log(`\n${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);