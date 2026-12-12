// Browser test of the website version (docs/dev/web-plan.md §7), against `wrangler dev` on port 3499:
//
//   npm run e2e:web
//
// The front page, a host page that makes a room, the TV and three phones at /r/<code>, a board question of the
// sample quiz, a picture and a clip question served from the room's own file store (the host page uploaded them at
// Start), the Quick quiz, the host page refreshed in the middle of a game (its key reopens the same room), then the
// editor keeping quizzes in the browser (IndexedDB: a new quiz with a picture and a song clip found through the
// room's search against a pretend internet, a shrunk picture, a laptop export imported, export one and all, the
// download imported back, delete, archive, the backup reminder) and a quiz made there played with its picture
// reaching the TV through the room. Also: the website restarted in the middle of a game (the TV and phones see
// "nobody is hosting this room yet", the host page sends its autosave back, Continue puts everyone back with their
// scores), the PIN (hosted wording, never on the TV, asked of a phone), branding kept in the browser (a logo, an
// event name and an accent colour reaching the host bar, the TV, the phones and the editor, and coming along into a
// new room), the game offered again in a new room, and a closed room on a phone. Short links (a quiz kept on the
// website with its pictures and clips, made through the API here): /q/<CODE> with the cover, Add to my quizzes,
// /p/<CODE> played with a picture, a slowly appearing picture and a clip, a challenge, and the expired card.
// Screenshots go to
// test/screenshots/web-*.png. Waits are on the pages' own state (body[data-phase] and the like), never on time.
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { startWebDev } from './web-dev.mjs';
import { startFakeUpstream, FAKE_PORT, SONGS } from './fake-upstream.mjs';
import { ROOM_CODE } from '../lib/room.js';
import { encodeShare, decodeShare } from '../lib/sharelink.js';
import { FORMAT_VERSION } from '../lib/fileformat.js';
import { SHARE_CODE, SHARE_FILE, readChallengeFragment } from '../lib/shortlink.js';
import { usedFiles } from '../lib/validate.js';

const shots = fileURLToPath(new URL('./screenshots', import.meta.url));
const root = fileURLToPath(new URL('..', import.meta.url));
mkdirSync(shots, { recursive: true });

// The pretend Openverse, Wikimedia and Deezer the Worker is pointed at (test/fake-upstream.mjs); the previews it
// hands out are the sample clip, and the pictures are drawn in the browser below.
const CLIP = readFileSync(join(root, 'sets/files/sample-twinkle.mp3'));
const fake = await startFakeUpstream({ port: FAKE_PORT, clip: CLIP });
// Rooms close 20 s after the host leaves here (30 min on the site), so a closed room can be shown on a phone; the
// host page is never away longer than that (its reconnect after the restart below takes at most 5 s).
const IDLE_MS = 20_000;
// SHARE_ADMIN is the owner's password for removing a short link (web/share.js): the expired card is shown with it.
const SHARE_ADMIN = 'the-test-password';
const devVars = { UPSTREAM: fake.base, ROOM_IDLE_MS: IDLE_MS, SHARE_ADMIN };
let dev = await startWebDev({ vars: devVars });
const base = dev.base;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
const errors = [];

// The host page keeps its room key in localStorage, so it needs one browser context that lives through a reload.
// `init` runs in every page of a new context before its scripts (the host's context pretends the browser agreed
// to keep the storage: headless Chromium always refuses `navigator.storage.persist()`, which would keep the backup
// reminder up for ever).
const contexts = {};
let restarting = false; // the website is being restarted below: the pages' failed reconnects are expected then
async function open(path, viewport, label, { context = label, init = null } = {}) {
  if (!contexts[context]) {
    contexts[context] = await browser.newContext({ viewport, deviceScaleFactor: viewport.width < 500 ? 2 : 1 });
    if (init) await contexts[context].addInitScript(init);
  }
  const page = await contexts[context].newPage();
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (restarting && /WebSocket connection to .* failed/.test(m.text())) return; // the pages trying again while the website restarts
    errors.push(`${label}: ${m.text()}`);
  });
  page.on('dialog', (d) => {
    errors.push(`${label}: a browser ${d.type()} appeared: ${d.message()}`);
    d.dismiss().catch(() => {});
  });
  await page.goto(base + path);
  return page;
}
async function shot(page, name) {
  const text = await page.evaluate(() => document.body.innerText);
  const bad = text.match(/[^\n]*(\b((?<!under )null|undefined|NaN)\b|\[object \w+\])[^\n]*/);
  assert.equal(bad, null, `${name} shows a broken value: ${JSON.stringify(bad?.[0])}`);
  await page.screenshot({ path: `${shots}/${name}.png` });
}
const MODAL = 'dialog.pq-modal[open]';
async function answerModal(page, ok = true) {
  await page.waitForSelector(MODAL);
  await page.click(`${MODAL} button[value=${ok ? 'ok' : 'cancel'}]`);
  await page.waitForSelector('dialog.pq-modal', { state: 'detached' });
}
const phase = (page, p, timeout = 10_000) => page.waitForSelector(`body[data-phase=${p}]`, { state: 'attached', timeout });
// The editor's search dialogs show thumbnails and covers from the real sites: the browser never goes on the internet
// in this test, so those are answered here (the same drawn pictures the pretend upstream hands the room), and
// anything else from outside is refused and counted as an error.
const drawn = {}; // n → PNG bytes, drawn in the browser below
async function offline(ctx) {
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => {
    const url = route.request().url();
    const n = url.match(/^https:\/\/api\.openverse\.org\/v1\/images\/0*(\d+)-[0-9a-f-]+\/thumb\/$/)?.[1] ?? url.match(/^https:\/\/live\.staticflickr\.com\/test\/(\d+)\.jpg$/)?.[1];
    if (n) return route.fulfill({ body: drawn[Number(n)], contentType: 'image/png' });
    const flag = url.match(/^https:\/\/upload\.wikimedia\.org\/(thumb|render)\/flag-(\d)\.png$/)?.[2];
    if (flag) return route.fulfill({ body: drawn[100 + Number(flag)], contentType: 'image/png' });
    const cover = url.match(/^https:\/\/cdn-images\.dzcdn\.net\/images\/cover\/(\d+)\//)?.[1];
    if (cover) return route.fulfill({ body: drawn[100 + (Number(cover) % 3) + 1], contentType: 'image/png' });
    errors.push(`the browser tried to load ${url}`);
    return route.abort();
  });
}
const picsLoaded = (page, sel) =>
  page.waitForFunction((sel) => {
    const imgs = [...document.querySelectorAll(sel)].filter((im) => {
      const r = im.getBoundingClientRect();
      return r.bottom > 0 && r.top < innerHeight && r.height > 0;
    });
    return imgs.length > 0 && imgs.every((im) => im.complete && im.naturalWidth > 0);
  }, sel);
const hidden = async (page, sel) => assert.equal(await page.$eval(sel, (el) => el.hidden || el.closest('[hidden]') !== null), true, `${sel} should be hidden`);
// The logo has loaded and is drawn (not a broken picture).
const logoShown = (page, sel) => page.waitForFunction((s) => [...document.querySelectorAll(s)].some((img) => img.complete && img.naturalWidth > 0 && img.offsetHeight > 0), sel);
// Polls a check (something the page does in the background, like a fetch) for up to `ms`.
async function until(check, ms = 5000) {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error('until timed out');
    await new Promise((r) => setTimeout(r, 100));
  }
}

