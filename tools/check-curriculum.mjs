#!/usr/bin/env node
// Validates curriculum files: schema + compiles and runs every C++ snippet with g++.
// Usage: node tools/check-curriculum.mjs [stage1.js stage3.js ...]
import { readdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../js/data');
const args = process.argv.slice(2);
const files = (args.length ? args : readdirSync(dataDir).filter((f) => /^stage\d+\.js$/.test(f))).sort();
const work = mkdtempSync(path.join(tmpdir(), 'cppcheck-'));

const errors = [];
const warnings = [];
const err = (where, msg) => errors.push(`${where}: ${msg}`);
const warn = (where, msg) => warnings.push(`${where}: ${msg}`);
const seenIds = new Set();
let compiled = 0;

const isStr = (v) => typeof v === 'string' && v.trim().length > 0;
const BANNED = [/lorem/i, /\bTODO\b/, /system\s*\(\s*"pause"/, /bits\/stdc\+\+/, /void\s+main/, /conio\.h/, /\bgets\s*\(/];

function norm(s) {
  return String(s).split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').trim();
}
const loose = (s) => String(s).replace(/\s+/g, ' ').trim();

function build(where, code, { allowFail = false, warnOk = false } = {}) {
  const id = `${compiled++}`;
  const src = path.join(work, `${id}.cpp`);
  const exe = path.join(work, id);
  writeFileSync(src, code);
  const r = spawnSync('g++', ['-std=c++17', '-Wall', '-Wextra', '-o', exe, src], { encoding: 'utf8' });
  if (r.status !== 0) {
    if (!allowFail) err(where, `compile failed:\n${r.stderr.split('\n').slice(0, 8).join('\n')}`);
    return { ok: false, exe: null };
  }
  if (r.stderr.trim() && !warnOk) err(where, `compiler warnings:\n${r.stderr.split('\n').slice(0, 6).join('\n')}`);
  return { ok: true, exe };
}

function run(where, exe, stdin = '') {
  const r = spawnSync(exe, [], { input: stdin, encoding: 'utf8', timeout: 5000 });
  if (r.error || r.status !== 0) {
    err(where, `runtime failure (status ${r.status}) ${r.error ? r.error.message : ''}`);
    return null;
  }
  return r.stdout;
}

function checkText(where, obj) {
  const walk = (v, p) => {
    if (typeof v === 'string') {
      for (const re of BANNED) if (re.test(v)) err(p, `banned pattern ${re}`);
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${p}[${i}]`));
    else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => walk(x, `${p}.${k}`));
  };
  walk(obj, where);
}

function checkQuestion(where, q, { lesson = false } = {}) {
  if (!q || typeof q !== 'object') return err(where, 'missing question');
  if (!isStr(q.id)) err(where, 'missing id');
  else if (seenIds.has(q.id)) err(where, `duplicate id ${q.id}`);
  else seenIds.add(q.id);
  if (!isStr(q.prompt)) err(where, 'missing prompt');
  if (!isStr(q.explanation)) err(where, 'missing explanation');
  const t = q.type;
  const needOptions = () => {
    if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 5) err(where, 'options must have 2-5 items');
    else if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length) err(where, 'answer must be a valid option index');
    else if (new Set(q.options.map((o) => (q.exact ? String(o) : loose(o)))).size !== q.options.length) err(where, 'duplicate options');
  };
  switch (t) {
    case 'mcq':
      needOptions();
      break;
    case 'tf':
      if (typeof q.answer !== 'boolean') err(where, 'tf answer must be boolean');
      break;
    case 'output': {
      needOptions();
      if (!isStr(q.code)) return err(where, 'output needs code');
      const b = build(where, q.code, { warnOk: q.warnOk });
      if (b.ok && Array.isArray(q.options)) {
        const out = run(where, b.exe, q.stdin || '');
        if (out !== null) {
          const expected = q.options[q.answer];
          const same = q.exact ? norm(out) === norm(expected) : loose(out) === loose(expected);
          if (!same) err(where, `option[answer] does not match real output.\n  real: ${JSON.stringify(out)}\n  given: ${JSON.stringify(expected)}`);
        }
      }
      break;
    }
    case 'error': {
      needOptions();
      if (!isStr(q.code)) return err(where, 'error needs code');
      if (q.compileError) {
        const r = spawnSync('g++', ['-std=c++17', '-fsyntax-only', '-x', 'c++', '-'], { input: q.code, encoding: 'utf8' });
        if (r.status === 0) err(where, 'compileError:true but code compiles');
      }
      break;
    }
    case 'complete': {
      if (!isStr(q.code) || q.code.split('____').length !== 2) return err(where, 'complete code must contain exactly one ____');
      if (!Array.isArray(q.answers) || !q.answers.length || !q.answers.every(isStr)) return err(where, 'complete needs answers[]');
      const b = build(where, q.code.replace('____', q.answers[0]));
      if (b.ok && q.stdin !== undefined) run(where, b.exe, q.stdin);
      break;
    }
    case 'program': {
      if (lesson) err(where, 'lesson quiz cannot be program');
      if (!isStr(q.hint)) err(where, 'program needs hint');
      if (!isStr(q.solution)) return err(where, 'program needs solution');
      if (!Array.isArray(q.checks) || !q.checks.length) err(where, 'program needs checks[]');
      else
        for (const c of q.checks) {
          try {
            if (!new RegExp(c.re, c.flags || '').test(q.solution)) err(where, `solution fails its own check /${c.re}/`);
          } catch (e) {
            err(where, `bad regex ${c.re}`);
          }
          if (!isStr(c.msg)) err(where, 'check needs msg');
        }
      const b = build(where, q.solution);
      if (b.ok) {
        const out = run(where, b.exe, q.stdin || '');
        if (out !== null && q.expectedOutput !== undefined && norm(out) !== norm(q.expectedOutput)) err(where, `expectedOutput mismatch.\n  real: ${JSON.stringify(out)}`);
      }
      break;
    }
    default:
      err(where, `unknown type ${t}`);
  }
}

function checkExample(where, ex, { main = false } = {}) {
  if (!isStr(ex.code)) return err(where, 'missing code');
  if (!isStr(ex.output)) err(where, 'missing output');
  if (!/int\s+main\s*\(/.test(ex.code)) err(where, 'no int main');
  if (main) {
    if (!isStr(ex.title)) err(where, 'missing title');
    if (!Array.isArray(ex.walkthrough) || ex.walkthrough.length < 3) err(where, 'walkthrough needs >= 3 entries');
    else
      for (const [i, w] of ex.walkthrough.entries()) {
        if (!isStr(w.code) || !isStr(w.note)) err(`${where}.walkthrough[${i}]`, 'needs code + note');
        else if (!ex.code.includes(w.code.trim())) err(`${where}.walkthrough[${i}]`, `code line not found in example: ${w.code}`);
      }
  }
  const b = build(where, ex.code, { warnOk: ex.warnOk });
  if (b.ok) {
    const out = run(where, b.exe, ex.input || '');
    if (out !== null && norm(out) !== norm(ex.output)) err(where, `output mismatch.\n  real:  ${JSON.stringify(out)}\n  given: ${JSON.stringify(ex.output)}`);
  }
}

function checkVisual(where, v) {
  const ok = (c, m) => c || err(where, m);
  switch (v.type) {
    case 'array': ok(Array.isArray(v.cells) && v.cells.length > 0, 'array needs cells'); break;
    case 'grid': ok(Array.isArray(v.rows) && v.rows.length > 0 && v.rows.every(Array.isArray), 'grid needs rows'); break;
    case 'flow': ok(Array.isArray(v.steps) && v.steps.length > 1, 'flow needs steps'); break;
    case 'vars': ok(Array.isArray(v.items) && v.items.every((i) => isStr(i.name) && isStr(i.type)), 'vars needs items'); break;
    default: err(where, `unknown visual type ${v.type}`);
  }
}

function checkLesson(where, l) {
  for (const k of ['id', 'title', 'intro']) if (!isStr(l[k])) err(where, `missing ${k}`);
  if (isStr(l.id)) {
    if (seenIds.has(l.id)) err(where, `duplicate id ${l.id}`);
    seenIds.add(l.id);
  }
  if (!Number.isInteger(l.minutes)) err(where, 'minutes must be integer');
  if (!Array.isArray(l.explanation) || l.explanation.length < 3 || !l.explanation.every(isStr)) err(where, 'explanation needs >= 3 paragraphs');
  else if (l.explanation.join('').length < 450) warn(where, 'explanation is short (<450 chars)');
  if (!Array.isArray(l.terms) || l.terms.length < 3) err(where, 'terms needs >= 3');
  else l.terms.forEach((t, i) => (isStr(t.term) && isStr(t.meaning)) || err(`${where}.terms[${i}]`, 'needs term + meaning'));
  if (!l.example) err(where, 'missing example');
  else checkExample(`${where}.example`, l.example, { main: true });
  (l.moreExamples || []).forEach((e, i) => checkExample(`${where}.moreExamples[${i}]`, e));
  if (!Array.isArray(l.mistakes) || l.mistakes.length < 2) err(where, 'mistakes needs >= 2');
  else l.mistakes.forEach((m, i) => (isStr(m.title) && isStr(m.why)) || err(`${where}.mistakes[${i}]`, 'needs title + why'));
  if (!Array.isArray(l.tips) || l.tips.length < 2) err(where, 'tips needs >= 2');
  (l.visuals || []).forEach((v, i) => checkVisual(`${where}.visuals[${i}]`, v));
  checkQuestion(`${where}.quiz`, l.quiz, { lesson: true });
  const ex = l.exercise;
  if (!ex) return err(where, 'missing exercise');
  for (const k of ['title', 'description', 'hint', 'solution']) if (!isStr(ex[k])) err(`${where}.exercise`, `missing ${k}`);
  if (!Array.isArray(ex.checks) || !ex.checks.length) err(`${where}.exercise`, 'needs checks[]');
  else
    for (const c of ex.checks) {
      try {
        if (!new RegExp(c.re, c.flags || '').test(ex.solution)) err(`${where}.exercise`, `solution fails its own check /${c.re}/`);
      } catch {
        err(`${where}.exercise`, `bad regex ${c.re}`);
      }
    }
  if (isStr(ex.solution)) {
    const b = build(`${where}.exercise`, ex.solution);
    if (b.ok) {
      const out = run(`${where}.exercise`, b.exe, ex.stdin || '');
      if (out !== null && ex.expectedOutput !== undefined && norm(out) !== norm(ex.expectedOutput)) err(`${where}.exercise`, `expectedOutput mismatch.\n  real: ${JSON.stringify(out)}`);
    }
  }
}

for (const f of files) {
  const where = f;
  let stage;
  try {
    stage = (await import(pathToFileURL(path.join(dataDir, f)).href)).default;
  } catch (e) {
    err(where, `cannot import: ${e.message}`);
    continue;
  }
  for (const k of ['id', 'title', 'subtitle', 'icon', 'summary']) if (!isStr(stage[k])) err(where, `stage missing ${k}`);
  if (!Number.isInteger(stage.order)) err(where, 'stage.order must be integer');
  if (!Array.isArray(stage.goals) || stage.goals.length < 3) err(where, 'goals needs >= 3');
  if (!Array.isArray(stage.lessons) || !stage.lessons.length) err(where, 'no lessons');
  else stage.lessons.forEach((l, i) => checkLesson(`${f} lesson[${i}] ${l.id}`, l));
  const ch = stage.challenges;
  if (!Array.isArray(ch) || ch.length < 8 || ch.length > 10) err(where, 'challenges must have 8-10 items');
  else {
    ch.forEach((q, i) => checkQuestion(`${f} challenge[${i}] ${q.id}`, q));
    const types = new Set(ch.map((q) => q.type));
    if (types.size < 4) err(where, `challenges need >= 4 distinct types (got ${[...types]})`);
    for (const need of ['program', 'output']) if (!types.has(need)) err(where, `challenges need at least one ${need}`);
  }
  checkText(where, stage);
}

rmSync(work, { recursive: true, force: true });
for (const w of warnings) console.log('WARN ', w);
for (const e of errors) console.log('ERROR', e);
console.log(`\n${files.length} file(s), ${compiled} C++ snippets compiled, ${errors.length} error(s), ${warnings.length} warning(s)`);
process.exit(errors.length ? 1 : 0);
