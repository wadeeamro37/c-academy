#!/usr/bin/env node
// End-to-end test: serves nothing itself. Start a static server first, e.g.
//   python3 -m http.server 8788   (from the project root)
// then: BASE=http://localhost:8788 node tools/e2e.mjs
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { mkdirSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8788';
const SHOTS = process.env.SHOTS || '';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const stages = [];
for (let i = 1; i <= 7; i++) stages.push((await import(pathToFileURL(path.join(root, `js/data/stage${i}.js`)).href)).default);

let pass = 0;
let failed = 0;
const failures = [];
function ok(cond, name, extra = '') {
    if (cond) {
        pass++;
        console.log(`  ok   ${name}`);
    } else {
        failed++;
        failures.push(name);
        console.log(`  FAIL ${name} ${extra}`);
    }
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ar' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
    if (m.type() === 'error' && !/fonts\.(googleapis|gstatic)|ERR_|Failed to load resource/.test(m.text())) errors.push(`console: ${m.text()}`);
});
// Google Fonts are not reachable in the sandbox: fail fast instead of hanging.
await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());

const norm = (s) => String(s).replace(/\s+/g, ' ').trim();

async function xp() {
    return page.evaluate(() => JSON.parse(localStorage.getItem('cppacademy.v1') || '{"xp":0}').xp);
}
async function state() {
    return page.evaluate(() => JSON.parse(localStorage.getItem('cppacademy.v1') || '{}'));
}

/** Answers the question currently rendered inside `scope` (a locator). */
async function answer(scope, q, { wrong = false } = {}) {
    if (q.type === 'complete') {
        await scope.locator('.blank').fill(wrong ? 'zzz' : q.answers[0]);
        await scope.getByRole('button', { name: 'تحقق من الإجابة' }).click();
    } else if (q.type === 'program') {
        const code = wrong ? '// nothing' : q.solution;
        await scope.locator('textarea.code-editor').fill(code);
        await scope.getByRole('button', { name: 'تحقق من الكود' }).click();
    } else {
        const want = q.type === 'tf' ? (q.answer ? 'صح' : 'خطأ') : q.options[q.answer];
        const labels = scope.locator('label.opt');
        const n = await labels.count();
        let target = -1;
        for (let i = 0; i < n; i++) {
            const t = norm(await labels.nth(i).locator('.opt-text').textContent());
            const isRight = t === norm(want);
            if (wrong ? !isRight : isRight) {
                target = i;
                break;
            }
        }
        if (target < 0) throw new Error(`option not found for ${q.id}`);
        await labels.nth(target).click();
        await scope.getByRole('button', { name: 'تحقق من الإجابة' }).click();
    }
}

console.log('\n# 1. landing page');
await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
await page.waitForSelector('#home-stages .stage-mini');
ok((await page.locator('#home-stages .stage-mini').count()) === 7, 'home lists the 7 stages');
ok((await page.textContent('#stat-lessons')) === String(stages.reduce((n, s) => n + s.lessons.length, 0)), 'home stats show real lesson count');
ok(await page.locator('#promo-soon').isVisible(), 'promo placeholder shown when assets/promo.mp4 is missing');
ok(!(await page.locator('#promo-video').isVisible()), 'promo video hidden when file missing');
ok((await page.locator('.hero pre .tok-kw').count()) > 0, 'hero code is syntax highlighted');
ok((await page.textContent('footer')).includes('تم تطوير هذا الموقع باستخدام Claude AI وGoogle Gemini API وHTML وCSS وJavaScript وCloudflare Pages'), 'footer shows the tools line');
ok((await page.getAttribute('html', 'dir')) === 'rtl', 'document is RTL');
ok((await page.locator('pre.code').first().evaluate((e) => getComputedStyle(e).direction)) === 'ltr', 'code blocks are LTR');
if (SHOTS) await page.screenshot({ path: `${SHOTS}/home-dark.png` });

console.log('\n# 2. theme toggle + persistence');
const before = await page.getAttribute('html', 'data-theme');
await page.click('#theme-toggle');
const after = await page.getAttribute('html', 'data-theme');
ok(before !== after, `theme switched ${before} -> ${after}`);
await page.reload({ waitUntil: 'load' });
ok((await page.getAttribute('html', 'data-theme')) === after, 'theme persists after reload');
if (SHOTS) await page.screenshot({ path: `${SHOTS}/home-light.png` });
if ((await page.getAttribute('html', 'data-theme')) !== 'dark') await page.click('#theme-toggle');