try {
  // ----- The front page -----
  const keepStorage = () => {
    navigator.storage.persist = async () => true;
    navigator.storage.persisted = async () => true;
  };
  const home = await open('/', { width: 1366, height: 768 }, 'home', { init: keepStorage });
  await home.waitForSelector('#code');
  // Pretend pictures for the search: towers (1–14) and three flags (101–103), drawn here, handed to the pretend
  // upstream (what the room downloads) and to the browser's outside requests (the dialogs' thumbnails).
  {
    const made = await home.evaluate(() => {
      const out = {};
      const scene = (n) => {
        const c = document.createElement('canvas');
        c.width = 640;
        c.height = 480;
        const g = c.getContext('2d');
        const hue = (n * 37 + 190) % 360;
        const sky = g.createLinearGradient(0, 0, 0, 480);
        sky.addColorStop(0, `hsl(${hue} 65% 72%)`);
        sky.addColorStop(1, `hsl(${(hue + 40) % 360} 70% 42%)`);
        g.fillStyle = sky;
        g.fillRect(0, 0, 640, 480);
        g.fillStyle = `hsl(${(hue + 60) % 360} 35% 22%)`;
        g.beginPath();
        g.moveTo(0, 480);
        for (let x = 0; x <= 640; x += 40) g.lineTo(x, 360 + Math.sin((x + n * 50) / 70) * 30);
        g.lineTo(640, 480);
        g.fill();
        const cx = 260 + ((n * 61) % 160);
        g.strokeStyle = `hsl(${(hue + 30) % 360} 30% 15%)`;
        g.lineWidth = 6;
        g.beginPath();
        g.moveTo(cx - 70, 420);
        g.lineTo(cx, 70);
        g.lineTo(cx + 70, 420);
        g.moveTo(cx - 48, 300);
        g.lineTo(cx + 48, 300);
        g.stroke();
        return c.toDataURL('image/png').split(',')[1];
      };
      const flag = (i) => {
        const c = document.createElement('canvas');
        c.width = 660;
        c.height = 480;
        const g = c.getContext('2d');
        const [bg, cross, inner] = [['#ba0c2f', '#fff', '#00205b'], ['#006aa7', '#fecc02', ''], ['#c8102e', '#fff', '']][i - 1];
        g.fillStyle = bg;
        g.fillRect(0, 0, 660, 480);
        g.fillStyle = cross;
        g.fillRect(180, 0, 120, 480);
        g.fillRect(0, 180, 660, 120);
        if (inner) {
          g.fillStyle = inner;
          g.fillRect(210, 0, 60, 480);
          g.fillRect(0, 210, 660, 60);
        }
        return c.toDataURL('image/png').split(',')[1];
      };
      for (let n = 1; n <= 14; n++) out[n] = scene(n);
      for (let i = 1; i <= 3; i++) out[100 + i] = flag(i);
      return out;
    });
    for (const [n, b64] of Object.entries(made)) drawn[Number(n)] = Buffer.from(b64, 'base64');
    fake.pictures = (n) => drawn[n] ?? drawn[((n - 1) % 14) + 1];
    await offline(contexts.home);
  }
  assert.equal(await home.textContent('h1'), 'Quiz night with phones as buzzers');
  await shot(home, 'web-home');
  await home.fill('#code', 'abc 1o');
  await home.click('#join-btn');
  await home.waitForSelector('#code-error:not([hidden])');
  assert.match(await home.textContent('#code-error'), /6 letters and numbers/);
  assert.equal(await home.inputValue('#code'), 'ABC1O'); // typed as it will be read: upper case, no spaces
  await shot(home, 'web-home-bad-code');
  // A wrong address lands back here with the message.
  await home.goto(`${base}/r/not-a-code`);
  await home.waitForSelector('#code-error:not([hidden])');
  assert.equal(new URL(home.url()).search, '?bad=1');
  // Norwegian, remembered.
  await home.click('#lang-no');
  assert.equal(await home.textContent('h1'), 'Quizkveld med mobilen som buzzer');
  assert.match(await home.textContent('#code-error'), /ser ikke ut som en romkode/, 'the message follows the language');
  await home.click('#lang-en');
  assert.match(await home.textContent('#code-error'), /6 letters and numbers/);
  await home.click('#lang-no');
  await home.reload();
  await home.waitForSelector('#code');
  assert.equal(await home.textContent('h1'), 'Quizkveld med mobilen som buzzer');
  await home.click('#lang-en');
  // Every tap target is at least 48px.
  const small = await home.$$eval('button, a.btn, input', (els) => els.filter((el) => el.getClientRects().length && el.getBoundingClientRect().height < 48).map((el) => el.id || el.textContent));
  assert.deepEqual(small, []);
  // The hosting card: Host a game and Make a quiz, side by side.
  assert.deepEqual(await home.$$eval('.home-host .home-actions a', (els) => els.map((el) => [el.id, el.textContent, el.getAttribute('href')])), [
    ['host-btn', 'Host a game', '/host'],
    ['make-btn', 'Make a quiz', '/editor'],
    ['play-btn', 'Play alone', '/play'],
  ]);
  assert.match(await home.textContent('.home-host p'), /laptop, tablet or phone/);
  await home.locator('.home-foot').scrollIntoViewIfNeeded();
  await shot(home, 'web-home-host');
  await shot(home, 'web-home-play');
  await home.evaluate(() => scrollTo(0, 0));
  // Play alone: /play without a link lists the quizzes in this browser that can be played alone. Nothing of this
  // browser's own yet, so only the sample Quick quiz in the page's language; tapping it gives the start screen, and
  // the quiz is played from this device with its pictures and clip (local mode), so nothing is left out.
  await home.click('#lang-no');
  assert.equal(await home.textContent('#play-btn'), 'Spill alene');
  await home.click('#lang-en');
  await home.click('#play-btn');
  await home.waitForSelector('body[data-play=pick] .play-picks');
  assert.equal(new URL(home.url()).pathname + new URL(home.url()).hash, '/play');
  assert.equal(await home.textContent('.play-pick-head'), 'Play a quiz alone');
  const pickRows = (pg) => pg.$$eval('.play-pick', (els) => els.map((a) => [a.querySelector('.play-pick-title').textContent, a.querySelector('.play-pick-meta').textContent]));
  assert.deepEqual(await pickRows(home), [['Sample quick quiz', '16 questions · Sample']]);
  assert.deepEqual(await home.$$eval('.play-pick, button, a.btn', (els) => els.filter((el) => el.offsetParent && el.getBoundingClientRect().height < 48).map((el) => el.textContent)), []);
  await home.click('.play-pick');
  await home.waitForSelector('body[data-play=start]');
  assert.equal(await home.textContent('#play-card .quiz-title'), 'Sample quick quiz');
  assert.equal(await home.locator('.play-left-out').count(), 0);
  assert.equal(new URL(home.url()).hash, '#local.quick-sample');
  assert.equal(await home.getAttribute('body', 'data-local'), 'yes');
  await home.goto(`${base}/`);
  await home.waitForSelector('#code');

  // ----- The host makes a room -----
  await home.click('#host-btn');
  const host = home; // the same tab: the host's room key lives in this browser
  await host.waitForSelector('#lobby:not([hidden])');
  await host.waitForSelector('#room-code:not([hidden])');
  const code = (await host.textContent('#room-code')).trim();
  assert.match(code, ROOM_CODE);
  const saved = await host.evaluate(() => JSON.parse(localStorage.getItem('proquiz.room')));
  assert.equal(saved.code, code);
  assert.match(saved.key, /^[\w-]{22}$/);
  assert.equal(await host.getAttribute('#open-display', 'href'), `/r/${code}/display`);
  assert.match(await host.textContent('#url'), new RegExp(`/r/${code}$`));
  assert.match(await host.textContent('#join-hint'), /type the code/);
  assert.match(await host.textContent('#tv-url'), new RegExp(`/r/${code}/display`));
  // Finding your way: My quizzes in the bar, and (nothing of the host's own yet) the welcome with its three ways.
  assert.equal(await host.getAttribute('#my-quizzes', 'href'), '/editor');
  assert.equal(await host.isVisible('#my-quizzes'), true);
  await host.waitForSelector('#welcome:not([hidden])');
  assert.deepEqual(await host.$$eval('#welcome a', (els) => els.map((el) => el.getAttribute('href'))), ['/editor?new', '/editor?ai', '/editor?import']);
  // Share the join link: the room's address and the room code in the words; Copy link gives the address alone.
  await host.waitForSelector('#join-share .share-row');
  const joinWords = () => host.$eval('#join-share a.share-whatsapp', (a) => decodeURIComponent(a.getAttribute('href').replace('https://wa.me/?text=', '')));
  assert.equal(await joinWords(), `Join my quiz on ProQuiz: ${base}/r/${code} (room code ${code})`);
  await hidden(host, '#join-share-hint'); // nothing about Wi-Fi on the website
  await contexts.home.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  await host.bringToFront();
  await host.click('#join-share .share-copy');
  await host.waitForFunction(() => document.querySelector('#join-share .share-copy').textContent === 'Copied');
  assert.equal(await host.evaluate(() => navigator.clipboard.readText()), `${base}/r/${code}`);
  // The TV link has its own smaller row.
  assert.deepEqual(await host.$$eval('#tv-share .btn', (els) => els.map((el) => el.textContent)), ['Copy TV link']);
  await host.click('#tv-share .share-copy');
  await host.waitForFunction(() => document.querySelector('#tv-share .share-copy').textContent === 'Copied');
  assert.equal(await host.evaluate(() => navigator.clipboard.readText()), `${base}/r/${code}/display`);
  assert.equal(await host.locator('#qr svg').count(), 1);
  assert.match(await host.textContent('#about-line'), /ProQuiz \d+\.\d+\.\d+/);
  // The laptop-only parts are gone: Quit, the tunnel, the new-version tick, own music. Branding stays (below).
  for (const sel of ['#quit-btn', '#join-mode-field', '#join-mode-hint', '#remote-state', '#update-check-setting', '#join-wait']) await hidden(host, sel);
  assert.equal(await host.$eval('#brand', (el) => el.hidden), false);
  await host.click('#group-sound > summary');
  await hidden(host, '#music-files');
  await host.click('#group-sound > summary');
  // The PIN tick stays (anyone with the code can open the phone page).
  await host.click('#group-remote > summary');
  assert.equal(await host.isVisible('#remote-pin-on'), true);
  await host.click('#group-remote > summary');
  // The quiz picker offers the built-in quizzes.
  await host.waitForSelector('#set-picker option[value=quick-sample]', { state: 'attached' });
  // One sample per kind of quiz: the pair in the page's language. Switching the lobby to Norsk shows the Norwegian
  // pair and, with nobody in the room yet, swaps the chosen sample for its Norwegian twin; and back again.
  const picks = () => host.$$eval('#set-picker option', (els) => els.map((el) => el.value));
  assert.deepEqual(await picks(), ['sample', 'quick-sample']);
  assert.equal(await host.inputValue('#set-picker'), 'sample');
  await host.click('label:has(> input[name=lang][value=no])');
  await host.waitForFunction(() => document.querySelector('#set-picker').value === 'eksempel' && document.querySelectorAll('#set-picker option').length === 2);
  assert.deepEqual(await picks(), ['eksempel', 'lynquiz']);
  await host.click('label:has(> input[name=lang][value=en])');
  await host.waitForFunction(() => document.querySelector('#set-picker').value === 'sample' && document.querySelectorAll('#set-picker option').length === 2);
  assert.deepEqual(await picks(), ['sample', 'quick-sample']);
  await host.evaluate(() => (document.querySelector('.host > .lobby').scrollTop = 0)); // the group clicks scrolled it
  await host.waitForFunction(() => document.querySelector('#tv-share .share-copy').textContent === 'Copy TV link'); // "Copied" has gone
  await shot(host, 'web-host-lobby');
  // The lobby on a phone: one row in the bar with My quizzes (no Keys, no Open TV screen), and the join card's
  // share buttons, the TV link's too, on screen and big enough.
  await host.setViewportSize({ width: 390, height: 844 });
  assert.ok((await host.evaluate(() => document.querySelector('.host-bar').offsetHeight)) < 80, 'the bar stays one row');
  assert.equal(await host.isVisible('#my-quizzes'), true);
  assert.equal(await host.isVisible('#help-btn'), false);
  assert.equal(await host.isVisible('#open-display'), false);
  assert.equal(await host.isVisible('#join-share .share-copy'), true);
  assert.equal(await host.isVisible('#tv-share .share-copy'), true);
  await host.waitForFunction(() => !/Open TV screen/.test(document.querySelector('#tv-url').textContent)).catch(() => {}); // the hint is redrawn a moment after the window changes size
  assert.doesNotMatch(await host.textContent('#tv-url'), /Open TV screen/, 'the hint does not point at a button that is not there');
  assert.deepEqual(await host.$$eval('#welcome a, #welcome button, .host-bar .btn, .join-card .btn', (els) => els.filter((el) => el.getClientRects().length && el.getBoundingClientRect().height < 48).map((el) => el.id || el.textContent)), []);
  assert.ok(await host.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'nothing wider than the window');
  await shot(host, 'web-host-lobby-phone');
  await host.evaluate(() => document.querySelector('#url').scrollIntoView({ block: 'start' }));
  await shot(host, 'web-host-lobby-phone-share');
  await host.setViewportSize({ width: 1366, height: 768 });
  await host.evaluate(() => (document.querySelector('.host > .lobby').scrollTop = 0));

  // ----- The TV and three phones join with the code -----
  const tv = await open(`/r/${code}/display`, { width: 1920, height: 1080 }, 'tv');
  await tv.waitForSelector('#lobby:not([hidden])');
  await tv.waitForFunction((c) => document.querySelector('#tv-code')?.textContent === c, code);
  assert.equal(await tv.isVisible('#tv-code-line'), true);
  await tv.mouse.click(5, 5);
  await shot(tv, 'web-tv-lobby');

  const phones = [];
  for (const [name, n] of [['Quizzy Rascals', 0], ['Blue Steel', 1], ['Lemon Heads', 3]]) {
    const p = await open(`/r/${code}`, { width: 390, height: 844 }, name);
    await p.waitForSelector('#join:not([hidden])');
    await p.fill('#name', name);
    await p.click(`#swatches label:nth-child(${n + 1})`);
    await p.click('#join-btn');
    await p.waitForSelector('#team:not([hidden])');
    phones.push(p);
  }
  const [red, blue] = phones;
  await host.waitForFunction(() => document.querySelectorAll('#teams li').length === 3);
  assert.equal(await host.locator('#teams .dot.on').count(), 3);
  assert.equal(await host.locator('#teams .elsewhere').count(), 0, 'no "elsewhere" tags on the website');
  await tv.waitForFunction(() => document.querySelectorAll('#teams li').length === 3);
  await host.evaluate(() => (document.querySelector('.host > .lobby').scrollTop = 0));
  await shot(host, 'web-host-teams');
  await shot(red, 'web-phone-joined');

  // ----- One board question of the sample quiz -----
  // The quiz's pictures and clips are in the room (web-plan.md §3): choosing a quiz sends them (the language switch
  // above chose the sample again), and Start checks them once more.
  const roomFiles = async () => (await (await fetch(`${base}/r/${code}/files`, { headers: { 'x-proquiz-key': saved.key } })).json()).files.map((f) => f.name).sort();
  assert.deepEqual(await roomFiles(), ['sample-flag-japan.svg', 'sample-mercury.svg', 'sample-twinkle.mp3']);
  await host.click('#start');
  await host.waitForSelector('.host-board');
  assert.deepEqual(await roomFiles(), ['sample-flag-japan.svg', 'sample-mercury.svg', 'sample-twinkle.mp3']);
  await hidden(host, '#media-progress');
  await tv.waitForSelector('.tv-board');
  await shot(tv, 'web-tv-board');
  await host.click('.host-board .col:nth-child(1) .tile:nth-of-type(2)'); // Capitals 200
  await tv.waitForSelector('.tv-q');
  assert.match(await host.textContent('.host-q .answer'), /Rome/);
  assert.doesNotMatch(await tv.textContent('body'), /Rome/);
  await host.keyboard.press('Space');
  await red.waitForSelector('.buzzer.live');
  await shot(red, 'web-phone-armed');
  await blue.click('.buzzer');
  await blue.waitForFunction(() => document.body.textContent.includes('You’re first!'));
  await host.waitForSelector('.btn-good');
  await tv.waitForTimeout(600);
  await shot(tv, 'web-tv-buzzed');
  await host.keyboard.press('y');
  await tv.waitForSelector('.tv-q .answer');
  assert.match(await tv.textContent('.tv-q .answer'), /Rome/);
  await tv.waitForTimeout(500);
  await shot(tv, 'web-tv-revealed');
  await shot(host, 'web-host-revealed');
  await shot(blue, 'web-phone-correct');

  // ----- A picture and a clip, both fetched by the TV from the room's file store -----
  await host.keyboard.press('Space');
  await host.waitForSelector('body[data-phase=board]');
  await host.click('.host-board .col:nth-child(1) .tile:nth-of-type(3)'); // Capitals 300: the flag
  await host.waitForSelector('.host-q .host-img img');
  await tv.waitForSelector('.tv-q img.q-img');
  assert.equal(await tv.getAttribute('.tv-q img.q-img', 'src'), `/r/${code}/files/sample-flag-japan.svg`);
  await tv.waitForFunction(() => {
    const im = document.querySelector('.tv-q img.q-img');
    return im?.complete && im.naturalWidth > 0; // really loaded, not a broken picture
  });
  await tv.waitForTimeout(450);
  await shot(tv, 'web-tv-picture');
  await shot(host, 'web-host-picture');
  await host.keyboard.press('r');
  await host.waitForSelector('body[data-phase=revealed]');
  await host.keyboard.press('Space');
  await host.waitForSelector('body[data-phase=board]');
  // The clip: the TV loaded it from the room while the board showed (its <audio> asks for pieces, Range → 206;
  // wrangler's log is the witness, since the page started loading before this step) and it plays.
  await tv.evaluate(async () => (window.__clip = await import('/js/clip.js')));
  await host.click('.host-board .col:nth-child(4) .tile:nth-of-type(2)'); // the sound clip
  await host.waitForSelector('body[data-phase=reading]');
  await tv.waitForSelector('.clip-viz.on');
  await tv.waitForFunction(() => window.__clip.clipTime()?.time > 0, null, { timeout: 8000 }); // the bytes came and decode
  const clipHits = dev.log().match(new RegExp(`GET /r/${code}/files/sample-twinkle\\.mp3 \\d+`, 'g')) ?? [];
  assert.ok(clipHits.some((hit) => hit.endsWith(' 206')), `the TV fetched the clip from the room by Range: ${JSON.stringify(clipHits)}`);
  await tv.waitForTimeout(500);
  await shot(tv, 'web-tv-clip');
  await host.keyboard.press('r');
  await host.waitForSelector('body[data-phase=revealed]');

  // ----- Back to the lobby, the Quick quiz -----
  await host.click('#menu-btn');
  await answerModal(host);
  await host.waitForSelector('#lobby:not([hidden])');
  await host.waitForSelector('#resume:not([hidden])');
  await host.click('#resume-no');
  await host.waitForSelector('#resume[hidden]', { state: 'attached' });
  await host.selectOption('#set-picker', 'quick-sample');
  await host.waitForSelector('body[data-mode=quick]', { state: 'attached' });
  assert.equal(await host.evaluate(() => localStorage.getItem('proquiz.lastSet')), 'quick-sample');
  for (const [p, name] of [[red, 'Alex'], [blue, 'Mira'], [phones[2], 'Jonas']]) {
    await p.waitForSelector('#join:not([hidden])');
    await p.fill('#name', name);
    await p.click('#join-btn');
    await p.waitForSelector('#team:not([hidden])');
  }
  await host.waitForFunction(() => document.querySelectorAll('#teams li').length === 3);
  await shot(host, 'web-host-quick-lobby');
  await host.click('#start');
  await phase(host, 'section');
  await host.keyboard.press(' ');
  await phase(host, 'ready');
  await phase(host, 'open'); // after the read time
  await tv.waitForSelector('.quick-opts');
  await red.waitForSelector('.choice');
  await shot(tv, 'web-tv-quick-open');
  await shot(red, 'web-phone-quick-open');
  await red.click('.choice:nth-child(1)'); // Mercury is right
  await red.waitForSelector('.locked-shape');
  await blue.click('.choice:nth-child(3)');
  await phones[2].click('.choice:nth-child(1)');
  await phase(host, 'result');
  await tv.waitForSelector('.quick-bars');
  assert.match(await tv.textContent('.quick-verdict'), /2 of 3 got it right/);
  await tv.waitForTimeout(800);
  await shot(tv, 'web-tv-quick-result');
  await shot(red, 'web-phone-quick-result');

  // ----- The host page refreshed in the middle of the game: its key reopens the same room -----
  await host.reload();
  await host.waitForSelector('#game:not([hidden])');
  await phase(host, 'result');
  assert.equal((await host.evaluate(() => JSON.parse(localStorage.getItem('proquiz.room')).code)), code);
  await shot(host, 'web-host-refreshed');
  // And a stranger's browser can't be the host of this room: a fresh context has no key, so it makes its own room.
  // (Its sockets are counted and can be "frozen" for the watchdog step near the end: a socket that still says it
  // is open but never hears anything again, which is what a phone leaves behind after a trip to another app.)
  const other = await open('/host', { width: 1366, height: 768 }, 'other-host', {
    init: () => {
      const Real = window.WebSocket;
      window.__sockets = [];
      window.__pings = 0;
      window.WebSocket = class extends Real {
        constructor(...args) {
          super(...args);
          window.__sockets.push(this);
        }
        set onmessage(fn) {
          super.onmessage = fn && ((e) => {
            if (this.__frozen) return;
            if (String(e.data).startsWith('{"type":"ping"')) window.__pings += 1;
            fn(e);
          });
        }
        set onclose(fn) {
          super.onclose = fn && ((e) => this.__frozen || fn(e));
        }
        send(data) {
          if (!this.__frozen) super.send(data);
        }
      };
    },
  });
  await other.waitForSelector('#room-code:not([hidden])');
  const otherCode = (await other.textContent('#room-code')).trim();
  assert.notEqual(otherCode, code);
  await other.waitForSelector('#lobby:not([hidden])');

  // ----- The room restarts in the middle of the game (a deploy does this): the game comes back from the browser -----
  // The scores as they are now, to compare after. The host's browser is held offline through the restart, so the
  // TV and the phones reconnect first and see "nobody is hosting this room yet" (web-plan.md §5).
  const scoresBefore = await host.$$eval('.quick-side .score-row', (rows) => rows.map((r) => [r.querySelector('.name-text').textContent, r.querySelector('.pts').lastChild.textContent.replace(/\s/g, '')]));
  assert.ok(scoresBefore.some(([, pts]) => pts !== '0'), `some points before the restart: ${JSON.stringify(scoresBefore)}`);
  const autosave = await host.evaluate(async () => (await (await import('/js/quizapi.js')).store.autosave()));
  assert.equal(autosave?.v, 1);
  assert.equal(autosave.state.phase, 'result');
  assert.equal(autosave.state.teams.length, 3, 'the room sent the game to the browser as it was played');
  restarting = true;
  await contexts.home.setOffline(true);
  await dev.stop();
  dev = await startWebDev({ vars: devVars });
  await tv.waitForSelector('#no-host:not([hidden])', { timeout: 30_000 });
  await red.waitForSelector('#no-host:not([hidden])', { timeout: 30_000 });
  assert.match(await red.textContent('#no-host h1'), /Nobody is hosting this room yet/);
  await shot(tv, 'web-room-no-host-tv');
  await shot(red, 'web-room-no-host-phone');
  await contexts.home.setOffline(false);
  // The host page reconnects, finds a fresh lobby and sends the autosave back: the familiar offer.
  await host.waitForSelector('#resume:not([hidden])', { timeout: 30_000 });
  restarting = false;
  assert.match(await host.textContent('#resume-text'), /^Sample quick quiz \(quick quiz\), saved at [\d:. APM]+\. 1 of \d+ questions played\.$/);
  assert.deepEqual(await host.$$eval('#resume-teams li', (els) => els.map((el) => el.querySelector(':scope > span:last-of-type').textContent)), ['Alex', 'Mira', 'Jonas']);
  await tv.waitForSelector('#no-host[hidden]', { state: 'attached' });
  await red.waitForSelector('#no-host[hidden]', { state: 'attached' });
  await tv.waitForSelector('#lobby:not([hidden])');
  await host.evaluate(() => (document.querySelector('.host > .lobby').scrollTop = 0));
  await shot(host, 'web-resume-offer');
  await shot(red, 'web-resume-phone-waiting');
  await host.click('#resume-yes');
  await phase(host, 'result');
  await host.waitForFunction(() => document.querySelectorAll('.quick-side .score-row').length === 3);
  const scoresAfter = await host.$$eval('.quick-side .score-row', (rows) => rows.map((r) => [r.querySelector('.name-text').textContent, r.querySelector('.pts').lastChild.textContent.replace(/\s/g, '')]));
  assert.deepEqual(scoresAfter, scoresBefore, 'the scores are back');
  await tv.waitForSelector('.quick-bars');
  for (const [p, name] of [[red, 'Alex'], [blue, 'Mira'], [phones[2], 'Jonas']]) {
    await p.waitForSelector('#team:not([hidden])');
    await p.waitForFunction((n) => document.querySelector('#me')?.textContent.includes(n), name);
  }
  await host.waitForFunction(() => document.querySelectorAll('.quick-side .dot.on').length === 3, null, { timeout: 15_000 }); // every phone back in its team
  await red.waitForFunction((pts) => document.querySelector('#score')?.textContent.replace(/\s/g, '').includes(pts), scoresBefore.find(([n]) => n === 'Alex')[1]);
  await tv.waitForTimeout(800);
  await shot(tv, 'web-resume-tv');
  await shot(host, 'web-resume-host');
  await shot(red, 'web-resume-phone');

  // ----- The editor keeps the quizzes in this browser (web-plan.md §2) -----
  await host.click('#menu-btn');
  await answerModal(host);
  await host.waitForSelector('#lobby:not([hidden])');
  await host.waitForSelector('#resume:not([hidden])');
  await host.click('#resume-no');
  await host.waitForSelector('#resume[hidden]', { state: 'attached' });
  assert.equal(await host.evaluate(async () => (await (await import('/js/quizapi.js')).store.autosave())), null, 'Start a new game forgets the saved game');

  // ----- The PIN: hosted wording, shown on the host screen, never on the TV, asked of a phone -----
  await host.click('#group-remote > summary');
  assert.equal(await host.textContent('#remote-pin-label'), 'Ask players for a PIN');
  assert.match(await host.textContent('#remote-pin-hint'), /Anyone with the room code/);
  await host.check('#remote-pin-on');
  await host.waitForSelector('#remote-pin-row:not([hidden])');
  const pin = (await host.textContent('#remote-pin-show')).match(/PIN: (\d{4})/)[1];
  await host.waitForFunction((p) => document.querySelector('#remote-pin')?.textContent.includes(p), pin); // the join card shows it
  // …and the words for sharing the join link end with it (the TV link's words never have it: its row has no PIN at all).
  await host.waitForFunction((p) => decodeURIComponent(document.querySelector('#join-share a.share-whatsapp').href).endsWith(`PIN: ${p}`), pin);
  assert.equal(await joinWords(), `Join my quiz on ProQuiz: ${base}/r/${code} (room code ${code}) PIN: ${pin}`);
  assert.match(await host.textContent('#remote-status'), new RegExp(`PIN: ${pin}`));
  await host.evaluate(() => (document.querySelector('.host > .lobby').scrollTop = 0));
  await shot(host, 'web-pin-host');
  await tv.waitForSelector('#lobby:not([hidden])');
  await tv.waitForFunction(() => document.querySelectorAll('#teams li').length === 0);
  assert.doesNotMatch(await tv.evaluate(() => document.body.innerText), new RegExp(pin), 'the TV never shows the PIN');
  await hidden(tv, '#remote-pin');
  await shot(tv, 'web-pin-tv');
  const pinPhone = await open(`/r/${code}`, { width: 390, height: 844 }, 'pin-phone');
  await pinPhone.waitForSelector('#join:not([hidden])');
  await pinPhone.waitForSelector('#pin-field:not([hidden])');
  await pinPhone.fill('#name', 'Gate Crashers');
  await pinPhone.click('#swatches label:nth-child(5)');
  await pinPhone.fill('#pin', '0000');
  await shot(pinPhone, 'web-pin-phone');
  await pinPhone.click('#join-btn');
  await pinPhone.waitForFunction(() => document.querySelector('#join-error')?.textContent.includes('Wrong PIN'));
  await shot(pinPhone, 'web-pin-wrong');
  await pinPhone.fill('#pin', pin);
  await pinPhone.click('#join-btn');
  await pinPhone.waitForSelector('#team:not([hidden])');
  await host.waitForFunction(() => document.querySelectorAll('#teams li').length === 1);
  await host.uncheck('#remote-pin-on');
  await host.waitForSelector('#remote-pin-row[hidden]', { state: 'attached' });
  await host.click('#group-remote > summary');
  await host.click('#teams li .remove');
  await answerModal(host);
  await host.waitForFunction(() => document.querySelectorAll('#teams li').length === 0);
  await pinPhone.close();
  // The editor links are back in the picker, and no backup reminder yet (nothing of the host's own).
  assert.equal(await host.isVisible('#new-set'), true);
  assert.equal(await host.isVisible('#edit-set'), true);
  await hidden(host, '#backup');
  const ed = await open('/editor', { width: 1366, height: 768 }, 'editor', { context: 'home' }); // the same browser as the host: the same IndexedDB
  // Nothing of the host's own yet: the three ways to make a quiz, with the samples in the list.
  await ed.waitForSelector('.ed-welcome');
  assert.equal(await ed.locator('.ed-welcome-card').count(), 3);
  assert.equal(await ed.locator('.ed-note').count(), 0);
  await shot(ed, 'web-editor-welcome');
  await ed.click('#quiz-list .ed-item:has-text("Sample quiz")');
  await ed.waitForSelector('.ed-note'); // the built-in sample is read-only
  assert.equal(await ed.locator('#quiz-list .ed-row').count(), 2, 'the two samples of the page language');
  await hidden(ed, '#backup');
  await shot(ed, 'web-editor-sample');
  // A new quiz: its answer picture is a small SVG, kept as it is and named after its content like on the laptop.
  await ed.click('#new-quiz');
  await ed.click('.ed-kind-modal[open] .ed-kind-board');
  await ed.waitForSelector('.ed-name input:not([disabled])');
  const ownId = await ed.evaluate(() => location.hash.slice(1));
  assert.match(ownId, /^my-quiz-[0-9a-f]{6}$/);
  await ed.fill('.ed-name input', 'Nettquiz');
  await ed.click('.ed-col:nth-child(1) .ed-tile:nth-of-type(1)');
  await ed.waitForSelector('#q-dialog[open]');
  await ed.fill('#q-form textarea', 'Which planet is this?');
  await ed.fill('#q-form input[name=answer]', 'Mercury');
  // ----- Find a free picture and Find a song clip: the search runs in this browser's room (web-plan.md §4) -----
  assert.equal(await ed.locator('#q-form .ed-pic-search').count(), 2, 'Find a free picture for the question and the answer picture');
  assert.equal(await ed.locator('#q-form .ed-song-search').count(), 1, 'Find a song clip in the clip field');
  fake.calls.length = 0;
  await ed.locator('#q-form .ed-pic-search').nth(0).click();
  await ed.waitForSelector('#pic-dialog[open]');
  assert.equal(await ed.inputValue('#pic-query'), 'Which planet is this');
  await ed.fill('#pic-query', 'eiffel tower');
  await ed.press('#pic-query', 'Enter');
  await ed.waitForSelector('#pic-dialog[open] .pic-tile');
  await ed.waitForFunction(() => document.querySelectorAll('#pic-dialog .pic-tile').length === 12);
  await picsLoaded(ed, '#pic-dialog .pic-thumb img');
  assert.match(await ed.textContent('#pic-dialog .pic-tile:nth-child(1) .pic-cap'), /Ann Lee/);
  assert.equal(fake.searches().length, 1, 'one search went to the pretend Openverse, through the room');
  await shot(ed, 'web-editor-search-pictures');
  await ed.click('#pic-dialog .pic-tile:nth-child(1)');
  await ed.waitForSelector('#pic-dialog .pic-preview');
  await picsLoaded(ed, '#pic-dialog .pic-preview-img img');
  assert.match(await ed.textContent('#pic-dialog .pic-preview-info h3'), /Eiffel Tower at dusk/);
  await ed.click('#pic-dialog .pic-use');
  await ed.waitForSelector('#pic-dialog:not([open])', { state: 'attached' });
  await ed.waitForSelector('#q-form .ed-media .ed-credit');
  assert.equal(await ed.textContent('#q-form .ed-credit'), 'Picture: Ann Lee · CC BY 2.0 · Openverse');
  await ed.waitForSelector('#q-form .ed-media img[src^="blob:"]');
  await picsLoaded(ed, '#q-form .ed-media img');
  assert.deepEqual(await ed.$eval('#q-form .ed-media img', (im) => [im.naturalWidth, im.naturalHeight]), [640, 480]); // small enough: kept as it came
  assert.ok(fake.calls.some((c) => c === 'https://live.staticflickr.com/test/1.jpg'), 'the room downloaded the original');
  await shot(ed, 'web-editor-search-picked');
  // A song clip for the same question.
  await ed.click('#q-form .ed-song-search');
  await ed.waitForSelector('#song-dialog[open]');
  assert.equal(await ed.inputValue('#song-query'), 'Mercury');
  await ed.fill('#song-query', 'dancing queen');
  await ed.press('#song-query', 'Enter');
  await ed.waitForSelector('#song-dialog[open] .song-row');
  await ed.waitForFunction(() => document.querySelectorAll('#song-dialog .song-row').length === 10);
  await picsLoaded(ed, '#song-dialog .song-cover');
  assert.match(await ed.textContent('#song-dialog .song-row:nth-child(1)'), /Dancing Queen[\s\S]*ABBA · ABBA Gold/);
  await shot(ed, 'web-editor-search-songs');
  await ed.click('#song-dialog .song-row:nth-child(1) .song-use');
  await ed.waitForSelector('#song-dialog:not([open])', { state: 'attached' });
  await ed.waitForFunction(() => document.querySelectorAll('#q-form .ed-credit').length === 2);
  assert.equal(await ed.textContent('#q-form .ed-media:has(audio) .ed-credit'), 'Song: Dancing Queen – ABBA · Deezer');
  assert.equal(await ed.getAttribute('#q-form .ed-media:has(audio) .ed-credit a', 'href'), `https://www.deezer.com/track/${SONGS[0].id}`);
  await ed.waitForSelector('#q-form .ed-trim-track');
  await ed.waitForFunction(() => /\(\d:\d\d(\.\d)?\)/.test(document.querySelector('#q-form .ed-trim-times')?.textContent ?? '')); // the clip's length is known: "The whole clip (0:06.7)"
  await shot(ed, 'web-editor-search-song-picked');
  const mercury = readFileSync(join(root, 'sets/files/sample-mercury.svg'));
  const mercuryName = `${createHash('sha256').update(mercury).digest('hex').slice(0, 16)}.svg`;
  await ed.locator('#q-form input[type=file]').nth(1).setInputFiles(join(root, 'sets/files/sample-mercury.svg'));
  await ed.waitForSelector('#q-form .ed-media img[src^="blob:"]');
  await ed.click('#q-form .ed-dialog-close');
  // What the store has (the editor saves 600 ms after a change).
  const stored = (id) => ed.evaluate(async (id) => (await (await import('/js/quizapi.js')).store.get(id))?.set, id);
  const storedFile = (name) => ed.evaluate(async (name) => {
    const blob = await (await import('/js/quizapi.js')).store.fileBlob(name);
    return blob ? { size: blob.size, type: blob.type } : null;
  }, name);
  const settled = async (id, check) => {
    for (let n = 0; n < 60; n++) {
      const set = await stored(id);
      if (set && check(set)) return set;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`the store never had the change in ${id}`);
  };
  let own = await settled(ownId, (set) => set.categories[0].questions[0].answerImage);
  assert.equal(own.categories[0].questions[0].answerImage, mercuryName);
  assert.deepEqual(await storedFile(mercuryName), { size: mercury.length, type: 'image/svg+xml' });
  // The found picture and clip are stored under their content's names, with their credits on the quiz.
  const foundPic = own.categories[0].questions[0].image;
  const foundSong = own.categories[0].questions[0].audio;
  assert.equal(foundPic, `${createHash('sha256').update(drawn[1]).digest('hex').slice(0, 16)}.png`);
  assert.equal(foundSong, `${createHash('sha256').update(CLIP).digest('hex').slice(0, 16)}.mp3`);
  assert.deepEqual(await storedFile(foundPic), { size: drawn[1].length, type: 'image/png' });
  assert.deepEqual(await storedFile(foundSong), { size: CLIP.length, type: 'audio/mpeg' });
  assert.deepEqual(own.credits[foundPic], { title: 'Eiffel Tower at dusk', author: 'Ann Lee', license: 'CC BY 2.0', licenseUrl: 'https://creativecommons.org/licenses/by/2.0/', source: 'openverse', sourceUrl: 'https://www.flickr.com/photos/test/1' });
  assert.deepEqual(own.credits[foundSong], { title: 'Dancing Queen', author: 'ABBA', source: 'deezer', sourceUrl: `https://www.deezer.com/track/${SONGS[0].id}` });
  // About the quiz: a description, and the size line of the website.
  if (!(await ed.$('.ed-about-fold[open]'))) await ed.click('.ed-about-fold > summary');
  await ed.fill('.ed-about textarea[name=description]', 'Laget på nettsiden');
  await ed.waitForFunction(() => /^Pictures and clips: 0(\.\d)? MB of 48 MB$/.test(document.querySelector('.ed-media-size')?.textContent ?? ''));
  assert.match(await ed.textContent('.ed-fold-status'), /Pictures and clips: 0(\.\d)? MB of 48 MB/);
  assert.equal(await ed.locator('.ed-about .ed-pic-search').count(), 1, 'Find a free picture for the cover too');
  own = await settled(ownId, (set) => set.description === 'Laget på nettsiden');
  await shot(ed, 'web-editor-quiz');
  // The backup reminder: the host has a quiz of their own now and never exported anything. In the lobby too: the
  // editor's changes reach the host page through BroadcastChannel.
  await ed.waitForSelector('#backup:not([hidden])');
  assert.match(await ed.textContent('#backup-title'), /^Save a backup of your quizzes$/);
  assert.match(await ed.textContent('#backup-note'), /live only in this browser/);
  await host.waitForSelector('#backup:not([hidden])');
  await host.waitForFunction((id) => [...document.querySelectorAll('#set-picker option')].some((o) => o.value === id), ownId);
  await host.evaluate(() => (document.querySelector('.host > .lobby').scrollTop = 0));
  await shot(host, 'web-host-backup');

  // A quiz exported by the laptop version (test/fixtures): its cover, pictures and clip come along.
  const fixture = JSON.parse(readFileSync(join(root, 'test/fixtures/laptop-export.proquiz.json'), 'utf8'));
  await ed.setInputFiles('#import-file', join(root, 'test/fixtures/laptop-export.proquiz.json'));
  await ed.waitForFunction(() => document.querySelector('.ed-name input')?.value === 'Fra laptopen');
  const importedId = await ed.evaluate(() => location.hash.slice(1));
  assert.match(importedId, /^fra-laptopen-[0-9a-f]{6}$/);
  const imported = await stored(importedId);
  assert.equal(imported.cover, 'sample-mercury.svg');
  assert.equal(imported.description, fixture.set.description);
  assert.deepEqual(await storedFile('sample-twinkle.mp3'), { size: Buffer.from(fixture.files['sample-twinkle.mp3'], 'base64').length, type: 'audio/mpeg' });
  await ed.waitForSelector('#quiz-list .ed-item.with-cover img.ed-item-thumb[src^="blob:"]');
  await ed.waitForFunction(() => {
    const im = document.querySelector('#quiz-list .ed-item.with-cover img.ed-item-thumb');
    return im?.complete && im.naturalWidth > 0; // the cover really shows from the browser store
  });
  // A big photo (3000 × 1500, drawn here) for its first question is shrunk to 1920 px and saved as a JPEG before it
  // is named and stored (decision 4).
  await ed.click('.ed-col:nth-child(1) .ed-tile:nth-of-type(1)'); // Capitals 100
  await ed.waitForSelector('#q-dialog[open]');
  const bigPng = Buffer.from(
    await ed.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 3000;
      c.height = 1500;
      const g = c.getContext('2d');
      const grad = g.createLinearGradient(0, 0, 3000, 1500);
      grad.addColorStop(0, '#c0392b');
      grad.addColorStop(1, '#2980b9');
      g.fillStyle = grad;
      g.fillRect(0, 0, 3000, 1500);
      g.fillStyle = '#fff';
      g.font = 'bold 320px sans-serif';
      g.fillText('OSLO', 850, 860);
      return c.toDataURL('image/png').split(',')[1];
    }),
    'base64',
  );
  await ed.locator('#q-form input[type=file]').nth(0).setInputFiles({ name: 'oslo.png', mimeType: 'image/png', buffer: bigPng });
  await ed.waitForSelector('#q-form .ed-media img[src^="blob:"]');
  await ed.waitForFunction(() => {
    const im = document.querySelector('#q-form .ed-media img');
    return im?.complete && im.naturalWidth > 0;
  });
  assert.deepEqual(await ed.$eval('#q-form .ed-media img', (im) => [im.naturalWidth, im.naturalHeight]), [1920, 960]);
  await shot(ed, 'web-editor-picture');
  await ed.click('#q-form .ed-dialog-close');
  const withPicture = await settled(importedId, (set) => set.categories[0].questions[0].image);
  const jpg = withPicture.categories[0].questions[0].image;
  assert.match(jpg, /^[0-9a-f]{16}\.jpg$/);
  const jpgFile = await storedFile(jpg);
  assert.equal(jpgFile.type, 'image/jpeg');
  assert.ok(jpgFile.size > 5000 && jpgFile.size < bigPng.length / 4, `the stored picture is much smaller: ${jpgFile.size} of ${bigPng.length}`);
  await ed.waitForFunction(() => /^Pictures and clips: 0\.\d MB of 48 MB$/.test(document.querySelector('.ed-media-size')?.textContent ?? ''));
  await shot(ed, 'web-editor-imported');

  // ----- Share a quiz as a link: on the website the link points at this site -----
  await contexts.home.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  await ed.bringToFront();
  await ed.click('.ed-head .ed-share');
  await ed.waitForSelector('#share-dialog[open] .share-row');
  // ----- Make a short link (shortlink-plan.md Step 4): the quiz with its cover, pictures and clip goes to the
  // website when the button is pressed, never when the window opens -----
  const shareAsked = [];
  const noteShare = (r) => /^\/(api\/share|q\/)/.test(new URL(r.url()).pathname) && shareAsked.push(`${r.method()} ${new URL(r.url()).pathname}`);
  ed.on('request', noteShare);
  assert.equal(await ed.textContent('#share-form .share-make'), 'Make a short link');
  assert.equal(await ed.textContent('#share-form .share-rules'), 'Only share what you have the right to share. Report a quiz that breaks the rules');
  assert.equal(await ed.textContent('#share-form .share-stored'), 'When you make the link, the quiz is kept on the ProQuiz website for 90 days, and longer each time someone opens it');
  assert.equal(await ed.isVisible('#share-form .share-long'), false);
  assert.doesNotMatch(await ed.textContent('#share-form'), /The link opens on/); // only the laptop says where
  await shot(ed, 'web-editor-share');
  const sharedSet = await stored(importedId);
  const sharedNames = usedFiles(sharedSet);
  assert.ok(sharedNames.some((n) => /\.mp3$/.test(n)) && sharedNames.some((n) => /\.(png|jpg|svg)$/.test(n)), `a picture and a clip: ${sharedNames}`);
  assert.deepEqual(shareAsked, []);
  await ed.click('#share-form .share-make');
  await ed.waitForSelector('#share-form .share-address');
  const madeCode = (await ed.textContent('#share-form .share-address')).split('/q/')[1];
  assert.match(madeCode, SHARE_CODE);
  assert.equal(await ed.textContent('#share-form .share-address'), `${base.replace('http://', '')}/q/${madeCode}`);
  assert.deepEqual(shareAsked.map((a) => a.split(' ')[0]).sort(), ['POST', ...sharedNames.map(() => 'PUT')]);
  assert.match(await ed.textContent('#share-form .share-kept'), /^Kept until \d{1,2} \w+ 20\d\d, and longer when someone opens it$/);
  assert.equal(await ed.locator('#share-form .share-short .share-note').count(), 0);
  await ed.click('#share-form .share-short .share-copy');
  await ed.waitForFunction(() => document.querySelector('#share-form .share-short .share-copy').textContent === 'Copied');
  const madeLink = await ed.evaluate(() => navigator.clipboard.readText());
  assert.equal(madeLink, `${base}/q/${madeCode}`);
  await ed.mouse.move(0, 0);
  await shot(ed, 'web-editor-share-short');
  // What the website keeps: the same quiz, every file there under its content's name (this quiz came from a file
  // with the samples' own names, so they were renamed in the copy). The host's own quiz is as it was.
  const keptMade = await (await fetch(`${base}/q/${madeCode}/quiz.json`)).json();
  assert.equal(keptMade.set.title, sharedSet.title);
  assert.equal(keptMade.media.length, sharedNames.length);
  assert.ok(keptMade.media.every((f) => SHARE_FILE.test(f.name)), JSON.stringify(keptMade.media));
  assert.deepEqual([...usedFiles(keptMade.set)].sort(), keptMade.media.map((f) => f.name).sort());
  assert.deepEqual(await stored(importedId), sharedSet);
  for (const f of keptMade.media) assert.equal(Number((await fetch(`${base}/q/${madeCode}/files/${f.name}`, { method: 'HEAD' })).headers.get('content-length') ?? f.size), f.size);
  // Somebody else's browser opens the link: the quiz with its cover. They paste the same address under Import in
  // their editor, and get the quiz with every picture and the clip.
  const fresh = await open(`/q/${madeCode}`, { width: 1366, height: 768 }, 'made link', { context: 'made friend' });
  await fresh.waitForSelector('#quiz-card .quiz-add');
  assert.equal(await fresh.textContent('#quiz-card .quiz-title'), sharedSet.title);
  await picsLoaded(fresh, '#quiz-card .quiz-cover');
  await shot(fresh, 'web-short-made-open');
  await fresh.goto(`${base}/editor?import`);
  await fresh.waitForSelector('#import-dialog[open]');
  await fresh.fill('#import-form textarea[name=link]', madeLink);
  await shot(fresh, 'web-editor-import-short');
  await fresh.click('#import-form .import-add');
  await fresh.waitForFunction((title) => document.querySelector('.ed-name input')?.value === title, sharedSet.title);
  assert.equal(await fresh.$('#import-dialog[open]'), null);
  const theirs = await fresh.evaluate(async () => {
    const { store } = await import('/js/quizapi.js');
    const { usedFiles } = await import('/lib/validate.js');
    const { set } = await store.get(location.hash.slice(1));
    const names = usedFiles(set);
    return { title: set.title, names, sizes: await Promise.all(names.map(async (n) => (await store.fileBlob(n))?.size ?? 0)) };
  });
  assert.deepEqual([...theirs.names].sort(), keptMade.media.map((f) => f.name).sort());
  assert.deepEqual(theirs.sizes, theirs.names.map((n) => keptMade.media.find((f) => f.name === n).size), 'every file came along whole');
  await shot(fresh, 'web-editor-imported-short');
  // Stop sharing this link: ProQuiz's own question, then the link is gone at once and says "expired" to others.
  await ed.bringToFront();
  await ed.click('#share-form .share-stop');
  await ed.waitForSelector('dialog.pq-modal[open]');
  assert.match(await ed.textContent('dialog.pq-modal[open]'), /Stop sharing this link\?[\s\S]*The link stops working at once/);
  await shot(ed, 'web-editor-share-stop');
  await answerModal(ed);
  await ed.waitForSelector('#share-form .share-make');
  assert.equal(await ed.textContent('#share-form .share-stopped'), 'The link no longer works');
  ed.off('request', noteShare);
  const madeGoneFrom = errors.length;
  await fresh.goto(`${base}/q/${madeCode}`);
  await fresh.waitForSelector('#quiz-card .quiz-gone');
  assert.equal(await fresh.textContent('#quiz-card h2'), 'This link has expired');
  assert.deepEqual(errors.splice(madeGoneFrom).filter((e) => !/^made link: Failed to load resource: the server responded with a status of 404/.test(e)), []);
  await fresh.close();
  // A big photo that got into this browser without being shrunk (a quiz file may bring one): the link gets a
  // smaller copy (1920 px, a JPEG), and the browser's own file stays as it is.
  const bigShare = await ed.evaluate(async () => {
    const { store } = await import('/js/quizapi.js');
    const { makeShort, removeShort } = await import('/js/shortshare.js');
    const c = document.createElement('canvas');
    c.width = 2600;
    c.height = 1300;
    const g = c.getContext('2d');
    for (let x = 0; x < 2600; x += 20) {
      g.fillStyle = `hsl(${x % 360} 80% 50%)`;
      g.fillRect(x, 0, 20, 1300);
    }
    const png = await new Promise((r) => c.toBlob(r, 'image/png'));
    const { name } = await store.addFile('big.png', png);
    const set = { v: 1, kind: 'quick', title: 'Big photo', sections: [{ name: 'Only', seconds: 8, questions: [{ question: 'What is this?', options: ['Stripes', 'Dots'], correct: 0, image: name }] }] };
    const steps = [];
    const made = await makeShort(set, { fileBlob: (n) => store.fileBlob(n), onProgress: (p) => steps.push(`${p.step} ${p.done}/${p.total}`) });
    const got = await (await fetch(`/q/${made.code}/quiz.json`)).json();
    const bmp = await createImageBitmap(await (await fetch(`/q/${made.code}/files/${got.media[0].name}`)).blob());
    await removeShort(made.code, made.key);
    return { name, size: png.size, steps, sent: got.media[0], image: got.set.sections[0].questions[0].image, width: bmp.width, mine: (await store.fileBlob(name)).size, after: (await fetch(`/q/${made.code}/quiz.json`)).status };
  });
  assert.match(bigShare.name, /\.png$/);
  assert.match(bigShare.sent.name, /^[0-9a-f]{16}\.jpg$/);
  assert.equal(bigShare.image, bigShare.sent.name);
  assert.equal(bigShare.width, 1920);
  assert.equal(bigShare.mine, bigShare.size);
  assert.deepEqual(bigShare.steps, ['files 0/1', 'files 1/1', 'send 0/1', 'send 1/1']);
  assert.equal(bigShare.after, 404);
  assert.deepEqual(errors.splice(madeGoneFrom).filter((e) => !/Failed to load resource: the server responded with a status of 404/.test(e)), []);
  // Other ways: the long link, a text-only copy.
  await ed.click('#share-form .share-other summary');
  await ed.waitForSelector('#share-form .share-long .share-row');
  assert.match(await ed.textContent('#share-form .share-long .share-note'), /text-only copy[\s\S]*\(3\):/);
  assert.equal(await ed.locator('#share-form .share-native').count(), 0); // no share sheet in this browser
  await ed.click('#share-form .share-long .share-copy');
  await ed.waitForFunction(() => document.querySelector('#share-form .share-long .share-copy').textContent === 'Copied');
  const quizLink = await ed.evaluate(() => navigator.clipboard.readText());
  assert.ok(quizLink.startsWith(`${base}/quiz#d1.`), quizLink.slice(0, 60));
  await shot(ed, 'web-editor-share-other');
  await ed.click('#share-form .ed-dialog-actions button');
  assert.equal(await ed.evaluate(async () => (await import('/js/quizapi.js')).store.lastExport()), null, 'opening Share is no backup');
  // The unfinished quiz as a link too (for the page's "needs fixing" line below).
  const draftLink = await ed.evaluate(async (id) => {
    const { encodeShare, shareUrl } = await import('/lib/sharelink.js');
    const { set } = await (await import('/js/quizapi.js')).store.get(id);
    return shareUrl(location.origin, (await encodeShare(set)).fragment);
  }, ownId);

  // ----- The "You got a quiz" page: somebody else's browser opens the link -----
  const got = await open(quizLink.slice(base.length), { width: 1366, height: 768 }, 'quiz link', { context: 'friend' });
  await got.waitForSelector('#quiz-card .quiz-add');
  assert.equal(await got.textContent('#quiz-card h1'), 'You got a quiz');
  assert.equal(await got.textContent('#quiz-card .quiz-title'), 'Fra laptopen');
  assert.match(await got.textContent('#quiz-card .quiz-meta'), /^Board quiz · \d+ questions$/);
  assert.equal(await got.textContent('#quiz-card .quiz-desc'), fixture.set.description.split('\n')[0]);
  assert.match(await got.textContent('#quiz-card .quiz-names'), /Capitals · Movies · Science/);
  assert.equal(await got.textContent('#quiz-card .quiz-no-media'), 'It came without pictures and clips. Questions that had one: 3');
  assert.equal(await got.locator('#quiz-card .quiz-fix').count(), 0);
  assert.match(await got.textContent('#quiz-card .quiz-laptop'), /paste it under Import there/);
  assert.equal(await got.locator('#quiz-card .quiz-play').count(), 0); // a board quiz can't be played alone
  const smallOnQuiz = (page) => page.$$eval('.home-main .btn, .home-main a', (els) => els.filter((el) => el.getBoundingClientRect().height < 48 || el.getBoundingClientRect().width < 48).map((el) => el.textContent));
  assert.deepEqual(await smallOnQuiz(got), [], '48px targets on the quiz page');
  await shot(got, 'web-quiz-link');
  // Norwegian, and remembered like on the front page.
  await got.click('#lang-no');
  assert.equal(await got.textContent('#quiz-card h1'), 'Du har fått en quiz');
  await got.click('#lang-en');
  // Add: the quiz is in this browser's quizzes, and the link is out of the address (a reload adds nothing more).
  const friendQuizzes = () => got.evaluate(async () => (await (await import('/js/store-browser.js')).createBrowserStore().list()).filter((q) => !q.builtIn).map((q) => q.title));
  assert.deepEqual(await friendQuizzes(), []);
  await got.click('#quiz-card .quiz-add');
  await got.waitForSelector('#quiz-card .quiz-host');
  assert.match(await got.textContent('#quiz-card h1'), /Added to your quizzes/);
  assert.equal(await got.evaluate(() => location.hash), '');
  assert.deepEqual(await friendQuizzes(), ['Fra laptopen']);
  const friendId = (await got.getAttribute('#quiz-card .quiz-edit', 'href')).replace('/editor#', '');
  assert.match(friendId, /^fra-laptopen-[0-9a-f]{6}$/);
  const friendSet = await got.evaluate(async (id) => (await (await import('/js/store-browser.js')).createBrowserStore().get(id)).set, friendId);
  assert.equal(friendSet.categories[0].questions[0].image, undefined, 'no pictures come through a link');
  assert.equal(friendSet.cover, undefined);
  assert.deepEqual(await smallOnQuiz(got), []);
  await shot(got, 'web-quiz-link-added');
  // Host a game with it: the host page opens a room with the quiz chosen.
  await got.click('#quiz-card .quiz-host');
  await got.waitForSelector('#lobby:not([hidden])');
  await got.waitForFunction((id) => document.querySelector('#set-picker')?.value === id && document.querySelector('#set-title').textContent === 'Fra laptopen', friendId);
  await got.close();
  // On a phone, an unfinished quiz: it can still be added, and then opens in the editor only.
  const gotPhone = await open(draftLink.slice(base.length), { width: 390, height: 844 }, 'quiz link phone', { context: 'friend-phone' });
  await gotPhone.waitForSelector('#quiz-card .quiz-add');
  assert.equal(await gotPhone.textContent('#quiz-card .quiz-title'), 'Nettquiz');
  assert.equal(await gotPhone.textContent('#quiz-card .quiz-fix'), 'It needs some fixing before it can be played');
  assert.match(await gotPhone.textContent('#quiz-card .quiz-no-media'), /Questions that had one: 1$/);
  assert.ok(await gotPhone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing wider than the phone');
  assert.deepEqual(await smallOnQuiz(gotPhone), []);
  await shot(gotPhone, 'web-quiz-link-phone');
  await gotPhone.click('#quiz-card .quiz-add');
  await gotPhone.waitForSelector('#quiz-card .quiz-edit');
  assert.equal(await gotPhone.locator('#quiz-card .quiz-host').count(), 0);
  // A reload after adding does not add it again (the link is out of the address).
  const phoneQuizzes = () => gotPhone.evaluate(async () => (await (await import('/js/store-browser.js')).createBrowserStore().list()).filter((q) => !q.builtIn).length);
  assert.equal(await phoneQuizzes(), 1);
  await gotPhone.reload();
  await gotPhone.waitForSelector('#quiz-card .quiz-bad');
  assert.equal(await phoneQuizzes(), 1);
  // A broken link, and no link at all.
  await gotPhone.goto(`${base}/quiz#d1.${quizLink.split('#d1.')[1].slice(0, 200)}`);
  await gotPhone.reload();
  await gotPhone.waitForSelector('#quiz-card .quiz-bad');
  assert.equal(await gotPhone.textContent('#quiz-card .quiz-bad'), 'This quiz link does not work. Ask for it again, or for the quiz as a file');
  assert.equal(await gotPhone.getAttribute('#quiz-card a.btn', 'href'), '/');
  assert.deepEqual(await smallOnQuiz(gotPhone), []);
  await shot(gotPhone, 'web-quiz-link-bad');
  await gotPhone.close();

  // ----- Play it yourself: a Quick quiz from a link, played alone, and the score sent on as a challenge -----
  const aloneQuiz = {
    v: 1,
    kind: 'quick',
    title: 'Two for one',
    sections: [{ name: 'Only', seconds: 5, questions: [{ question: 'Yes or no?', options: ['Yes', 'No'], correct: 0 }, { question: 'Up or down?', options: ['Up', 'Down'], correct: 1 }] }],
  };
  const aloneFragment = (await encodeShare(aloneQuiz)).fragment;
  const solo = await open(`/quiz#${aloneFragment}`, { width: 390, height: 844 }, 'play alone');
  await contexts['play alone'].grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  await solo.waitForSelector('#quiz-card .quiz-add');
  assert.deepEqual(await solo.$$eval('#quiz-card .home-actions .btn', (els) => els.map((el) => el.textContent)), ['Add to my quizzes', 'Play it yourself']);
  assert.equal(await solo.getAttribute('#quiz-card .quiz-play', 'href'), `/play#${aloneFragment}`);
  assert.deepEqual(await smallOnQuiz(solo), []);
  await shot(solo, 'web-quiz-link-play');
  // Share with friends: a long link gets an "Only for playing" short link made here, and the same one again later.
  await solo.click('#quiz-card .quiz-friends-make');
  await solo.waitForSelector('#quiz-card .quiz-friends .share-address');
  const friendsAt = (await solo.textContent('#quiz-card .quiz-friends .share-address')).trim();
  const friendsCode = friendsAt.split('/p/')[1];
  assert.match(friendsCode ?? '', /^[A-Z0-9]{8}$/, friendsAt);
  assert.equal((await (await fetch(`${base}/q/${friendsCode}/quiz.json`)).json()).playOnly, true);
  assert.deepEqual(await smallOnQuiz(solo), []);
  await shot(solo, 'web-quiz-link-friends');
  await solo.reload();
  await solo.click('#quiz-card .quiz-friends-make');
  await solo.waitForSelector('#quiz-card .quiz-friends .share-address');
  assert.equal((await solo.textContent('#quiz-card .quiz-friends .share-address')).trim(), friendsAt);
  await solo.click('#lang-no');
  assert.equal(await solo.textContent('#quiz-card .quiz-play'), 'Spill selv');
  await solo.click('#lang-en');
  await solo.click('#quiz-card .quiz-play');
  const playScreen = (page, name) => page.waitForSelector(`body[data-play=${name}]`, { state: 'attached', timeout: 9000 });
  await playScreen(solo, 'start');
  assert.equal(await solo.textContent('#play-card .quiz-title'), 'Two for one');
  assert.equal(await solo.locator('.play-as').count(), 0); // a long link has no top list: no name is asked for
  assert.equal(await solo.getAttribute('#wordmark', 'href'), '/'); // the website has a front page
  await solo.click('.play-go');
  for (const right of ['Yes', 'Down']) {
    await playScreen(solo, 'answer');
    await solo.click(`.choice[aria-label="${right}"]`);
    await playScreen(solo, 'result');
    await solo.click('.play-next');
  }
  await playScreen(solo, 'over');
  assert.equal(await solo.textContent('.play-you-got'), 'You got 2 of 2');
  assert.equal(await solo.getAttribute('.play-add', 'href'), `${base}/quiz#${aloneFragment}`);
  await solo.waitForSelector('#play-share[data-state=ready]');
  assert.equal(await solo.locator('.play-opens-on').count(), 0); // only the laptop says where the link opens
  await solo.fill('.play-name input', 'Kari');
  await solo.waitForSelector('#play-share[data-state=ready]');
  await solo.click('#play-share .share-copy');
  await solo.waitForFunction(() => document.querySelector('#play-share .share-copy').textContent === 'Copied');
  const dareLink = await solo.evaluate(() => navigator.clipboard.readText());
  assert.ok(dareLink.startsWith(`${base}/play#d1.`), dareLink.slice(0, 60));
  const sent = (await decodeShare(dareLink)).challenge;
  assert.deepEqual({ ...sent, points: 0 }, { name: 'Kari', right: 2, of: 2, points: 0 });
  assert.ok(sent.points > 1000 && sent.points <= 2000, `the points go along: ${sent.points}`);
  assert.deepEqual(await solo.$$eval('#play-game .btn, #play-game input', (els) => els.filter((el) => el.getBoundingClientRect().height < 48).map((el) => el.textContent)), []);
  await solo.evaluate(() => document.activeElement?.blur());
  await solo.waitForTimeout(300);
  await shot(solo, 'web-play-end');
  // Somebody else's browser opens the challenge: the score to beat is there.
  const dared = await open(dareLink.slice(base.length), { width: 390, height: 844 }, 'challenged');
  await playScreen(dared, 'start');
  assert.equal(await dared.textContent('.play-dare'), 'Kari got 2 of 2. Can you beat that?');
  assert.equal(await dared.textContent('.play-go'), 'Take the challenge');
  await shot(dared, 'web-play-challenge');
  // The same link on the "You got a quiz" page: Play it yourself keeps the challenge, also after the quiz is added.
  await dared.goto(`${base}/quiz#${dareLink.split('#')[1]}`);
  await dared.reload();
  await dared.waitForSelector('#quiz-card .quiz-play');
  assert.equal(await dared.getAttribute('#quiz-card .quiz-play', 'href'), `/play#${dareLink.split('#')[1]}`);
  await dared.click('#quiz-card .quiz-add');
  await dared.waitForSelector('#quiz-card .quiz-host');
  assert.deepEqual(await dared.$$eval('#quiz-card .home-actions .btn', (els) => els.map((el) => el.textContent)), ['Host a game with it', 'Open in the editor', 'Play it yourself']);
  assert.deepEqual(await smallOnQuiz(dared), []);
  await shot(dared, 'web-quiz-link-play-added');
  await dared.click('#quiz-card .quiz-play');
  await playScreen(dared, 'start');
  assert.equal(await dared.textContent('.play-dare'), 'Kari got 2 of 2. Can you beat that?');
  await dared.close();
  await solo.close();
  // Play alone from the front page, in the host's browser: its own Quick quiz comes first, then the sample; its
  // board quizzes are not listed. (The quiz is made straight in the browser's store, and taken away again.)
  const picker = await open('/play', { width: 390, height: 844 }, 'picker', { context: 'home' });
  await picker.waitForSelector('body[data-play=pick] .play-picks');
  assert.deepEqual(await pickRows(picker), [['Sample quick quiz', '16 questions · Sample']]);
  const pickId = await picker.evaluate(async (set) => {
    const made = await (await import('/js/quizapi.js')).api.create(set);
    return made.id ?? made;
  }, aloneQuiz);
  await picker.reload();
  await picker.waitForSelector('body[data-play=pick] .play-picks');
  assert.deepEqual(await pickRows(picker), [['Two for one', '2 questions'], ['Sample quick quiz', '16 questions · Sample']]);
  await picker.waitForTimeout(200);
  await shot(picker, 'web-play-picker');
  await picker.click('.play-pick:has-text("Two for one")');
  await playScreen(picker, 'start');
  assert.equal(await picker.textContent('#play-card .quiz-title'), 'Two for one');
  assert.equal(await picker.locator('.play-left-out').count(), 0);
  await picker.click('.play-go');
  await playScreen(picker, 'answer');
  await picker.waitForSelector('body[data-music=thinking], body[data-music=hot]', { state: 'attached' }); // the music of a real game
  await picker.evaluate(async (id) => (await import('/js/quizapi.js')).api.remove(id), pickId);

  // One of the browser's own quizzes with a cover and a question picture (kept in this browser's store): played
  // from the list, it shows them (local mode: the files come out of IndexedDB as blob: addresses, no room, no
  // server), and the challenge only carries the question without a picture.
  const mine = await picker.evaluate(async () => {
    const { api } = await import('/js/quizapi.js');
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100"><rect width="160" height="100" fill="#0a5cc2"/><circle cx="80" cy="50" r="30" fill="#ffd23f"/></svg>';
    const { name } = await api.upload(new File([svg], 'own.svg', { type: 'image/svg+xml' }));
    const questions = [{ question: 'Which shape is this?', options: ['Circle', 'Square'], correct: 0, image: name }, { question: 'One and one?', options: ['2', '3'], correct: 0 }];
    const made = await api.create({ v: 1, kind: 'quick', title: 'My pictures', cover: name, sections: [{ name: 'Only', seconds: 5, questions }] });
    return { id: made.id, name };
  });
  const asked = [];
  picker.on('request', (r) => asked.push(r.url()));
  await picker.goto(`${base}/play`);
  await picker.waitForSelector('body[data-play=pick] .play-picks');
  assert.deepEqual(await pickRows(picker), [['My pictures', '2 questions'], ['Sample quick quiz', '16 questions · Sample']]);
  await picker.click('.play-pick:has-text("My pictures")');
  await playScreen(picker, 'start');
  assert.equal(new URL(picker.url()).hash, `#local.${mine.id}`);
  assert.equal(await picker.locator('.play-left-out').count(), 0);
  assert.equal(await picker.textContent('.quiz-meta'), 'Quick quiz · 2 questions');
  const shows = (pg, sel) => pg.waitForFunction((sel) => document.querySelector(sel)?.naturalWidth > 0 && document.querySelector(sel).src.startsWith('blob:'), sel);
  await shows(picker, '.play-cover');
  assert.equal(await picker.locator('.play-as').count(), 0); // your own quiz on this device: no top list either
  const coverUrl = await picker.getAttribute('.play-cover', 'src');
  await shot(picker, 'web-play-local-start');
  await picker.click('.play-go');
  await playScreen(picker, 'answer');
  await shows(picker, '#stage img.play-img');
  await shot(picker, 'web-play-local-picture');
  await picker.click('.choice[aria-label="Circle"]');
  await playScreen(picker, 'result');
  await shows(picker, '#stage img.play-img.settled');
  await picker.click('.play-next');
  await playScreen(picker, 'answer');
  await picker.click('.choice[aria-label="3"]');
  await playScreen(picker, 'result');
  await picker.click('.play-next');
  await playScreen(picker, 'over');
  assert.equal(await picker.textContent('.play-you-got'), 'You got 1 of 2');
  assert.equal(await picker.textContent('.play-dare-sub'), 'Your friend only gets the questions without pictures or sound: 1. On those you got 0 of 1');
  await picker.waitForSelector('#play-share[data-state=ready]');
  const localDare = await decodeShare(decodeURIComponent(await picker.getAttribute('#play-share a.share-whatsapp', 'href')).replace(/^.*#/, ''));
  assert.deepEqual(localDare.challenge, { name: localDare.challenge.name, right: 0, of: 1, points: 0 });
  assert.deepEqual(localDare.left, [{ s: 0, i: 0 }]);
  assert.equal(await picker.locator('.play-add').count(), 0); // it is this browser's own quiz already
  await shot(picker, 'web-play-local-end');
  assert.deepEqual(asked.filter((u) => u.includes('/files/') || u.includes('/r/') || u.includes(mine.name)), [], 'the quiz and its picture never leave the browser');
  // Back at the list, the picture's blob: address is let go of.
  await picker.goto(`${base}/play`);
  await picker.waitForSelector('body[data-play=pick] .play-picks');
  const blobState = (url) =>
    new Promise((done) => {
      const im = new Image();
      im.onload = () => done('still there');
      im.onerror = () => done('gone');
      im.src = url;
    });
  const errorsBefore = errors.length;
  assert.equal(await picker.evaluate(blobState, coverUrl), 'gone');
  assert.match(errors.splice(errorsBefore).join(), /^(picker: Failed to load resource: net::ERR_FILE_NOT_FOUND)?$/); // the browser notes the address that is gone
  await picker.close();
  // "Try it yourself" in the editor's Share window opens the same local mode in a new tab.
  const ed2 = await open('/editor', { width: 1366, height: 768 }, 'editor try', { context: 'home' });
  await ed2.click('.ed-item:has-text("My pictures")');
  await ed2.click('.ed-head .ed-share');
  await ed2.waitForSelector('#share-dialog[open] .share-play');
  assert.equal(await ed2.getAttribute('#share-form .share-play', 'href'), `/play#local.${mine.id}`);
  assert.equal(await ed2.textContent('#share-form .share-play-local'), 'Here on this device it is played with its pictures and sound');
  await shot(ed2, 'web-editor-share-try');
  assert.equal(await ed2.getAttribute('#share-form .share-play', 'target'), '_blank');
  const tryIt = await open(`/play#local.${mine.id}`, { width: 1366, height: 768 }, 'try it', { context: 'home' }); // (the link's own new tab)
  await playScreen(tryIt, 'start');
  assert.equal(await tryIt.textContent('#play-card .quiz-title'), 'My pictures');
  await shows(tryIt, '.play-cover');
  await tryIt.close();

  // ----- Play links and "Only for playing" (shortlink-plan.md "Play links and play-only") -----
  // A Quick quiz's short link is shown as two: "For players" first (/p/<CODE>), then "For another quiz host" (/q/<CODE>).
  const site = base.replace('http://', '');
  const copied = async (sel) => {
    await ed2.click(`#share-form ${sel} .share-copy`);
    await ed2.waitForFunction((s) => document.querySelector(`#share-form ${s} .share-copy`).textContent === 'Copied', sel);
    return ed2.evaluate(() => navigator.clipboard.readText());
  };
  // The window as a phone sees it (390px), for the screenshot; → the window's height, and whether all of it shows.
  const phoneShot = async (name) => {
    await ed2.setViewportSize({ width: 390, height: 844 });
    await ed2.waitForTimeout(600); // "Copied" is "Copy link" again
    await shot(ed2, name);
    const box = await ed2.$eval('#share-dialog', (d) => ({ height: Math.round(d.getBoundingClientRect().height), scrolls: d.scrollHeight > d.clientHeight + 1 || d.querySelector('form').scrollHeight > d.querySelector('form').clientHeight + 1 }));
    const small = await ed2.$$eval('#share-form .btn, #share-form .check, #share-form summary', (els) => els.filter((el) => el.offsetHeight > 0 && el.offsetHeight < 48).map((el) => `${el.textContent} ${el.offsetHeight}`));
    assert.deepEqual(small, [], 'every button in the Share window is 48px high on a phone');
    await ed2.setViewportSize({ width: 1366, height: 768 });
    return box;
  };
  assert.equal(await ed2.textContent('#share-form .share-only .check'), 'Only for playing');
  assert.equal(await ed2.isChecked('#share-form input[name=playOnly]'), false);
  assert.equal(await ed2.isVisible('#share-form .share-only-text'), false); // said when the box is ticked
  await shot(ed2, 'web-share-players-before');
  await ed2.click('#share-form .share-make');
  await ed2.waitForSelector('#share-form .share-players .share-address');
  assert.deepEqual(await ed2.$$eval('#share-form .share-way', (els) => els.map((el) => [el.className, el.querySelector('h4').textContent])), [['share-way share-players', 'For players'], ['share-way share-host', 'For another quiz host']]);
  const bothCode = (await ed2.textContent('#share-form .share-players .share-address')).split('/p/')[1];
  assert.match(bothCode, SHARE_CODE);
  assert.equal(await ed2.textContent('#share-form .share-players .share-address'), `${site}/p/${bothCode}`);
  assert.equal(await ed2.locator('#share-form .share-address').count(), 1); // the host's link is its Copy button
  assert.equal(await ed2.isVisible('#share-form h3:has-text("Send a link")'), false); // the two headings say it
  assert.equal(await ed2.textContent('#share-form .share-players .share-way-text'), 'They play it on their phone and land on the top list. They don’t get the quiz itself');
  assert.equal(await ed2.textContent('#share-form .share-host .share-way-text'), 'They can add the quiz to their own quizzes and host it, answers included');
  assert.equal(decodeURIComponent(await ed2.getAttribute('#share-form .share-players a.share-whatsapp', 'href')).replace('https://wa.me/?text=', ''), `Play this quiz on ProQuiz: My pictures ${base}/p/${bothCode}`);
  assert.deepEqual(await ed2.$$eval('#share-form .share-host .btn', (els) => els.map((el) => el.textContent)), ['Copy link']);
  assert.equal(await ed2.locator('#share-form .share-only-made').count(), 0);
  assert.equal(await copied('.share-players'), `${base}/p/${bothCode}`);
  assert.equal(await copied('.share-host'), `${base}/q/${bothCode}`);
  assert.equal('playOnly' in (await (await fetch(`${base}/q/${bothCode}/quiz.json`)).json()), false);
  await ed2.mouse.move(0, 0);
  await ed2.waitForTimeout(2100); // "Copied" is "Copy link" again
  await shot(ed2, 'web-share-players');
  const bothBox = await phoneShot('web-share-players-phone');
  // Stop sharing, tick "Only for playing" and make a new one: only the players' link, and the website knows.
  await ed2.click('#share-form .share-stop');
  await answerModal(ed2);
  await ed2.waitForSelector('#share-form .share-make');
  await ed2.check('#share-form input[name=playOnly]');
  assert.equal(await ed2.textContent('#share-form .share-only-text'), 'Players don’t get the quiz in their editor. Someone who knows how could still read the answers in the browser');
  assert.equal(await ed2.isVisible('#share-form .share-only-text'), true);
  await shot(ed2, 'web-share-players-only-before');
  await ed2.click('#share-form .share-make');
  await ed2.waitForSelector('#share-form .share-players .share-address');
  const onlyCode = (await ed2.textContent('#share-form .share-players .share-address')).split('/p/')[1];
  assert.notEqual(onlyCode, bothCode);
  assert.equal(await ed2.locator('#share-form .share-host').count(), 0);
  assert.equal(await ed2.textContent('#share-form .share-only-made'), 'Only for playing: nobody can add the quiz from this link');
  assert.doesNotMatch(await ed2.textContent('#share-form .share-short'), new RegExp(`/q/${onlyCode}`));
  assert.equal(await copied('.share-players'), `${base}/p/${onlyCode}`);
  assert.equal((await (await fetch(`${base}/q/${onlyCode}/quiz.json`)).json()).playOnly, true);
  await ed2.mouse.move(0, 0);
  await ed2.waitForTimeout(2100);
  await shot(ed2, 'web-share-players-only');
  const onlyBox = await phoneShot('web-share-players-only-phone');
  console.log(`  the Share window at 390px: two links ${bothBox.height}px${bothBox.scrolls ? ' (scrolls)' : ''}, only for playing ${onlyBox.height}px${onlyBox.scrolls ? ' (scrolls)' : ''}`);
  // The window opened again remembers that the link is only for playing.
  await ed2.click('#share-form .ed-dialog-actions button');
  await ed2.click('.ed-head .ed-share');
  await ed2.waitForSelector('#share-dialog[open] .share-players .share-address');
  assert.equal(await ed2.textContent('#share-form .share-players .share-address'), `${site}/p/${onlyCode}`);
  assert.equal(await ed2.locator('#share-form .share-host').count(), 0);
  assert.equal(await ed2.locator('#share-form .share-only-made').count(), 1);
  // Somebody else opens the host address of the play-only link: they land on the play page, with no way of
  // adding the quiz there, before or after the game.
  const guest = await open(`/q/${onlyCode}`, { width: 390, height: 844 }, 'play-only guest', { context: 'play-only guest' });
  await guest.waitForURL(`${base}/p/${onlyCode}`);
  await playScreen(guest, 'start');
  assert.equal(await guest.textContent('#play-card .quiz-title'), 'My pictures');
  assert.equal(await guest.locator('.quiz-add, .play-add, .play-open').count(), 0);
  await guest.click('.play-go');
  for (const a of ['Circle', '2']) {
    await playScreen(guest, 'answer');
    await guest.click(`.choice[aria-label="${a}"]`);
    await playScreen(guest, 'result');
    await guest.click('.play-next');
  }
  await playScreen(guest, 'over');
  await guest.waitForSelector('#play-top:not([data-state=wait])');
  assert.equal(await guest.textContent('.play-you-got'), 'You got 2 of 2');
  assert.equal(await guest.locator('.play-add').count(), 0);
  assert.equal(await guest.locator(`a[href*="/q/${onlyCode}"]`).count(), 0);
  await guest.waitForTimeout(900); // the flash after a right last answer is over
  await shot(guest, 'web-share-players-only-end');
  // Import in their editor refuses it, by either address, with ProQuiz's own words; nothing is added.
  await guest.setViewportSize({ width: 1366, height: 768 });
  await guest.goto(`${base}/editor?import`);
  await guest.waitForSelector('#import-dialog[open]');
  for (const pasted of [`${base}/q/${onlyCode}`, `${base}/p/${onlyCode}`, onlyCode]) {
    await guest.fill('#import-form textarea[name=link]', pasted);
    await guest.click('#import-form .import-add');
    await guest.waitForSelector(MODAL);
    assert.match(await guest.textContent(MODAL), /This quiz can only be played\. Ask its maker for a host linkOK$/);
    if (pasted.includes('/q/')) await shot(guest, 'web-share-players-only-import');
    await guest.click(`${MODAL} button`);
    await guest.waitForSelector('dialog.pq-modal', { state: 'detached' });
    assert.notEqual(await guest.$('#import-dialog[open]'), null);
  }
  assert.equal(await guest.evaluate(async () => (await (await import('/js/quizapi.js')).api.list()).filter((q) => q.title === 'My pictures').length), 0);
  await guest.close();
  await ed2.click('#share-form .share-stop');
  await answerModal(ed2);
  await ed2.waitForSelector('#share-form .share-make');
  await ed2.click('#share-form .ed-dialog-actions button');
  await ed2.evaluate(async (id) => (await import('/js/quizapi.js')).api.remove(id), mine.id);
  await ed2.close();

  // ----- Short links (shortlink-plan.md Step 3): a quiz kept on the website, opened at /q/<CODE> and /p/<CODE> -----
  // The quiz is made through the API, as the editor's "Make a short link" will: its files named by their content.
  const sha16 = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  const flagSvg = readFileSync(join(root, 'sets/files/sample-flag-japan.svg'));
  const sf = { png: `${sha16(drawn[1])}.png`, flag: `${sha16(flagSvg)}.svg`, clip: `${sha16(CLIP)}.mp3` };
  const sentFiles = { [sf.png]: drawn[1], [sf.flag]: flagSvg, [sf.clip]: CLIP };
  const shortQuiz = {
    v: 1,
    kind: 'quick',
    title: 'Short and sweet',
    description: 'Sent as a short link',
    cover: sf.png,
    sections: [
      {
        name: 'Only',
        seconds: 8,
        questions: [
          { question: 'What is this?', options: ['A drawing', 'Nothing'], correct: 0, image: sf.png },
          { question: 'Whose flag is this?', options: ['Japan', 'Norway'], correct: 0, image: sf.flag, unveil: 4, unveilStyle: 'blur' },
          { question: 'Which tune is this?', options: ['Twinkle', 'Jingle'], correct: 0, audio: sf.clip },
          { question: 'One and one?', options: ['2', '3'], correct: 0 },
        ],
      },
    ],
  };
  async function makeShort(set, files = {}) {
    const media = Object.entries(files).map(([name, bytes]) => ({ name, size: bytes.length }));
    const r = await fetch(`${base}/api/share`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ proquiz: FORMAT_VERSION, set, media }) });
    assert.equal(r.status, 201, `making a short link: ${r.status} ${await r.clone().text()}`);
    const made = await r.json();
    assert.match(made.code, SHARE_CODE);
    for (const [name, bytes] of Object.entries(files)) {
      const put = await fetch(`${base}/api/share/${made.code}/files/${name}`, { method: 'PUT', headers: { 'x-proquiz-share': made.key }, body: bytes });
      assert.ok(put.ok, `${name}: ${put.status}`);
    }
    return made;
  }
  const short = await makeShort(shortQuiz, sentFiles);
  const fileAt = (name) => `/q/${short.code}/files/${name}`;
  // The "You got a quiz" page, opened in lower case (as somebody might type it): the cover is there.
  const sq = await open(`/q/${short.code.toLowerCase()}`, { width: 1366, height: 768 }, 'short link', { context: 'short friend' });
  await sq.waitForSelector('#quiz-card .quiz-add');
  assert.equal(sq.url(), `${base}/q/${short.code}`);
  assert.equal(await sq.textContent('#quiz-card h1'), 'You got a quiz');
  assert.equal(await sq.textContent('#quiz-card .quiz-title'), 'Short and sweet');
  assert.equal(await sq.textContent('#quiz-card .quiz-meta'), 'Quick quiz · 4 questions');
  assert.equal(await sq.textContent('#quiz-card .quiz-desc'), 'Sent as a short link');
  assert.equal(await sq.getAttribute('#quiz-card .quiz-cover', 'src'), fileAt(sf.png));
  await picsLoaded(sq, '#quiz-card .quiz-cover');
  assert.equal(await sq.locator('#quiz-card .quiz-no-media').count(), 0); // the pictures came along
  assert.deepEqual(await sq.$$eval('#quiz-card .home-actions .btn', (els) => els.map((el) => el.textContent)), ['Add to my quizzes', 'Play it yourself']);
  assert.equal(await sq.getAttribute('#quiz-card .quiz-play', 'href'), `/p/${short.code}`);
  assert.deepEqual(await smallOnQuiz(sq), []);
  await shot(sq, 'web-short-quiz');
  // Add to my quizzes: the files are fetched into this browser first (held back here, so the count can be seen).
  let letFilesGo;
  const held = new Promise((r) => (letFilesGo = r));
  await sq.route('**/q/*/files/*', async (route) => {
    await held;
    await route.continue();
  });
  await sq.click('#quiz-card .quiz-add');
  await sq.waitForSelector('#quiz-card .quiz-getting');
  assert.equal(await sq.textContent('#quiz-card .quiz-getting'), 'Getting the pictures and sound: 0 of 3');
  assert.equal(await sq.isDisabled('#quiz-card .quiz-add'), true);
  await shot(sq, 'web-short-adding');
  letFilesGo();
  await sq.waitForSelector('#quiz-card .quiz-host');
  await sq.unroute('**/q/*/files/*');
  assert.match(await sq.textContent('#quiz-card h1'), /Added to your quizzes/);
  assert.equal(sq.url(), `${base}/quiz`); // a reload asks for nothing and adds nothing more
  assert.equal(await sq.getAttribute('#quiz-card .quiz-play', 'href'), `/p/${short.code}`);
  await picsLoaded(sq, '#quiz-card .quiz-cover');
  const shortId = (await sq.getAttribute('#quiz-card .quiz-edit', 'href')).replace('/editor#', '');
  const kept = await sq.evaluate(
    async ({ id, names }) => {
      const store = (await import('/js/store-browser.js')).createBrowserStore();
      const sizes = {};
      for (const name of names) sizes[name] = (await store.fileBlob(name))?.size ?? null;
      return { set: (await store.get(id)).set, sizes };
    },
    { id: shortId, names: Object.keys(sentFiles) },
  );
  assert.equal(kept.set.cover, sf.png);
  assert.deepEqual(kept.set.sections[0].questions.map((q) => q.image ?? q.audio ?? null), [sf.png, sf.flag, sf.clip, null]);
  assert.deepEqual(kept.sizes, Object.fromEntries(Object.entries(sentFiles).map(([name, bytes]) => [name, bytes.length])), 'the pictures and the clip are in this browser now');
  await shot(sq, 'web-short-added');
  // Open in the editor: the cover shows from this browser's own store.
  await sq.click('#quiz-card .quiz-edit');
  await sq.waitForFunction(() => document.querySelector('.ed-name input')?.value === 'Short and sweet');
  await sq.waitForFunction(() => {
    const im = document.querySelector('#quiz-list .ed-item.on.with-cover img.ed-item-thumb');
    return im?.src.startsWith('blob:') && im.complete && im.naturalWidth > 0;
  });
  await shot(sq, 'web-short-editor');
  await sq.close();

  // Play it yourself, on a phone: /p/<CODE> plays every question, the files straight from the website.
  const sp = await open(`/p/${short.code}`, { width: 390, height: 844 }, 'short play');
  const fromSite = (pg, sel, name) => pg.waitForFunction(({ sel, src }) => document.querySelector(sel)?.naturalWidth > 0 && document.querySelector(sel).getAttribute('src') === src, { sel, src: fileAt(name) });
  await playScreen(sp, 'start');
  assert.equal(await sp.textContent('#play-card h1'), 'Play it yourself');
  assert.equal(await sp.textContent('#play-card .quiz-title'), 'Short and sweet');
  assert.equal(await sp.textContent('.quiz-meta'), 'Quick quiz · 4 questions');
  assert.equal(await sp.locator('.play-left-out').count(), 0);
  assert.equal(await sp.getAttribute('body', 'data-local'), 'no');
  await fromSite(sp, '.play-cover', sf.png);
  // The top list (leaderboard-plan.md): the start screen asks for a name, empty the first time, and says who sees it.
  assert.equal(await sp.inputValue('.play-as input'), '');
  assert.equal(await sp.textContent('.play-as span'), 'Your name');
  assert.equal(await sp.textContent('.play-as-hint'), 'For the top list, which everyone with this link can see. Leave it empty to stay off the list');
  assert.ok((await sp.locator('.play-as input').boundingBox()).height >= 48);
  const scoreCalls = [];
  sp.on('request', (r) => new URL(r.url()).pathname.endsWith('/scores') && scoreCalls.push(r.method()));
  await shot(sp, 'web-short-play-start');
  await sp.click('.play-go');
  await playScreen(sp, 'answer');
  await fromSite(sp, '#stage img.play-img', sf.png);
  await shot(sp, 'web-short-play-picture');
  await sp.click('.choice[aria-label="A drawing"]');
  await playScreen(sp, 'result');
  await fromSite(sp, '#stage img.play-img.settled', sf.png);
  await sp.click('.play-next');
  // A slowly appearing picture: the TV's canvas while the answers are open, the clear picture at the result.
  await playScreen(sp, 'answer');
  await sp.waitForFunction(() => {
    const c = document.querySelector('#stage canvas.play-img');
    return c && c.width > 0 && c.getContext('2d').getImageData(c.width >> 1, c.height >> 1, 1, 1).data[3] > 0; // something is drawn
  });
  await shot(sp, 'web-short-play-unveil');
  await sp.click('.choice[aria-label="Japan"]');
  await playScreen(sp, 'result');
  await fromSite(sp, '#stage img.play-img.settled', sf.flag);
  await sp.click('.play-next');
  // A sound clip: it plays (the website serves it by Range).
  await playScreen(sp, 'answer');
  await sp.waitForSelector('.play-clip .clip-viz.on');
  await sp.waitForFunction(async () => (await import('/js/clip.js')).clipTime()?.time > 0);
  await shot(sp, 'web-short-play-clip');
  await sp.click('.choice[aria-label="Twinkle"]');
  await playScreen(sp, 'result');
  await sp.click('.play-next');
  await playScreen(sp, 'answer');
  await sp.click('.choice[aria-label="3"]');
  await playScreen(sp, 'result');
  await sp.click('.play-next');
  await playScreen(sp, 'over');
  assert.equal(await sp.textContent('.play-you-got'), 'You got 3 of 4');
  // Played without a name: nothing is sent, the (still empty) list is only read, and a line says how to get on it.
  await sp.waitForSelector('#play-top[data-state=ok]');
  assert.deepEqual(scoreCalls, ['GET']);
  assert.equal(await sp.textContent('.play-top-head'), 'Top list');
  assert.equal(await sp.textContent('.play-top-empty'), 'Nobody is on the top list yet');
  assert.equal(await sp.textContent('.play-top-anon'), 'Write your name before you start to get on the list');
  assert.equal(await sp.locator('.play-top-row, .play-top-place').count(), 0);
  assert.equal(await sp.locator('.play-dare-sub').count(), 0); // the friend gets every question
  assert.equal(await sp.getAttribute('.play-add', 'href'), `${base}/q/${short.code}`);
  // The challenge is the same short link with the score after the #, there at once.
  const dareOf = async (pg) => decodeURIComponent(await pg.getAttribute('#play-share a.share-whatsapp', 'href')).match(/(http\S+)$/)[1];
  await sp.waitForSelector('#play-share[data-state=ready]');
  await sp.fill('.play-name input', '<b>Kari</b>');
  assert.equal(await sp.getAttribute('#play-share', 'data-state'), 'ready');
  const shortDare = await dareOf(sp);
  assert.match(shortDare, new RegExp(`^${base}/p/${short.code}#c1\\.3\\.4\\.\\d+\\.%3Cb%3EKari%3C%2Fb%3E$`));
  assert.deepEqual({ ...readChallengeFragment(shortDare.split('#')[1]), points: 0 }, { name: '<b>Kari</b>', right: 3, of: 4, points: 0 });
  await sp.evaluate(() => document.activeElement?.blur());
  await sp.waitForTimeout(300);
  await shot(sp, 'web-short-play-end');
  await sp.close();
  // Somebody else opens the challenge: the name is shown as the text it is, never as HTML.
  const sd = await open(shortDare.slice(base.length), { width: 390, height: 844 }, 'short challenged');
  await playScreen(sd, 'start');
  assert.equal(await sd.textContent('#play-card h1'), 'You have been challenged');
  assert.equal(await sd.textContent('.play-dare'), '<b>Kari</b> got 3 of 4. Can you beat that?');
  assert.equal(await sd.locator('#play-card b').count(), 0);
  assert.equal(await sd.textContent('.play-go'), 'Take the challenge');
  await fromSite(sd, '.play-cover', sf.png);
  await shot(sd, 'web-short-challenge');
  await sd.click('.play-go');
  for (const right of ['A drawing', 'Japan', 'Twinkle', '2']) {
    await playScreen(sd, 'answer');
    await sd.click(`.choice[aria-label="${right}"]`);
    await playScreen(sd, 'result');
    assert.match(await sd.textContent('.play-to-beat'), /<b>Kari<\/b>/);
    await sd.click('.play-next');
  }
  await playScreen(sd, 'over');
  assert.equal(await sd.textContent('.play-outcome'), 'You beat <b>Kari</b>');
  assert.equal(await sd.textContent('.play-theirs .play-side-name'), '<b>Kari</b>');
  assert.equal(await sd.locator('#stage b').count(), 0);
  await sd.waitForSelector('#play-share[data-state=ready]');
  assert.match(await dareOf(sd), new RegExp(`^${base}/p/${short.code}#c1\\.4\\.4\\.\\d+\\.`)); // my own score goes back
  await sd.evaluate(() => document.activeElement?.blur());
  await shot(sd, 'web-short-challenge-end');
  // The challenge on the "You got a quiz" page: Play it yourself keeps it.
  await sd.goto(`${base}/q/${short.code}#${shortDare.split('#')[1]}`);
  await sd.waitForSelector('#quiz-card .quiz-play');
  assert.equal(await sd.getAttribute('#quiz-card .quiz-play', 'href'), `/p/${short.code}#${shortDare.split('#')[1]}`);

  // ----- The top list (leaderboard-plan.md): everyone who plays the link under a name is on one list -----
  const playShort = async (pg, answers, start = '.play-go') => {
    await pg.click(start);
    for (const a of answers) {
      await playScreen(pg, 'answer');
      await pg.click(`.choice[aria-label="${a}"]`);
      await playScreen(pg, 'result');
      await pg.click('.play-next');
    }
    await playScreen(pg, 'over');
    await pg.waitForSelector('#play-top:not([data-state=wait])');
    await pg.evaluate(() => document.activeElement?.blur());
    await pg.waitForTimeout(900); // the panel's flash after a right last answer is over (for the screenshots)
  };
  const topRows = (pg) => pg.$$eval('.play-top-row', (els) => els.map((el) => [el.querySelector('.play-top-rank').textContent, el.querySelector('.play-top-name').textContent, el.querySelector('.play-top-right').textContent, el.classList.contains('mine')]));
  const allRight = ['A drawing', 'Japan', 'Twinkle', '2'];
  // The first player, on a phone, under a name that tries to be HTML: it is shown as the text it is.
  const t1 = await open(`/p/${short.code}`, { width: 390, height: 844 }, 'top one');
  await playScreen(t1, 'start');
  await t1.fill('.play-as input', '<b>Kari</b>');
  await playShort(t1, ['A drawing', 'Japan', 'Twinkle', '3']);
  assert.equal(await t1.getAttribute('#play-top', 'data-state'), 'ok');
  assert.equal(await t1.textContent('.play-top-place'), 'You are number 1 of 1');
  assert.deepEqual(await topRows(t1), [['1', '<b>Kari</b>', '3 of 4', true]]);
  assert.equal(await t1.locator('#stage b').count(), 0);
  assert.equal(await t1.locator('.play-top-anon, .play-top-kept').count(), 0);
  assert.equal(await t1.inputValue('.play-name input'), '<b>Kari</b>'); // the challenge's name field has the same name
  const kariPoints = Number((await t1.textContent('.play-top-row.mine .play-top-points')).replace(/\s/g, ''));
  assert.ok(kariPoints >= 1500 && kariPoints <= 3000, `three right answers: ${kariPoints}`);
  await shot(t1, 'web-short-top-first');
  // The second player, on a laptop, does better: on top, with their own row lit and the other name as text.
  const t2 = await open(`/p/${short.code}`, { width: 1366, height: 768 }, 'top two');
  await playScreen(t2, 'start');
  await t2.fill('.play-as input', 'Ola');
  await t2.press('.play-as input', 'Enter'); // Enter in the name field starts the game
  await playShort(t2, allRight, 'body');
  assert.equal(await t2.textContent('.play-top-place'), 'You are number 1 of 2');
  assert.deepEqual(await topRows(t2), [['1', 'Ola', '4 of 4', true], ['2', '<b>Kari</b>', '3 of 4', false]]);
  assert.equal(await t2.locator('#stage b').count(), 0);
  assert.equal(await t2.getAttribute('.play-top-row.mine', 'aria-current'), 'true');
  await t2.evaluate(() => document.querySelector('#play-top').scrollIntoView({ block: 'center' }));
  await shot(t2, 'web-short-top-desktop');
  await t2.click('#lang-no');
  assert.equal(await t2.textContent('.play-top-head'), 'Toppliste');
  assert.equal(await t2.textContent('.play-top-place'), 'Du er nummer 1 av 2');
  assert.deepEqual((await topRows(t2)).map((r) => r[2]), ['4 av 4', '3 av 4']);
  await t2.click('#lang-en');
  await t2.close();
  // The first player comes back (a reload): the name is remembered, the list is still there, and a worse game
  // changes nothing on it. Only the best counts.
  await t1.reload();
  await playScreen(t1, 'start');
  assert.equal(await t1.inputValue('.play-as input'), '<b>Kari</b>');
  await playShort(t1, ['A drawing', 'Norway', 'Jingle', '3']);
  assert.equal(await t1.textContent('.play-you-got'), 'You got 1 of 4');
  assert.equal(await t1.textContent('.play-top-place'), 'You are number 2 of 2');
  assert.equal(await t1.textContent('.play-top-kept'), 'Your best score is still the one on the list');
  assert.deepEqual(await topRows(t1), [['1', 'Ola', '4 of 4', false], ['2', '<b>Kari</b>', '3 of 4', true]]);
  assert.equal(Number((await t1.textContent('.play-top-row.mine .play-top-points')).replace(/\s/g, '')), kariPoints);
  await t1.evaluate(() => document.querySelector('#play-top').scrollIntoView({ block: 'center' }));
  await shot(t1, 'web-short-top-second');
  // Play again does better: the same row, now with the new score, and on top (an equal count of right answers
  // is settled by the points, so only the place of the row is checked).
  await playShort(t1, allRight, '.play-next');
  assert.equal(await t1.locator('.play-top-kept').count(), 0);
  assert.deepEqual((await topRows(t1)).map((r) => [r[1], r[2], r[3]]).sort(), [['<b>Kari</b>', '4 of 4', true], ['Ola', '4 of 4', false]]);
  assert.match(await t1.textContent('.play-top-place'), /^You are number [12] of 2$/);
  // Somebody who leaves the name empty sees the list but is not on it; and when the list can't be reached, the
  // game ends as it should, with one small line.
  const t3 = await open(`/p/${short.code}`, { width: 390, height: 844 }, 'top three');
  await playScreen(t3, 'start');
  assert.equal(await t3.inputValue('.play-as input'), '');
  await playShort(t3, allRight);
  assert.equal(await t3.locator('.play-top-row').count(), 2);
  assert.equal(await t3.locator('.play-top-row.mine, .play-top-place').count(), 0);
  assert.equal(await t3.textContent('.play-top-anon'), 'Write your name before you start to get on the list');
  await t3.evaluate(() => document.querySelector('#play-top').scrollIntoView({ block: 'center' }));
  await shot(t3, 'web-short-top-anon');
  // A name typed for a challenge afterwards doesn't put the next game on the list: that was chosen at the start.
  await t3.fill('.play-name input', 'Sneaky');
  const topBefore = errors.length;
  await t3.route('**/q/*/scores', (route) => route.fulfill({ status: 503, body: 'down' }));
  const t3Calls = [];
  t3.on('request', (r) => new URL(r.url()).pathname.endsWith('/scores') && t3Calls.push(r.method()));
  await playShort(t3, allRight, '.play-next');
  assert.deepEqual(t3Calls, ['GET']);
  assert.equal(await t3.getAttribute('#play-top', 'data-state'), 'fail');
  assert.equal(await t3.textContent('.play-top-fail'), 'The top list could not be reached');
  assert.equal(await t3.textContent('.play-you-got'), 'You got 4 of 4');
  await t3.waitForSelector('#play-share[data-state=ready]'); // the challenge and Play again are there as always
  assert.equal(await t3.textContent('.play-next'), 'Play again');
  await t3.evaluate(() => document.querySelector('#play-top').scrollIntoView({ block: 'center' }));
  await shot(t3, 'web-short-top-offline');
  assert.deepEqual(errors.splice(topBefore).filter((e) => !/^top three: Failed to load resource: the server responded with a status of 503/.test(e)), []);
  await t3.close();
  await t1.close();
  const listNow = await (await fetch(`${base}/q/${short.code}/scores`)).json();
  assert.deepEqual([listNow.count, listNow.top.map((r) => r.name).sort()], [2, ['<b>Kari</b>', 'Ola']]);

  // A short link without pictures (a text-only quiz): no cover, nothing to fetch, played as before.
  const plain = await makeShort(aloneQuiz);
  await sd.goto(`${base}/q/${plain.code}`);
  await sd.waitForSelector('#quiz-card .quiz-add');
  assert.equal(await sd.locator('#quiz-card .quiz-cover').count(), 0);
  await sd.click('#quiz-card .quiz-add');
  await sd.waitForSelector('#quiz-card .quiz-host');
  assert.equal(sd.url(), `${base}/quiz`);
  await sd.click('#quiz-card .quiz-play');
  await playScreen(sd, 'start');
  assert.equal(sd.url(), `${base}/p/${plain.code}`);
  assert.equal(await sd.textContent('#play-card .quiz-title'), 'Two for one');
  assert.equal(await sd.locator('.play-cover').count(), 0);
  await sd.click('.play-go');
  await playScreen(sd, 'answer');
  assert.equal(await sd.locator('#stage .play-img, #stage .play-clip').count(), 0);

  // The link is removed (here by the owner's password; a link nobody opens for 90 days ends the same way): both
  // pages say it has expired. An address that can't be a code says so without asking the website.
  const removed = await fetch(`${base}/api/share/${short.code}`, { method: 'DELETE', headers: { Authorization: `Bearer ${SHARE_ADMIN}` } });
  assert.equal(removed.status, 204);
  const goneBefore = errors.length;
  await sd.goto(`${base}/p/${short.code}`);
  await playScreen(sd, 'gone');
  assert.equal(await sd.textContent('#play-card h2'), 'This link has expired');
  assert.match(await sd.textContent('#play-card .quiz-bad'), /^A shared quiz is kept for about three months .* Ask for a new link$/);
  assert.equal(await sd.getAttribute('#play-card a.btn', 'href'), '/');
  assert.deepEqual(await smallOnQuiz(sd), []);
  await shot(sd, 'web-short-expired-play');
  await sd.goto(`${base}/q/${short.code}`);
  await sd.waitForSelector('#quiz-card .quiz-gone');
  assert.equal(await sd.textContent('#quiz-card h2'), 'This link has expired');
  assert.equal(await sd.getAttribute('#quiz-card a.btn', 'href'), '/');
  assert.equal(await sd.locator('#quiz-card .quiz-add').count(), 0);
  assert.deepEqual(await smallOnQuiz(sd), []);
  await shot(sd, 'web-short-expired');
  await sd.click('#lang-no');
  assert.equal(await sd.textContent('#quiz-card h2'), 'Denne lenken er utløpt');
  await sd.click('#lang-en');
  const askedShort = [];
  sd.on('request', (r) => askedShort.push(new URL(r.url()).pathname));
  await sd.goto(`${base}/q/ABC`);
  await sd.waitForSelector('#quiz-card .quiz-gone');
  await sd.goto(`${base}/p/K7M2XQ4O`); // an O is never in a code
  await playScreen(sd, 'gone');
  assert.deepEqual(askedShort.filter((p) => p.endsWith('/quiz.json')), [], 'nothing is asked for an address that can’t be a code');
  // The browser notes the 404s (the quiz that is gone, and the two pages that are served with that status).
  assert.deepEqual(errors.splice(goneBefore).filter((e) => !/^short challenged: Failed to load resource: the server responded with a status of 404/.test(e)), []);
  await sd.close();

  // ----- Reporting a shared quiz, and the owner's page (safety-plan.md) -----
  const reported = await makeShort(shortQuiz, sentFiles);
  const RULES = 'Only share what you have the right to share. Report a quiz that breaks the rules';
  const reportAs = (share, ip, reason = 'explicit') => fetch(`${base}/q/${share.code}/report`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify({ reason }) });
  const rq = await open(`/q/${reported.code}`, { width: 1366, height: 768 }, 'reporter');
  await rq.waitForSelector('#quiz-card .quiz-add');
  assert.equal(await rq.textContent('.report-rules'), RULES);
  assert.equal(await rq.textContent('.report-open'), 'Report this quiz');
  assert.deepEqual(await smallOnQuiz(rq), []);
  await shot(rq, 'web-report-quiz');
  // The button opens a small form in the page (no browser dialog): a reason, then Send.
  await rq.click('.report-open');
  assert.equal(await rq.textContent('.report-why legend'), 'What is wrong with it?');
  assert.deepEqual(await rq.$$eval('.report-pills span', (els) => els.map((el) => el.textContent)), ['Offensive or explicit', 'Illegal or copied', 'Something else']);
  assert.equal(await rq.isDisabled('.report-send'), true);
  assert.deepEqual(await rq.$$eval('.report-box .btn, .report-pills span', (els) => els.filter((el) => el.getBoundingClientRect().height < 48).map((el) => el.textContent)), []);
  await rq.click('.report-cancel');
  assert.equal(await rq.locator('.report-why').count(), 0);
  await rq.click('.report-open');
  await rq.click('.report-pills label:nth-child(2) span');
  assert.equal(await rq.isDisabled('.report-send'), false);
  await shot(rq, 'web-report-form');
  await rq.click('.report-send');
  await rq.waitForSelector('.report-sent');
  assert.equal(await rq.textContent('.report-sent'), 'Thank you. The report is sent');
  assert.equal(await rq.locator('.report-open, .report-why').count(), 0);
  // The play page has the same line and button, on a phone, in Norwegian too.
  const rp = await open(`/p/${reported.code}`, { width: 390, height: 844 }, 'reporter phone');
  await playScreen(rp, 'start');
  assert.equal(await rp.textContent('.report-rules'), RULES);
  await rp.click('.report-open');
  await rp.waitForSelector('.report-why');
  await rp.evaluate(() => document.querySelector('.report-box').scrollIntoView({ block: 'end' }));
  await shot(rp, 'web-report-play');
  await rp.click('#lang-no');
  assert.equal(await rp.textContent('.report-rules'), 'Del bare det du har rett til å dele. Rapporter en quiz som bryter reglene');
  assert.equal(await rp.textContent('.report-why legend'), 'Hva er galt med den?');
  assert.equal(await rp.textContent('.report-send'), 'Send rapporten');
  await rp.click('#lang-en');
  // One report doesn't hide anything. Two more, from two other senders: the quiz is hidden, with its own card.
  assert.equal((await fetch(`${base}/q/${reported.code}/quiz.json`)).status, 200);
  for (const ip of ['10.6.0.2', '10.6.0.3']) assert.equal((await reportAs(reported, ip)).status, 200);
  const checkingBefore = errors.length;
  await rq.reload();
  await rq.waitForSelector('#quiz-card .quiz-checking');
  assert.equal(await rq.textContent('#quiz-card h2'), 'This quiz is being checked');
  assert.equal(await rq.textContent('#quiz-card .quiz-bad'), 'Somebody has reported it, so it is hidden until it has been looked at');
  assert.equal(await rq.locator('#quiz-card .quiz-add, #quiz-card .report-open').count(), 0);
  assert.deepEqual(await smallOnQuiz(rq), []);
  await shot(rq, 'web-report-checking');
  await rp.reload();
  await playScreen(rp, 'checking');
  assert.equal(await rp.textContent('#play-card h2'), 'This quiz is being checked');
  await rp.click('#lang-no');
  assert.equal(await rp.textContent('#play-card h2'), 'Denne quizen blir sjekket');
  await rp.click('#lang-en');
  await shot(rp, 'web-report-checking-play');
  assert.deepEqual(errors.splice(checkingBefore).filter((e) => !/^reporter( phone)?: Failed to load resource: the server responded with a status of 404/.test(e)), []);
  await rp.close();

  // The owner's page: nothing links to it, it asks for the password in the page, and keeps it for the tab.
  const ownerBefore = errors.length;
  const ad = await open('/admin/reports', { width: 1366, height: 768 }, 'owner');
  await ad.waitForSelector('body[data-admin=locked]');
  assert.equal(await ad.textContent('.admin-title'), 'Reported quizzes');
  assert.equal(await ad.textContent('.admin-pass span'), 'The owner’s password');
  assert.equal(await ad.getAttribute('#admin-pass', 'type'), 'password');
  await ad.fill('#admin-pass', 'a guess');
  await ad.click('.admin-lock .btn');
  await ad.waitForSelector('.admin-lock .error');
  assert.equal(await ad.textContent('.admin-lock .error'), 'That is not the password');
  await shot(ad, 'web-admin-locked');
  await ad.fill('#admin-pass', SHARE_ADMIN);
  await ad.press('#admin-pass', 'Enter');
  await ad.waitForSelector(`.admin-card[data-code="${reported.code}"] .admin-cover`);
  const adCard = `.admin-card[data-code="${reported.code}"]`;
  assert.equal(await ad.locator('.admin-card').count(), 1);
  assert.equal(await ad.textContent(`${adCard} .admin-name`), 'Short and sweet');
  assert.equal(await ad.textContent(`${adCard} .admin-code`), `${reported.code} · 3 reports · Hidden`);
  assert.equal(await ad.textContent(`${adCard} .admin-reasons`), 'Offensive or explicit: 2 · Illegal or copied: 1 · Something else: 0');
  await ad.waitForFunction((sel) => document.querySelector(sel)?.naturalWidth > 0 && document.querySelector(sel).src.startsWith('blob:'), `${adCard} .admin-cover`);
  assert.deepEqual(await ad.$$eval('.admin-main .btn', (els) => els.filter((el) => el.getBoundingClientRect().height < 48).map((el) => el.textContent)), []);
  assert.deepEqual(await ad.$$eval(`.admin-actions .btn`, (els) => els.map((el) => el.textContent)), ['Look at the quiz', 'Keep', 'Remove']);
  await shot(ad, 'web-admin-list');
  // Look at the quiz: its texts, pictures and clip, read with the password although it is hidden.
  await ad.click(`${adCard} .admin-look-btn`);
  await ad.waitForSelector(`${adCard} .admin-look`);
  assert.deepEqual(await ad.$$eval(`${adCard} .admin-q-text`, (els) => els.map((el) => el.textContent)), ['What is this?', 'Whose flag is this?', 'Which tune is this?', 'One and one?']);
  assert.equal(await ad.textContent(`${adCard} .admin-q:first-child .admin-q-answer`), 'Answer: A drawing');
  await ad.waitForFunction((sel) => [...document.querySelectorAll(sel)].length === 2 && [...document.querySelectorAll(sel)].every((im) => im.naturalWidth > 0), `${adCard} .admin-pic`);
  assert.equal(await ad.locator(`${adCard} audio.admin-clip`).count(), 1);
  await shot(ad, 'web-admin-look');
  await ad.click('#lang-no');
  assert.equal(await ad.textContent('.admin-title'), 'Rapporterte quizer');
  assert.equal(await ad.textContent(`${adCard} .admin-code`), `${reported.code} · 3 rapporter · Skjult`);
  await ad.click('#lang-en');
  // A reload keeps the tab unlocked. Keep: the quiz is off the list and everyone can read it again.
  await ad.reload();
  await ad.waitForSelector(adCard);
  await ad.click(`${adCard} .admin-keep`);
  assert.equal(await ad.textContent(`${MODAL} h2`), 'Keep this quiz?');
  await answerModal(ad);
  await ad.waitForSelector('.admin-none');
  assert.equal(await ad.textContent('.admin-none'), 'No quizzes are reported');
  assert.equal((await fetch(`${base}/q/${reported.code}/quiz.json`)).status, 200);
  await shot(ad, 'web-admin-none');
  // Another one, reported by three: Remove deletes it for good.
  const worse = await makeShort(aloneQuiz);
  for (const ip of ['10.6.1.1', '10.6.1.2', '10.6.1.3']) assert.equal((await reportAs(worse, ip, 'other')).status, 200);
  await ad.reload();
  await ad.waitForSelector(`.admin-card[data-code="${worse.code}"] .admin-remove`);
  assert.equal(await ad.textContent(`.admin-card[data-code="${worse.code}"] .admin-name`), 'Two for one');
  await ad.click(`.admin-card[data-code="${worse.code}"] .admin-remove`);
  assert.equal(await ad.textContent(`${MODAL} h2`), 'Remove this quiz?');
  await answerModal(ad);
  await ad.waitForSelector('.admin-none');
  assert.equal((await fetch(`${base}/q/${worse.code}/quiz.json`)).status, 404);
  // Lock: the password is forgotten. And a website without a password says so instead of asking for one.
  await ad.click('.admin-lock-btn');
  await ad.waitForSelector('body[data-admin=locked]');
  assert.equal(await ad.evaluate(() => sessionStorage.getItem('proquiz.admin')), null);
  await ad.route('**/api/share/reports', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"admin-unset"}' }));
  await ad.reload();
  await ad.waitForSelector('body[data-admin=unset]');
  assert.match(await ad.textContent('.admin-unset'), /^The password is not set yet\. Set it once with “npx wrangler secret put SHARE_ADMIN”/);
  assert.equal(await ad.locator('#admin-pass').count(), 0);
  await shot(ad, 'web-admin-unset');
  await ad.unroute('**/api/share/reports');
  assert.deepEqual(errors.splice(ownerBefore).filter((e) => !/^owner: Failed to load resource: the server responded with a status of 40[14]/.test(e)), []);
  await ad.close();
  await rq.close();
  assert.equal((await fetch(`${base}/api/share/${reported.code}`, { method: 'DELETE', headers: { Authorization: `Bearer ${SHARE_ADMIN}` } })).status, 204);

  // Export one quiz: the same .proquiz.json the laptop writes, the pictures and the clip inside, made in the browser.
  const [one] = await Promise.all([ed.waitForEvent('download'), ed.click('.ed-head button:has-text("Export")')]);
  assert.equal(one.suggestedFilename(), 'fra-laptopen.proquiz.json');
  const onePkg = JSON.parse(readFileSync(await one.path(), 'utf8'));
  assert.equal(onePkg.proquiz, 1);
  assert.equal(onePkg.set.title, 'Fra laptopen');
  assert.deepEqual(Object.keys(onePkg.files).sort(), [jpg, 'sample-flag-japan.svg', 'sample-mercury.svg', 'sample-twinkle.mp3'].sort());
  assert.equal(onePkg.files['sample-twinkle.mp3'], fixture.files['sample-twinkle.mp3'], 'the clip comes back byte for byte');
  // Export all: both quizzes, every file once. An export counts as a backup, so the reminder goes (in the lobby too).
  const [all] = await Promise.all([ed.waitForEvent('download'), ed.click('#export-all')]);
  assert.match(all.suggestedFilename(), /^proquiz-all-\d{4}-\d\d-\d\d\.proquiz\.json$/);
  const allBytes = readFileSync(await all.path());
  const allPkg = JSON.parse(allBytes.toString('utf8'));
  assert.deepEqual(allPkg.sets.map((x) => x.set.title).sort(), ['Fra laptopen', 'Nettquiz']);
  assert.deepEqual(Object.keys(allPkg.files).sort(), [jpg, mercuryName, foundPic, foundSong, 'sample-flag-japan.svg', 'sample-mercury.svg', 'sample-twinkle.mp3'].sort());
  await ed.waitForSelector('#backup[hidden]', { state: 'attached' });
  await host.waitForSelector('#backup[hidden]', { state: 'attached' });
  assert.ok((await ed.evaluate(async () => (await import('/js/quizapi.js')).store.lastExport())) > Date.now() - 60_000, 'lastExport recorded');
  // The download imports back: two more quizzes. Delete one copy, archive the other.
  await ed.setInputFiles('#import-file', { name: all.suggestedFilename(), mimeType: 'application/json', buffer: allBytes });
  await ed.waitForSelector(MODAL);
  assert.match(await ed.textContent(MODAL), /Imported 2 quizzes/);
  await answerModal(ed);
  await ed.waitForFunction(() => document.querySelectorAll('#quiz-list .ed-row').length === 6);
  await ed.waitForFunction(() => document.querySelector('.ed-name input')?.value === 'Fra laptopen'); // the first of the two copies is open
  const copyId = await ed.evaluate(() => location.hash.slice(1));
  assert.notEqual(copyId, importedId);
  await ed.click('.ed-head button:has-text("Delete")');
  await answerModal(ed);
  await ed.waitForFunction(() => document.querySelectorAll('#quiz-list .ed-row').length === 5);
  assert.equal(await stored(copyId), undefined);
  // The copy of Nettquiz: its row is where the store's list has it (the editor shows the list in that order).
  const listed = await ed.evaluate(async () => (await (await import('/js/quizapi.js')).store.list()).filter((q) => !q.archived && !['eksempel', 'lynquiz'].includes(q.id)).map((q) => [q.id, q.title])); // the Norwegian samples are not shown on an English page
  const copyRow = listed.findIndex(([id, title]) => title === 'Nettquiz' && id !== ownId) + 1;
  assert.ok(copyRow > 2, `the copy is among the own quizzes: ${JSON.stringify(listed)}`);
  assert.equal(await ed.$eval(`#quiz-list .ed-row:nth-child(${copyRow}) .ed-item-title`, (el) => el.textContent), 'Nettquiz');
  await ed.click(`#quiz-list .ed-row:nth-child(${copyRow}) .ed-archive`);
  await ed.waitForSelector('#quiz-archived:not([hidden])');
  assert.match(await ed.textContent('#quiz-archived summary'), /Archived \(1\)/);
  await ed.click('#quiz-archived summary');
  await ed.locator('#quiz-archived .ed-item').scrollIntoViewIfNeeded();
  await shot(ed, 'web-editor-archived');
  const archivedId = await ed.evaluate(async () => (await (await import('/js/quizapi.js')).store.archivedIds())[0]);
  assert.match(archivedId, /^nettquiz-[0-9a-f]{6}$/);

  // ----- The host plays the quiz from the browser: its picture reaches the TV through the room -----
  await host.waitForFunction((ids) => {
    const values = [...document.querySelectorAll('#set-picker option')].map((o) => o.value);
    return ids.every((id) => values.includes(id)) && values.length === 4; // the two samples and the two own quizzes, not the archived copy
  }, [ownId, importedId]);
  assert.equal(await host.$eval('#set-picker', (sel, id) => [...sel.options].some((o) => o.value === id), archivedId), false);
  await host.selectOption('#set-picker', importedId);
  await host.waitForFunction((id) => document.querySelector('#edit-set')?.getAttribute('href') === `/editor#${id}`, importedId);
  await host.waitForFunction((text) => document.querySelector('#quiz-about .quiz-desc')?.textContent === text, fixture.set.description);
  assert.equal(await host.evaluate(() => localStorage.getItem('proquiz.lastSet')), importedId);
  // A change saved in the editor reaches the lobby by itself (BroadcastChannel; `setSaved` on the laptop).
  await ed.click(`#quiz-list .ed-item:has-text("Fra laptopen")`);
  await ed.waitForFunction(() => document.querySelector('.ed-name input')?.value === 'Fra laptopen');
  if (!(await ed.$('.ed-about-fold[open]'))) await ed.click('.ed-about-fold > summary');
  await ed.fill('.ed-about textarea[name=description]', 'Laget i programmet, endret på nettsiden');
  await host.waitForFunction(() => document.querySelector('#quiz-about .quiz-desc')?.textContent === 'Laget i programmet, endret på nettsiden');
  await host.evaluate(() => (document.querySelector('.host > .lobby').scrollTop = 0));
  await shot(host, 'web-host-own-quiz');

  // ----- Branding on the website (web-plan.md Phase 6): kept in this browser, sent to the room -----
  // The same Look and branding block as on the laptop: an SVG logo (with a script that must never run), an event
  // name and the teal accent. The logo goes into the room's file store under its content name, the rest as a
  // `brand` message; the host bar, the TV and the phones' join screen follow, and the editor shows it too.
  const svgLogo = Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 380 84" width="380" height="84">
  <script>document.title = 'hacked'</script>
  <defs><linearGradient id="g" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#14b8a6"/><stop offset="1" stop-color="#a3e635"/></linearGradient></defs>
  <rect x="2" y="2" width="80" height="80" rx="22" fill="url(#g)"/>
  <path d="M18 56 C 32 30, 46 62, 64 26" stroke="#fff" stroke-width="7" fill="none" stroke-linecap="round"/>
  <circle cx="64" cy="26" r="6" fill="#fff"/>
  <text x="100" y="58" font-family="Arial, Helvetica, sans-serif" font-size="44" font-weight="800" letter-spacing="3" fill="#ffffff">NORDLYS</text>
