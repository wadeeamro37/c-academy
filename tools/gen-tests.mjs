#!/usr/bin/env node
// Generates functions/_private/tests.js (server-side test cases, including hidden ones).
// Expected outputs are NOT typed by hand: each reference solution from js/data/stageN.js is compiled with g++
// and run on every input, so the expected output is whatever real C++17 prints.
//
// Usage (from the project root):  node tools/gen-tests.mjs [--data js/data] [--out functions/_private/tests.js] [--kv tests-kv.json]
// Rule: the FIRST input of each task is public (the student sees it); the other inputs are hidden.
// Tasks with no input have a single public test (their output is already stated in the task text).
import { readdirSync, mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import path from 'node:path';

const arg = (k, d) => {
    const i = process.argv.indexOf(k);
    return i > -1 ? process.argv[i + 1] : d;
};
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.resolve(root, arg('--data', 'js/data'));
const outFile = path.resolve(root, arg('--out', 'functions/_private/tests.js'));
const kvFile = arg('--kv', '');

// id -> list of stdin strings. "lessonId:exercise" = the lesson's practice exercise; "sN-cM" = a stage challenge.
const INPUTS = {
    's1-l1:exercise': [''], 's1-l2:exercise': [''], 's1-l3:exercise': [''],
    's1-l4:exercise': ['Lina\n22\n', 'Omar\n30\n', 'Sara\n5\n'],
    's1-l5:exercise': ['12 5\n', '17 4\n', '9 3\n'],
    's1-c9': ['7 8\n', '1 2\n', '10.5 3.5\n'],
    's1-c10': ['2\n', '1\n', '3.5\n'],
    's2-l1:exercise': [''], 's2-l2:exercise': [''], 's2-c8': [''],
    's3-l1:exercise': ['8\n', '-3\n', '0\n'],
    's3-l2:exercise': ['4 9 6\n', '9 4 6\n', '1 2 3\n'],
    's3-l3:exercise': ['e\n', 'b\n', 'u\n'],
    's3-l4:exercise': ['2\n', '1\n', '3\n', '9\n'],
    's3-c9': ['49\n', '50\n', '100\n'],
    's3-c10': ['7 3\n', '3 7\n', '5 5\n'],
    's4-l1:exercise': ['5\n', '1\n', '0\n'],
    's4-l2:exercise': ['1234\n', '7\n', '900\n'],
    's4-l3:exercise': ['10\n', '3\n', '1\n'],
    's4-c9': ['10\n', '1\n', '7\n'],
    's4-c10': ['15\n', '0\n', '5\n', '20\n'],
    's5-l1:exercise': [''],
    's5-l2:exercise': ['-3\n0\n7\n', '5\n', '-1\n-2\n-3\n9\n'],
    's5-c7': ['-2\n-9\n6\n', '3\n', '0\n0\n1\n'],
    's6-l1:exercise': [''],
    's6-l2:exercise': ['7\n10\n', '1\n2\n', '-4\n9\n'],
    's6-l3:exercise': ['4\n6\n', '0\n5\n', '-2\n3\n'],
    's6-l4:exercise': ['Hello1\n', 'abc\n', 'Zz9\n'],
    's6-c9': ['12\n30\n', '30\n12\n', '5\n5\n'],
    's6-c10': ['29\n', '1\n', '2\n', '91\n', '97\n'],
    's7-l1:exercise': ['4 8 15 16 23\n', '1 2 3 4 5\n', '9 9 9 9 9\n'],
    's7-l2:exercise': ['10 20 30 40 55\n', '1 2 3 4 5\n', '7 8 9 10 12\n'],
    's7-l3:exercise': ['42 7 19 3 88 25\n', '1 2 3 4 5 6\n', '6 5 4 3 2 1\n'],
    's7-l4:exercise': ['5 10 15 20 25 30\n', '1 2 3 4 5 6\n', '0 0 0 1 1 1\n'],
    's7-c9': ['12 7 45 3 19\n', '-5 -9 -2 -7 -8\n', '1 1 1 1 1\n'],
    's7-c10': ['1 2 3 4 5\n', '5 4 3 2 1\n', '9 8 7 6 5\n'],
};
// Tasks whose prompts are free text: only the LAST non-empty output line is compared.
const COMPARE_LAST = new Set(['s1-l4:exercise']);

const work = mkdtempSync(path.join(tmpdir(), 'gentests-'));
let n = 0;
const solutions = {};
for (const f of readdirSync(dataDir).filter((x) => /^stage\d+\.js$/.test(x)).sort()) {
    const stage = (await import(pathToFileURL(path.join(dataDir, f)).href)).default;
    for (const l of stage.lessons) if (l.exercise && l.exercise.solution) solutions[`${l.id}:exercise`] = l.exercise.solution;
    for (const q of stage.challenges) if (q.type === 'program' && q.solution) solutions[q.id] = q.solution;
}

const out = {};
let problems = 0;
for (const [id, inputs] of Object.entries(INPUTS)) {
    const code = solutions[id];
    if (!code) {
        console.log(`SKIP  ${id}: no reference solution found in ${dataDir}`);
        continue;
    }
    const src = path.join(work, `${n}.cpp`);
    const exe = path.join(work, `${n++}`);
    writeFileSync(src, code);
    const c = spawnSync('g++', ['-std=c++17', '-Wall', '-Wextra', '-o', exe, src], { encoding: 'utf8' });
    if (c.status !== 0) {
        console.log(`ERROR ${id}: reference solution does not compile\n${c.stderr}`);
        problems++;
        continue;
    }
    const tests = [];
    for (const [i, input] of inputs.entries()) {
        const r = spawnSync(exe, [], { input, encoding: 'utf8', timeout: 5000 });
        if (r.status !== 0) {
            console.log(`ERROR ${id}: reference solution failed on input ${JSON.stringify(input)}`);
            problems++;
            continue;
        }
        tests.push({ input, output: r.stdout, hidden: i > 0 });
    }
    out[id] = { compare: COMPARE_LAST.has(id) ? 'last' : 'lines', tests };
}
rmSync(work, { recursive: true, force: true });

const missing = Object.keys(solutions).filter((id) => !(id in INPUTS));
if (missing.length) console.log(`NOTE  solutions without test inputs (they keep the old structural check): ${missing.join(', ')}`);

mkdirSync(path.dirname(outFile), { recursive: true });
writeFileSync(
    outFile,
    '// AUTO-GENERATED by tools/gen-tests.mjs — do not edit by hand. Server-side only (never import from js/).\nexport default ' + JSON.stringify(out, null, 2) + ';\n',
);
if (kvFile) {
    const rows = Object.entries(out).map(([key, v]) => ({ key, value: JSON.stringify(v) }));
    rows.push({ key: '__ids', value: JSON.stringify(Object.keys(out)) });
    writeFileSync(path.resolve(root, kvFile), JSON.stringify(rows));
    console.log(`KV bulk file written: ${kvFile}`);
}
console.log(`\n${Object.keys(out).length} exercise(s) written to ${path.relative(root, outFile)}, ${problems} problem(s)`);
process.exit(problems ? 1 : 0);