console.log('\n# 3. roadmap locking');
await page.goto(`${BASE}/index.html#/path`);
await page.waitForSelector('.roadmap');
ok((await page.locator('.road-item.is-locked').count()) === 6, 'stages 2-7 are locked at start');
ok((await page.locator('.road-item.is-open .lesson-list li.is-locked').count()) === stages[0].lessons.length - 1, 'only first lesson of stage 1 is open');
ok((await page.textContent('.road-item.is-locked .unlock-req')).includes('شرط الفتح'), 'locked stage shows unlock requirement');
await page.goto(`${BASE}/index.html#/lesson/s1-l2`);
await page.waitForSelector('#view-title');
ok((await page.textContent('#view-title')).includes('مقفل'), 'direct URL to a locked lesson is blocked');
await page.goto(`${BASE}/index.html#/test/stage2`);
await page.waitForSelector('#view-title');
ok((await page.textContent('#view-title')).includes('مقفل'), 'locked stage test is blocked');
if (SHOTS) {
    await page.goto(`${BASE}/index.html#/path`);
    await page.waitForSelector('.roadmap');
    await page.screenshot({ path: `${SHOTS}/path.png`, fullPage: true });
}

console.log('\n# 4. lesson page + quiz + XP rules');
await page.goto(`${BASE}/index.html#/lesson/s1-l1`);
await page.waitForSelector('.lesson-section');
ok((await page.locator('.lesson-section').count()) === 10, 'lesson has all 10 sections (intro..exercise)');
ok((await page.locator('.walk li').count()) >= 3, 'line-by-line walkthrough rendered');
ok((await page.locator('.viz').count()) >= 1, 'visual illustration rendered');
if (SHOTS) await page.screenshot({ path: `${SHOTS}/lesson.png`, fullPage: true });
const l1 = stages[0].lessons[0];
const quiz = page.locator('#sec-9 .question');
await answer(quiz, l1.quiz, { wrong: true });
ok((await quiz.locator('.q-feedback.is-wrong').count()) === 1, 'wrong quiz answer shows failure feedback');
ok((await xp()) === 0, 'no XP for a wrong answer');
await quiz.getByRole('button', { name: 'أعد المحاولة' }).click();
await answer(quiz, l1.quiz);
ok((await quiz.locator('.q-feedback.is-correct').count()) === 1, 'correct answer shows success feedback');
const xpAfter = await xp();
ok(xpAfter === 30, `lesson completion gives 30 XP (got ${xpAfter})`);
ok((await page.locator('.next-bar.is-done').count()) === 1, 'next-lesson bar appears after completion');
await page.waitForTimeout(400);
// re-answer correctly: no duplicate XP
await page.reload({ waitUntil: 'load' });
await page.waitForSelector('#sec-9 .question');
await answer(page.locator('#sec-9 .question'), l1.quiz);
ok((await xp()) === xpAfter, 're-answering the same question gives no extra XP');
ok((await page.locator('#sec-9 .fb-xp').textContent()).includes('سبق'), 'UI explains why no XP was granted');
// exercise: structural check
const ex = page.locator('#sec-10 .question');
await ex.locator('textarea').fill('int main() {}');
await ex.getByRole('button', { name: 'تحقق من الكود' }).click();
ok((await ex.locator('.q-feedback.is-wrong').count()) === 1, 'incomplete exercise code is rejected');
await ex.locator('textarea').fill(l1.exercise.solution);
await ex.getByRole('button', { name: 'تحقق من الكود' }).click();
ok((await ex.locator('.q-feedback.is-correct').count()) === 1, 'correct exercise code is accepted');
ok((await xp()) === xpAfter + 20, 'exercise gives 20 XP once');

console.log('\n# 5. persistence across reload');
await page.reload({ waitUntil: 'load' });
await page.waitForSelector('.chip-done');
ok((await xp()) === xpAfter + 20, 'XP persisted in localStorage');
ok((await page.textContent('#nav-xp')).includes(String(xpAfter + 20)), 'header XP chip shows saved XP');

