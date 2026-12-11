// Browser test: one host laptop, one TV and three phones, each in its own browser context.
//
//   npm install && npm run e2e
//
// Needs Chromium (CHROMIUM=/path/to/chromium if not /usr/bin/chromium).
// Screenshots go to test/screenshots/ (ignored by git). Look at them after UI changes.

import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright-core';
import { startServer } from '../server.js';
import { WEBSITE } from '../lib/sharelink.js';
import { checkShare, fileHashOk, newShareCode, SHARE_CODE, DAY_MS } from '../lib/shortlink.js';

const shots = fileURLToPath(new URL('./screenshots', import.meta.url));
mkdirSync(shots, { recursive: true });

const dataDir = mkdtempSync(join(tmpdir(), 'proquiz-e2e-'));
const srv = await startServer({ port: 3456, quiet: true, dataDir });
const base = `http://127.0.0.1:${srv.info.port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
const errors = [];

async function open(path, viewport, label) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: viewport.width < 500 ? 2 : 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`${label}: ${m.text()}`));
  await page.goto(base + path);
  return page;
}
async function waitFor(check, ms = 3000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 25));
  }
}
// Every screenshot also checks that no "null"/"undefined" leaked onto the screen.
async function shot(page, name) {
  const text = await page.evaluate(() => document.body.innerText);
  const bad = text.match(/[^\n]*(\b((?<!under )null|undefined|NaN)\b|\[object \w+\])[^\n]*/); // \"under null\" is Norwegian for \"below zero\"
  assert.equal(bad, null, `${name} shows a broken value: ${JSON.stringify(bad?.[0])}`);
  await page.screenshot({ path: `${shots}/${name}.png` });
}

// ProQuiz's own pop-up questions (ask() and askNumber() in ui.js): wait for one, then press its main button or Cancel.
const MODAL = 'dialog.pq-modal[open]';
async function answerModal(page, ok = true) {
  await page.waitForSelector(MODAL);
  await page.click(`${MODAL} button[value=${ok ? 'ok' : 'cancel'}]`);
  await page.waitForSelector('dialog.pq-modal', { state: 'detached' });
}
// The browser's own confirm()/alert()/prompt() must never show up any more.
const noBrowserDialogs = (page, label) =>
  page.on('dialog', (d) => {
    errors.push(`${label}: a browser ${d.type()} appeared: ${d.message()}`);
    d.dismiss().catch(() => {});
  });
// Only the part under the top bar scrolls (the lobby, the game, the editor's quiz): scroll that, to a position or 'end'.
const scrollArea = (page, y) =>
  page.evaluate((y) => {
    const el =
      [...document.querySelectorAll('.host > .lobby, .host > #game, .ed-main, .ed-layout')].find(
        (e) => !e.hidden && e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY),
      ) ?? document.scrollingElement;
    el.scrollTop = y === 'end' ? el.scrollHeight : y;
    return el.scrollTop;
  }, y);
// After scrolling down: the bar is still at the top, the window itself didn't scroll (the scroll bar is only
// beside the part under the bar), and that part did.
async function barStaysOnTop(page, scrolled) {
  const { y, top } = await page.evaluate(() => ({ y: window.scrollY, top: document.querySelector('.host-bar').getBoundingClientRect().top }));
  assert.ok(scrolled > 100, `the part under the bar should have scrolled (${scrolled})`);
  assert.equal(y, 0, 'the window itself does not scroll');
  assert.equal(top, 0, 'the top bar stays at the top');
}

// Choose one of the lobby's pill buttons (language, wrong answer, Crazy mode).
const pickPill = (page, name, value) => page.click(`label:has(> input[name=${name}][value=${value}])`);
// The editor's "About the quiz" fold (description, cover, languages) is closed to begin with: open it when needed.
const openAbout = async (page) => {
  if (!(await page.$('.ed-about-fold[open]'))) await page.click('.ed-about-fold > summary');
};

// The same screen with the glass look on (the default) and off, mid-game: glass-on-<name>.png and glass-off-<name>.png.
async function glassPair(page, name) {
  await page.waitForSelector('body.glass');
  await shot(page, `glass-on-${name}`);
  srv.hub.dispatch({ type: 'settings', settings: { glass: false } });
  await page.waitForSelector('body:not(.glass)');
  await shot(page, `glass-off-${name}`);
  srv.hub.dispatch({ type: 'settings', settings: { glass: true } });
  await page.waitForSelector('body.glass');
}
// How smoothly a screen is drawing right now: the time between frames, in ms (16.7 = 60 per second).
async function frameTimes(page) {
  const gaps = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const out = [];
        let last = performance.now();
        const tick = (now) => {
          out.push(now - last);
          last = now;
          if (out.length < 90) requestAnimationFrame(tick);
          else resolve(out.slice(30)); // skip the warm-up
        };
        requestAnimationFrame(tick);
      }),
  );
  const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  return { avg: avg.toFixed(1), worst: Math.max(...gaps).toFixed(1) };
}

try {
  const host = await open('/host', { width: 1366, height: 768 }, 'host');
  const tv = await open('/display', { width: 1920, height: 1080 }, 'tv');
  await host.waitForSelector('#lobby:not([hidden])');
  await tv.waitForSelector('#lobby:not([hidden])');
  // ----- Finding your way: nothing of the host's own yet, so the lobby shows three ways to make a quiz -----
  const tooSmall = (page, sel) => page.$$eval(sel, (els) => els.filter((el) => el.getClientRects().length && (el.getBoundingClientRect().height < 48 || el.getBoundingClientRect().width < 48)).map((el) => el.id || el.textContent));
  await host.waitForSelector('#welcome:not([hidden])');
  assert.match(await host.textContent('#welcome'), /Make your own quiz/);
  assert.deepEqual(await host.$$eval('#welcome a', (els) => els.map((el) => [el.textContent, el.getAttribute('href')])), [
    ['Write it yourself', '/editor?new'],
    ['Let an AI write it', '/editor?ai'],
    ['Open a quiz someone sent you', '/editor?import'],
  ]);
  // My quizzes in the top bar (the lobby only), next to Keys and Open TV screen.
  assert.equal(await host.textContent('#my-quizzes'), 'My quizzes');
  assert.equal(await host.getAttribute('#my-quizzes', 'href'), '/editor');
  assert.equal(await host.isVisible('#help-btn'), true);
  assert.equal(await host.isVisible('#open-display'), true);
  assert.deepEqual(await tooSmall(host, '#welcome a, #welcome button, .host-bar .btn, .join-card .btn'), [], '48px targets');
  await shot(host, 'host-1-empty');
  await shot(host, 'host-welcome');

  // ----- Share the join link and the TV link (on this Wi-Fi) -----
  if (srv.info.phoneUrl) {
    await host.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    await host.bringToFront();
    await host.waitForSelector('#join-share .share-row');
    // This browser has no share sheet: WhatsApp and Copy link only. The words say it only works on the same Wi-Fi.
    assert.equal(await host.locator('#join-share .share-native').count(), 0);
    const joinWords = decodeURIComponent((await host.getAttribute('#join-share a.share-whatsapp', 'href')).replace('https://wa.me/?text=', ''));
    assert.equal(joinWords, `Join my quiz on ProQuiz: ${srv.info.phoneUrl} (works only on the same Wi-Fi as me)`);
    assert.match(await host.textContent('#join-share-hint'), /only works for phones on the same Wi-Fi/);
    assert.equal(await host.isVisible('#join-share-hint'), true);
    await host.click('#join-share .share-copy');
    await host.waitForFunction(() => document.querySelector('#join-share .share-copy').textContent === 'Copied');
    assert.equal(await host.evaluate(() => navigator.clipboard.readText()), srv.info.phoneUrl);
    // The TV link: a smaller row, no WhatsApp.
    assert.deepEqual(await host.$$eval('#tv-share .btn', (els) => els.map((el) => el.textContent)), ['Copy TV link']);
    await host.click('#tv-share .share-copy');
    await host.waitForFunction(() => document.querySelector('#tv-share .share-copy').textContent === 'Copied');
    assert.equal(await host.evaluate(() => navigator.clipboard.readText()), srv.info.tvUrl);
    // A state update (a setting changed) leaves the buttons as they are: "Copied" stays for its two seconds.
    srv.hub.dispatch({ type: 'settings', settings: { buzzSeconds: 11 } });
    await host.waitForFunction(() => document.querySelector('input[name=buzzSeconds]').value === '11');
    assert.equal(await host.textContent('#tv-share .share-copy'), 'Copied');
    srv.hub.dispatch({ type: 'settings', settings: { buzzSeconds: 10 } });
    await host.waitForFunction(() => document.querySelector('#tv-share .share-copy').textContent === 'Copy TV link');
    // A browser with a share sheet (pretended): Share sends the words with the link inside, as one message.
    const shareCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    await shareCtx.addInitScript(() => {
      window.__shared = [];
      navigator.share = async (data) => void window.__shared.push({ ...data });
    });
    const sharer = await shareCtx.newPage();
    sharer.on('pageerror', (e) => errors.push(`host share: ${e.message}`));
    await sharer.goto(`${base}/host`);
    await sharer.waitForSelector('#join-share .share-native');
    assert.deepEqual(await sharer.$$eval('#join-share .btn', (els) => els.map((el) => el.textContent)), ['Share', 'WhatsApp', 'Copy link']);
    assert.deepEqual(await sharer.$$eval('#tv-share .btn', (els) => els.map((el) => el.textContent)), ['Share TV link', 'Copy TV link']);
    await sharer.click('#join-share .share-native');
    await sharer.click('#tv-share .share-native');
    await sharer.waitForFunction(() => window.__shared.length === 2);
    assert.deepEqual(await sharer.evaluate(() => window.__shared), [
      { text: joinWords },
      { text: `Open this on the TV or a big screen to show the quiz: ${srv.info.tvUrl} (works only on the same Wi-Fi as me)` },
    ]);
    assert.deepEqual(await tooSmall(sharer, '.join-card .btn'), []);
    await shareCtx.close();
  } else {
    assert.equal(await host.isHidden('#join-share'), true, 'no network: nothing to share');
  }

  // × hides the welcome, and it stays hidden after a reload.
  await host.click('#welcome-close');
  assert.equal(await host.isHidden('#welcome'), true);
  await host.reload();
  await host.waitForSelector('#lobby:not([hidden])');
  await host.waitForFunction(() => document.querySelectorAll('#set-picker option').length === 2); // the list is in
  assert.equal(await host.isHidden('#welcome'), true);
  assert.equal(await host.evaluate(() => localStorage.getItem('proquiz.welcomeDone')), '1');
  // One sample per kind of quiz: the pair in the page's language. With nobody joined, switching the language swaps
  // the chosen sample for its twin (and back), so the Norwegian host never has the English sample chosen.
  {
    const picks = () => host.$$eval('#set-picker option', (els) => els.map((el) => el.value));
    await host.waitForFunction(() => document.querySelectorAll('#set-picker option').length === 2);
    assert.deepEqual(await picks(), ['sample', 'quick-sample']);
    await pickPill(host, 'lang', 'no');
    await host.waitForFunction(() => document.querySelector('#set-picker').value === 'eksempel' && document.querySelectorAll('#set-picker option').length === 2);
    assert.deepEqual(await picks(), ['eksempel', 'lynquiz']);
    await pickPill(host, 'lang', 'en');
    await host.waitForFunction(() => document.querySelector('#set-picker').value === 'sample' && document.querySelectorAll('#set-picker option').length === 2);
    assert.deepEqual(await picks(), ['sample', 'quick-sample']);
  }
  await shot(tv, 'tv-0-sound-hint');
  // The sample quiz has Norwegian translations. For this test it gets Thai too, on the Capitals 200 question and the
  // final, so a phone can pick a language the bundled fonts don't have letters for.
  const withThai = structuredClone(srv.hub.getState().set);
  withThai.languages = ['no', 'th'];
  withThai.categories[0].questions[1].translations.th = { question: 'เมืองหลวงของอิตาลีคือเมืองใด', answer: 'โรม' };
  withThai.final.translations.th = { question: 'ฟยอร์ดที่ยาวที่สุดในนอร์เวย์ชื่ออะไร', answer: 'ซองเนฟยอร์ด' };
  srv.hub.dispatch({ type: 'loadSet', set: withThai, setId: 'sample' });
  await host.waitForFunction(() => /ไทย/.test(document.querySelector('#quiz-about')?.textContent ?? ''));
  await tv.mouse.click(5, 5); // a click lets the TV play sound; every sound below must play without errors
  await tv.waitForSelector('#sound-unlock[hidden]', { state: 'attached' });
  await tv.waitForSelector('body[data-music=lobby]', { state: 'attached', timeout: 6000 });
  // …and it can actually be heard at the default volume (measured on the TV's audio output).
  const level = await tv.evaluate(async () => {
    const { audioGraph } = await import('/js/sounds.js');
    const g = audioGraph();
    const an = g.ctx.createAnalyser();
    an.fftSize = 2048;
    g.limiter.connect(an);
    const buf = new Float32Array(an.fftSize);
    let sum = 0;
    let n = 0;
    const end = Date.now() + 2500;
    while (Date.now() < end) {
      an.getFloatTimeDomainData(buf);
      for (const x of buf) sum += x * x;
      n += buf.length;
      await new Promise((r) => setTimeout(r, 40));
    }
    g.limiter.disconnect(an);
    return 10 * Math.log10(sum / n);
  });
  assert.ok(level > -40, `the lobby music is too quiet: ${level.toFixed(1)} dB`);

  const phones = [];
  for (const [name, n] of [['Quizzy Rascals', 0], ['Blue Steel', 1], ['Lemon Heads', 3]]) {
    const p = await open('/', { width: 390, height: 844 }, name);
    await p.waitForSelector('#join:not([hidden])');
    if (!phones.length) {
      assert.equal(await p.textContent('#avatar-title'), 'Your team’s mascot'); // a team has a mascot, a Quick quiz player an avatar
      await p.click('#avatar-random');
      await shot(p, 'phone-1-join');
    }
    // "Read the questions in:" English (the main language, chosen for an English browser), Norsk or ไทย, each with a flag.
    await p.waitForSelector('#lang-field:not([hidden])');
    assert.deepEqual(await p.$$eval('#lang-pills input', (els) => els.map((el) => el.value)), ['en', 'no', 'th']);
    assert.equal(await p.locator('#lang-pills img.flag').count(), 3);
    assert.equal(await p.inputValue('#lang-pills input:checked'), 'en');
    if (name === 'Blue Steel') {
      await p.click('#lang-pills label:has(> input[value=th])'); // Blue Steel reads the quiz in Thai
      await p.evaluate(() => document.querySelector('#lang-field').scrollIntoView({ block: 'center' }));
      await shot(p, 'phone-lang-join');
    }
    await p.fill('#name', name);
    await p.click(`#swatches label:nth-child(${n + 1})`);
    await p.click('#join-btn');
    await p.waitForSelector('#team:not([hidden])');
    phones.push(p);
  }
  await shot(phones[0], 'phone-2-joined');

  // Taken colours are shown as taken on a new phone.
  const fourth = await open('/', { width: 390, height: 844 }, 'fourth');
  await fourth.waitForSelector('#join:not([hidden])');
  assert.equal(await fourth.locator('.swatch.taken').count(), 3);
  await shot(fourth, 'phone-3-taken');

  await host.waitForFunction(() => document.querySelectorAll('#teams li').length === 3);
  assert.equal(await host.locator('#teams .dot.on').count(), 3);
  await tv.waitForFunction(() => document.querySelectorAll('#teams li').length === 3);
  // Every phone sent its mascot (a random one, remembered on the phone), and the TV and host show them.
  assert.ok(srv.hub.getState().teams.every((tm) => tm.avatar), 'each team has a mascot');
  assert.equal(await tv.locator('#teams li .avatar svg').count(), 3);
  assert.equal(await host.locator('#teams li .avatar svg').count(), 3);
  assert.equal(await phones[0].locator('#me .avatar svg').count(), 1);
  await shot(host, 'host-2-teams');
  await tv.waitForTimeout(500); // let the pop-in finish
  await shot(tv, 'tv-1-lobby');

  // ----- Extra languages in the lobby: Blue Steel's flag, the "Also in" line, and the host's switch -----
  assert.equal(await host.locator('#teams li .flag-badge img').count(), 1, 'only the team reading in another language gets a flag');
  assert.equal(await host.getAttribute('#teams li:nth-child(2) .flag-badge', 'title'), 'Reads the questions in ไทย');
  assert.equal(await phones[1].evaluate(() => localStorage.getItem('proquiz.team.lang')), 'th', 'the choice is remembered on the phone');
  assert.match(await phones[1].textContent('#lang-pill'), /TH/);
  assert.equal(await phones[0].locator('#lang-pill').isVisible(), true, 'the main-language phone can change its mind later');
  assert.equal(await host.locator('#languages-setting').isVisible(), true);
  assert.equal(await host.isChecked('#languages-setting input'), true);
  assert.match(await host.textContent('#languages-label'), /another language:.*Norsk.*ไทย/);
  assert.match(await host.textContent('#quiz-about .quiz-langs'), /^Also in: Norskไทย$/);
  assert.equal(await host.locator('#quiz-about .quiz-langs img.flag').count(), 2);
  await host.evaluate(() => document.querySelector('#languages-setting').scrollIntoView({ block: 'center' }));
  await shot(host, 'host-lang-lobby');
  // The switch off: no choice on the join form, no flags, everyone plays in the main language. Then on again.
  await host.click('#languages-setting input');
  await fourth.waitForSelector('#lang-field[hidden]', { state: 'attached' });
  await host.waitForFunction(() => document.querySelectorAll('#teams li .flag-badge').length === 0);
  assert.equal(await phones[1].locator('#lang-pill').isHidden(), true);
  await shot(fourth, 'phone-lang-join-off');
  await host.click('#languages-setting input');
  await fourth.waitForSelector('#lang-field:not([hidden])');
  await host.waitForFunction(() => document.querySelectorAll('#teams li .flag-badge').length === 1);

  // Reloading a phone keeps the team (no join form again).
  await phones[1].reload();
  await phones[1].waitForSelector('#team:not([hidden])');
  assert.equal(await phones[1].textContent('#me'), 'Blue Steel');
  assert.equal(await phones[1].locator('#me .avatar').count(), 1); // the mascot is remembered too

  // Switching to Norwegian changes the phones and the TV.
  await shot(host, 'host-1b-settings');
  await pickPill(host, 'lang', 'no');
  await phones[0].waitForFunction(() => document.body.textContent.includes('Du er med!'));
  await tv.waitForFunction(() => document.body.textContent.includes('Skann for å bli med'));
  await shot(tv, 'tv-2-lobby-no');
  // The folded sections open, and the Norwegian texts fit.
  await host.click('#group-rules summary');
  await host.click('#group-sound summary');
  await host.click('#music-files summary');
  await host.click('#group-look summary');
  await host.evaluate(() => document.querySelector('#settings').scrollIntoView({ block: 'start' }));
  await shot(host, 'host-1c-settings-open-no');
  // The Sound group: effects and music each with a volume slider (both at 80 by default).
  await host.evaluate(() => document.querySelector('#group-sound').scrollIntoView({ block: 'start' }));
  assert.equal(await host.inputValue('input[name=soundVolume]'), '80');
  assert.equal(await host.inputValue('input[name=musicVolume]'), '80');
  await shot(host, 'host-1d-sound-settings-no');
  await pickPill(host, 'lang', 'en');

  // The glass look is on by default, and the Look section's tick turns it off (and on) for every screen at once.
  await host.waitForSelector('#look-status:has-text("Glass on")');
  for (const p of [host, tv, phones[0]]) await p.waitForSelector('body.glass');
  await scrollArea(host, 0);
  await host.waitForTimeout(300); // headless Chromium repaints the blurred bar a moment after a scroll
  await shot(host, 'glass-on-host-lobby');
  await host.uncheck('input[name=glass]');
  await waitFor(() => srv.hub.getState().settings.glass === false);
  for (const p of [host, tv, phones[0]]) await p.waitForSelector('body:not(.glass)');
  await host.waitForSelector('#look-status:has-text("Glass off")');
  await scrollArea(host, 0);
  await host.waitForTimeout(300);
  await shot(host, 'glass-off-host-lobby');
  await shot(tv, 'glass-off-tv-lobby');
  await host.check('input[name=glass]');
  await waitFor(() => srv.hub.getState().settings.glass === true);
  for (const p of [host, tv, phones[0]]) await p.waitForSelector('body.glass');
  await shot(tv, 'glass-on-tv-lobby');

  // A setting changed on the host reaches the game.
  await pickPill(host, 'penalty', 'none');
  await waitFor(() => srv.hub.getState().settings.penalty === 'none');
  await host.waitForSelector('#negative-setting[hidden]', { state: 'attached' }); // nothing to lose, so no "below zero"
  await pickPill(host, 'penalty', 'full');
  await waitFor(() => srv.hub.getState().settings.penalty === 'full');
  await pickPill(host, 'penalty', 'half');
  await host.waitForSelector('#rules-status:has-text("Half the points")');
  // The music volume slider.
  await host.$eval('input[name=musicVolume]', (el) => {
    el.value = '60';
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await waitFor(() => srv.hub.getState().settings.musicVolume === 60);
  // Fairer buzzing: the lobby shows each phone's measured delay, and the rest of this game is played with it on.
  await host.check('input[name=fairBuzz]');
  await waitFor(() => srv.hub.getState().settings.fairBuzz === true);
  await host.waitForSelector('.team-list .ping', { timeout: 4000 });
  await shot(host, 'host-2b-fair-buzz');

  noBrowserDialogs(host, 'host');
  // The top bar stays on screen while the lobby's settings scroll under it.
  await barStaysOnTop(host, await scrollArea(host, 'end'));
  await host.waitForTimeout(300); // headless Chromium repaints the blurred bar a moment after a scroll
  await shot(host, 'host-sticky-lobby');
  await scrollArea(host, 0);

  // Removing a team asks first, in ProQuiz's own pop-up: red Remove, Cancel focused, and Cancel keeps the team.
  await host.click('#teams li:nth-child(1) .remove');
  await host.waitForSelector(`${MODAL}.danger`);
  assert.match(await host.textContent(MODAL), /Remove team\?[\s\S]*Remove Quizzy Rascals from the game\?/);
  assert.equal(await host.evaluate(() => document.activeElement.value), 'cancel');
  assert.equal(await host.locator(`${MODAL} .btn-bad`).textContent(), 'Remove');
  await host.waitForTimeout(250); // the pop-in
  await shot(host, 'dialog-host-remove-team');
  await host.keyboard.press('Enter'); // Enter on the focused Cancel
  await host.waitForSelector('dialog.pq-modal', { state: 'detached' });
  await host.click('#teams li:nth-child(1) .remove');
  await host.waitForSelector(MODAL);
  await host.keyboard.press('Escape'); // Esc cancels too
  await host.waitForSelector('dialog.pq-modal', { state: 'detached' });
  assert.equal(srv.hub.getState().teams.length, 3);

  // A phone-sized host page: the bar fits on one row, nothing scrolls sideways, and the pop-up fits.
  const narrow = await open('/host', { width: 390, height: 844 }, 'narrow host');
  noBrowserDialogs(narrow, 'narrow host');
  await narrow.waitForSelector('#teams li .remove');
  const wide = await narrow.evaluate(() =>
    [...document.querySelectorAll('body *')]
      .filter((el) => el.getBoundingClientRect().right > document.documentElement.clientWidth + 1)
      .map((el) => `${el.tagName}.${el.className}`)
      .slice(0, 8),
  );
  assert.deepEqual(wide, [], 'nothing sticks out sideways');
  assert.ok((await narrow.evaluate(() => document.querySelector('.host-bar').offsetHeight)) < 80, 'the bar stays one row');
  // On a phone the bar has My quizzes; Keys (no keyboard) and Open TV screen (the join card's TV link instead) go.
  assert.equal(await narrow.isVisible('#my-quizzes'), true);
  assert.equal(await narrow.isVisible('#help-btn'), false);
  assert.equal(await narrow.isVisible('#open-display'), false);
  // The welcome (this browser never closed it) and the share buttons at a phone's width.
  await narrow.waitForSelector('#welcome:not([hidden])');
  assert.deepEqual(await tooSmall(narrow, '#welcome a, #welcome button, .host-bar .btn, .join-card .btn'), []);
  if (srv.info.tvUrl) assert.equal(await narrow.isVisible('#tv-share .share-copy'), true, 'the TV link can be shared from a phone');
  await shot(narrow, 'host-welcome-phone');
  await barStaysOnTop(narrow, await scrollArea(narrow, 1400));
  await narrow.waitForTimeout(300);
  await shot(narrow, 'host-narrow-sticky');
  await narrow.click('#teams li:nth-child(2) .remove');
  await narrow.waitForTimeout(250);
  await shot(narrow, 'dialog-host-narrow');
  await answerModal(narrow, false);
  assert.equal(srv.hub.getState().teams.length, 3);
  await narrow.context().close();

  const score = (name) => srv.hub.getState().teams.find((tm) => tm.name === name).score;
  const [red, blue, yellow] = phones;

  // The flag question (Capitals 300) gets a slowly appearing picture: 12 seconds from blocks to clear (long enough
  // that a busy machine still buzzes well before it's clear).
  const withUnveil = structuredClone(srv.hub.getState().set);
  withUnveil.categories[0].questions[2].unveil = 12;
  // And a round 2: the same board with new names, double points and its own questions.
  withUnveil.round2 = {
    categories: withUnveil.categories.map((cat) => ({
      name: `${cat.name} II`,
      questions: cat.questions.map((q, i) => ({ value: q.value * 2, question: `Round 2 question ${i + 1}?`, answer: `Round 2 answer ${i + 1}` })),
    })),
  };
  // Capitals II for 1 000 gets a picture that appears slowly as a blur.
  Object.assign(withUnveil.round2.categories[0].questions[4], { image: 'sample-mercury.svg', unveil: 12, unveilStyle: 'blur' });
  srv.hub.dispatch({ type: 'loadSet', set: withUnveil, setId: 'sample' });
  await host.waitForSelector('#round2-setting:not([hidden])');
  assert.match(await host.textContent('#round2-setting'), /Play round 2 \(25 questions/);
  assert.equal(await host.isChecked('#round2-setting input'), true);

  await host.click('#start');
  await host.waitForSelector('.host-board');
  await tv.waitForSelector('.tv-board');
  assert.equal(await tv.locator('.tv-scores li .avatar').count(), 3); // the mascots on the score strip
  await shot(host, 'host-3-board');
  await shot(tv, 'tv-3-board');
  // The TV board with the glass look on and off, and how smoothly the TV draws with it on (headless Chromium has no
  // real GPU, so this only catches something badly wrong; it is printed, not asserted).
  console.log('TV board frame times, glass on:', await frameTimes(tv));
  await glassPair(tv, 'tv-board');
  console.log('TV board frame times, glass off:', await frameTimes(tv));

  // Pick "Capitals 200". The host sees the answer, the TV doesn't.
  await host.click('.host-board .col:nth-child(1) .tile:nth-of-type(2)');
  await tv.waitForSelector('.tv-q');
  assert.match(await host.textContent('.host-q .answer'), /Rome/);
  assert.doesNotMatch(await tv.textContent('body'), /Rome/);
  await red.waitForSelector('.buzzer:not(.live)');

  // Buzzing while the host reads is too early.
  await yellow.click('.buzzer');
  await yellow.waitForFunction(() => document.body.textContent.includes('Too early!'));
  await tv.waitForTimeout(450);
  await shot(tv, 'tv-4-question');
  await shot(yellow, 'phone-4-too-early');

  // ----- Extra languages during a question -----
  // Blue Steel reads Thai: its phone shows the Thai question while the TV shows the English one. Red (the main
  // language) stays a pure buzzer. Lemon Heads switches to Norwegian with the flag pill in the header, mid-question.
  assert.equal(await blue.textContent('.phone-text .phone-question'), 'เมืองหลวงของอิตาลีคือเมืองใด');
  assert.equal(await blue.locator('.phone-answer').count(), 0, 'no answer before it is revealed');
  await shot(blue, 'phone-lang-thai');
  assert.equal(await red.locator('.phone-text').count(), 0);
  await yellow.click('#lang-pill');
  await yellow.waitForSelector('#lang-menu:not([hidden])');
  await yellow.click('#lang-menu label:has(> input[value=no])');
  await yellow.waitForFunction(() => document.querySelector('.phone-text .phone-question')?.textContent === 'Hva er hovedstaden i Italia?');
  await yellow.waitForFunction(() => document.querySelector('#lang-pill .lang-code')?.textContent === 'NO');
  assert.match(await yellow.textContent('#stage'), /For tidlig!|Gjør deg klar/, 'the phone’s own words follow a Norwegian choice');
  await shot(yellow, 'phone-lang-question-no');
  assert.doesNotMatch(await tv.textContent('body'), /Hovedstaden i Italia|เมืองหลวง/, 'the TV stays in the main language');
  // The host sees both translations in small grey lines under the question and under the answer.
  await host.waitForFunction(() => document.querySelectorAll('.host-q .host-tr').length === 4);
  assert.match(await host.textContent('.host-trs.under-answer'), /Roma/);
  assert.match(await host.textContent('.host-trs.under-answer'), /โรม/);
  assert.equal(await host.locator('.score-row .flag-badge').count(), 2);
  await shot(host, 'host-lang-question');
  await glassPair(tv, 'tv-question');
  await glassPair(red, 'phone-buzzer');

  // Space turns the buzzers on.
  await host.keyboard.press('Space');
  await red.waitForSelector('.buzzer.live');
  await shot(red, 'phone-5-armed');
  await tv.waitForSelector('body[data-music=thinking]', { state: 'attached', timeout: 6000 });
  await shot(host, 'host-4-armed');

  await blue.click('.buzzer');
  await blue.waitForFunction(() => document.body.textContent.includes('You’re first!'));
  await red.waitForFunction(() => document.body.textContent.includes('Blue Steel was first'));
  await tv.waitForSelector('.tv-takeover');
  await tv.waitForSelector('body[data-music=answering]', { state: 'attached', timeout: 6000 });
  await shot(blue, 'phone-6-first');
  await shot(red, 'phone-7-other');
  await tv.waitForTimeout(700);
  await shot(tv, 'tv-5-buzzed');
  await shot(host, 'host-5-answering');

  // N = wrong: Blue loses half (100) and is out; the others can buzz again.
  await host.keyboard.press('n');
  await blue.waitForFunction(() => document.body.textContent.includes('Sit this one out'));
  assert.equal(score('Blue Steel'), -100);
  await red.waitForSelector('.buzzer.live');
  await shot(tv, 'tv-6-wrong-reopen');

  await red.click('.buzzer');
  await host.waitForSelector('.btn-good');
  await host.keyboard.press('y');
  await tv.waitForSelector('.tv-q .answer');
  assert.equal(score('Quizzy Rascals'), 200);
  assert.match(await tv.textContent('.tv-q .answer'), /Rome/);
  await tv.waitForSelector('body[data-music=calm]', { state: 'attached', timeout: 6000 });
  await tv.waitForTimeout(500);
  await shot(tv, 'tv-7-revealed');
  await shot(red, 'phone-8-correct');
  // Revealed: the translated answer on the phones that read in another language; nothing of it on Red's.
  await yellow.waitForSelector('.phone-text .phone-answer');
  assert.match(await yellow.textContent('.phone-text .phone-answer'), /Svar:.*Roma/);
  assert.match(await blue.textContent('.phone-text .phone-answer'), /โรม/);
  assert.equal(await red.locator('.phone-text').count(), 0);
  await shot(yellow, 'phone-lang-answer');
  // Lemon Heads goes back to English (the main language): no more texts on that phone.
  await yellow.click('#lang-pill');
  await yellow.click('#lang-menu label:has(> input[value=en])');
  await yellow.waitForSelector('.phone-text', { state: 'detached' });
  await yellow.waitForFunction(() => document.querySelector('#lang-pill .lang-code')?.textContent === 'EN');
  await host.waitForFunction(() => document.querySelectorAll('.host-q .host-tr').length === 2);

  // U = undo, then judge again.
  await host.keyboard.press('u');
  await host.waitForSelector('.btn-good');
  assert.equal(score('Quizzy Rascals'), 0);
  await host.keyboard.press('y');
  await waitFor(() => score('Quizzy Rascals') === 200);
  await host.waitForSelector('.controls button:has-text("Back to the board")');

  // Space back to the board: the tile is used and Red picks.
  await host.keyboard.press('Space');
  await tv.waitForSelector('.tv-board');
  assert.equal(await tv.locator('.tv-board .tile.used').count(), 1);
  await tv.waitForSelector('body[data-music=board]', { state: 'attached', timeout: 6000 });
  // B turns the music off and on again.
  await host.keyboard.press('b');
  await tv.waitForSelector('body[data-music=off]', { state: 'attached', timeout: 6000 });
  await host.waitForSelector('.controls button:has-text("Music off")');
  await host.keyboard.press('b');
  await tv.waitForSelector('body[data-music=board]', { state: 'attached', timeout: 6000 });
  assert.match(await tv.textContent('.tv-picks'), /Quizzy Rascals picks on their phone/);
  assert.match(await host.textContent('.board-hint'), /Quizzy Rascals is picking on their phone/);
  await shot(tv, 'tv-8-board-after');

  // Quizzy Rascals picks the next question on their phone: a category, then the points.
  await red.bringToFront(); // a phone in the background barely moves its animations, so the old "first" flash would still show
  await red.waitForFunction(() => !document.getAnimations().some((a) => a.animationName === 'first-flash' && a.playState === 'running'));
  await red.waitForSelector('.pick-board');
  await blue.waitForSelector('#stage :text("Quizzy Rascals is picking")');
  assert.equal(await blue.locator('.pick-board').count(), 0);
  await shot(red, 'phone-9-pick-board');
  await glassPair(red, 'phone-pick');
  await red.click('.pick-cat >> nth=1');
  await red.waitForSelector('.pick-values');
  await shot(red, 'phone-10-pick-values');
  await glassPair(red, 'phone-pick-values');
  // A category with a question already played shows an empty slot there, like the TV board.
  await red.click('.pick-values ~ button.btn-quiet');
  await red.click('.pick-cat >> nth=0');
  await red.waitForSelector('.pick-tile.used');
  await shot(red, 'phone-10b-pick-used');
  await red.click('.pick-values ~ button.btn-quiet');
  await red.click('.pick-cat >> nth=1');
  await red.click('.pick-tile >> nth=0');
  await host.waitForSelector('.host-q');
  await red.waitForSelector('.pick-board', { state: 'detached' });

  // The host gives up on a question: R shows the answer.
  await host.keyboard.press('r');
  await tv.waitForSelector('.tv-q .answer');
  assert.match(await tv.textContent('.tv-q .band'), /Nobody got it/);
  await host.waitForSelector('.controls button:has-text("Back to the board")');
  await host.keyboard.press('Space');
  await host.waitForSelector('.host-board');

  // A picture question that appears slowly: big blocks while the host reads, sharper once the buzzers are on.
  const step = () => tv.$eval('.tv-q canvas.unveil', (c) => Number(c.dataset.step));
  // True once the TV has the latest pause state (`running`) and has drawn the step that state gives (the same sum as
  // stepAt() in display.js), so a step read right after the host's phase change can't be one frame out of date.
  const settled = (running) =>
    tv.waitForFunction((running) => {
      const c = document.querySelector('.tv-q canvas.unveil');
      if (!c || (c.dataset.since !== '') !== running) return false;
      if (running) return true;
      const want = Math.min(10, Math.floor(Math.min(1, Number(c.dataset.done) / Number(c.dataset.ms)) * 11));
      return c.dataset.step === String(want);
    }, running);
  await host.click('.host-board .col:nth-child(1) .tile:nth-of-type(3)');
  await host.waitForSelector('.host-q .host-img img');
  await tv.waitForSelector('.tv-q canvas.unveil[data-step="0"]');
  assert.equal(await tv.locator('.tv-q img.q-img').count(), 0); // the clear picture isn't on screen
  await tv.waitForTimeout(450);
  await shot(tv, 'tv-10-picture');
  await tv.waitForTimeout(700);
  assert.equal(await step(), 0); // it waits while the host reads
  await host.keyboard.press('Space');
  await host.waitForSelector('body[data-phase=armed]');
  await host.waitForSelector('[data-unveil-pct]');
  await tv.waitForFunction(() => Number(document.querySelector('.tv-q canvas.unveil')?.dataset.step) >= 3);
  const mid = await step();
  assert.ok(mid >= 3 && mid < 10, `step ${mid}`);
  await shot(tv, 'tv-16-unveil-mid');
  await shot(host, 'host-7-picture');
  // A buzz freezes it.
  await yellow.click('.buzzer');
  await host.waitForSelector('body[data-phase=answering]');
  await settled(false);
  const frozen = await step();
  assert.ok(frozen < 10, `already clear at the buzz (step ${frozen})`);
  await tv.waitForTimeout(1300);
  assert.equal(await step(), frozen);
  // Wrong: the others may buzz, and it carries on.
  await host.keyboard.press('n');
  await host.waitForSelector('body[data-phase=armed]');
  await settled(true);
  await tv.waitForFunction((was) => Number(document.querySelector('.tv-q canvas.unveil')?.dataset.step) > was, frozen);
  // Show the answer: the whole picture.
  await host.keyboard.press('r');
  await tv.waitForSelector('.tv-q img.q-img');
  await tv.waitForFunction(() => document.querySelector('.tv-q .q-img').complete);
  await tv.waitForTimeout(450);
  await shot(tv, 'tv-17-unveil-clear');
  await host.waitForSelector('body[data-phase=revealed]');
  await host.keyboard.press('Space');
  await host.waitForSelector('body[data-phase=board]');

  // A picture that only comes with the answer.
  await host.click('.host-board .col:nth-child(3) .tile:nth-of-type(1)');
  await host.waitForSelector('body[data-phase=reading]');
  assert.equal(await tv.locator('.q-img').count(), 0);
  await host.keyboard.press('r');
  await tv.waitForSelector('.tv-q .q-img.reveal-img');
  await tv.waitForTimeout(500);
  await shot(tv, 'tv-11-answer-picture');
  await host.keyboard.press('Space');
  await host.waitForSelector('body[data-phase=board]');

  // A sound clip question: it plays when the question opens; P pauses, 0 starts it again.
  await host.click('.host-board .col:nth-child(4) .tile:nth-of-type(2)');
  await host.waitForSelector('body[data-phase=reading]');
  await tv.waitForSelector('.clip-viz.on');
  await tv.waitForSelector('body[data-music=silent]', { state: 'attached', timeout: 6000 });
  assert.equal(srv.hub.getState().media.playing, true);
  await tv.waitForTimeout(500);
  await shot(tv, 'tv-15-sound-clip');
  await shot(host, 'host-11-sound-clip');
  await host.keyboard.press('p');
  await tv.waitForSelector('.clip-viz:not(.on)');
  await host.keyboard.press('0');
  await tv.waitForSelector('.clip-viz.on');
  assert.equal(srv.hub.getState().media.seq, 1);
  // A buzz pauses the clip; it plays on at the reveal.
  await host.keyboard.press('Space');
  await yellow.waitForSelector('.buzzer.live');
  await yellow.click('.buzzer');
  await tv.waitForSelector('.clip-viz:not(.on)');
  await host.waitForSelector('body[data-phase=answering]');
  assert.equal(srv.hub.getState().media.playing, false);
  await host.keyboard.press('y');
  await host.waitForSelector('body[data-phase=revealed]');
  await tv.waitForSelector('.clip-viz.on');
  assert.equal(score('Lemon Heads'), 50); // −150 on the flag, +200 here
  await host.keyboard.press('Space');
  await host.waitForSelector('body[data-phase=board]');
  assert.equal(srv.hub.getState().media, null);

  // Change score: a number pop-up. Empty is refused, minus works, the new score shows while typing, Enter saves.
  const total = () => srv.hub.getState().teams.reduce((sum, tm) => sum + tm.score, 0);
  const before = total();
  await host.click('.host-side button:has-text("Change score") >> nth=0');
  await host.waitForSelector(`${MODAL} input[type=number]:focus`);
  await host.keyboard.press('Enter');
  await host.waitForSelector(`${MODAL} .pq-modal-error:not([hidden])`);
  await host.keyboard.type('50');
  await host.click(`${MODAL} .pq-sign`); // ± makes it −50
  assert.equal(await host.inputValue(`${MODAL} input`), '-50');
  assert.match(await host.textContent(`${MODAL} .pq-modal-preview`), /New score: -?\d+/);
  await host.waitForTimeout(250);
  await glassPair(host, 'dialog-change-score');
  await host.keyboard.press('u'); // keys go to the pop-up, not the game
  await host.focus(`${MODAL} input`);
  await host.keyboard.press('Enter');
  await host.waitForSelector('dialog.pq-modal', { state: 'detached' });
  await waitFor(() => total() === before - 50);
  await host.click('.host-side button:has-text("Change score") >> nth=0');
  await host.fill(`${MODAL} input`, '50');
  await answerModal(host);
  await waitFor(() => total() === before);
  await host.click('.host-side button:has-text("Change score") >> nth=0');
  await host.fill(`${MODAL} input`, '999');
  await answerModal(host, false); // Cancel changes nothing
  await host.waitForTimeout(100);
  assert.equal(total(), before);

  // End the board: round 2 comes first. Blue has the fewest points, so Blue picks first.
  // It asks first; while it asks, the game's keys do nothing, and Esc only closes the question.
  await host.waitForSelector('.controls button:has-text("End the board")');
  await host.keyboard.press('e');
  await host.waitForSelector(MODAL);
  assert.equal(await host.evaluate(() => document.activeElement.value), 'ok'); // not destructive: Enter says yes
  await host.waitForTimeout(250);
  await glassPair(host, 'dialog-end-board');
  for (const key of ['e', 'u', 'y', 'n', 'r']) await host.keyboard.press(key);
  await host.keyboard.press('Escape');
  await host.waitForSelector('dialog.pq-modal', { state: 'detached' });
  await host.waitForTimeout(150);
  assert.equal(srv.hub.getState().phase, 'board');
  await host.keyboard.press('e');
  await answerModal(host);
  await host.waitForSelector('body[data-phase=round2]');
  await tv.waitForSelector('.tv-round2');
  assert.match(await tv.textContent('.tv-round2'), /Round 2[\s\S]*up to 1\s000 points[\s\S]*Blue Steel has the fewest points/);
  await blue.waitForFunction(() => document.body.textContent.includes('you pick first'));
  await red.waitForFunction(() => document.body.textContent.includes('Blue Steel has the fewest points'));
  await tv.waitForTimeout(600);
  await shot(tv, 'tv-18-round2');
  await shot(host, 'host-12-round2');
  await shot(blue, 'phone-12-round2');
  await host.keyboard.press('Space');
  await host.waitForSelector('body[data-phase=board]');
  await tv.waitForSelector('.tv-picks .round-tag');
  assert.match(await tv.textContent('.tv-board'), /Capitals II[\s\S]*1\s000/);
  assert.doesNotMatch(await tv.textContent('body'), /Round 2 answer/);
  // Blue picks a round 2 question on its phone.
  await blue.click('.pick-board button:has-text("Capitals II")');
  await blue.click('.pick-values button:has-text("1 000")');
  await host.waitForSelector('body[data-phase=reading]');
  assert.match(await host.textContent('.host-q'), /Round 2 question 5\?[\s\S]*Round 2 answer 5/);
  assert.match(await tv.textContent('.tv-q'), /Round 2 question 5\?/);
  await shot(tv, 'tv-19-round2-question');
  // Its picture appears slowly as a blur: heavily blurred while the host reads, sharper once the buzzers are on, and the
  // clear picture only with the answer.
  const blurOf = () => tv.$eval('.tv-q canvas.unveil.blur', (c) => ({ pct: Number(c.dataset.pct), blur: Number(c.dataset.blur) }));
  await tv.waitForSelector('.tv-q canvas.unveil.blur[data-step]');
  assert.equal(await tv.locator('.tv-q img.q-img').count(), 0);
  const hidden = await blurOf();
  assert.ok(hidden.pct === 0 && hidden.blur >= 80, JSON.stringify(hidden));
  await host.keyboard.press('Space');
  await host.waitForSelector('body[data-phase=armed]');
  await tv.waitForFunction(() => Number(document.querySelector('.tv-q canvas.unveil.blur')?.dataset.pct) >= 20);
  const blurred = await blurOf();
  assert.ok(blurred.blur > 0 && blurred.blur < hidden.blur && blurred.pct < 100, JSON.stringify(blurred));
  assert.equal(await tv.locator('.tv-q img.q-img').count(), 0);
  await shot(tv, 'tv-unveil-blur');
  await host.keyboard.press('r');
  await host.waitForSelector('body[data-phase=revealed]');
  await tv.waitForSelector('.tv-q img.q-img');
  await host.keyboard.press('Space');
  await host.waitForSelector('body[data-phase=board]');
  await shot(tv, 'tv-20-round2-board');

  // End round 2: on to the final round.
  await host.keyboard.press('e');
  await host.waitForSelector(MODAL);
  await host.keyboard.press('Enter');
  await host.waitForSelector('body[data-phase=finalWager]');
  await tv.waitForSelector('.tv-final');
  await tv.waitForSelector('body[data-music=final]', { state: 'attached', timeout: 6000 });
  await red.waitForSelector('#bet');
  // Blue (−100) has nothing to bet: it is told so and bets 0 by itself.
  await blue.waitForFunction(() => document.body.textContent.includes('no points to bet'));
  await shot(red, 'phone-10-wager');
  await red.click('.chip:has-text("Half")');
  await red.click('.final-form button[type=submit]');
  await red.waitForFunction(() => document.body.textContent.includes('Bet placed: 100'));
  await yellow.click('.chip:has-text("Nothing")');
  await yellow.click('.final-form button[type=submit]');
  await yellow.waitForFunction(() => document.body.textContent.includes('Bet placed: 0'));
  await waitFor(() => Object.keys(srv.hub.getState().final.wagers).length === 3);
  await tv.waitForFunction(() => document.querySelectorAll('.final-teams li.waiting').length === 0);
  await shot(tv, 'tv-12-final-wager');
  await shot(host, 'host-8-final-wager');

  // The question: teams type their answers.
  await host.keyboard.press('Space');
  await host.waitForSelector('body[data-phase=finalQuestion]');
  await tv.waitForSelector('.tv-q');
  for (const [p, text] of [[red, 'Sognefjorden'], [yellow, 'Hardangerfjorden']]) {
    await p.waitForSelector('#final-answer');
    await p.fill('#final-answer', text);
    await p.press('#final-answer', 'Enter');
    await p.waitForFunction(() => document.body.textContent.includes('Answer sent'));
  }
  // Typing isn't wiped out when another team sends its answer.
  await blue.fill('#final-answer', 'Not sure');
  await waitFor(() => srv.hub.getState().final.answers[srv.hub.getState().teams[2].id] === 'Hardangerfjorden');
  await blue.waitForTimeout(200);
  assert.equal(await blue.inputValue('#final-answer'), 'Not sure');
  await shot(red, 'phone-11-final-answer');
  // The final question in Thai on Blue Steel's phone (the TV shows the English one).
  assert.equal(await blue.textContent('#stage .phone-question'), 'ฟยอร์ดที่ยาวที่สุดในนอร์เวย์ชื่ออะไร');
  assert.equal(await red.locator('#stage .phone-question').count(), 0);
  await shot(blue, 'phone-lang-final-thai');
  await tv.waitForTimeout(450);
  await shot(tv, 'tv-13-final-question');
  await shot(host, 'host-9-final-question');

  // Judging: each team's answer appears on the TV as the host marks it.
  await host.keyboard.press('Space');
  await host.waitForSelector('body[data-phase=finalJudge]');
  await tv.waitForSelector('.tv-judge');
  assert.doesNotMatch(await tv.textContent('.tv-judge'), /Hardangerfjorden/);
  await host.click('.final-row:nth-child(1) .btn-good');
  await tv.waitForSelector('.judge-card.shown.right');
  assert.equal(score('Quizzy Rascals'), 300);
  await host.click('.final-row:nth-child(3) .btn-bad');
  await host.click('.final-row:nth-child(2) .btn-bad');
  await tv.waitForSelector('.judge-answer');
  assert.match(await tv.textContent('.judge-answer'), /Sognefjorden/);
  await red.waitForFunction(() => document.body.textContent.includes('Correct! +100'));
  await tv.waitForTimeout(500);
  await shot(tv, 'tv-14-final-judged');
  await shot(host, 'host-10-final-judge');

  await host.keyboard.press('Space');
  await tv.waitForSelector('.tv-over');
  assert.equal(await tv.locator('.tv-over li .avatar').count(), 3);
  await tv.waitForSelector('body[data-music=over]', { state: 'attached', timeout: 6000 });
  await red.waitForFunction(() => document.body.textContent.includes('Place 1 of 3'));
  await shot(tv, 'tv-9-over');
  await shot(host, 'host-6-over');
  await shot(red, 'phone-9-over');
  // The sample has no "link at the end", so nothing about one shows (the game with a link is further down).
  assert.equal(await tv.locator('.tv-end-link').count(), 0);
  assert.equal(await red.locator('.end-link').count(), 0);
  assert.equal(await host.locator('.host-end-link').count(), 0);

  // ----- The question editor -----
  const ed = await host.context().newPage();
  ed.on('pageerror', (e) => errors.push(`editor: ${e.message}`));
  // (The refused .txt upload below makes the browser log one "400 Bad Request"; that one is expected.)
  ed.on('console', (m) => m.type() === 'error' && !/status of 400/.test(m.text()) && errors.push(`editor: ${m.text()}`));
  noBrowserDialogs(ed, 'editor');
  // Nothing of the host's own yet: the editor shows three ways to make a quiz, not a sample opened by itself.
  // /editor?ai (the lobby welcome's "Let an AI write it") opens the AI window on top of it.
  await ed.goto(`${base}/editor?ai`);
  await ed.waitForSelector('#ai-dialog[open]');
  assert.equal(await ed.evaluate(() => location.search), '', 'the ?ai is tidied away from the address');
  await ed.click('#ai-form .ed-dialog-close');
  await ed.waitForSelector('#ai-dialog:not([open])', { state: 'attached' });
  await ed.waitForSelector('.ed-welcome');
  assert.equal(await ed.locator('.ed-note').count(), 0);
  assert.equal(await ed.locator('#quiz-list .ed-item.on').count(), 0, 'no quiz is open');
  assert.deepEqual(await ed.$$eval('.ed-welcome-card b', (els) => els.map((el) => el.textContent)), ['Write it yourself', 'Let an AI write it', 'Open a quiz someone sent you']);
  assert.match(await ed.textContent('.ed-welcome-ai'), /No account needed here/);
  assert.match(await ed.textContent('.ed-welcome'), /Or look at a sample quiz in the list/);
  assert.deepEqual(await tooSmall(ed, '.ed-welcome-card'), []);
  await shot(ed, 'editor-welcome');
  await ed.setViewportSize({ width: 390, height: 844 });
  assert.deepEqual(await tooSmall(ed, '.ed-welcome-card'), []);
  assert.ok(await ed.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'nothing wider than the window');
  await ed.locator('.ed-welcome').scrollIntoViewIfNeeded();
  await shot(ed, 'editor-welcome-phone');
  await ed.setViewportSize({ width: 1366, height: 768 });
  // Each card opens its window.
  await ed.click('.ed-welcome-ai');
  await ed.waitForSelector('#ai-dialog[open]');
  await ed.click('#ai-form .ed-dialog-close');
  await ed.click('.ed-welcome-import');
  await ed.waitForSelector('#import-dialog[open]');
  await ed.click('#import-form .ed-dialog-close');
  await ed.click('.ed-welcome-write');
  await ed.waitForSelector('.ed-kind-modal[open]');
  await ed.keyboard.press('Escape');
  await ed.waitForSelector('.ed-kind-modal', { state: 'detached' });
  // The samples stay in the list.
  await ed.click('#quiz-list .ed-item:has-text("Sample quiz")');
  await ed.waitForSelector('.ed-note'); // the built-in sample is read-only
  await shot(ed, 'editor-1-sample');

  await ed.click('#new-quiz'); // "What kind of quiz?"
  await ed.click('.ed-kind-modal[open] .ed-kind-board');
  await ed.waitForSelector('.ed-name input:not([disabled])');
  await ed.fill('.ed-name input', 'Musikkquiz');
  await ed.fill('.ed-col:nth-child(1) .ed-cat input', 'Songs');
  // Write one question, with a picture and a sound clip.
  await ed.click('.ed-col:nth-child(1) .ed-tile:nth-of-type(1)');
  await ed.waitForSelector('#q-dialog[open]');
  await ed.fill('#q-form textarea', 'Name this tune');
  await ed.fill('#q-form input[name=answer]', 'Twinkle, Twinkle');
  const root = new URL('..', import.meta.url).pathname;
  const pickers = ed.locator('#q-form input[type=file]');
  await pickers.nth(0).setInputFiles(join(root, 'sets/files/sample-flag-japan.svg'));
  await ed.waitForSelector('#q-form .ed-media img');
  await ed.check('#q-form input[name=unveil]');
  await ed.fill('#q-form input[name=unveilSeconds]', '20');
  // How it appears: Pixels (the default) or Blur.
  assert.equal(await ed.isChecked('#q-form input[name=unveilStyle][value=pixels]'), true);
  await ed.click('#q-form label:has(> input[name=unveilStyle][value=blur])');
  await ed.evaluate(() => document.querySelector('#q-form .ed-unveil').scrollIntoView({ block: 'center' }));
  await ed.mouse.move(0, 0); // off the pills, so the screenshot shows neither of them lit by the mouse
  await shot(ed, 'editor-unveil-style');
  await pickers.nth(2).setInputFiles(join(root, 'sets/files/sample-twinkle.mp3'));
  await ed.waitForSelector('#q-form .ed-media audio');
  // The trim bar: the left handle three half-seconds in (the clip then starts at 1.5 s and plays to its end).
  await ed.waitForSelector('#q-form .ed-trim:not(.loading)');
  await ed.focus('#q-form .ed-trim-handle.start');
  for (let n = 0; n < 3; n++) await ed.keyboard.press('ArrowRight');
  assert.match(await ed.textContent('#q-form .ed-trim-times'), /^0:01\.5 – /);
  // A wrong kind of file is refused with a clear message.
  await pickers.nth(1).setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await ed.waitForSelector('#q-form .ed-media-status.bad');
  // A special placed by hand.
  await ed.selectOption('#q-form select[name=special]', 'double');
  await shot(ed, 'editor-2-question');
  // The dialog uses the screen: the words left, the media right, the title bar with its × and Done always in view
  // (editor-space-question-*.png at a laptop's and a TV's size); × closes and saves like Done.
  for (const [w, hgt] of [[1280, 800], [1920, 1080]]) {
    await ed.setViewportSize({ width: w, height: hgt });
    await ed.evaluate(() => (document.querySelector('#q-form').scrollTop = 0));
    const bars = await ed.evaluate(() => {
      const r = (sel) => document.querySelector(sel).getBoundingClientRect();
      const dlg = r('#q-dialog');
      return { dialog: dlg.width, head: r('#q-form .ed-dialog-head').top - dlg.top, close: r('#q-form .ed-dialog-close'), done: r('#q-form button[value=done]').bottom <= innerHeight, cols: r('.ed-q-media').left > r('.ed-q-main').right };
    });
    assert.ok(bars.dialog >= 1000 && bars.dialog <= 1100, `${w}: the dialog is wide (${bars.dialog})`);
    assert.ok(bars.head < 4, `${w}: the title bar sits at the top`);
    assert.ok(bars.close.width >= 48 && bars.close.height >= 48, `${w}: the × is a 48px target`);
    assert.ok(bars.done, `${w}: Done is in view`);
    assert.ok(bars.cols, `${w}: words left, media right`);
    await shot(ed, `editor-space-question-${w}`);
  }
  await ed.setViewportSize({ width: 1366, height: 768 });
  await ed.click('#q-form .ed-dialog-close');
  await ed.waitForSelector('#q-dialog:not([open])', { state: 'attached' });
  await ed.waitForFunction(() => document.querySelector('#ed-status').textContent === 'Saved');
  assert.equal(await ed.getAttribute('#q-form .ed-dialog-close', 'aria-label'), 'Close');
  await shot(ed, 'editor-3-board');
  // The board starts right under the name: the description, cover and languages are folded as "About the quiz".
  assert.equal(await ed.$('.ed-about-fold[open]'), null, 'About the quiz starts folded');
  assert.match(await ed.textContent('.ed-about-fold > summary'), /About the quiz.*No description · No cover picture · English/);
  for (const [w, hgt] of [[1280, 800], [1920, 1080]]) {
    await ed.setViewportSize({ width: w, height: hgt });
    const tiles = await ed.evaluate(() => document.querySelector('.ed-tile[data-c="0"][data-i="0"]').getBoundingClientRect().top);
    assert.ok(tiles < 400, `${w}: the first tile is near the top (${tiles})`);
    await shot(ed, `editor-space-board-${w}`);
  }
  await ed.setViewportSize({ width: 1366, height: 768 });
  assert.match(await ed.textContent('.ed-problems'), /Fix these/);
  assert.equal(await ed.textContent('.ed-tile[data-c="0"][data-i="0"] .ed-special'), '🎲');

  // It's saved on the laptop, with the clip and its start time.
  const list = await (await fetch(`${base}/api/sets`)).json();
  const mine = list.find((x) => x.title === 'Musikkquiz');
  const saved = (await (await fetch(`${base}/api/sets/${mine.id}`)).json()).set;
  assert.equal(saved.categories[0].name, 'Songs');
  assert.equal(saved.categories[0].questions[0].question, 'Name this tune');

  // ----- Extra languages in the editor: add Norwegian, the translations table, a pasted AI reply -----
  await ed.waitForSelector('.ed-about-fold');
  await openAbout(ed);
  await ed.waitForSelector('.ed-languages');
  assert.equal(await ed.inputValue('.ed-languages select[name=mainLang]'), 'en'); // guessed from the quiz's text
  assert.equal(await ed.locator('.lang-chip').count(), 0);
  await ed.click('.ed-add-language');
  await ed.waitForSelector('.ed-lang-modal[open]');
  assert.ok((await ed.locator('.ed-lang-modal[open] .ed-lang-pick').count()) >= 24);
  assert.equal(await ed.locator('.ed-lang-modal[open] .ed-lang-pick[value=en]').count(), 0, 'not the main language');
  await shot(ed, 'editor-languages-picker');
  await ed.click('.ed-lang-modal[open] .ed-lang-pick[value=no]');
  await ed.waitForSelector('#tr-dialog[open]'); // the translations open straight away
  assert.match(await ed.textContent('#tr-form .tr-count'), /4 of 4 texts still missing/); // the title, the category, the question and its answer
  assert.equal(await ed.locator('#tr-form .tr-row').count(), 4);
  assert.equal(await ed.textContent('#tr-form .tr-row[data-id="q0-0"] .tr-main span'), 'Name this tune');
  await ed.fill('#tr-form textarea[data-id="c0"]', 'Sanger');
  await ed.waitForFunction(() => /3 of 4/.test(document.querySelector('#tr-form .tr-count').textContent));
  await ed.check('#tr-form input[name=onlyMissing]');
  assert.equal(await ed.locator('#tr-form .tr-row').count(), 3);
  await shot(ed, 'editor-languages-table');
  // Translate with AI: the request asks for the 3 missing texts by id; the pasted reply fills only those.
  await ed.click('.ai-translate-open');
  await ed.waitForSelector('#ai-dialog[open]');
  const trRequest = await ed.inputValue('#ai-request');
  assert.deepEqual(JSON.parse(trRequest.match(/```json\n([\s\S]*?)\n```/)[1]).translations.map((x) => x.id), ['t', 'q0-0', 'a0-0']);
  assert.match(trRequest, /translated into Norsk/);
  await shot(ed, 'editor-languages-ai');
  const trReply = { translations: [{ id: 't', text: 'Musikkquiz' }, { id: 'q0-0', text: 'Hvilken sang er dette?' }, { id: 'a0-0', text: 'Blinke, blinke' }, { id: 'c0', text: 'SKAL IKKE BRUKES' }] };
  await ed.fill('#ai-reply', '```json\n' + JSON.stringify(trReply) + '\n```');
  await ed.click('.ai-translate-go');
  await ed.waitForSelector('#ai-dialog:not([open])', { state: 'hidden' });
  await ed.waitForFunction(() => /All 4 texts translated/.test(document.querySelector('#tr-form .tr-count').textContent));
  assert.equal(await ed.locator('#tr-form .tr-row').count(), 0, 'nothing missing any more');
  await ed.uncheck('#tr-form input[name=onlyMissing]');
  assert.equal(await ed.inputValue('#tr-form textarea[data-id="c0"]'), 'Sanger', 'a translation already there is never overwritten');
  assert.equal(await ed.inputValue('#tr-form textarea[data-id="q0-0"]'), 'Hvilken sang er dette?');
  await ed.click('#tr-form button[value=done]');
  await ed.waitForSelector('#tr-dialog:not([open])', { state: 'hidden' });
  await ed.waitForFunction(() => document.querySelector('#ed-status').textContent === 'Saved');
  assert.match(await ed.textContent('.lang-chip[data-lang=no]'), /Norsk.*complete/);
  assert.equal(await ed.locator('.ed-languages select[name=mainLang] option[value=no]').count(), 0, 'an added language can’t be the main one');
  await ed.evaluate(() => document.querySelector('.ed-languages').scrollIntoView({ block: 'center' }));
  await shot(ed, 'editor-languages');
  const withNo = (await (await fetch(`${base}/api/sets/${mine.id}`)).json()).set;
  assert.equal(withNo.lang, 'en');
  assert.deepEqual(withNo.languages, ['no']);
  assert.deepEqual(withNo.translations, { no: { title: 'Musikkquiz' } });
  assert.deepEqual(withNo.categories[0].translations, { no: { name: 'Sanger' } });
  assert.deepEqual(withNo.categories[0].questions[0].translations, { no: { question: 'Hvilken sang er dette?', answer: 'Blinke, blinke' } });
  // Removing the language asks first (red button); Cancel keeps it.
  await ed.click('.lang-chip[data-lang=no] .lang-remove');
  await ed.waitForSelector(`${MODAL}.danger`);
  assert.match(await ed.textContent(MODAL), /Remove Norsk from this quiz\? Its 4 translations are deleted too/);
  await answerModal(ed, false);
  assert.equal(await ed.locator('.lang-chip').count(), 1);
  assert.match(saved.categories[0].questions[0].audio, /^[0-9a-f]{16}\.mp3$/);
  assert.match(saved.categories[0].questions[0].image, /^[0-9a-f]{16}\.svg$/);
  assert.equal(saved.categories[0].questions[0].audioStart, 1.5);
  assert.equal(saved.categories[0].questions[0].audioLength, undefined, 'the right handle at the end: to the end');
  assert.equal(saved.categories[0].questions[0].unveil, 20);
  assert.equal(saved.categories[0].questions[0].unveilStyle, 'blur');
  assert.equal(saved.categories[0].questions[0].special, 'double');

  // Round 2: tick it, and a second board appears with double points. Its tiles open like the others.
  await ed.check('#ed-round2 input[name=hasRound2]');
  await ed.waitForSelector('#ed-round2 .ed-tile[data-r="2"]');
  assert.match(await ed.textContent('#ed-round2 .ed-col:nth-child(1)'), /200[\s\S]*400[\s\S]*600[\s\S]*800[\s\S]*1\s000/);
  await ed.fill('#ed-round2 .ed-col:nth-child(2) .ed-cat input', 'Bands');
  await ed.click('#ed-round2 .ed-col:nth-child(2) .ed-tile:nth-of-type(1)');
  await ed.waitForSelector('#q-dialog[open]');
  assert.match(await ed.textContent('#q-form h2'), /Round 2: Bands/);
  await ed.fill('#q-form textarea', 'Who sang Yellow Submarine?');
  await ed.click('#q-form button[value=done]');
  await ed.waitForSelector('#q-dialog:not([open])', { state: 'attached' });
  await ed.waitForFunction(() => document.querySelector('#ed-status').textContent === 'Saved');
  assert.match(await ed.textContent('.ed-problems'), /Round 2: Bands 200/); // it still needs an answer
  await ed.locator('#ed-round2').scrollIntoViewIfNeeded();
  await shot(ed, 'editor-8-round2');
  const withR2 = (await (await fetch(`${base}/api/sets/${mine.id}`)).json()).set;
  assert.equal(withR2.round2.categories[1].name, 'Bands');
  assert.equal(withR2.round2.categories[1].questions[0].question, 'Who sang Yellow Submarine?');
  assert.equal(withR2.round2.categories[1].questions[0].value, 200);
  // The top bar stays while the editor scrolls.
  await barStaysOnTop(ed, await scrollArea(ed, 'end'));
  await ed.waitForTimeout(300);
  await shot(ed, 'editor-sticky-bar');
  // Unticking removes it again, after asking, since it has a question. Cancel keeps it ticked and kept.
  await ed.click('#ed-round2 input[name=hasRound2]');
  await ed.waitForSelector(`${MODAL}.danger`);
  assert.match(await ed.textContent(MODAL), /Remove round 2\?/);
  await answerModal(ed, false);
  assert.equal(await ed.isChecked('#ed-round2 input[name=hasRound2]'), true);
  assert.equal(await ed.locator('#ed-round2 .ed-tile[data-r="2"]').count() > 0, true);
  await ed.click('#ed-round2 input[name=hasRound2]');
  await answerModal(ed);
  await ed.waitForSelector('#ed-round2 .ed-tile', { state: 'detached' });
  await ed.waitForFunction(() => document.querySelector('#ed-status').textContent === 'Saved');
  assert.equal((await (await fetch(`${base}/api/sets/${mine.id}`)).json()).set.round2, undefined);

  // Make a quiz with AI: choose topics and size, copy the request, paste a (messy) answer, and the board fills in.
  await ed.click('#ai-quiz');
  await ed.waitForSelector('#ai-dialog[open]');
  await ed.fill('#ai-form textarea[name=topics]', 'Hovedsteder\nDyr\nMat\nSport');
  await ed.selectOption('#ai-form select[name=difficulty]', 'kids');
  await ed.selectOption('#ai-form select[name=categories]', '3');
  await ed.selectOption('#ai-form select[name=rows]', '3');
  await ed.selectOption('#ai-form select[name=lang]', 'no');
  const request = await ed.inputValue('#ai-request');
  assert.match(request, /Exactly 3 categories with exactly 3 questions each/);
  assert.match(request, /"Hovedsteder", "Dyr", "Mat"\./);
  assert.match(request, /children aged 5 to 9/);
  assert.match(request, /Norwegian \(bokmål\)/);
  assert.match(await ed.textContent('.ai-too-many'), /first 3 topics/);
  await shot(ed, 'editor-4-ai-request');
  await ed.click('.ai-fill');
  assert.match(await ed.textContent('#ai-error'), /Paste the answer/); // nothing pasted yet
  const aiQuiz = {
    title: 'Barnas quiz',
    categories: ['Hovedsteder', 'Dyr', 'Mat'].map((name, c) => ({
      name,
      questions: [100, 200, 300].map((value, i) => ({ value, question: `Spørsmål ${c + 1}.${i + 1}?`, answer: `Svar ${c + 1}.${i + 1}` })),
    })),
    final: { category: 'Verden', question: 'Hva er verdens største hav?', answer: 'Stillehavet' },
  };
  aiQuiz.categories[1].questions[2].answer = 'Svar 1.1'; // the same answer twice
  await ed.fill('#ai-reply', `Her er quizen din!\n\n\`\`\`json\n${JSON.stringify(aiQuiz, null, 2).replace('"title"', '“title”')}\n\`\`\`\nLykke til!`);
  await ed.click('.ai-fill');
  await ed.waitForSelector('#ai-dialog:not([open])', { state: 'hidden' });
  await ed.waitForFunction(() => document.querySelector('.ed-name input')?.value === 'Barnas quiz');
  assert.equal(await ed.locator('.ed-col').count(), 3);
  assert.match(await ed.textContent('.ed-tile[data-c="0"][data-i="0"]'), /Spørsmål 1\.1/);
  assert.match(await ed.textContent('.ai-note'), /Made with AI/);
  assert.match(await ed.textContent('.ai-note'), /Svar 1\.1/);
  assert.match(await ed.textContent('.ed-problems'), /Everything is ready to play/);
  await shot(ed, 'editor-5-ai-board');
  const aiSaved = (await (await fetch(`${base}/api/sets`)).json()).find((x) => x.title === 'Barnas quiz');
  assert.equal(aiSaved.problems, 0);

  // A description and a cover picture for the quiz (part of the quiz file, so exports carry them), at the top.
  await openAbout(ed);
  await ed.fill('.ed-about textarea', 'En quiz for de minste.\nHovedsteder, dyr og mat.');
  await ed.locator('.ed-cover input[type=file]').setInputFiles(join(root, 'sets/files/sample-mercury.svg'));
  await ed.waitForSelector('.ed-cover img');
  await ed.waitForFunction(() => document.querySelector('#ed-status').textContent === 'Saved');
  const about = (await (await fetch(`${base}/api/sets/${aiSaved.id}`)).json()).set;
  assert.equal(about.description, 'En quiz for de minste.\nHovedsteder, dyr og mat.');
  assert.match(about.cover, /^[0-9a-f]{16}\.svg$/);
  // The list shows the cover as a thumbnail and the first line of the description.
  await ed.waitForSelector('.ed-item:has-text("Barnas quiz") .ed-item-thumb');
  assert.equal(await ed.textContent('.ed-item:has-text("Barnas quiz") .ed-item-desc'), 'En quiz for de minste.');
  await scrollArea(ed, 0);
  await shot(ed, 'editor-9-about');

  // "Link at the end" (About the quiz): an address and what to call it. "example.com/…" gets https:// in front,
  // only a proper web address is saved, and anything else gets a red line.
  const savedLink = async () => (await (await fetch(`${base}/api/sets/${aiSaved.id}`)).json()).set.endLink;
  const edSaved = () => ed.waitForFunction(() => document.querySelector('#ed-status').textContent === 'Saved');
  assert.equal(await ed.inputValue('.ed-end-link input[name=endLinkUrl]'), '');
  assert.equal(await ed.isHidden('.ed-end-link-note'), true);
  assert.match(await ed.textContent('.ed-end-link-hint'), /When the game is over, the TV shows a QR code/);
  await ed.fill('.ed-end-link input[name=endLinkUrl]', 'example.com/neste-quiz');
  await ed.waitForFunction(() => document.querySelector('.ed-end-link-note').textContent === 'Shown at the end as: example.com/neste-quiz');
  await edSaved();
  assert.deepEqual(await savedLink(), { url: 'https://example.com/neste-quiz' });
  await ed.locator('.ed-end-link input[name=endLinkText]').focus(); // leaving the address shows it as it is saved
  assert.equal(await ed.inputValue('.ed-end-link input[name=endLinkUrl]'), 'https://example.com/neste-quiz');
  await ed.fill('.ed-end-link input[name=endLinkText]', 'Meld deg på neste quiz');
  await ed.waitForFunction(() => document.querySelector('#ed-status').textContent !== 'Saved').catch(() => {});
  await edSaved();
  await ed.waitForTimeout(700); // the autosave (600 ms after the last key)
  await edSaved();
  assert.deepEqual(await savedLink(), { url: 'https://example.com/neste-quiz', text: 'Meld deg på neste quiz' });
  assert.match(await ed.textContent('.ed-about-fold > summary'), /Link at the end/);
  for (const name of ['endLinkUrl', 'endLinkText']) assert.ok((await ed.locator(`.ed-end-link input[name=${name}]`).boundingBox()).height >= 48, `${name} is 48px high`);
  await ed.locator('.ed-end-link').scrollIntoViewIfNeeded();
  await shot(ed, 'editor-end-link');
  // Not a web address: a red line, and the quiz is saved without a link (never with a broken one).
  await ed.fill('.ed-end-link input[name=endLinkUrl]', 'javascript:alert(1)');
  await ed.waitForSelector('.ed-end-link-note.bad');
  assert.match(await ed.textContent('.ed-end-link-note'), /does not look like a web address/);
  await ed.waitForTimeout(700);
  await edSaved();
  assert.equal(await savedLink(), undefined);
  assert.doesNotMatch(await ed.textContent('.ed-about-fold > summary'), /Link at the end/);
  await shot(ed, 'editor-end-link-bad');
  await ed.fill('.ed-end-link input[name=endLinkUrl]', 'https://example.com/neste-quiz');
  await ed.waitForSelector('.ed-end-link-note:not(.bad)');
  await ed.waitForTimeout(700);
  await edSaved();
  assert.deepEqual(await savedLink(), { url: 'https://example.com/neste-quiz', text: 'Meld deg på neste quiz' });
  await scrollArea(ed, 0);
  // Remove asks nothing (a cover is easy to choose again) and clears the picture; choose it again for the lobby.
  await ed.click('.ed-cover button:has-text("Remove")');
  await ed.waitForSelector('.ed-cover img', { state: 'detached' });
  await ed.locator('.ed-cover input[type=file]').setInputFiles(join(root, 'sets/files/sample-mercury.svg'));
  await ed.waitForSelector('.ed-cover img');
  await ed.waitForFunction(() => document.querySelector('#ed-status').textContent === 'Saved');

  // The list with covers and long titles never grows wider than its column (no sideways scroll bar, and the
  // Archive buttons and the column's own buttons stay fully in view), at a laptop's and a phone's width, glass on
  // and off. Two throwaway quizzes with covers for this, deleted again below.
  const longOnes = [];
  for (const [title, description] of [
    ['Den store julequizen for hele familien 2026', 'Jul, nisser, pinnekjøtt og ribbe. Et spørsmål for hver dag fram til jul.'],
    ['Supercalifragilisticexpialidocious: a very long quiz title that keeps on going', 'Films, songs and long words from the whole century.'],
  ]) {
    const made = await (await fetch(`${base}/api/sets`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ set: { ...about, title, description } }) })).json();
    longOnes.push(made.id);
  }
  await ed.goto(`${base}/editor#${aiSaved.id}`);
  await ed.reload(); // (only the hash changed, so goto alone wouldn't load the page again)
  await ed.waitForSelector('.ed-item.with-cover:has-text("Supercali")');
  const sideFits = () =>
    ed.evaluate(() => {
      const side = document.querySelector('.ed-side');
      const box = side.getBoundingClientRect();
      const out = [...side.querySelectorAll('.ed-item, .ed-archive, .ed-side-actions .btn, .ed-export-all')].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && (r.right > box.right + 0.5 || r.left < box.left - 0.5);
      });
      return { sideways: side.scrollWidth > side.clientWidth, out: out.map((el) => `${el.className}: ${el.textContent.trim().slice(0, 20)}`) };
    });
  for (const [width, height] of [
    [1280, 860],
    [390, 760],
  ]) {
    await ed.setViewportSize({ width, height });
    for (const glass of [true, false]) {
      await ed.evaluate((on) => document.body.classList.toggle('glass', on), glass);
      await ed.waitForTimeout(100);
      const fit = await sideFits();
      assert.deepEqual(fit, { sideways: false, out: [] }, `the quiz list fits at ${width}px, glass ${glass ? 'on' : 'off'}`);
      // (The list scrolled to its end, so both quizzes with a cover are in the picture.)
      if (glass) await ed.evaluate(() => document.querySelector('#quiz-list .ed-row:last-child').scrollIntoView({ block: 'end' }));
      if (glass) await shot(ed, width === 1280 ? 'editor-list-covers' : 'editor-list-covers-phone');
    }
  }
  await ed.evaluate(() => document.body.classList.add('glass'));
  await ed.setViewportSize({ width: 1366, height: 768 });
  for (const id of longOnes) assert.equal((await fetch(`${base}/api/sets/${id}`, { method: 'DELETE' })).ok, true);
  await ed.reload();
  await ed.waitForSelector('.ed-item:has-text("Supercali")', { state: 'detached' });
  await ed.waitForFunction(() => document.querySelector('.ed-name input')?.value === 'Barnas quiz');

  // Fill only the empty spots of a quiz that is started: the AI sees what is there and nothing else changes.
  await ed.click('.ed-item:has-text("Musikkquiz")');
  await ed.waitForFunction(() => document.querySelector('.ed-name input')?.value === 'Musikkquiz');
  await ed.click('.ai-fill-open');
  await ed.waitForSelector('#ai-dialog[open] .ai-gaps');
  assert.match(await ed.textContent('.ai-gaps'), /Empty questions: 24/);
  assert.match(await ed.textContent('.ai-gaps'), /Categories without a name: 4/);
  await ed.fill('#ai-form textarea[name=topics]', 'Rock\nPop');
  const fillRequest = await ed.inputValue('#ai-request');
  assert.match(fillRequest, /"question": "Name this tune"/);
  assert.match(fillRequest, /Use these topics for them, in order: "Rock", "Pop", then choose new topics yourself/);
  assert.ok(!fillRequest.includes('"special"'));
  await shot(ed, 'editor-6-ai-fill-request');
  const sketch = JSON.parse(fillRequest.match(/```json\n([\s\S]*?)\n```/)[1]);
  sketch.categories[0].questions[0].question = 'Changed by the AI';
  sketch.categories[0].questions.slice(1).forEach((q, i) => Object.assign(q, { question: `Sang ${i + 2}?`, answer: `Svar ${i + 2}` }));
  sketch.categories[1].name = 'Rock';
  await ed.fill('#ai-reply', '```json\n' + JSON.stringify(sketch) + '\n```');
  await ed.click('.ai-fill-gaps');
  await ed.waitForSelector('#ai-dialog:not([open])', { state: 'hidden' });
  await ed.waitForSelector('.ed-tile.ai-filled');
  assert.equal(await ed.locator('.ed-tile.ai-filled').count(), 4);
  assert.match(await ed.textContent('.ai-note'), /Filled in with AI: 4 questions/);
  assert.match(await ed.textContent('.ai-note'), /still empty/);
  assert.match(await ed.textContent('.ed-tile[data-c="0"][data-i="0"]'), /Name this tune/); // not changed
  assert.equal(await ed.inputValue('.ed-col:nth-child(2) .ed-cat input'), 'Rock');
  await ed.waitForFunction(() => document.querySelector('#ed-status').textContent === 'Saved');
  await shot(ed, 'editor-7-ai-filled');

  // Deleting a quiz asks first (red Delete); Cancel keeps it. Shown with the glass look on and off.
  await scrollArea(ed, 0);
  await ed.click('.ed-head button:has-text("Delete")');
  await ed.waitForSelector(`${MODAL}.danger`);
  assert.match(await ed.textContent(MODAL), /Delete quiz\?[\s\S]*can’t be undone[\s\S]*Cancel[\s\S]*Delete/);
  await ed.waitForTimeout(250);
  await shot(ed, 'dialog-editor-delete-glass-on');
  await ed.evaluate(() => document.body.classList.remove('glass'));
  await shot(ed, 'dialog-editor-delete-glass-off');
  await ed.evaluate(() => document.body.classList.add('glass'));
  await answerModal(ed, false);
  assert.ok((await (await fetch(`${base}/api/sets`)).json()).some((x) => x.title === 'Musikkquiz'));

  // In the lobby it shows as "needs fixing" and can't be picked yet.
  await host.click('.controls button:has-text("Back to the main menu")');
  await answerModal(host);
  await host.waitForSelector('body[data-phase=lobby]');
  await host.evaluate(() => window.dispatchEvent(new Event('focus')));
  await host.waitForFunction(() => [...document.querySelectorAll('#set-picker option')].some((o) => o.textContent.includes('needs fixing') && o.disabled));
  assert.match(await host.textContent('#quiz-about .quiz-desc'), /A small board quiz/); // the sample's description, no cover
  assert.equal(await host.locator('#quiz-about .quiz-cover').count(), 0);
  await shot(host, 'host-12-lobby-quizzes');

  // The chosen quiz's cover picture and description show under the picker.
  await host.selectOption('#set-picker', aiSaved.id);
  await host.waitForSelector('#quiz-about:not([hidden]) .quiz-cover');
  await host.waitForFunction(() => document.querySelector('#set-title').textContent === 'Barnas quiz');
  assert.match(await host.textContent('#quiz-about .quiz-desc'), /En quiz for de minste/);
  await shot(host, 'host-12b-lobby-about');

  // Archive it in the editor: it moves to the folded "Archived" section at the bottom of the list. The lobby's
  // picker leaves archived quizzes out, but keeps the one chosen right now, so the lobby isn't broken.
  const picks = () => host.evaluate(() => [...document.querySelectorAll('#set-picker option')].map((o) => o.value));
  const refreshPicker = async () => {
    await host.evaluate(() => document.activeElement?.blur()); // the picker isn't redrawn while it has focus
    const refreshed = host.waitForResponse((r) => r.url().endsWith('/api/sets')); // the focus makes the page fetch the list again
    await host.evaluate(() => window.dispatchEvent(new Event('focus')));
    await (await refreshed).finished();
  };
  await ed.click('.ed-row:has(.ed-item:has-text("Barnas quiz")) .ed-archive');
  await ed.waitForSelector('#quiz-archived:not([hidden])');
  assert.match(await ed.textContent('#quiz-archived summary'), /Archived \(1\)/);
  assert.equal(await ed.locator('#quiz-list .ed-item:has-text("Barnas quiz")').count(), 0);
  await ed.click('#quiz-archived summary');
  await ed.waitForSelector('#quiz-archived .ed-item:has-text("Barnas quiz")');
  assert.equal(await ed.getAttribute('#quiz-archived .ed-archive', 'aria-label'), 'Bring back');
  await ed.locator('#quiz-archived .ed-item').scrollIntoViewIfNeeded();
  await shot(ed, 'editor-10-archived');
  await refreshPicker();
  await host.waitForFunction((id) => [...document.querySelectorAll('#set-picker option')].some((o) => o.value === id), aiSaved.id);
  assert.ok((await picks()).includes(aiSaved.id), 'the chosen quiz stays in the picker while archived');
  await host.selectOption('#set-picker', 'sample');
  await host.waitForFunction(() => document.querySelector('#set-title').textContent === 'Sample quiz');
  await refreshPicker();
  await host.waitForFunction((id) => ![...document.querySelectorAll('#set-picker option')].some((o) => o.value === id), aiSaved.id);
  assert.equal(await host.locator('#quiz-about .quiz-cover').count(), 0);
  // Bring it back: it returns to the list and to the picker.
  await ed.click('#quiz-archived .ed-archive');
  await ed.waitForSelector('#quiz-archived[hidden]', { state: 'attached' });
  await ed.waitForSelector('#quiz-list .ed-item:has-text("Barnas quiz")');
  await refreshPicker();
  await host.waitForFunction((id) => [...document.querySelectorAll('#set-picker option')].some((o) => o.value === id), aiSaved.id);

  // Export all quizzes: one file with every quiz the host made (not the samples), pictures and clips included.
  const [download] = await Promise.all([ed.waitForEvent('download'), ed.click('#export-all')]);
  assert.match(download.suggestedFilename(), /^proquiz-all-\d{4}-\d\d-\d\d\.proquiz\.json$/);
  const all = JSON.parse(readFileSync(await download.path(), 'utf8'));
  assert.equal(all.proquiz, 1);
  assert.match(all.app, /^\d+\.\d+\.\d+$/);
  assert.deepEqual(all.sets.map((x) => x.set.title).sort(), ['Barnas quiz', 'Musikkquiz']);
  assert.ok(Object.keys(all.files).includes(about.cover), 'the cover is in the file');
  assert.ok(Object.keys(all.files).includes(saved.categories[0].questions[0].audio), 'the clip is in the file');

  // ----- Share a quiz (a link or the file) and Import (a file or a pasted link) -----
  await ed.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  await ed.bringToFront();
  await ed.click('#quiz-list .ed-item:has-text("Musikkquiz")');
  await ed.waitForFunction(() => document.querySelector('.ed-name input')?.value === 'Musikkquiz');
  // The website is faked for this page (short links, shortlink-plan.md Step 4): the laptop's editor talks to
  // WEBSITE only when the host presses Make a short link, Stop sharing or Add under Import. The fake checks what it
  // gets with the website's own rules (lib/shortlink.js), and `site.down` makes it unreachable.
  const site = { down: false, shares: new Map(), asked: [] };
  const cors = { 'access-control-allow-origin': base, 'access-control-allow-headers': 'content-type, x-proquiz-share', 'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS', vary: 'Origin' };
  const answer = (route, status, body) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  await ed.route(`${WEBSITE}/**`, async (route) => {
    const req = route.request();
    const method = req.method();
    const { pathname } = new URL(req.url());
    site.asked.push(`${method} ${pathname}`);
    if (site.down) return route.abort('internetdisconnected');
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (method === 'POST' && pathname === '/api/share') {
      let checked;
      try {
        checked = checkShare(JSON.parse(req.postData()));
      } catch (err) {
        return answer(route, 400, { error: err.code ?? 'not-a-quiz' });
      }
      const made = { code: newShareCode(), key: `key-${site.shares.size}`, expires: Date.now() + 90 * DAY_MS };
      site.shares.set(made.code, { ...checked, ...made, files: new Map() });
      return answer(route, 201, { ...made, need: checked.media.map((f) => f.name), ...(checked.playOnly && { playOnly: true }) });
    }
    const [, code, , name] = /^\/(?:api\/share|q)\/([^/]+)(\/files\/([^/]+)|\/quiz\.json)?$/.exec(pathname) ?? [];
    const share = site.shares.get(code);
    if (!share) return answer(route, 404, { error: 'share-gone' });
    const live = share.files.size === share.media.length;
    if (method === 'GET' && pathname.endsWith('/quiz.json')) return live ? answer(route, 200, { proquiz: 1, set: share.set, media: share.media, expires: share.expires, ...(share.playOnly && { playOnly: true }) }) : answer(route, 404, { error: 'share-gone' });
    if (method === 'GET' && name) return live && share.files.has(name) ? route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/octet-stream' }, body: share.files.get(name) }) : answer(route, 404, { error: 'share-bad-file' });
    if (req.headers()['x-proquiz-share'] !== share.key) return answer(route, 403, { error: 'share-bad-key' });
    if (method === 'DELETE' && !name) return site.shares.delete(code), route.fulfill({ status: 204, headers: cors });
    if (method === 'PUT' && name) {
      const bytes = req.postDataBuffer();
      if (!bytes || !share.media.some((f) => f.name === name && f.size === bytes.length) || !(await fileHashOk(name, bytes))) return answer(route, 400, { error: 'share-bad-file' });
      share.files.set(name, bytes);
      const need = share.media.map((f) => f.name).filter((n) => !share.files.has(n));
      return answer(route, 201, { name, size: bytes.length, need, live: need.length === 0 });
    }
    return answer(route, 405, { error: 'not-allowed' });
  });
  const smallTargets = (page, sel) => page.$$eval(sel, (els) => els.filter((el) => el.offsetParent && (el.getBoundingClientRect().height < 48 || el.getBoundingClientRect().width < 48)).map((el) => el.textContent));
  const shareErrorsFrom = errors.length;
  await ed.click('.ed-head .ed-share');
  await ed.waitForSelector('#share-dialog[open] .share-row');
  assert.match(await ed.textContent('#share-form .ed-dialog-head'), /Share “Musikkquiz”/);
  // This quiz still has things to fix, and a short link needs a finished quiz: no button, a plain reason, and the
  // long link opened under "Other ways" as the way out. Nothing is asked of the website.
  assert.match(await ed.textContent('#share-form .share-short .share-failed'), /^A short link needs a finished quiz, and this one still has things to fix\. Until then you can send the long link below$/);
  assert.equal(await ed.locator('#share-form .share-make').count(), 0);
  assert.equal(await ed.isVisible('#share-form .share-long .share-copy'), true);
  assert.deepEqual(site.asked, []);
  // The long link as before. The quiz has a picture and a clip, so that link is a text-only copy, and the question
  // that used them is named.
  assert.match(await ed.textContent('#share-form .share-long .share-note'), /Pictures and sound clips do not fit in a link, so this is a text-only copy/);
  assert.match(await ed.textContent('#share-form .share-long .share-note'), /may not make sense without it \(1\):/);
  assert.deepEqual(await ed.$$eval('#share-form .share-long .share-note li', (els) => els.map((el) => el.textContent)), ['Songs · 100']);
  assert.match(await ed.textContent('#share-form .share-long'), /The link opens on quiz\.primetime\.re/);
  assert.equal(await ed.locator('#share-form .share-play').count(), 0); // "Try it yourself" is for a Quick quiz
  assert.match(await ed.textContent('#share-form .share-long'), /Anyone with the link can read the questions and the answers/);
  // This browser has no share sheet: no Share button and no Share the file, only WhatsApp, Copy link and Download.
  assert.equal(await ed.locator('#share-form .share-native').count(), 0);
  assert.equal(await ed.locator('#share-form .share-file').count(), 0);
  const waText = decodeURIComponent((await ed.getAttribute('#share-form .share-long a.share-whatsapp', 'href')).replace('https://wa.me/?text=', ''));
  assert.match(await ed.getAttribute('#share-form .share-long a.share-whatsapp', 'href'), /^https:\/\/wa\.me\/\?text=/);
  assert.match(waText, /^Here is a quiz for ProQuiz: Musikkquiz https:\/\/quiz\.primetime\.re\/quiz#d1\.[\w-]+$/);
  await ed.click('#share-form .share-long .share-copy');
  await ed.waitForFunction(() => document.querySelector('#share-form .share-long .share-copy').textContent === 'Copied');
  const quizLink = await ed.evaluate(() => navigator.clipboard.readText());
  assert.match(quizLink, /^https:\/\/quiz\.primetime\.re\/quiz#d1\.[\w-]+$/);
  assert.ok(waText.endsWith(quizLink));
  assert.deepEqual(await smallTargets(ed, '#share-form .btn, #share-form .ed-dialog-close, #share-form summary'), [], '48px targets in the Share window');
  await ed.mouse.move(0, 0);
  await ed.waitForTimeout(250);
  await shot(ed, 'editor-share-problems');
  await ed.setViewportSize({ width: 390, height: 844 });
  assert.ok(await ed.evaluate(() => document.querySelector('#share-form').scrollWidth <= document.querySelector('#share-form').clientWidth), 'nothing wider than the window');
  assert.deepEqual(await smallTargets(ed, '#share-form .btn, #share-form .ed-dialog-close'), []);
  await shot(ed, 'editor-share-phone');
  await ed.setViewportSize({ width: 1366, height: 768 });
  // Download the file: today's export, with the picture and the clip inside.
  const [shareDl] = await Promise.all([ed.waitForEvent('download'), ed.click('#share-form .share-download')]);
  assert.equal(shareDl.suggestedFilename(), 'musikkquiz.proquiz.json');
  assert.ok(Object.keys(JSON.parse(readFileSync(await shareDl.path(), 'utf8')).files).includes(saved.categories[0].questions[0].audio));
  await ed.click('#share-form .ed-dialog-actions button');
  await ed.waitForSelector('#share-dialog:not([open])', { state: 'attached' });

  // A finished quiz with a picture and a clip (the two files of the quiz above): this one gets a short link.
  const kortFiles = { image: saved.categories[0].questions[0].image, audio: saved.categories[0].questions[0].audio };
  assert.ok(kortFiles.image && kortFiles.audio);
  const kortQuiz = { v: 1, kind: 'quick', title: 'Kortquiz', cover: kortFiles.image, sections: [{ name: 'Only', seconds: 8, questions: [{ question: 'What is this?', options: ['A drawing', 'Nothing'], correct: 0, image: kortFiles.image }, { question: 'Which tune?', options: ['Twinkle', 'Jingle'], correct: 0, audio: kortFiles.audio }] }] };
  const kort = await (await fetch(`${base}/api/sets`, { method: 'POST', body: JSON.stringify({ set: kortQuiz }) })).json();
  await ed.goto(`${base}/editor#${kort.id}`);
  await ed.reload();
  await ed.waitForFunction(() => document.querySelector('.ed-name input')?.value === 'Kortquiz');
  await ed.click('.ed-head .ed-share');
  await ed.waitForSelector('#share-dialog[open] .share-row');
  // First the short link: a button, and the sentence about what pressing it does. Opening the window sends nothing.
  assert.equal(await ed.textContent('#share-form .share-short .share-make'), 'Make a short link');
  assert.match(await ed.textContent('#share-form .share-stored'), /^When you make the link, the quiz is sent to the ProQuiz website \(quiz\.primetime\.re\) and kept there for 90 days, and longer each time someone opens it\. This needs internet$/);
  assert.equal(await ed.locator('#share-form .share-address').count(), 0);
  assert.equal(await ed.isVisible('#share-form .share-long'), false, 'the long link is folded away under Other ways');
  assert.deepEqual(site.asked, [], 'nothing is sent before the press');
  await ed.mouse.move(0, 0);
  await ed.waitForTimeout(250);
  await shot(ed, 'editor-share');
  // The website can't be reached: a plain message, Try again, and the long link opened as the way out.
  site.down = true;
  await ed.click('#share-form .share-make');
  await ed.waitForSelector('#share-form .share-failed');
  assert.match(await ed.textContent('#share-form .share-failed'), /^Could not reach the ProQuiz website\. Check the internet connection and try again$/);
  assert.match(await ed.textContent('#share-form .share-short'), /You can send the long link below instead/);
  assert.equal(await ed.isVisible('#share-form .share-long .share-copy'), true);
  assert.equal(await ed.locator('#share-form .share-address').count(), 0);
  assert.deepEqual(await smallTargets(ed, '#share-form .btn, #share-form .ed-dialog-close, #share-form summary'), []);
  await shot(ed, 'editor-share-offline');
  // Try again with the website back: the quiz goes up with its picture and its clip, each under its content's
  // name, and the short address is shown when everything is in.
  site.down = false;
  site.asked.length = 0;
  await ed.click('#share-form .share-make');
  await ed.waitForSelector('#share-form .share-address');
  const [shortCode, sent] = [...site.shares][0];
  assert.match(shortCode, SHARE_CODE);
  // A Quick quiz gets two links, the players' one first; both point at the website.
  assert.equal(await ed.textContent('#share-form .share-address'), `quiz.primetime.re/p/${shortCode}`);
  assert.deepEqual(await ed.$$eval('#share-form .share-way h4', (els) => els.map((el) => el.textContent)), ['For players', 'For another quiz host']);
  assert.equal(await ed.textContent('#share-form .share-players .share-way-text'), 'They play it on their phone and land on the top list. They don’t get the quiz itself');
  assert.equal(await ed.textContent('#share-form .share-host .share-way-text'), 'They can add the quiz to their own quizzes and host it, answers included');
  assert.equal(sent.playOnly, false);
  assert.equal(sent.set.title, 'Kortquiz');
  assert.equal(sent.files.size, 2, 'the picture and the clip were sent');
  assert.deepEqual(site.asked.map((a) => a.split(' ')[0]).filter((m) => m !== 'OPTIONS').sort(), ['POST', 'PUT', 'PUT']);
  assert.match(await ed.textContent('#share-form .share-kept'), /^Kept until \d{1,2} \w+ 20\d\d, and longer when someone opens it$/);
  assert.equal(await ed.locator('#share-form .share-short .share-note').count(), 0); // nothing is left out
  assert.equal(await ed.textContent('#share-form .share-stop'), 'Stop sharing this link');
  const shortWa = decodeURIComponent((await ed.getAttribute('#share-form .share-short a.share-whatsapp', 'href')).replace('https://wa.me/?text=', ''));
  assert.equal(shortWa, `Play this quiz on ProQuiz: Kortquiz ${WEBSITE}/p/${shortCode}`);
  const copyOf = async (way) => {
    await ed.click(`#share-form ${way} .share-copy`);
    await ed.waitForFunction((w) => document.querySelector(`#share-form ${w} .share-copy`).textContent === 'Copied', way);
    return ed.evaluate(() => navigator.clipboard.readText());
  };
  assert.equal(await copyOf('.share-players'), `${WEBSITE}/p/${shortCode}`);
  const shortLink = await copyOf('.share-host');
  assert.equal(shortLink, `${WEBSITE}/q/${shortCode}`);
  assert.deepEqual(await smallTargets(ed, '#share-form .btn, #share-form .ed-dialog-close, #share-form summary'), []);
  await ed.mouse.move(0, 0);
  await ed.waitForTimeout(2100); // "Copied" is "Copy link" again
  await shot(ed, 'editor-share-short');
  // Closed and opened again: the same link is there, and the website is not asked.
  await ed.click('#share-form .ed-dialog-actions button');
  await ed.waitForSelector('#share-dialog:not([open])', { state: 'attached' });
  site.asked.length = 0;
  await ed.click('.ed-head .ed-share');
  await ed.waitForSelector('#share-dialog[open] .share-address');
  assert.equal(await ed.textContent('#share-form .share-address'), `quiz.primetime.re/p/${shortCode}`);
  assert.equal(await ed.locator('#share-form .share-host').count(), 1);
  assert.deepEqual(site.asked, []);
  await ed.click('#share-form .ed-dialog-actions button');
  await ed.waitForSelector('#share-dialog:not([open])', { state: 'attached' });
  // A built-in sample has no Share button.
  await ed.click('#quiz-list .ed-item:has-text("Sample quiz")');
  await ed.waitForSelector('.ed-name input[disabled]');
  assert.equal(await ed.locator('.ed-head .ed-share').count(), 0);

  // A browser with a share sheet (pretended here): Share sends the words and the link as one message, and Share
  // the file hands over the .proquiz.json. /editor?import opens "Open a quiz someone sent you".
  const sheetCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await sheetCtx.addInitScript(() => {
    window.__shared = [];
    navigator.canShare = (data) => !data.files || data.files.every((f) => f.type === 'application/json');
    navigator.share = async (data) => void window.__shared.push({ text: data.text, title: data.title, files: data.files?.map((f) => ({ name: f.name, type: f.type, size: f.size })) });
  });
  const sheet = await sheetCtx.newPage();
  sheet.on('pageerror', (e) => errors.push(`editor share: ${e.message}`));
  sheet.on('console', (m) => m.type() === 'error' && errors.push(`editor share: ${m.text()}`));
  noBrowserDialogs(sheet, 'editor share');
  await sheet.goto(`${base}/editor?import#${mine.id}`);
  await sheet.waitForSelector('#import-dialog[open]');
  assert.equal(await sheet.evaluate(() => location.search), '', 'the ?import is tidied away from the address');
  await sheet.click('#import-form .ed-dialog-close');
  await sheet.click('.ed-head .ed-share');
  await sheet.waitForSelector('#share-form .share-native');
  await sheet.waitForSelector('#share-form .share-file');
  await sheet.click('#share-form .share-native');
  await sheet.click('#share-form .share-file');
  await sheet.waitForFunction(() => window.__shared.length === 2);
  const sharedCalls = await sheet.evaluate(() => window.__shared);
  assert.equal(sharedCalls[0].text, `Here is a quiz for ProQuiz: Musikkquiz ${quizLink}`);
  assert.equal(sharedCalls[0].files, undefined);
  assert.equal(sharedCalls[1].files.length, 1);
  assert.equal(sharedCalls[1].files[0].name, 'musikkquiz.proquiz.json');
  assert.equal(sharedCalls[1].files[0].type, 'application/json');
  assert.ok(sharedCalls[1].files[0].size > 1000);
  await sheetCtx.close();

  // Import: the button opens a small window with Choose a file and a field for a pasted quiz link.
  await ed.click('#import-quiz');
  await ed.waitForSelector('#import-dialog[open]');
  assert.match(await ed.textContent('#import-form'), /Open a quiz someone sent you[\s\S]*Choose a file[\s\S]*or paste a quiz link/);
  assert.deepEqual(await smallTargets(ed, '#import-form .btn, #import-form .ed-dialog-close'), []);
  // Something that is no quiz link: a friendly message, and the window stays.
  await ed.fill('#import-form textarea[name=link]', 'https://example.com/not-a-quiz');
  await ed.click('#import-form .import-add');
  await ed.waitForSelector(MODAL);
  assert.match(await ed.textContent(MODAL), /Can’t open that link[\s\S]*This quiz link does not work/);
  await answerModal(ed);
  // The copied link, with the line breaks a chat may add: a new quiz with the same questions and no pictures.
  await ed.fill('#import-form textarea[name=link]', `  ${quizLink.slice(0, 80)}\n${quizLink.slice(80)}\n`);
  await ed.waitForTimeout(250);
  await shot(ed, 'editor-import');
  const setsBefore = (await (await fetch(`${base}/api/sets`)).json()).map((x) => x.id);
  await ed.click('#import-form .import-add');
  await ed.waitForSelector(MODAL);
  assert.match(await ed.textContent(MODAL), /Added[\s\S]*This quiz came without its pictures and clips\. Questions that had one: 1/);
  await answerModal(ed);
  assert.equal(await ed.$('#import-dialog[open]'), null);
  await ed.waitForFunction(() => document.querySelector('.ed-name input')?.value === 'Musikkquiz');
  const linkedId = await ed.evaluate(() => location.hash.slice(1));
  assert.ok(!setsBefore.includes(linkedId), 'a new quiz was made');
  const linked = (await (await fetch(`${base}/api/sets/${linkedId}`)).json()).set;
  const original = (await (await fetch(`${base}/api/sets/${mine.id}`)).json()).set;
  assert.equal(linked.categories[0].questions[0].question, 'Name this tune');
  assert.equal(linked.categories[0].questions[0].answer, 'Twinkle, Twinkle');
  for (const k of ['image', 'audio', 'audioStart', 'unveil']) assert.equal(linked.categories[0].questions[0][k], undefined, `${k} is not in a link`);
  const words = (set) => set.categories.map((c) => [c.name, c.questions.map((q) => [q.value, q.question, q.answer])]);
  assert.deepEqual(words(linked), words(original));
  assert.deepEqual(linked.translations, original.translations);
  // The file field is still in the page (the Choose a file button presses it); the copy is deleted again.
  assert.equal(await ed.locator('#import-file').count(), 1);
  await ed.click('.ed-head button:has-text("Delete")');
  await answerModal(ed);
  await ed.waitForFunction((id) => location.hash.slice(1) !== id, linkedId);
  assert.equal((await fetch(`${base}/api/sets/${linkedId}`)).status, 404);

  // Import a short link: a quiz somebody else put on the website, with a picture this laptop doesn't have (the
  // quiz's own picture with a few bytes added, so its content and its name are new). The picture comes along.
  const ownPicture = original.categories[0].questions[0].image;
  const farBytes = Buffer.concat([Buffer.from(await (await fetch(`${base}/files/${ownPicture}`)).arrayBuffer()), Buffer.from(ownPicture.endsWith('.svg') ? '<!-- from afar -->' : 'from afar')]);
  const farName = `${createHash('sha256').update(farBytes).digest('hex').slice(0, 16)}.${ownPicture.split('.').pop()}`;
  assert.equal((await fetch(`${base}/files/${farName}`)).status, 404);
  const farQuiz = { v: 1, kind: 'quick', title: 'From afar', cover: farName, sections: [{ name: 'Only', seconds: 8, questions: [{ question: 'What is this?', options: ['A drawing', 'Nothing'], correct: 0, image: farName }] }] };
  const far = { ...checkShare({ proquiz: 1, set: farQuiz, media: [{ name: farName, size: farBytes.length }] }), code: 'K7M2XQ4R', key: 'far', expires: Date.now() + 90 * DAY_MS, files: new Map([[farName, farBytes]]) };
  site.shares.set(far.code, far);
  site.asked.length = 0;
  await ed.click('#import-quiz');
  await ed.waitForSelector('#import-dialog[open]');
  assert.deepEqual(site.asked, []);
  await ed.fill('#import-form textarea[name=link]', ` ${WEBSITE}/q/k7m2xq4r\n`);
  await ed.click('#import-form .import-add');
  await ed.waitForFunction(() => document.querySelector('.ed-name input')?.value === 'From afar');
  assert.equal(await ed.$('#import-dialog[open]'), null);
  assert.equal(await ed.locator(MODAL).count(), 0); // nothing was left out, so nothing to tell
  const farId = await ed.evaluate(() => location.hash.slice(1));
  const farSaved = (await (await fetch(`${base}/api/sets/${farId}`)).json()).set;
  assert.equal(farSaved.sections[0].questions[0].image, farName);
  assert.equal(farSaved.cover, farName);
  assert.ok(Buffer.from(await (await fetch(`${base}/files/${farName}`)).arrayBuffer()).equals(farBytes), 'the picture is on the laptop now, byte for byte');
  await ed.waitForFunction((name) => [...document.querySelectorAll('#quiz-list img.ed-item-thumb')].some((img) => img.src.endsWith(name) && img.complete && img.naturalWidth > 0), farName);
  await shot(ed, 'editor-import-short');
  await ed.click('.ed-head button:has-text("Delete")');
  await answerModal(ed);
  await ed.waitForFunction((id) => location.hash.slice(1) !== id, farId);

  // Stop sharing this link: ProQuiz's own question (red button), then the link is gone from the website and the
  // button to make one is back. Pasting the address under Import now says that it has expired.
  await ed.click('#quiz-list .ed-item:has-text("Kortquiz")');
  await ed.waitForFunction(() => document.querySelector('.ed-name input')?.value === 'Kortquiz');
  await ed.click('.ed-head .ed-share');
  await ed.waitForSelector('#share-dialog[open] .share-address');
  await ed.click('#share-form .share-stop');
  await ed.waitForSelector(MODAL);
  assert.match(await ed.textContent(MODAL), /Stop sharing this link\?[\s\S]*The link stops working at once, for everyone who has it/);
  await shot(ed, 'editor-share-stop');
  await answerModal(ed, false); // Cancel: still shared
  assert.ok(site.shares.has(shortCode));
  await ed.click('#share-form .share-stop');
  await answerModal(ed);
  await ed.waitForSelector('#share-form .share-make');
  assert.equal(await ed.textContent('#share-form .share-stopped'), 'The link no longer works');
  assert.equal(site.shares.has(shortCode), false, 'gone from the website');
  assert.equal(await ed.evaluate(() => localStorage.getItem('proquiz.shares')), '{}');
  // "Only for playing" (shortlink-plan.md "Play links and play-only"): the tick is off at first, and its honest
  // line comes with it. The website is told, the window shows only the players' link (also when opened again),
  // and Import refuses the link, here as in anybody's editor.
  assert.equal(await ed.isChecked('#share-form input[name=playOnly]'), false);
  assert.equal(await ed.isVisible('#share-form .share-only-text'), false);
  await ed.check('#share-form input[name=playOnly]');
  assert.equal(await ed.textContent('#share-form .share-only-text'), 'Players don’t get the quiz in their editor. Someone who knows how could still read the answers in the browser');
  assert.deepEqual(await smallTargets(ed, '#share-form .btn, #share-form .check, #share-form summary'), []);
  await shot(ed, 'editor-share-only');
  await ed.click('#share-form .share-make');
  await ed.waitForSelector('#share-form .share-address');
  const [onlyCode, onlySent] = [...site.shares].find(([, s]) => s.key !== 'far');
  assert.equal(onlySent.playOnly, true);
  assert.equal(await ed.textContent('#share-form .share-address'), `quiz.primetime.re/p/${onlyCode}`);
  assert.equal(await ed.locator('#share-form .share-host').count(), 0);
  assert.equal(await ed.textContent('#share-form .share-only-made'), 'Only for playing: nobody can add the quiz from this link');
  assert.doesNotMatch(await ed.textContent('#share-form .share-short'), /\/q\//);
  assert.equal(JSON.parse(await ed.evaluate(() => localStorage.getItem('proquiz.shares')))[kort.id].playOnly, true);
  await ed.mouse.move(0, 0);
  await shot(ed, 'editor-share-only-made');
  await ed.click('#share-form .ed-dialog-actions button');
  await ed.click('.ed-head .ed-share');
  await ed.waitForSelector('#share-dialog[open] .share-address');
  assert.equal(await ed.locator('#share-form .share-host').count(), 0);
  await ed.click('#share-form .ed-dialog-actions button');
  await ed.click('#import-quiz');
  for (const pasted of [`${WEBSITE}/q/${onlyCode}`, `${WEBSITE}/p/${onlyCode}`]) {
    await ed.fill('#import-form textarea[name=link]', pasted);
    await ed.click('#import-form .import-add');
    await ed.waitForSelector(MODAL);
    assert.match(await ed.textContent(MODAL), /Can’t open that link[\s\S]*This quiz can only be played\. Ask its maker for a host link/);
    await answerModal(ed);
    assert.notEqual(await ed.$('#import-dialog[open]'), null);
  }
  assert.equal((await (await fetch(`${base}/api/sets`)).json()).filter((q) => q.title === 'Kortquiz').length, 1, 'nothing was added');
  await ed.click('#import-form .ed-dialog-close');
  await ed.click('.ed-head .ed-share');
  await ed.waitForSelector('#share-dialog[open] .share-stop');
  await ed.click('#share-form .share-stop');
  await answerModal(ed);
  await ed.waitForSelector('#share-form .share-make');
  await ed.click('#share-form .ed-dialog-actions button');
  await ed.click('#import-quiz');
  await ed.fill('#import-form textarea[name=link]', shortLink);
  await ed.click('#import-form .import-add');
  await ed.waitForSelector(MODAL);
  assert.match(await ed.textContent(MODAL), /Can’t open that link[\s\S]*This link has expired\. A shared quiz is kept for about three months/);
  await answerModal(ed);
  await ed.click('#import-form .ed-dialog-close');
  await ed.click('.ed-head button:has-text("Delete")');
  await answerModal(ed);
  await ed.waitForFunction((id) => location.hash.slice(1) !== id, kort.id);
  await ed.unroute(`${WEBSITE}/**`);
  // The browser notes the two requests that were meant to fail (no internet, and the link that is gone).
  assert.deepEqual(errors.splice(shareErrorsFrom).filter((e) => !/^editor: Failed to load resource: (net::ERR_INTERNET_DISCONNECTED|the server responded with a status of 404)/.test(e)), []);

  // Keyboard help.
  await host.keyboard.press('?');
  await host.waitForSelector('#help:not([hidden]) .help-card');
  await shot(host, 'host-13-help');
  await host.keyboard.press('Escape');
  await host.waitForSelector('#help[hidden]', { state: 'attached' });

  // ----- A quiz with a "link at the end": a QR code on the TV, a button on the phones, a line for the host -----
  {
    const endLink = { url: 'https://example.com/neste-quiz', text: 'Sign up for the next quiz' };
    const linked = { v: 1, title: 'With a link', categories: [{ name: 'A', questions: [{ value: 100, question: 'q', answer: 'a' }] }], endLink };
    const was = srv.hub.getState(); // the lobby, the three teams joined, the sample chosen
    assert.equal(was.phase, 'lobby');
    assert.equal(was.teams.length, 3);
    srv.hub.dispatch({ type: 'loadSet', set: linked, setId: null });
    srv.hub.dispatch({ type: 'start' });
    await tv.waitForSelector('.tv-board');
    // Nothing about the link before the end: not on the screens, and not in what the TV and the phones are sent.
    assert.equal(await tv.locator('.tv-end-link').count(), 0);
    assert.equal(await red.locator('.end-link').count(), 0);
    srv.hub.dispatch({ type: 'end' });
    await tv.waitForSelector('.tv-over.with-link .tv-end-link');
    assert.equal(await tv.textContent('.tv-end-link-text'), endLink.text);
    assert.equal(await tv.textContent('.tv-end-link-url'), 'example.com/neste-quiz');
    assert.equal(await tv.getAttribute('.tv-end-link .qr svg', 'aria-label'), endLink.url); // the QR code holds the whole address
    // The card sits in the margin: it touches neither the winner's line nor the list, and it is inside the screen.
    const boxes = await tv.evaluate(() => Object.fromEntries(['.tv-end-link', '.tv-over h1', '.tv-over ol'].map((sel) => [sel, document.querySelector(sel).getBoundingClientRect().toJSON()])));
    const apart = (a, b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
    assert.ok(apart(boxes['.tv-end-link'], boxes['.tv-over ol']), 'the link card is beside the list');
    assert.ok(apart(boxes['.tv-end-link'], boxes['.tv-over h1']), 'the link card is clear of the winner');
    assert.ok(boxes['.tv-end-link'].right <= 1920 && boxes['.tv-end-link'].bottom <= 1080 && boxes['.tv-end-link'].top >= 0, 'the link card is on the screen');
    for (const phone of [red, blue]) {
      await phone.waitForSelector('a.end-link');
      assert.equal(await phone.textContent('a.end-link .end-link-text'), endLink.text);
      assert.equal(await phone.getAttribute('a.end-link', 'href'), endLink.url);
      assert.equal(await phone.getAttribute('a.end-link', 'target'), '_blank');
      assert.match(await phone.getAttribute('a.end-link', 'rel'), /noopener/);
      assert.ok((await phone.locator('a.end-link').boundingBox()).height >= 48);
    }
    assert.match(await host.textContent('.host-end-link'), /The TV and the phones now show the link: example\.com\/neste-quiz/);
    await tv.waitForTimeout(1500); // the scores count up
    await glassPair(tv, 'tv-end-link');
    await shot(red, 'phone-end-link');
    await shot(host, 'host-end-link');
    // Back to the lobby with the quiz that was chosen, as before.
    srv.hub.dispatch({ type: 'restart' });
    srv.hub.dispatch({ type: 'loadSet', set: was.set, setId: was.setId });
    await host.waitForSelector('body[data-phase=lobby]');
    await tv.waitForFunction(() => document.body.textContent.includes('Scan to join'));
  }

  // ----- The same game in Norwegian -----
  await pickPill(host, 'lang', 'no');
  await tv.waitForFunction(() => document.body.textContent.includes('Skann for å bli med'));
  await host.click('#start');
  await host.waitForSelector('body[data-phase=board]');
  await host.click('.host-board .col:nth-child(2) .tile:nth-of-type(2)');
  await host.waitForSelector('body[data-phase=reading]');
  await host.keyboard.press('Space');
  await tv.waitForFunction(() => document.body.textContent.includes('Buzz nå!'));
  await shot(tv, 'no-tv-1-armed');
  await shot(red, 'no-phone-1-armed');
  await blue.click('.buzzer');
  await blue.waitForFunction(() => document.body.textContent.includes('Du er først!'));
  await red.waitForFunction(() => document.body.textContent.includes('Blue Steel var først'));
  await host.waitForSelector('body[data-phase=answering]');
  await shot(host, 'no-host-1-answering');
  await shot(red, 'no-phone-2-other');
  await host.keyboard.press('n');
  await tv.waitForFunction(() => document.body.textContent.includes('De andre kan buzze'));
  await shot(tv, 'no-tv-2-wrong');
  await host.keyboard.press('?');
  await host.waitForSelector('#help:not([hidden])');
  assert.match(await host.textContent('#help'), /Tastatur/);
  await shot(host, 'no-host-2-help');
  await host.keyboard.press('Escape');
  await host.waitForSelector('#help[hidden]', { state: 'attached' });

  // ----- Quit ProQuiz: during a game it lives behind Main menu → the lobby, at the bottom of the settings -----
  assert.equal(await host.isHidden('#quit-btn'), true, 'no quit button during a game');
  await host.click('#menu-btn');
  await answerModal(host);
  await host.waitForSelector('body[data-phase=lobby]');
  await pickPill(host, 'lang', 'en');
  await tv.waitForFunction(() => document.body.textContent.includes('Scan to join'));

  // ----- The lobby's New quiz button: the editor opens straight on "What kind of quiz?" -----
  // (A second host page, so this one stays on the lobby for the Quit check below.)
  const lobby = await open('/host', { width: 1366, height: 768 }, 'host 2');
  await lobby.waitForSelector('#lobby:not([hidden])');
  await lobby.waitForSelector('#new-set');
  assert.equal(await lobby.textContent('#new-set'), 'New quiz');
  // The host has quizzes of their own now: no welcome (this browser never closed it).
  await lobby.waitForFunction(() => document.querySelectorAll('#set-picker option').length > 2);
  assert.equal(await lobby.isHidden('#welcome'), true);
  assert.equal(await lobby.evaluate(() => localStorage.getItem('proquiz.welcomeDone')), null);
  await shot(lobby, 'host-lobby-new-quiz');
  const quizzesBefore = (await fetch(`${base}/api/sets`).then((r) => r.json())).length;
  await lobby.click('#new-set');
  await lobby.waitForSelector('.ed-kind-modal[open] .ed-kind-quick');
  assert.match(lobby.url(), /\/editor#/, 'the ?new is tidied away from the address');
  assert.match(await lobby.textContent('.ed-kind-modal'), /What kind of quiz\?/);
  await lobby.waitForTimeout(300); // the dialog fades in
  await shot(lobby, 'editor-new-chooser');
  // Esc = nothing made.
  await lobby.keyboard.press('Escape');
  await lobby.waitForSelector('.ed-kind-modal', { state: 'detached' });
  assert.equal((await fetch(`${base}/api/sets`).then((r) => r.json())).length, quizzesBefore);
  // The same pop-up at a phone's width, then Quick quiz makes a Quick quiz.
  await lobby.setViewportSize({ width: 390, height: 760 });
  await lobby.click('#new-quiz');
  await lobby.waitForSelector('.ed-kind-modal[open]');
  await lobby.waitForTimeout(300);
  await shot(lobby, 'editor-new-chooser-phone');
  const cardBox = await lobby.locator('.ed-kind-quick').boundingBox();
  assert.ok(cardBox.height >= 48 && cardBox.width >= 48, 'the cards are big enough to tap');
  await lobby.click('.ed-kind-quick');
  await lobby.waitForSelector('.ed-sec input[name=sectionName]:not([disabled])');
  assert.equal(await lobby.locator('.ed-sec').count(), 2);
  assert.equal((await fetch(`${base}/api/sets`).then((r) => r.json())).length, quizzesBefore + 1);
  await lobby.context().close();

  await scrollArea(host, 'end');
  await host.click('#quit-btn');
  await host.waitForSelector(MODAL);
  assert.match(await host.textContent(MODAL), /Quit ProQuiz\?/);
  assert.match(await host.textContent(MODAL), /The game is saved, and you can continue it next time/);
  await host.waitForTimeout(400); // the dialog fades in
  await shot(host, 'host-quit');
  // Cancel: nothing happens, the server runs on.
  await answerModal(host, false);
  await host.waitForTimeout(300);
  assert.equal(srv.hub.getState().phase, 'lobby');
  assert.equal(await host.isHidden('#stopped'), true);
  // OK: the game is saved, the host page says ProQuiz has stopped, the TV and the phones that the game has ended,
  // and nobody tries to connect again (a reconnect attempt would log a WebSocket error, caught by `errors`).
  await host.click('#quit-btn');
  await answerModal(host);
  await host.waitForSelector('#stopped:not([hidden])');
  assert.match(await host.textContent('#stopped'), /ProQuiz has stopped\./);
  assert.match(await host.textContent('#stopped'), /start ProQuiz again/);
  await shot(host, 'host-stopped');
  for (const pg of [tv, ...phones]) {
    await pg.waitForSelector('#stopped:not([hidden])');
    assert.match((await pg.textContent('#stopped')).replace(/\s+/g, ' '), /The game has ended\. The host closed ProQuiz\./);
  }
  await shot(tv, 'tv-stopped');
  await shot(red, 'phone-stopped');
  await waitFor(() => !srv.server.listening, 3000); // the port is let go
  const autosaved = JSON.parse(readFileSync(join(dataDir, 'autosave.json'), 'utf8'));
  assert.ok(autosaved.state.teams.length >= 3, 'the game with its teams is saved for next time');
  await host.waitForTimeout(1500); // long enough for the old 500 ms reconnect to have shown up as an error
  assert.equal(await red.isHidden('#offline'), true, 'no "Reconnecting…" on the phones');

  assert.deepEqual(errors, []);
  console.log('e2e: all good. Screenshots in test/screenshots/');
} catch (err) {
  // Show what every screen said when it went wrong.
  for (const ctx of browser.contexts()) for (const pg of ctx.pages()) console.log(pg.url(), '→', (await pg.textContent('body')).replace(/\s+/g, ' ').slice(0, 300));
  console.log(errors);
  throw err;
} finally {
  await browser.close();
  await srv.close();
}