</svg>`);
  const logoName = `logo-${createHash('sha256').update(svgLogo).digest('hex').slice(0, 16)}.svg`;
  await host.click('#group-look > summary');
  await host.waitForSelector('#brand-preview.empty');
  await host.setInputFiles('#brand-file', { name: 'nordlys.svg', mimeType: 'image/svg+xml', buffer: svgLogo });
  await logoShown(host, '#brand-preview img');
  await logoShown(host, '.host-bar .wordmark img');
  assert.equal(await host.getAttribute('.host-bar .wordmark img', 'src'), `/r/${code}/files/${logoName}`);
  assert.notEqual(await host.title(), 'hacked', 'the logo is only ever a picture');
  assert.ok((await roomFiles()).includes(logoName), 'the logo went into the room');
  await host.fill('#brand-name', 'Nordlys Christmas Quiz');
  await host.press('#brand-name', 'Tab');
  await host.click('label.accent:has(> input[value=teal])');
  await host.waitForFunction(() => document.body.dataset.accent === '#0f9f95');
  await host.waitForFunction(() => document.querySelector('#look-status').textContent.includes('Teal'));
  assert.match(await host.textContent('#look-status'), /own logo/);
  // Kept in this browser (IndexedDB `meta.brand`, the logo as a file there), and never in an export.
  const myBrand = () => host.evaluate(async () => (await (await import('/js/quizapi.js')).store.brand()));
  assert.deepEqual(await myBrand(), { name: 'Nordlys Christmas Quiz', accent: '#0f9f95', plate: false, logo: logoName });
  assert.deepEqual(await storedFile(logoName), { size: svgLogo.length, type: 'image/svg+xml' });
  const exportedFiles = await host.evaluate(async () => Object.keys((await (await import('/js/quizapi.js')).store.exportAll()).files));
  assert.ok(exportedFiles.length > 0 && !exportedFiles.includes(logoName), 'the logo is never in an export');
  // A file that isn't a picture is refused with a clear message, and the logo stays.
  await host.setInputFiles('#brand-file', { name: 'notes.png', mimeType: 'image/png', buffer: Buffer.from('these are my quiz notes, not a picture') });
  await host.waitForSelector('#brand-logo-msg.error');
  assert.match(await host.textContent('#brand-logo-msg'), /can’t use that file/);
  assert.equal(await host.getAttribute('#brand-preview img', 'src'), `/r/${code}/files/${logoName}`);
  await host.locator('#group-look').scrollIntoViewIfNeeded();
  await shot(host, 'web-brand-host');
  await host.click('#group-look > summary');
  await host.evaluate(() => (document.querySelector('.host > .lobby').scrollTop = 0));
  // The TV: the big logo and the name above "Scan to join", the teal accent, the wordmark gone.
  await tv.waitForFunction(() => document.body.dataset.accent === '#0f9f95');
  await logoShown(tv, '#tv-brand img');
  assert.equal(await tv.getAttribute('#tv-brand img', 'src'), `/r/${code}/files/${logoName}`);
  assert.match(await tv.textContent('#tv-brand'), /Nordlys Christmas Quiz/);
  assert.equal(await tv.isHidden('.display > .wordmark'), true);
  assert.notEqual(await tv.title(), 'hacked');
  await tv.waitForTimeout(300);
  await shot(tv, 'web-brand-tv');
  // The phones' join screen: the logo and the event name, the theme colour from the accent.
  await red.waitForFunction(() => document.body.dataset.accent === '#0f9f95');
  await logoShown(red, '.join-head img');
  assert.match(await red.textContent('#brand-name'), /Nordlys Christmas Quiz/);
  assert.equal(await red.evaluate(() => document.querySelector('meta[name=theme-color]').content), await red.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()));
  await shot(red, 'web-brand-phone');
  // The editor shows the logo (from this browser's store, so a blob address) and the colour too.
  await ed.reload();
  await logoShown(ed, '.host-bar .wordmark img');
  assert.match(await ed.getAttribute('.host-bar .wordmark img', 'src'), /^blob:/);
  await ed.waitForFunction(() => document.body.dataset.accent === '#0f9f95');
  await shot(ed, 'web-brand-editor');

  for (const [p, name, n] of [[red, 'Quizzy Rascals', 0], [blue, 'Blue Steel', 1], [phones[2], 'Lemon Heads', 3]]) {
    await p.waitForSelector('#join:not([hidden])');
    await p.fill('#name', name);
    await p.click(`#swatches label:nth-child(${n + 1})`);
    await p.click('#join-btn');
    await p.waitForSelector('#team:not([hidden])');
  }
  await host.waitForFunction(() => document.querySelectorAll('#teams li').length === 3);
  await host.click('#start');
  await host.waitForSelector('.host-board');
  assert.ok((await roomFiles()).includes(jpg), 'the shrunk picture went from the browser store into the room');
  await host.click('.host-board .col:nth-child(1) .tile:nth-of-type(1)'); // Capitals 100: the big photo
  await tv.waitForSelector('.tv-q img.q-img');
  assert.equal(await tv.getAttribute('.tv-q img.q-img', 'src'), `/r/${code}/files/${jpg}`);
  await tv.waitForFunction(() => {
    const im = document.querySelector('.tv-q img.q-img');
    return im?.complete && im.naturalWidth === 1920;
  });
  await tv.waitForTimeout(450);
  await shot(tv, 'web-tv-own-picture');
  await shot(host, 'web-host-own-picture');

  // ----- The host comes back another day, in a new room: the game is offered from this browser -----
  await host.evaluate(() => localStorage.removeItem('proquiz.room'));
  await host.reload();
  await host.waitForSelector('#resume:not([hidden])', { timeout: 15_000 });
  const newCode = (await host.textContent('#room-code')).trim();
  assert.notEqual(newCode, code);
  assert.match(await host.textContent('#resume-text'), /^Fra laptopen, saved at [\d:. APM]+\. \d+ of \d+ questions played\.$/);
  assert.equal(await host.textContent('#set-title'), 'Fra laptopen');
  await host.evaluate(() => (document.querySelector('.host > .lobby').scrollTop = 0));
  await shot(host, 'web-resume-new-room');
  await host.click('#resume-no');
  await host.waitForSelector('#resume[hidden]', { state: 'attached' });
  // The branding came along into the new room (as it would after a restart): the logo from this browser into the
  // room's file store, the rest sent with it; a TV in the new room shows it.
  await logoShown(host, '.host-bar .wordmark img');
  assert.equal(await host.getAttribute('.host-bar .wordmark img', 'src'), `/r/${newCode}/files/${logoName}`);
  const newKey = await host.evaluate(() => JSON.parse(localStorage.getItem('proquiz.room')).key);
  const newRoomFiles = async () => (await (await fetch(`${base}/r/${newCode}/files`, { headers: { 'x-proquiz-key': newKey } })).json()).files.map((f) => f.name);
  assert.ok((await newRoomFiles()).includes(logoName), 'the logo is in the new room');
  const newTv = await open(`/r/${newCode}/display`, { width: 1920, height: 1080 }, 'new-tv');
  await newTv.waitForSelector('#lobby:not([hidden])');
  await newTv.waitForFunction(() => document.body.dataset.accent === '#0f9f95');
  await logoShown(newTv, '#tv-brand img');
  await newTv.mouse.click(5, 5);
  await shot(newTv, 'web-brand-new-room-tv');
  // Remove the logo: "ProQuiz" is back on every screen, the file goes from the browser and the room; the name and
  // colour stay. Then ProQuiz's own violet again: the built-in colours exactly.
  await host.click('#group-look > summary');
  await host.waitForSelector('#brand-remove:not([hidden])');
  await host.click('#brand-remove');
  await host.waitForSelector('#brand-preview.empty');
  await host.waitForFunction(() => document.querySelector('.host-bar .wordmark').textContent === 'ProQuiz');
  await newTv.waitForFunction(() => document.querySelector('.display > .wordmark').textContent === 'ProQuiz');
  assert.match(await newTv.textContent('#tv-brand'), /Nordlys Christmas Quiz/);
  assert.deepEqual(await myBrand(), { name: 'Nordlys Christmas Quiz', accent: '#0f9f95', plate: false, logo: null });
  assert.equal(await host.evaluate(async (n) => (await (await import('/js/quizapi.js')).store.fileBlob(n)), logoName), null);
  await until(async () => !(await newRoomFiles()).includes(logoName));
  await host.click('label.accent:has(> input[value=violet])');
  await newTv.waitForFunction(() => document.body.dataset.accent === '' && document.documentElement.style.getPropertyValue('--light-rgb') === '');
  await host.click('#group-look > summary');
  await newTv.close();

  // ----- A room that closed, on a phone: the host of the other room goes away for good -----
  const lost = await open(`/r/${otherCode}`, { width: 390, height: 844 }, 'lost-phone');
  await lost.waitForSelector('#join:not([hidden])');
  await lost.fill('#name', 'Night Owls');
  await lost.click('#swatches label:nth-child(2)');
  await lost.click('#join-btn');
  await lost.waitForSelector('#team:not([hidden])');

  // ----- The watchdog in net.js: a host page whose socket died without saying so connects again by itself -----
  // (Only on the website, and only once the room's first keep-alive ping has been seen.)
  await other.waitForFunction(() => window.__pings > 0, null, { timeout: 45_000 });
  await other.waitForFunction(() => document.querySelectorAll('#teams li').length === 1);
  const sockets = () => other.evaluate(() => window.__sockets.length);
  const alive = () => other.evaluate(() => window.__sockets.filter((ws) => ws.readyState === 1 && !ws.__frozen).length);
  const before = await sockets();
  // 1. Nothing arrives any more while the page is showing: after the (here shortened) quiet time, a new socket.
  await other.evaluate(() => {
    window.__sockets.at(-1).__frozen = true;
    globalThis.proquizWatchdog = { quiet: 1000 };
  });
  await other.waitForFunction((n) => window.__sockets.length > n, before, { timeout: 15_000 });
  await other.evaluate(() => delete globalThis.proquizWatchdog);
  await until(async () => (await alive()) === 1);
  assert.equal(await sockets(), before + 1, 'one new connection, not a storm of them');
  assert.equal((await other.textContent('#room-code')).trim(), otherCode, 'the same room');
  await other.waitForSelector('#lobby:not([hidden])');
  await other.waitForFunction(() => document.querySelectorAll('#teams li').length === 1); // the team is still there
  // The new connection is the host's: a setting changed here reaches the room and comes back.
  await other.selectOption('#set-picker', 'quick-sample');
  await other.waitForSelector('body[data-mode=quick]', { state: 'attached' });
  await lost.waitForSelector('body[data-mode=quick]', { state: 'attached' });
  // 2. Back from another app after a long time (here: longer than 0 s): the old socket is not trusted.
  await other.evaluate(() => {
    globalThis.proquizWatchdog = { away: 0 };
    Object.defineProperty(document, 'hidden', { get: () => true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await other.waitForTimeout(50);
  await other.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
    delete globalThis.proquizWatchdog;
  });
  await other.waitForFunction((n) => window.__sockets.length === n, before + 2);
  await until(async () => (await alive()) === 1);
  await other.selectOption('#set-picker', 'sample');
  await other.waitForSelector('body[data-mode=board]', { state: 'attached' });
  await lost.waitForSelector('#team:not([hidden])');
  // A short look away changes nothing: the same socket goes on.
  await other.evaluate(() => {
    Object.defineProperty(document, 'hidden', { get: () => true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await other.waitForTimeout(300);
  assert.equal(await sockets(), before + 2);
  assert.equal(await other.isVisible('#stopped'), false);

  await other.close();
  await lost.waitForSelector('#stopped:not([hidden])', { timeout: IDLE_MS + 15_000 });
  assert.equal(await lost.textContent('#stopped-title'), 'This room has closed');
  assert.equal(await lost.isVisible('#stopped-home'), true);
  await shot(lost, 'web-room-closed');
  await lost.click('#stopped-home');
  await lost.waitForSelector('#code');
  assert.equal(new URL(lost.url()).pathname, '/');

  assert.deepEqual(errors, []);
  console.log('e2e-web OK');
} catch (err) {
  console.error(err);
  if (errors.length) console.error('page errors:', errors);
  process.exitCode = 1;
} finally {
  await browser.close();
  await dev.stop();
  await fake.stop();
}