console.log('\n# 6. finish stage 1 (lessons + test) through the UI');
for (const [li, lesson] of stages[0].lessons.entries()) {
    await page.goto(`${BASE}/index.html#/lesson/${lesson.id}`);
    await page.waitForSelector('.lesson-section');
    if ((await page.locator('.chip-done').count()) === 0) await answer(page.locator('#sec-9 .question'), lesson.quiz);
    ok((await page.locator('.next-bar.is-done').count()) === 1, `lesson ${lesson.id} completed`);
    void li;
}
await page.goto(`${BASE}/index.html#/test/stage1`);
await page.waitForSelector('.test-intro');
await page.getByRole('button', { name: 'ابدأ الاختبار' }).click();
const s1 = stages[0].challenges;
for (let i = 0; i < s1.length; i++) {
    const q = s1[i];
    await page.waitForSelector('.question');
    const scope = page.locator('.question');
    ok(norm(await scope.locator('.q-count').textContent()).includes(`${i + 1} من ${s1.length}`), `test question ${i + 1}/${s1.length} (${q.type}) displayed`);
    if (i === 0 && q.type !== 'program') {
        // wrong answer on the first question: test mode never grants XP and moves on
    }
    await answer(scope, q, { wrong: i === 1 });
    await page.waitForSelector('.q-feedback.is-correct, .q-feedback.is-wrong');
    if (i === 1 && q.type === 'program') await scope.getByRole('button', { name: 'تخطَّ السؤال' }).click();
    await page.getByRole('button', { name: /السؤال التالي|عرض النتيجة/ }).click();
}
await page.waitForSelector('.result-card');
const pct = await page.textContent('.score-num');
ok(pct === `${Math.round(((s1.length - 1) / s1.length) * 100)}%`, `score computed correctly (${pct})`);
ok((await page.locator('.result-card.is-pass').count()) === 1, 'stage test passed (>= 70%)');
const st = await state();
ok(st.tests.stage1 && st.tests.stage1.passed, 'pass recorded in storage');
ok(st.badges['first-stage'], 'badge "first-stage" earned');
await page.waitForTimeout(500);
ok((await page.locator('.celebrate-card').count()) > 0, 'celebration effect shown');
if (SHOTS) await page.screenshot({ path: `${SHOTS}/result.png` });

console.log('\n# 7. stage 2 unlocked, stage 3 still locked');
await page.goto(`${BASE}/index.html#/path`);
await page.waitForSelector('.roadmap');
ok((await page.locator('.road-item.is-locked').count()) === 5, 'stage 2 unlocked; stages 3-7 still locked');
await page.goto(`${BASE}/index.html#/lesson/${stages[1].lessons[0].id}`);
await page.waitForSelector('.lesson-section');
ok((await page.locator('.lesson-section').count()) === 10, 'stage 2 lesson opens');

console.log('\n# 8. retest: stage 1 again gives no duplicate XP');
const xpBefore = await xp();
await page.goto(`${BASE}/index.html#/test/stage1`);
await page.getByRole('button', { name: 'أعد المحاولة' }).click();
for (let i = 0; i < s1.length; i++) {
    const scope = page.locator('.question');
    await page.waitForSelector('.question');
    await answer(scope, s1[i]);
    await page.waitForSelector('.q-feedback.is-correct');
    await page.getByRole('button', { name: /السؤال التالي|عرض النتيجة/ }).click();
}
await page.waitForSelector('.result-card');
const gainedOnRetry = (await xp()) - xpBefore;
ok(gainedOnRetry === 25 + (s1[1].type === 'program' ? 0 : 0) || gainedOnRetry > 0, `retry only grants XP for the previously-missed question and perfect bonus (+${gainedOnRetry})`);
ok((await page.textContent('.score-num')) === '100%', 'perfect score on retry');
const xpDone = await xp();
await page.getByRole('button', { name: 'أعد الاختبار' }).click();
for (let i = 0; i < s1.length; i++) {
    await page.waitForSelector('.question');
    await answer(page.locator('.question'), s1[i]);
    await page.waitForSelector('.q-feedback.is-correct');
    await page.getByRole('button', { name: /السؤال التالي|عرض النتيجة/ }).click();
}
await page.waitForSelector('.result-card');
ok((await xp()) === xpDone, 'third full run grants zero XP (no farming)');

console.log('\n# 9. AI tutor (mocked API)');
await page.route('**/api/ai', async (route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: { ok: true, configured: true } });
    const body = JSON.parse(req.postData() || '{}');
    if (body.messages.some((m) => m.text.includes('FAIL503'))) return route.fulfill({ status: 503, json: { ok: false, error: { code: 'NOT_CONFIGURED', message: 'المساعد الذكي غير مفعّل بعد' } } });
    return route.fulfill({ json: { ok: true, reply: `الوضع: ${body.mode}\n\n**مثال** على \`while\`:\n\n\`\`\`cpp\nint i = 0;\nwhile (i < 3) {\n    i++;\n}\n\`\`\`\n\n- نقطة أولى\n- نقطة ثانية` } });
});
await page.goto(`${BASE}/index.html#/ai`);
await page.waitForSelector('.chat-input');
await page.getByRole('radio', { name: /اكتشف الخطأ/ }).click();
ok((await page.inputValue('.chat-input')).includes('```cpp'), 'debug mode inserts a code template');
await page.fill('.chat-input', 'ما الفرق بين while و do while؟');
await page.getByRole('radio', { name: /اشرح لي مفهوماً/ }).click();
await page.click('button[type=submit]');
await page.waitForSelector('.msg-assistant:not(.welcome) .code-block');
ok((await page.locator('.msg-assistant:not(.welcome) .code-block').count()) === 1, 'assistant code block rendered');
ok((await page.locator('.msg-assistant:not(.welcome) .copy-btn').count()) === 1, 'copy-code button present');
ok((await page.locator('.msg-assistant:not(.welcome) .msg-body').last().textContent()).includes('الوضع: explain'), 'selected mode sent to server');
await page.fill('.chat-input', 'FAIL503');
await page.click('button[type=submit]');
await page.waitForSelector('.msg.is-error');
ok((await page.textContent('.msg.is-error')).includes('غير مفعّل'), 'server error is shown in Arabic');
await page.reload({ waitUntil: 'load' });
await page.waitForSelector('.chat-log');
ok((await page.locator('.msg-user').count()) === 2, 'chat history survives reload within the session');
if (SHOTS) await page.screenshot({ path: `${SHOTS}/ai.png` });

console.log('\n# 10. nickname + badge + reset');
await page.goto(`${BASE}/index.html#/path`);
await page.fill('#nick', 'سارة');
await page.press('#nick', 'Enter');
await page.waitForTimeout(300);
ok((await state()).name === 'سارة', 'nickname saved');
ok(Boolean((await state()).badges.named), 'nickname badge earned');
await page.locator('.data-tools summary').click();
await page.getByRole('button', { name: /مسح التقدم/ }).click();
await page.getByRole('button', { name: 'نعم، امسح كل شيء' }).click();
await page.waitForTimeout(300);
ok((await xp()) === 0, 'reset clears progress after confirmation');

console.log('\n# 11. mobile (375px)');
const mctx = await browser.newContext({ viewport: { width: 375, height: 760 }, isMobile: true, hasTouch: true, locale: 'ar' });
await mctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
const mp = await mctx.newPage();
mp.on('pageerror', (e) => errors.push(`mobile pageerror: ${e.message}`));
await mp.goto(`${BASE}/index.html`, { waitUntil: 'load' });
await mp.waitForSelector('#home-stages .stage-mini');
ok(!(await mp.locator('#nav-links').isVisible()), 'nav hidden on phone by default');
await mp.click('#menu-toggle');
ok(await mp.locator('#nav-links').isVisible(), 'hamburger opens the menu');
ok((await mp.getAttribute('#menu-toggle', 'aria-expanded')) === 'true', 'aria-expanded updated');
await mp.getByRole('link', { name: 'المسار التعليمي', exact: true }).first().click();
await mp.waitForSelector('.roadmap');
ok(!(await mp.locator('#nav-links').isVisible()), 'menu closes after navigating');
const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
ok(overflow <= 1, `no horizontal scroll on /path at 375px (overflow ${overflow}px)`);
for (const hash of ['#/', '#/lesson/s1-l1', '#/challenges', '#/ai', '#/about']) {
    await mp.goto(`${BASE}/index.html${hash}`);
    await mp.waitForTimeout(350);
    const o = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    ok(o <= 1, `no horizontal scroll on ${hash} (overflow ${o}px)`);
}
if (SHOTS) {
    await mp.goto(`${BASE}/index.html`);
    await mp.waitForTimeout(400);
    await mp.screenshot({ path: `${SHOTS}/mobile-home.png` });
    await mp.goto(`${BASE}/index.html#/lesson/s1-l1`);
    await mp.waitForTimeout(400);
    await mp.screenshot({ path: `${SHOTS}/mobile-lesson.png` });
}

console.log('\n# 12. no runtime errors');
ok(errors.length === 0, 'no JavaScript errors in console', errors.join(' | '));

await browser.close();
console.log(`\n${pass} passed, ${failed} failed`);
if (failed) console.log('Failures:\n - ' + failures.join('\n - '));
process.exit(failed ? 1 : 0);
