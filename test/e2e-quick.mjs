// Browser test of a Quick quiz (multiple choice): one host laptop, one TV and four phones, plus two players
// joined straight through the server so the top 5 is full. Then the editor's sections, question dialog and
// a Quick quiz made from a pasted AI answer.
//
//   npm run e2e   (runs this after the other browser tests)
//
// Needs Chromium (CHROMIUM=/path/to/chromium if not /usr/bin/chromium). Screenshots: test/screenshots/quick-*.png.

import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { startServer } from '../server.js';
import { COLORS, REACTIONS } from '../lib/game.js';
import { randomAvatar, AVATAR_PARTS } from '../lib/avatar.js';
import { lettersOf } from '../lib/spelling.js';

const shots = fileURLToPath(new URL('./screenshots', import.meta.url));
mkdirSync(shots, { recursive: true });

const dataDir = mkdtempSync(join(tmpdir(), 'proquiz-quick-'));
const srv = await startServer({ port: 3459, quiet: true, dataDir });
const base = `http://127.0.0.1:${srv.info.port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
const errors = [];
const state = () => srv.hub.getState();

async function open(path, viewport, label, options = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: viewport.width < 500 ? 2 : 1, ...options });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`${label}: ${m.text()}`));
  await page.goto(base + path);
  return page;
}
// Every screenshot also checks that no "null"/"undefined" leaked onto the screen.
async function shot(page, name) {
  const text = await page.evaluate(() => document.body.innerText);
  const bad = text.match(/[^\n]*(\b((?<!under )null|undefined|NaN)\b|\[object \w+\])[^\n]*/); // "under null" is Norwegian for "below zero"
  assert.equal(bad, null, `${name} shows a broken value: ${JSON.stringify(bad?.[0])}`);
  await page.screenshot({ path: `${shots}/${name}.png` });
}
// The top 5's animation: screenshots of the old list, the points counting up, and the end, which must match the game.
async function topFive(page, name) {
  await page.waitForSelector('body[data-rankanim=before]', { state: 'attached' });
  await page.waitForTimeout(500); // the old list has slid in
  await shot(page, `${name}-before`);
  // (A slow screenshot may miss a stage, so later stages count too.)
  await page.waitForSelector(':is(body[data-rankanim=count], body[data-rankanim=move], body[data-rankanim=done])', { state: 'attached', timeout: 3000 });
  await page.waitForTimeout(350);
  await shot(page, `${name}-counting`);
  await page.waitForSelector('body[data-rankanim=done]', { state: 'attached', timeout: 4000 });
  await page.waitForTimeout(350); // the arrows fade in
  const top = srv.hub.getState().teams.toSorted((a, b) => b.score - a.score).slice(0, 5);
  const rows = await page.$$eval('.top-list li', (els) => els.map((li) => [li.dataset.id, Number(li.querySelector('.rank-score').textContent.replace(/\s/g, ''))]));
  assert.deepEqual(rows, top.map((tm) => [tm.id, tm.score]), 'the top 5 ends in the right order with the right points');
  await shot(page, name);
}
const phase = (page, p, timeout = 5000) => page.waitForSelector(`body[data-phase=${p}]`, { state: 'attached', timeout });
// The editor saves 600 ms after the last change, and #ed-status may already say "Saved" from an earlier save. So instead
// of sleeping, poll the saved quiz until `check` holds (or time runs out: then the assertion after says what is wrong).
async function savedSet(id, check, ms = 5000) {
  const until = Date.now() + ms;
  for (;;) {
    const got = (await (await fetch(`${base}/api/sets/${id}`)).json()).set;
    if (check(got) || Date.now() > until) return got;
    await new Promise((r) => setTimeout(r, 100));
  }
}

try {
  const host = await open('/host', { width: 1366, height: 768 }, 'host');
  const tv = await open('/display', { width: 1920, height: 1080 }, 'tv');
  await host.waitForSelector('#lobby:not([hidden])');
  await tv.waitForSelector('#lobby:not([hidden])');
  await tv.mouse.click(5, 5); // lets the TV play sound

  // ----- Choosing the Quick quiz in the lobby: the board-only settings go away -----
  await host.waitForSelector('#set-picker option[value=quick-sample]', { state: 'attached' });
  await host.selectOption('#set-picker', 'quick-sample');
  await host.waitForSelector('body[data-mode=quick]', { state: 'attached' });
  // The sample's flag question (section 2) appears slowly as a 12 s blur. For this test the "largest ocean" question
  // (section 1, question 4) also gets a picture that appears slowly, as blocks (10 s).
  const sample = structuredClone(state().set);
  assert.deepEqual([sample.sections[1].questions[0].unveil, sample.sections[1].questions[0].unveilStyle], [12, 'blur']);
  Object.assign(sample.sections[0].questions[3], { image: 'sample-mercury.svg', unveil: 10 });
  srv.hub.dispatch({ type: 'loadSet', set: sample, setId: 'quick-sample' });
  // Edit opens the editor on the quiz chosen in the lobby.
  assert.match(await host.getAttribute('#edit-set', 'href'), /\/editor#quick-sample$/);
  for (const sel of ['#group-crazy', '#group-rules', '#round2-setting', '#final-setting', '#quiz-specials']) {
    assert.equal(await host.locator(sel).isHidden(), true, `${sel} should be hidden in a Quick quiz`);
  }
  assert.equal(await host.locator('#group-quick').isVisible(), true);
  // The quiz name and its "Quick quiz" tag fit in the picker.
  const picker = await host.$eval('#set-picker', (el) => ({ text: el.selectedOptions[0].textContent, fits: el.scrollWidth <= el.clientWidth }));
  assert.equal(picker.text, 'Sample quick quiz · Quick quiz');
  await host.evaluate(() => document.querySelector('#settings').scrollIntoView({ block: 'start' }));
  await shot(host, 'quick-host-lobby');

  // ----- Four phones and two more players -----
  const phones = [];
  for (const [name, n] of [['Alex', 0], ['Mira', 0], ['Jonas', 3], ['Sofie', 5]]) {
    const p = await open('/', { width: 390, height: 844 }, name);
    await p.waitForSelector('#join:not([hidden])');
    if (!phones.length) {
      assert.equal(await p.textContent('#name-label'), 'Your name');
      assert.equal(await p.textContent('#avatar-title'), 'Your avatar'); // a player's avatar (a team has a mascot)
      await p.waitForSelector('#avatar-preview svg'); // a random one from the first visit
      await shot(p, 'quick-phone-join');
      // The dice gives another random one, remembered on the phone.
      const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem('proquiz.team')).avatar);
      const first = await saved();
      await p.click('#avatar-random');
      assert.notDeepEqual(await saved(), first);
      // Customise: a tab per part, a tile per option (showing the whole face with that option), all easy to tap.
      await p.click('#avatar-edit');
      await p.waitForSelector('#avatar-builder:not([hidden])');
      assert.equal(await p.textContent('#avatar-edit'), 'Done');
      assert.equal(await p.locator('.avatar-tab').count(), Object.keys(AVATAR_PARTS).length);
      await p.click('.avatar-tab:has-text("Hat")');
      assert.equal(await p.locator('.avatar-opt').count(), AVATAR_PARTS.hat);
      await p.click('.avatar-opt:nth-child(4)'); // the crown
      assert.equal(await p.getAttribute('.avatar-opt:nth-child(4)', 'aria-checked'), 'true');
      assert.equal((await saved()).hat, 3);
      await p.click('.avatar-tab:has-text("Hair colour")');
      assert.equal(await p.locator('.avatar-opt .avatar-dot').count(), AVATAR_PARTS.hairColor);
      await p.click('.avatar-tab:has-text("Hair")');
      await p.click(`#swatches label:nth-child(${n + 1})`); // the face's background follows the colour
      await p.fill('#name', name);
      const small = await p.$$eval('.avatar-opt, .avatar-tab, #avatar-random, #avatar-edit', (els) => els.map((el) => el.getBoundingClientRect()).filter((r) => r.width < 48 || r.height < 48).length);
      assert.equal(small, 0, 'every avatar button is at least 48px');
      const fits = await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
      assert.ok(fits, 'the builder fits the phone without scrolling sideways');
      await p.evaluate(() => document.querySelector('#avatar-field').scrollIntoView({ block: 'start' }));
      await shot(p, 'quick-phone-avatar-builder');
      await p.click('#avatar-edit'); // Done
      await p.waitForSelector('#avatar-builder[hidden]', { state: 'attached' });
    }
    assert.equal(await p.locator('.swatch.taken').count(), 0); // colours may repeat
    await p.fill('#name', name);
    await p.click(`#swatches label:nth-child(${n + 1})`);
    // The sample has Norwegian: "Read the questions in:" English or Norsk. Sofie picks Norsk.
    await p.waitForSelector('#lang-field:not([hidden])');
    assert.deepEqual(await p.$$eval('#lang-pills input', (els) => els.map((el) => el.value)), ['en', 'no']);
    if (name === 'Sofie') await p.click('#lang-pills label:has(> input[value=no])');
    await p.click('#join-btn');
    await p.waitForSelector('#team:not([hidden])');
    phones.push(p);
  }
  const [alex, mira, jonas, sofie] = phones;
  // Bea has an avatar; Bo joined from an old phone without one, so only the name shows.
  srv.hub.dispatch({ type: 'join', teamId: 'bot-bea', name: 'Bea', color: COLORS[4], avatar: { skin: 4, hair: 4, hairColor: 0, eyes: 1, mouth: 1, glasses: 0, hat: 0 } });
  srv.hub.dispatch({ type: 'join', teamId: 'bot-bo', name: 'Bo', color: COLORS[6] });
  assert.equal(state().teams.find((tm) => tm.name === 'Alex').avatar.hat, 3, 'the phone sent the avatar it built');
  await tv.waitForFunction(() => document.querySelectorAll('#teams li').length === 6);
  assert.equal(await tv.locator('#teams li .avatar').count(), 5);
  assert.equal(await host.locator('#teams li .avatar').count(), 5);
  // The TV shows the newest player first (so whoever just joined sees their name at once); the host keeps the join order.
  assert.deepEqual(await tv.$$eval('#teams li', (els) => els.map((li) => li.textContent)), ['Bo', 'Bea', 'Sofie', 'Jonas', 'Mira', 'Alex']);
  assert.deepEqual(await host.$$eval('#teams li .name', (els) => els.map((el) => el.textContent)), ['Alex', 'Mira', 'Jonas', 'Sofie', 'Bea', 'Bo']);
  assert.equal(await host.locator('#many-note').isHidden(), true);
  await tv.waitForTimeout(500);
  await shot(tv, 'quick-tv-lobby');
  await host.evaluate(() => document.querySelector('#teams').scrollIntoView({ block: 'center' }));
  await shot(host, 'quick-host-lobby-avatars');
  // A full lobby (30 players) stays tidy on the TV.
  const extra = Array.from({ length: 24 }, (_, i) => `bot-x${i}`);
  const names = ['Ola', 'Kari', 'Henrik', 'Ingrid', 'Magnus', 'Nora', 'Emil', 'Thea', 'Lukas', 'Ella', 'Filip', 'Maja', 'Oskar', 'Leah', 'Johannes', 'Vilde', 'Sander', 'Frida', 'Tobias', 'Ida-Marie', 'Kristoffer', 'Astrid', 'William', 'Selma'];
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  extra.forEach((id, i) => srv.hub.dispatch({ type: 'join', teamId: id, name: names[i], color: COLORS[i % COLORS.length], avatar: randomAvatar(rnd) }));
  await tv.waitForFunction(() => document.querySelectorAll('#teams li').length === 30);
  await tv.waitForTimeout(700);
  const fits = (page) => page.evaluate(() => document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth);
  await shot(tv, 'quick-tv-lobby-30');
  assert.ok(await fits(tv), 'thirty players fit on the TV lobby');
  assert.equal(await tv.textContent('#teams li:first-child'), 'Selma', 'the newest player first');
  // 100 players (the most allowed): the TV shows the newest ones and counts the rest, all on one screen; the host's
  // list scrolls, and a note says more than 30 hasn't been tried in a real game yet.
  const more = Array.from({ length: 70 }, (_, i) => `bot-y${i}`);
  const first = ['Aksel', 'Amalie', 'Anders', 'Anna', 'Aurora', 'Benjamin', 'Birk', 'Edvard', 'Eline', 'Elias', 'Emilie', 'Erik', 'Eva', 'Even', 'Hanna', 'Hedda', 'Herman', 'Iben', 'Isak', 'Jakob', 'Jenny', 'Julie', 'Kasper', 'Leon', 'Linnea', 'Liv', 'Ludvig', 'Mathias', 'Mia', 'Mikkel', 'Noah', 'Olav', 'Olivia', 'Oliver', 'Oscar', 'Sara', 'Sigrid', 'Sofia', 'Sverre', 'Theodor', 'Tiril', 'Ulrik', 'Victoria', 'Viktor', 'Ylva', 'Åse', 'Øyvind', 'Ask', 'Brage', 'Dina', 'Eirik', 'Elise', 'Felix', 'Gina', 'Håkon', 'Ingvild', 'Jonathan', 'Kaja', 'Lars', 'Lea', 'Marius', 'Mathilde', 'Nikolai', 'Oda', 'Petter', 'Ronja', 'Sigurd', 'Synne', 'Trym', 'Vetle'];
  more.forEach((id, i) => srv.hub.dispatch({ type: 'join', teamId: id, name: first[i], color: COLORS[(i + 5) % COLORS.length], avatar: i % 4 === 3 ? undefined : randomAvatar(rnd) }));
  assert.equal(state().teams.length, 100);
  assert.throws(() => srv.hub.dispatch({ type: 'join', teamId: 'bot-101', name: 'One too many', color: COLORS[0] }), { code: 'full-players' });
  await tv.waitForFunction(() => /\+ 53 more/.test(document.querySelector('#teams').textContent));
  await host.waitForFunction(() => document.querySelectorAll('#teams li').length === 100);
  await tv.waitForTimeout(700);
  await shot(tv, 'quick-tv-lobby-100');
  assert.ok(await fits(tv), 'a hundred players fit on the TV lobby');
  assert.equal(await tv.locator('#teams li').count(), 48); // the newest 47, plus "+ 53 more"
  assert.equal(await tv.textContent('#teams li:first-child'), 'Vetle');
  assert.equal(await host.textContent('#team-count'), '100/100');
  assert.equal(await host.locator('#many-note').isVisible(), true);
  assert.match(await host.textContent('#many-note'), /More than 30 players hasn’t been tried/);
  const hostList = await host.$eval('#teams', (el) => ({ scrolls: el.scrollHeight > el.clientHeight, startOnScreen: document.querySelector('#start').getBoundingClientRect().top < innerHeight * 2 }));
  assert.ok(hostList.scrolls, 'the host lobby list scrolls');
  await host.evaluate(() => document.querySelector('#many-note').scrollIntoView({ block: 'start' }));
  await shot(host, 'quick-host-lobby-100');
  for (const id of [...extra, ...more]) srv.hub.dispatch({ type: 'removeTeam', teamId: id });
  await tv.waitForFunction(() => document.querySelectorAll('#teams li').length === 6);
  await host.waitForFunction(() => document.querySelector('#many-note').hidden);
  await shot(alex, 'quick-phone-lobby');

  // ----- Section title card -----
  await host.click('#start');
  await phase(host, 'section');
  await tv.waitForSelector('.quick-section');
  await tv.waitForTimeout(900);
  await shot(tv, 'quick-tv-section');
  await shot(alex, 'quick-phone-section');

  // ----- Question 1: everyone answers early, so it closes at once -----
  await host.keyboard.press(' ');
  await phase(host, 'ready');
  await tv.waitForSelector('.quick-ready');
  await tv.waitForTimeout(500);
  await shot(tv, 'quick-tv-ready');
  // Sofie reads the quiz in Norwegian: her phone shows the question in Norwegian (and her own buttons too).
  assert.equal(await sofie.textContent('.phone-question'), 'Hvilken planet er nærmest sola?');
  assert.equal(await alex.textContent('.phone-question'), 'Which planet is closest to the Sun?');
  assert.match(await sofie.textContent('#stage'), /Gjør deg klar/);
  await shot(sofie, 'phone-lang-quick-question');
  await phase(host, 'open'); // after the 4 s read time
  await tv.waitForSelector('.quick-opts');
  await tv.waitForTimeout(700);
  await shot(tv, 'quick-tv-open');
  await shot(alex, 'quick-phone-answer');
  await shot(host, 'quick-host-open');
  // Her options are in Norwegian; the TV's and Alex's in English. The host sees the Norwegian under each option.
  assert.deepEqual(await sofie.$$eval('.choice-text', (els) => els.map((el) => el.textContent)), ['Merkur', 'Venus', 'Jorda', 'Mars']);
  assert.deepEqual(await tv.$$eval('.quick-opt .opt-text', (els) => els.map((el) => el.textContent)), ['Mercury', 'Venus', 'Earth', 'Mars']);
  assert.equal(await host.locator('.host-opts .host-tr').count(), 4);
  assert.match(await host.textContent('.host-q > .host-trs'), /Hvilken planet er nærmest sola\?/);
  assert.equal(await host.locator('.quick-side .flag-badge').count(), 1);
  await shot(sofie, 'phone-lang-quick-options');
  await shot(host, 'host-lang-quick');
  // With "Show question and answers on the phones" off, Alex loses the texts and Sofie keeps hers (in Norwegian).
  srv.hub.dispatch({ type: 'settings', settings: { quickPhoneText: false } });
  await alex.waitForSelector('.phone-question', { state: 'detached' });
  assert.equal(await alex.locator('.choice-text').count(), 0);
  assert.deepEqual(await sofie.$$eval('.choice-text', (els) => els.map((el) => el.textContent)), ['Merkur', 'Venus', 'Jorda', 'Mars']);
  srv.hub.dispatch({ type: 'settings', settings: { quickPhoneText: true } });
  await alex.waitForSelector('.phone-question');
  // Mercury (the 1st) is right. Alex is first; Mira and Bo are wrong.
  await alex.click('.choice:nth-child(1)');
  await alex.waitForSelector('.locked-shape');
  await shot(alex, 'quick-phone-answered');
  await mira.click('.choice:nth-child(3)');
  await jonas.click('.choice:nth-child(1)');
  await sofie.click('.choice:nth-child(1)');
  const lastAnswer = Date.now();
  srv.hub.dispatch({ type: 'answer', teamId: 'bot-bea', option: 0 });
  srv.hub.dispatch({ type: 'answer', teamId: 'bot-bo', option: 1 });
  await phase(host, 'result', 3000);
  assert.ok(Date.now() - lastAnswer < 3000, 'the question closes when everyone has answered');
  await tv.waitForSelector('.quick-bars');
  await tv.waitForSelector('body[data-music=calm]', { state: 'attached', timeout: 6000 }); // the soft tune after the answer
  assert.match(await tv.textContent('.quick-verdict'), /4 of 6 got it right/);
  assert.equal(await tv.textContent('.quick-verdict .fastest .plate'), 'Alex');
  assert.match(await tv.textContent('.quick-verdict .fastest-title'), /⚡ \S/);
  assert.equal(await tv.locator('.quick-opt.wrong').count(), 3);
  await alex.waitForSelector('.fastest-badge');
  assert.match(await alex.textContent('#team'), /Right!/);
  assert.match(await mira.textContent('#team'), /Wrong/);
  assert.match(await mira.textContent('#team'), /Place [56] of 6/);
  assert.match(await mira.textContent('.gap-line'), /points behind|Level with/);
  await tv.waitForTimeout(1200); // the bars grow
  await shot(tv, 'quick-tv-result');
  await shot(alex, 'quick-phone-result-right');
  await shot(mira, 'quick-phone-result-wrong');
  await shot(host, 'quick-host-result');
  // ----- Reactions: the phones show six emoji under the result; a tap floats up on the TV with the name -----
  assert.equal(await alex.locator('.reaction-btn').count(), REACTIONS.length);
  const smallReactions = await alex.$$eval('.reaction-btn', (els) => els.map((el) => el.getBoundingClientRect()).filter((r) => r.width < 48 || r.height < 48).length);
  assert.equal(smallReactions, 0, 'every reaction button is at least 48px');
  const covered = await alex.evaluate(() => {
    const row = document.querySelector('.reactions').getBoundingClientRect();
    return [...document.querySelectorAll('.verdict-badge, .big, .result, .gap-line')].some((el) => el.getBoundingClientRect().bottom > row.top + 1) || row.bottom > innerHeight;
  });
  assert.equal(covered, false, 'the reactions sit under the result, on screen');
  // A reaction floats for about 3 s and is then removed, so count them as they arrive (not what is still on screen):
  // on a slow machine the first one may be gone before the last one shows.
  await tv.evaluate(() => {
    window.__reactionsSeen = [];
    new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach((n) => n.classList?.contains('reaction') && window.__reactionsSeen.push(n.textContent)))).observe(document.querySelector('#reactions'), { childList: true });
  });
  await alex.click('.reaction-btn:nth-child(2)'); // 🔥
  await tv.waitForSelector('#reactions .reaction');
  assert.equal(await tv.textContent('#reactions .reaction'), '🔥Alex');
  assert.equal(await tv.locator('#reactions .reaction .avatar').count(), 1);
  await alex.click('.reaction-btn:nth-child(3)'); // within a second: dropped (also by the server)
  // The players joined through the server react over plain WebSockets, like phones would.
  const sockets = [];
  for (const [id, emoji] of [['bot-bea', 0], ['bot-bo', 5]]) {
    const ws = new WebSocket(`ws://127.0.0.1:${srv.info.port}/ws`);
    await new Promise((r) => (ws.onopen = r));
    ws.send(JSON.stringify({ type: 'hello', role: 'phone', teamId: id }));
    await new Promise((r) => (ws.onmessage = r));
    ws.send(JSON.stringify({ type: 'react', emoji }));
    sockets.push(ws);
  }
  await mira.click('.reaction-btn:nth-child(5)');
  await jonas.click('.reaction-btn:nth-child(4)');
  await tv.waitForFunction(() => window.__reactionsSeen.length >= 5, null, { timeout: 5000 });
  assert.equal(await tv.evaluate(() => window.__reactionsSeen.length), 5, 'the second tap within a second was dropped');
  await tv.waitForTimeout(600);
  await shot(alex, 'quick-phone-reactions');
  await shot(tv, 'quick-tv-reactions');
  for (const ws of sockets) ws.close();
  await tv.waitForFunction(() => document.querySelectorAll('#reactions .reaction').length === 0, null, { timeout: 6000 }); // gone after ~3 s
  // With the setting off the phones hide the buttons.
  srv.hub.dispatch({ type: 'settings', settings: { quickReactions: false } });
  await alex.waitForFunction(() => !document.querySelector('.reaction-btn'));
  srv.hub.dispatch({ type: 'settings', settings: { quickReactions: true } });
  await alex.waitForSelector('.reaction-btn');
  // The result with the glass look on and off.
  await shot(tv, 'quick-glass-on-tv-result');
  srv.hub.dispatch({ type: 'settings', settings: { glass: false } });
  await tv.waitForSelector('body:not(.glass)');
  await shot(tv, 'quick-glass-off-tv-result');
  srv.hub.dispatch({ type: 'settings', settings: { glass: true } });
  await tv.waitForSelector('body.glass');

  // ----- The top 5: first as it stood before the question, then the points count up and the rows move -----
  await host.keyboard.press(' ');
  await phase(host, 'ranks');
  await tv.waitForSelector('.top-list');
  await tv.waitForSelector('body[data-music=calmUp]', { state: 'attached', timeout: 6000 });
  await topFive(tv, 'quick-tv-top5');
  // The plates are centred under the title, with the arrows in a column outside on the left.
  const centred = await tv.evaluate(() => {
    const title = document.querySelector('.quick-ranks h1').getBoundingClientRect();
    const plate = document.querySelector('.top-list li .rank-plate').getBoundingClientRect();
    const arrow = document.querySelector('.top-list li .move').getBoundingClientRect();
    return { off: Math.abs((plate.left + plate.right) / 2 - (title.left + title.right) / 2), arrowOutside: arrow.right <= plate.left };
  });
  assert.ok(centred.off < 2, `the top 5 plates are centred under the title (off by ${centred.off.toFixed(1)}px)`);
  assert.ok(centred.arrowOutside, 'the arrows sit outside the plates');
  // The faces moved along with their rows: each row still shows its own player's avatar (or none, for Bo).
  const faces = await tv.$$eval('.top-list li', (els) => els.map((li) => [li.dataset.id, Boolean(li.querySelector('.rank-face .avatar svg')), li.querySelector('.rank-n').textContent]));
  for (const [id, hasFace] of faces) assert.equal(hasFace, Boolean(state().teams.find((tm) => tm.id === id).avatar), `${id}'s face in the top 5`);
  assert.match(await alex.textContent('#team'), /You’re in the lead!/);
  assert.match(await alex.textContent('.gap-line'), /points ahead of/);
  // The phone's own points counted up to the new score.
  const alexScore = state().teams.find((tm) => tm.name === 'Alex').score;
  await alex.waitForFunction((n) => document.querySelector('#score').textContent === `${n} points`, String(alexScore).replace(/\B(?=(\d{3})+$)/g, '\u00a0'), { timeout: 3000 });
  await shot(alex, 'quick-phone-ranks');

  // ----- Question 2: "tick all that are right" (Dolphin and Bat). The phones tick and submit; the host stops the clock. -----
  await host.keyboard.press(' ');
  await phase(host, 'ready');
  assert.equal(await host.locator('.host-opt.right').count(), 2); // the host sees both marked
  assert.match(await host.textContent('.host-q .where'), /Tick all that are right/);
  await tv.waitForSelector('.quick-ready .quick-style');
  assert.match(await tv.textContent('.quick-style'), /Tick all that are right/);
  assert.doesNotMatch(await tv.textContent('.tv-q'), /Two|two are/i, 'the TV never says how many are right');
  await host.keyboard.press(' ');
  await phase(host, 'open');
  srv.hub.dispatch({ type: 'answer', teamId: 'bot-bo', options: [0, 2] }); // Bo answers right at once and climbs into the top 5 (sent first, so a slow machine can't cost him the points)
  await alex.waitForSelector('#submit-answers');
  assert.equal(await alex.isDisabled('#submit-answers'), true, 'nothing ticked yet');
  assert.match(await alex.textContent('.answer-bar'), /Tap every right answer, then submit/);
  await alex.click('.choice:nth-child(1)'); // Dolphin
  await alex.click('.choice:nth-child(3)'); // Bat
  assert.equal(await alex.locator('.choice.ticked').count(), 2);
  assert.equal(await alex.isDisabled('#submit-answers'), false);
  await alex.click('.choice:nth-child(3)'); // a tap on a ticked one unticks it…
  assert.equal(await alex.locator('.choice.ticked').count(), 1);
  await alex.click('.choice:nth-child(3)'); // …and again ticks it
  assert.deepEqual(await alex.$$eval('.pick-badge', (els) => els.map((el) => el.textContent)), ['✓', '', '✓', '']);
  await shot(alex, 'quick-phone-tick');
  await alex.click('#submit-answers');
  await alex.waitForFunction(() => document.body.innerText.includes('Answer locked in'));
  assert.equal(await alex.locator('.right-chips .opt-chip').count(), 2);
  await shot(alex, 'quick-phone-tick-answered');
  await mira.click('.choice:nth-child(1)');
  await mira.click('.choice:nth-child(3)');
  await mira.click('#submit-answers'); // right
  await jonas.click('.choice:nth-child(1)');
  await jonas.click('#submit-answers'); // only Dolphin: not all of them
  await jonas.waitForFunction(() => document.body.innerText.includes('Answer locked in'));
  await host.keyboard.press(' '); // stop the clock
  await phase(host, 'result');
  await tv.waitForSelector('.quick-bars');
  assert.match(await tv.textContent('.quick-verdict'), /3 of 6 ticked exactly the right ones/);
  assert.equal(await tv.locator('.qbar.right').count(), 2);
  assert.equal(await tv.locator('.quick-opt.right').count(), 2);
  assert.match(await host.textContent('.host-status'), /3 of 6 ticked exactly the right ones/);
  assert.match(await host.textContent('.host-opts'), /4 ticked/); // Dolphin
  await alex.waitForSelector('.verdict-badge');
  assert.match(await alex.textContent('#team'), /Right!/);
  assert.match(await mira.textContent('#team'), /Right!/);
  assert.match(await jonas.textContent('#team'), /Wrong/);
  assert.match(await jonas.textContent('#team'), /Right answers:/);
  assert.equal(await jonas.locator('.right-was .opt-chip').count(), 2);
  assert.ok(state().teams.find((tm) => tm.name === 'Mira').score > 0);
  assert.equal(state().q.gained[state().teams.find((tm) => tm.name === 'Jonas').id], 0, 'a subset scores nothing');
  await tv.waitForTimeout(1200); // the bars grow
  await shot(tv, 'quick-tv-result-tick');
  await shot(jonas, 'quick-phone-result-tick-wrong');
  await shot(host, 'quick-host-result-tick');
  // The top 5 again, with the plain look: Bo climbs in and someone drops out.
  srv.hub.dispatch({ type: 'settings', settings: { glass: false } });
  await tv.waitForSelector('body:not(.glass)');
  // A second TV whose system asks for less motion: it shows the end result at once.
  const still = await open('/display', { width: 1280, height: 720 }, 'tv (reduced motion)', { reducedMotion: 'reduce' });
  await still.waitForSelector('.quick-bars'); // it shows the result
  await host.keyboard.press(' ');
  await phase(host, 'ranks');
  await still.waitForSelector('.top-list');
  await still.waitForSelector('body[data-rankanim=done]', { state: 'attached', timeout: 2000 }); // well under the 2.4 s the animation would take
  assert.equal(await still.locator('.top-list.animating, .top-list li.waiting').count(), 0);
  await still.context().close();
  await topFive(tv, 'quick-glass-off-tv-top5');
  assert.ok(await tv.locator('.top-list li[data-id=bot-bo]').count(), 'Bo is in the top 5');
  srv.hub.dispatch({ type: 'settings', settings: { glass: true } });
  await tv.waitForSelector('body.glass');

  // ----- Question 3 (true or false, 10 s) runs out of time -----
  await host.keyboard.press(' ');
  await host.waitForFunction(() => document.body.dataset.phase === 'ready' && /Question 3 of 6/.test(document.body.innerText));
  await host.keyboard.press(' '); // show the answers now instead of waiting
  await phase(host, 'open');
  await tv.waitForSelector('.quick-opts.n2');
  await jonas.click('.choice:nth-child(2)'); // "False" is right
  await mira.click('.choice:nth-child(1)');
  await phase(host, 'result', 14000); // nobody else answers: the 10 s run out
  assert.match(await tv.textContent('.quick-verdict'), /1 of 6 got it right/);
  assert.equal(await tv.textContent('.quick-verdict .fastest .plate'), 'Jonas');
  await sofie.waitForFunction(() => document.body.innerText.includes('For sent!')); // "Too slow!", in Norwegian on Sofie's phone
  await tv.waitForTimeout(1200);
  await shot(tv, 'quick-tv-result-timeout');
  await shot(sofie, 'quick-phone-too-slow');

  // ----- Question 4: a picture that appears slowly, as blocks. Hidden while the question is read, it starts when the
  // answers open; the clear picture is never on the TV before the result. Then it is skipped. -----
  await host.keyboard.press(' ');
  await phase(host, 'ranks');
  await host.keyboard.press(' ');
  await host.waitForFunction(() => document.body.dataset.phase === 'ready' && /Question 4 of 6/.test(document.body.innerText));
  const unveil = (sel) => tv.$eval(sel, (c) => ({ step: Number(c.dataset.step), pct: Number(c.dataset.pct), blur: Number(c.dataset.blur) }));
  await tv.waitForSelector('.quick-ready canvas.unveil.pixels[data-step="0"]');
  assert.equal(await tv.locator('img.q-img').count(), 0, 'no clear picture while the question is read');
  assert.match(await host.textContent('.host-quick .clip-line'), /starts to appear when the answers open/);
  await tv.waitForTimeout(800);
  assert.deepEqual((await unveil('canvas.unveil')).pct, 0, 'nothing moves while the question is read');
  await host.keyboard.press(' '); // the answers: the picture starts
  await phase(host, 'open');
  await tv.waitForSelector('.quick-media canvas.unveil.pixels');
  await host.waitForSelector('[data-unveil-pct]');
  await tv.waitForFunction(() => Number(document.querySelector('canvas.unveil')?.dataset.step) >= 2);
  const blocks = await unveil('canvas.unveil');
  assert.ok(blocks.step >= 2 && blocks.step < 10 && blocks.pct > 0 && blocks.pct < 100, JSON.stringify(blocks));
  assert.equal(await tv.locator('img.q-img').count(), 0, 'no clear picture while the answers are open');
  assert.match(await host.textContent('[data-unveil-pct]'), /Picture: \d+% clear/);
  await shot(tv, 'quick-tv-unveil-pixels');
  await shot(host, 'quick-host-unveil');
  await host.keyboard.press('Escape'); // skip it
  await host.waitForFunction(() => document.body.dataset.phase === 'ready' && /Question 5 of 6/.test(document.body.innerText));
  assert.match(await host.textContent('.host-q .where'), /Put in the right order/);
  assert.match(await host.textContent('.host-order-note'), /Shown shuffled like this/);
  assert.deepEqual((await host.$$eval('.host-opt .opt-place', (els) => els.map((el) => el.textContent))).sort(), ['1.', '2.', '3.', '4.']);
  await shot(host, 'quick-host-order');
  await tv.waitForSelector('.quick-ready .quick-style.order');
  // A narrow phone joins now, to see the long answers at 360px.
  const nils = await open('/', { width: 360, height: 740 }, 'Nils');
  await nils.waitForSelector('#join:not([hidden])');
  await nils.fill('#name', 'Nils');
  await nils.click('#swatches label:nth-child(2)');
  await nils.click('#join-btn');
  await nils.waitForSelector('#team:not([hidden])');
  await host.keyboard.press(' ');
  await phase(host, 'open');
  const written = ['Pyramids of Giza', 'Colosseum', 'Eiffel Tower', 'Sydney Opera House'];
  const rightOrder = state().q.correct; // the shown positions in the right order
  const shownTexts = await tv.$$eval('.quick-opt .opt-text', (els) => els.map((el) => el.textContent));
  assert.deepEqual(rightOrder.map((p) => shownTexts[p]), written);
  assert.notDeepEqual(shownTexts, written, 'shuffled on the TV');
  await alex.waitForFunction(() => document.querySelectorAll('.choice-text').length === 4); // the phones may draw a moment after the TV
  await sofie.waitForFunction(() => document.querySelectorAll('.choice-text').length === 4);
  assert.deepEqual(await alex.$$eval('.choice-text', (els) => els.map((el) => el.textContent)), shownTexts, 'the phones show the same order');
  // Sofie's chips are the Norwegian options in that same shuffled order.
  const noOptions = state().set.sections[0].questions[4].translations.no.options;
  assert.deepEqual(await sofie.$$eval('.choice-text', (els) => els.map((el) => el.textContent)), state().q.order.map((k) => noOptions[k]), 'the translated options follow the shuffle');
  assert.notDeepEqual(noOptions, state().q.order.map((k) => noOptions[k]));
  await shot(sofie, 'phone-lang-quick-order');
  await shot(tv, 'quick-tv-open-order');
  await alex.waitForSelector('#clear-picks');
  assert.equal(await alex.isDisabled('#submit-answers'), true);
  assert.match(await alex.textContent('.answer-bar'), /Tap the answers in order, the first one first/);
  // Alex taps two, clears, then taps all four in the right order.
  await alex.click(`.choice:nth-child(${rightOrder[1] + 1})`);
  await alex.click(`.choice:nth-child(${rightOrder[0] + 1})`);
  const badges = await alex.$$eval('.pick-badge', (els) => els.map((el) => el.textContent));
  assert.deepEqual([badges[rightOrder[1]], badges[rightOrder[0]]], ['1', '2']);
  assert.equal(await alex.isDisabled('#submit-answers'), true, 'not all four yet');
  await alex.click('#clear-picks');
  assert.equal(await alex.locator('.choice.ticked').count(), 0);
  for (const p of rightOrder) await alex.click(`.choice:nth-child(${p + 1})`);
  assert.equal(await alex.isDisabled('#submit-answers'), false);
  await shot(alex, 'quick-phone-order');
  // Tapping a numbered one takes its number and every later one away.
  await alex.click(`.choice:nth-child(${rightOrder[2] + 1})`);
  assert.equal(await alex.locator('.choice.ticked').count(), 2);
  for (const p of rightOrder.slice(2)) await alex.click(`.choice:nth-child(${p + 1})`);
  await alex.click('#submit-answers');
  await alex.waitForFunction(() => document.body.innerText.includes('Answer locked in'));
  assert.equal(await alex.locator('.right-chips.as-list .opt-chip').count(), 4);
  await shot(alex, 'quick-phone-order-answered');
  // The narrow phone: everything fits, and Submit is on screen with all four numbered.
  for (const p of rightOrder) await nils.click(`.choice:nth-child(${p + 1})`);
  const narrow = await nils.evaluate(() => {
    const r = document.querySelector('#submit-answers').getBoundingClientRect();
    return { fitsWide: document.documentElement.scrollWidth <= innerWidth, submitOnScreen: r.bottom <= innerHeight && r.height >= 48, cut: [...document.querySelectorAll('.choice-text')].some((el) => el.scrollWidth > el.clientWidth + 1) };
  });
  await shot(nils, 'quick-phone-order-narrow');
  assert.deepEqual(narrow, { fitsWide: true, submitOnScreen: true, cut: false }, 'the order question on a 360px phone');
  await nils.click('#submit-answers');
  // Mira swaps the last two: wrong. Bea gets it right, Bo has it backwards; Jonas and Sofie don't answer.
  for (const p of [rightOrder[0], rightOrder[1], rightOrder[3], rightOrder[2]]) await mira.click(`.choice:nth-child(${p + 1})`);
  await mira.click('#submit-answers');
  srv.hub.dispatch({ type: 'answer', teamId: 'bot-bea', order: [...rightOrder] });
  srv.hub.dispatch({ type: 'answer', teamId: 'bot-bo', order: [...rightOrder].reverse() });
  await mira.waitForFunction(() => document.body.innerText.includes('Answer locked in'));
  await host.keyboard.press(' '); // stop the clock
  await phase(host, 'result');
  await tv.waitForSelector('.quick-order-result');
  assert.equal(await tv.locator('.quick-order-result li').count(), 4);
  assert.deepEqual(await tv.$$eval('.quick-order-result .opt-text', (els) => els.map((el) => el.textContent)), written);
  assert.match(await tv.textContent('.quick-verdict'), /3 of 7 got the whole order right/);
  assert.equal(await tv.locator('.quick-opt .opt-rank').count(), 4);
  assert.equal(await tv.textContent('.quick-verdict .fastest .plate'), 'Alex');
  assert.match(await host.textContent('.host-status'), /3 of 7 got the whole order right/);
  await alex.waitForSelector('.verdict-badge');
  assert.match(await alex.textContent('#team'), /Right!/);
  assert.match(await mira.textContent('#team'), /Wrong/);
  assert.match(await mira.textContent('#team'), /The right order:/);
  assert.deepEqual(await mira.$$eval('.right-was .opt-chip', (els) => els.map((el) => el.textContent.replace(/^\d/, '').trim())), written);
  await tv.waitForTimeout(1500); // the rows slide in
  await shot(tv, 'quick-tv-result-order');
  await shot(alex, 'quick-phone-result-order-right');
  await shot(mira, 'quick-phone-result-order-wrong');
  await shot(host, 'quick-host-result-order');
  await nils.context().close();
  srv.hub.dispatch({ type: 'removeTeam', teamId: state().teams.find((tm) => tm.name === 'Nils').id });

  // ----- Question 6, the sample's anagram: the TV and the English phones show the letters as the sample mixed them;
  // a phone that reads Norwegian gets the Norwegian word's letters. -----
  await host.keyboard.press(' ');
  await phase(host, 'ranks');
  await host.keyboard.press(' ');
  await host.waitForFunction(() => document.body.dataset.phase === 'ready' && /Question 6 of 6/.test(document.body.innerText));
  await host.keyboard.press(' ');
  await phase(host, 'open');
  await tv.waitForSelector('.tv-spell .tv-letter');
  const sampleLetters = await tv.$$eval('.tv-spell .tv-letter', (els) => els.map((el) => el.textContent));
  assert.equal(sampleLetters.join(''), 'NAPHELET');
  await alex.waitForSelector('.spell-letters .letter-tile');
  assert.deepEqual(await alex.$$eval('.spell-letters .letter-tile', (els) => els.map((el) => el.textContent)), sampleLetters, 'the phone shows the same letters as the TV');
  await sofie.waitForSelector('.spell-letters .letter-tile');
  const norwegian = await sofie.$$eval('.spell-letters .letter-tile', (els) => els.map((el) => el.textContent));
  assert.equal([...norwegian].sort().join(''), [...lettersOf('Elefant')].sort().join(''));
  assert.notEqual(norwegian.join(''), 'ELEFANT');
  await tv.waitForTimeout(600);
  await shot(tv, 'quick-tv-sample-anagram');
  await shot(sofie, 'quick-phone-sample-anagram-norwegian');

  // ----- The next section's card: the standings, each with its face and place badge -----
  for (let n = 0; n < 20 && state().phase !== 'section'; n++) srv.hub.dispatch({ type: ['ready', 'open'].includes(state().phase) ? 'skip' : 'next' });
  await tv.waitForSelector('.standings-list');
  await tv.waitForTimeout(1200);
  assert.equal(await tv.locator('.standings-list .rank-face .avatar').count(), state().teams.filter((tm) => tm.avatar).length);
  await shot(tv, 'quick-tv-section-standings');

  // ----- Section 2, question 1: the flag appears slowly as a blur, over 12 s, and the result shows it clear -----
  await host.keyboard.press(' ');
  await host.waitForFunction(() => document.body.dataset.phase === 'ready' && /Question 1 of 5/.test(document.body.innerText));
  await tv.waitForSelector('.quick-ready canvas.unveil.blur[data-step]');
  assert.equal(await tv.locator('img.q-img').count(), 0);
  const hidden = await unveil('canvas.unveil.blur');
  assert.ok(hidden.pct === 0 && hidden.blur >= 80, `heavily blurred while the question is read: ${JSON.stringify(hidden)}`);
  await host.keyboard.press(' ');
  await phase(host, 'open');
  await tv.waitForFunction(() => Number(document.querySelector('canvas.unveil.blur')?.dataset.pct) >= 20);
  const blurred = await unveil('canvas.unveil.blur');
  assert.ok(blurred.blur > 0 && blurred.blur < hidden.blur && blurred.pct < 100, `sharper, not clear: ${JSON.stringify(blurred)}`);
  assert.equal(await tv.locator('img.q-img').count(), 0, 'no clear picture while the answers are open');
  assert.match(await host.textContent('[data-unveil-pct]'), /Picture: \d+% clear/);
  await shot(tv, 'quick-tv-unveil-blur');
  // Everyone answers: the result shows the clear picture at last, beside the bars.
  for (const tm of state().teams) srv.hub.dispatch({ type: 'answer', teamId: tm.id, option: tm.id === 'bot-bo' ? 1 : 2 });
  await phase(host, 'result');
  await tv.waitForSelector('.quick-q.settled .quick-media.unveiled img.q-img');
  await tv.waitForFunction(() => document.querySelector('.quick-media.unveiled img.q-img').complete);
  assert.equal(await tv.locator('canvas.unveil').count(), 0);
  await host.waitForFunction(() => /Picture: 100% clear/.test(document.querySelector('[data-unveil-pct]')?.textContent));
  await tv.waitForTimeout(1200);
  await shot(tv, 'quick-tv-unveil-result');

  // ----- The last question: its result goes straight to the podium, with no top 5 in between (owner feedback 2026-10-11) -----
  const atLast = () => state().pos.s === state().set.sections.length - 1 && state().pos.i === state().set.sections.at(-1).questions.length - 1;
  for (let n = 0; n < 60 && !(state().phase === 'ready' && atLast()); n++) {
    srv.hub.dispatch({ type: ['ready', 'open'].includes(state().phase) ? 'skip' : 'next' });
  }
  await host.waitForFunction(() => document.body.dataset.phase === 'ready' && /Question 5 of 5/.test(document.body.innerText));
  srv.hub.dispatch({ type: 'next' }); // the answers
  await phase(host, 'open');
  srv.hub.dispatch({ type: 'answer', teamId: 'bot-bea', option: state().q.correct[0] });
  srv.hub.dispatch({ type: 'next' }); // the host stops the clock
  await phase(host, 'result');
  assert.equal(await host.textContent('.controls .btn-primary'), 'Show the podiumSpace', 'after the last question Space goes to the podium, not the top 5');
  await host.keyboard.press(' ');
  await phase(host, 'over');
  assert.equal(state().phase, 'over');
  assert.equal(await tv.locator('.top-list').count(), 0, 'no top 5 after the last question');
  await tv.waitForSelector('.podium');
  await tv.waitForTimeout(4500); // 3rd, 2nd, then 1st rise, their points counting up
  assert.match(await tv.textContent('.podium'), /Alex/);
  const podium = await tv.$$eval('.step:not(.empty)', (els) => els.map((el) => [el.querySelector('.step-name').textContent, Number(el.querySelector('.step-block b').textContent.replace(/\s/g, ''))]));
  for (const [name, pts] of podium) assert.equal(pts, state().teams.find((tm) => tm.name === name).score, `${name} on the podium`);
  assert.equal(await tv.locator('.podium .step .step-face').count(), podium.filter(([name]) => state().teams.find((tm) => tm.name === name).avatar).length);
  await shot(tv, 'quick-tv-podium');
  await alex.waitForSelector('.medal');
  await shot(alex, 'quick-phone-over');
  await shot(host, 'quick-host-over');

  // ----- Long names on the TV (owner feedback 2026-10-11: on a real TV the top 5 plates were narrow pills and names were
  // cut to one letter). A second game with long Norwegian names, on this 1080p TV and a 720p one, glass on and off:
  // the top 5 plates are about 60vw wide and centred with the arrows outside, and no name on the top 5, the standings
  // or the podium is cut short. -----
  srv.hub.dispatch({ type: 'restart' });
  await phase(host, 'lobby');
  const longNames = ['Kristoffer', 'Ingeborg Marie', 'Sondre og Lise', 'Gussi Og Emi🇳🇴🏆', 'Olav og Daniel', 'Live og mamma'];
  state().teams.forEach((tm, k) => srv.hub.dispatch({ type: 'join', teamId: tm.id, name: longNames[k] ?? tm.name, color: tm.color }));
  const small = await open('/display', { width: 1280, height: 720 }, 'tv 720p');
  await small.waitForSelector('#lobby:not([hidden])');
  srv.hub.dispatch({ type: 'start', seed: 11 });
  srv.hub.dispatch({ type: 'next' }); // ready
  srv.hub.dispatch({ type: 'next' }); // open
  await phase(host, 'open');
  for (const [k, tm] of state().teams.entries()) {
    await new Promise((r) => setTimeout(r, 80)); // different speeds, so the places differ
    srv.hub.dispatch({ type: 'answer', teamId: tm.id, option: k === 1 ? (state().q.correct[0] + 1) % 4 : state().q.correct[0] });
  }
  await phase(host, 'result');
  srv.hub.dispatch({ type: 'next' });
  await phase(host, 'ranks');
  const notCut = async (page, sel, what) => {
    const cut = await page.$$eval(sel, (els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent));
    assert.deepEqual(cut, [], `${what}: names cut short`);
  };
  for (const [page, label] of [[tv, '1080p'], [small, '720p']]) {
    await page.waitForSelector('body[data-rankanim=done]', { state: 'attached', timeout: 8000 });
    await page.waitForTimeout(400);
    const top = await page.evaluate(() => {
      const plate = document.querySelector('.top-list li .rank-plate').getBoundingClientRect();
      const arrow = document.querySelector('.top-list li .move').getBoundingClientRect();
      return { plate: plate.width / innerWidth, arrowOutside: arrow.right <= plate.left, off: Math.abs((plate.left + plate.right) / 2 - innerWidth / 2) };
    });
    assert.ok(top.plate > 0.5 && top.plate < 0.66, `${label}: the top 5 plates are about 60vw wide (${(top.plate * 100).toFixed(0)}vw)`);
    assert.ok(top.arrowOutside && top.off < 2, `${label}: the arrows sit outside and the plates are centred (off by ${top.off.toFixed(1)}px)`);
    assert.deepEqual(await page.$$eval('.top-list .rank-name', (els) => els.map((el) => el.textContent)), state().teams.toSorted((a, b) => b.score - a.score).slice(0, 5).map((tm) => tm.name));
    await notCut(page, '.top-list .rank-name', `the top 5 at ${label}`);
  }
  await shot(tv, 'quick-tv-top5-names');
  await shot(small, 'quick-tv-top5-names-720');
  srv.hub.dispatch({ type: 'settings', settings: { glass: false } });
  for (const [page, label] of [[tv, '1080p'], [small, '720p']]) {
    await page.waitForSelector('body:not(.glass)');
    await page.waitForTimeout(300);
    await notCut(page, '.top-list .rank-name', `the top 5 at ${label} with the plain look`);
  }
  await shot(tv, 'quick-glass-off-tv-top5-names');
  srv.hub.dispatch({ type: 'settings', settings: { glass: true } });
  await tv.waitForSelector('body.glass');
  // The next section's standings.
  for (let n = 0; n < 20 && state().phase !== 'section'; n++) srv.hub.dispatch({ type: ['ready', 'open'].includes(state().phase) ? 'skip' : 'next' });
  for (const [page, label] of [[tv, '1080p'], [small, '720p']]) {
    await page.waitForSelector('.standings-list');
    await page.waitForTimeout(1200);
    await notCut(page, '.standings-list .rank-name', `the standings at ${label}`);
  }
  await shot(tv, 'quick-tv-standings-names');
  // The podium: a two-line winner's name must not push the steps' points out of sight.
  for (let n = 0; n < 60 && state().phase !== 'over'; n++) srv.hub.dispatch({ type: ['ready', 'open'].includes(state().phase) ? 'skip' : 'next' });
  await phase(host, 'over');
  for (const [page, label] of [[tv, '1080p'], [small, '720p']]) {
    await page.waitForSelector('.podium');
    await page.waitForTimeout(4500);
    await notCut(page, '.step-name, .podium-rest li', `the podium at ${label}`);
    const inside = await page.evaluate(() => {
      const floor = document.querySelector('.podium').getBoundingClientRect().bottom;
      return [...document.querySelectorAll('.step:not(.empty) .step-block b')].every((el) => el.getBoundingClientRect().bottom <= floor + 1);
    });
    assert.ok(inside, `${label}: every step's points are above the podium's floor`);
  }
  await shot(tv, 'quick-tv-podium-names');
  await shot(small, 'quick-tv-podium-names-720');
  // So far no quiz had a "link at the end": nothing about one on any screen.
  assert.equal(await tv.locator('.tv-end-link').count(), 0);
  assert.equal(await alex.locator('.end-link').count(), 0);

  // ----- A Quick quiz with a "link at the end": the same long names, and the podium makes room for a QR card in the
  // right-hand margin (1080p and 720p, glass on and off); every phone gets a button, and the host a line. -----
  {
    const endLink = { url: 'https://example.com/neste-quiz?fra=proquiz', text: 'Meld deg på neste quiz her' };
    srv.hub.dispatch({ type: 'restart' });
    await phase(host, 'lobby');
    srv.hub.dispatch({ type: 'loadSet', set: { ...structuredClone(sample), endLink }, setId: null });
    srv.hub.dispatch({ type: 'start', seed: 12 });
    srv.hub.dispatch({ type: 'next' }); // ready
    srv.hub.dispatch({ type: 'next' }); // open
    await phase(host, 'open');
    assert.equal(await tv.locator('.tv-end-link').count(), 0, 'no link on the TV before the end');
    assert.equal(await alex.locator('.end-link').count(), 0, 'no link on a phone before the end');
    for (const [k, tm] of state().teams.entries()) {
      await new Promise((r) => setTimeout(r, 60));
      srv.hub.dispatch({ type: 'answer', teamId: tm.id, option: k === 2 ? (state().q.correct[0] + 1) % 4 : state().q.correct[0] });
    }
    for (let n = 0; n < 60 && state().phase !== 'over'; n++) srv.hub.dispatch({ type: ['ready', 'open'].includes(state().phase) ? 'skip' : 'next' });
    await phase(host, 'over');
    const apart = (a, b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
    const checkCard = async (page, label) => {
      await page.waitForSelector('.quick-podium.with-link .tv-end-link');
      await notCut(page, '.step-name, .podium-rest li', `the podium with a link at ${label}`);
      const b = await page.evaluate(() => ({
        card: document.querySelector('.tv-end-link').getBoundingClientRect().toJSON(),
        others: [...document.querySelectorAll('.quick-podium h1, .podium .step:not(.empty), .podium-rest li, .tv-brand')].map((el) => [el.className || el.tagName, el.getBoundingClientRect().toJSON()]),
        qr: document.querySelector('.tv-end-link .qr').getBoundingClientRect().width,
        w: innerWidth,
        h: innerHeight,
        floorOk: [...document.querySelectorAll('.step:not(.empty) .step-block b')].every((el) => el.getBoundingClientRect().bottom <= document.querySelector('.podium').getBoundingClientRect().bottom + 1),
      }));
      for (const [name, box] of b.others) assert.ok(apart(b.card, box), `${label}: the link card is clear of ${name}`);
      assert.ok(b.card.left >= 0 && b.card.top >= 0 && b.card.right <= b.w && b.card.bottom <= b.h, `${label}: the link card is on the screen`);
      assert.ok(b.qr >= b.w * 0.11, `${label}: the QR code is big enough to scan (${b.qr.toFixed(0)}px)`);
      assert.ok(b.floorOk, `${label}: every step's points are above the podium's floor`);
    };
    for (const [page, label] of [[tv, '1080p'], [small, '720p']]) {
      await page.waitForSelector('.podium');
      await page.waitForTimeout(4500); // the steps rise, then the card drops in
      await checkCard(page, label);
    }
    assert.equal(await tv.textContent('.tv-end-link-text'), endLink.text);
    assert.equal(await tv.textContent('.tv-end-link-url'), 'example.com/neste-quiz'); // the short address: no https://, no question part
    assert.equal(await tv.getAttribute('.tv-end-link .qr svg', 'aria-label'), endLink.url);
    await shot(tv, 'quick-tv-podium-link');
    await shot(small, 'quick-tv-podium-link-720');
    srv.hub.dispatch({ type: 'settings', settings: { glass: false } });
    for (const [page, label] of [[tv, '1080p'], [small, '720p']]) {
      await page.waitForSelector('body:not(.glass)');
      await page.waitForTimeout(300);
      await checkCard(page, `${label} with the plain look`);
    }
    await shot(tv, 'quick-glass-off-tv-podium-link');
    srv.hub.dispatch({ type: 'settings', settings: { glass: true } });
    await tv.waitForSelector('body.glass');
    // The phones: a real link with the text, opening in a new tab; 48px or more.
    await alex.waitForSelector('a.end-link');
    assert.equal(await alex.textContent('a.end-link .end-link-text'), endLink.text);
    assert.equal(await alex.getAttribute('a.end-link', 'href'), endLink.url);
    assert.equal(await alex.getAttribute('a.end-link', 'target'), '_blank');
    assert.match(await alex.getAttribute('a.end-link', 'rel'), /noopener/);
    assert.ok((await alex.locator('a.end-link').boundingBox()).height >= 48);
    await shot(alex, 'quick-phone-over-link');
    assert.match(await host.textContent('.host-end-link'), /The TV and the phones now show the link: example\.com\/neste-quiz/);
    await shot(host, 'quick-host-over-link');
    // Back to the lobby with the sample itself, as the parts below expect.
    srv.hub.dispatch({ type: 'restart' });
    srv.hub.dispatch({ type: 'loadSet', set: sample, setId: 'quick-sample' });
    await phase(host, 'lobby');
  }
  await small.context().close();

  // ----- The editor: a new Quick quiz -----
  const ed = await host.context().newPage();
  ed.on('pageerror', (e) => errors.push(`editor: ${e.message}`));
  ed.on('console', (m) => m.type() === 'error' && errors.push(`editor: ${m.text()}`));
  await ed.setViewportSize({ width: 1366, height: 900 });
  await ed.goto(`${base}/editor#quick-sample`);
  await ed.waitForSelector('.ed-sec');
  assert.equal(await ed.locator('.ed-sec').count(), 3);
  assert.equal(await ed.locator('.ed-mini').count(), 0); // the sample can't be changed
  // The sample's anagram: its row shows the word and the kind, and the dialog the letters as the sample mixed them
  // (nothing to change, so no Shuffle again).
  assert.match(await ed.textContent('.ed-qrow[data-c="0"][data-i="5"]'), /Anagram.*Elephant.*30 s/);
  await ed.click('.ed-qrow[data-c="0"][data-i="5"]');
  await ed.waitForSelector('#q-dialog[open] .ed-spell-preview .letter-tile');
  assert.equal((await ed.$$eval('.ed-spell-preview .letter-tile', (els) => els.map((el) => el.textContent))).join(''), 'NAPHELET');
  assert.equal(await ed.locator('.ed-shuffle').count(), 0);
  assert.equal(await ed.isDisabled('#q-form input[name=answer]'), true);
  await ed.click('#q-form button[value=done]');
  await ed.waitForSelector('#q-dialog:not([open])', { state: 'hidden' });
  await ed.click('#new-quiz'); // "What kind of quiz?"
  await ed.click('.ed-kind-modal[open] .ed-kind-quick');
  await ed.waitForSelector('.ed-sec input[name=sectionName]:not([disabled])');
  assert.equal(await ed.locator('.ed-sec').count(), 2);
  assert.match(await ed.textContent('#ed-problems'), /10 questions are still empty/);
  await ed.fill('.ed-sec:nth-of-type(1) input[name=sectionName]', 'Warm-up');
  await ed.fill('.ed-sec:nth-of-type(1) input[name=sectionSeconds]', '15');
  await ed.click('.ed-qrow[data-c="0"][data-i="0"]');
  await ed.waitForSelector('#q-dialog[open] input[name=option0]');
  await ed.fill('#q-form textarea', 'Which planet is closest to the Sun?');
  await ed.fill('#q-form input[name=option0]', 'Venus');
  await ed.fill('#q-form input[name=option1]', 'Mercury');
  await ed.fill('#q-form input[name=option2]', 'Mars');
  assert.match(await ed.textContent('#ed-problems'), /Warm-up, question 1: mark which answer is right/);
  await ed.check('#q-form input[name=correct][value="1"]');
  await ed.selectOption('#q-form select[name=points]', '2000');
  assert.equal(await ed.getAttribute('#q-form input[name=seconds]', 'placeholder'), '15');
  await ed.waitForTimeout(300);
  await shot(ed, 'quick-editor-question');
  // The Quick dialog on a laptop and a TV: the answers in a short list on the left, the picture and clip on the right.
  for (const [w, hgt] of [[1280, 800], [1920, 1080]]) {
    await ed.setViewportSize({ width: w, height: hgt });
    const fits = await ed.evaluate(() => {
      const r = (sel) => document.querySelector(sel).getBoundingClientRect();
      return { done: r('#q-form button[value=done]').bottom <= innerHeight, cols: r('.ed-q-media').left > r('.ed-q-main').right, scroll: document.querySelector('#q-form').scrollHeight - document.querySelector('#q-form').clientHeight };
    });
    assert.ok(fits.done && fits.cols, `${w}: Done in view, media beside the words`);
    assert.equal(fits.scroll, 0, `${w}: a Quick question without media needs no scrolling`);
    await shot(ed, `editor-space-quick-${w}`);
  }
  await ed.setViewportSize({ width: 1366, height: 900 });
  await ed.click('#q-form button[value=done]');
  await ed.waitForSelector('#q-dialog:not([open])', { state: 'hidden' });
  await ed.waitForFunction(() => /Mercury/.test(document.querySelector('.ed-qrow[data-c="0"][data-i="0"]').textContent)); // redrawn on the dialog's close event
  assert.match(await ed.textContent('.ed-qrow[data-c="0"][data-i="0"]'), /Double points/);
  // Move it down a place, then add a section.
  await ed.click('.ed-sec:nth-of-type(1) .ed-qitem:nth-child(1) .ed-down');
  assert.match(await ed.textContent('.ed-qrow[data-c="0"][data-i="1"]'), /closest to the Sun/);
  await ed.click('.ed-add-section');
  assert.equal(await ed.locator('.ed-sec').count(), 3);
  await ed.waitForFunction(() => document.querySelector('#ed-status').textContent === 'Saved');
  const saved = (await (await fetch(`${base}/api/sets`)).json()).find((q) => q.title === 'My quiz');
  const { set: mine } = await (await fetch(`${base}/api/sets/${saved.id}`)).json();
  assert.deepEqual(mine.sections[0].questions[1], { question: 'Which planet is closest to the Sun?', options: ['Venus', 'Mercury', 'Mars'], correct: 1, points: 2000 });
  assert.equal(mine.sections[0].seconds, 15);
  await shot(ed, 'quick-editor-sections');

  // Answers 1, 2 and 4 filled, 3 empty: answer 4 moves up to 3 (with its colour and shape) once the host leaves
  // the answers, the right answer moves with it, and reopening shows the same.
  await ed.click('.ed-qrow[data-c="0"][data-i="0"]');
  await ed.waitForSelector('#q-dialog[open] input[name=option0]');
  await ed.fill('#q-form textarea', 'Which one is a colour?');
  await ed.fill('#q-form input[name=option0]', 'Table');
  await ed.fill('#q-form input[name=option1]', 'Chair');
  await ed.fill('#q-form input[name=option3]', 'Green');
  await ed.check('#q-form input[name=correct][value="3"]'); // clicking inside the answers moves nothing yet
  assert.equal(await ed.inputValue('#q-form input[name=option3]'), 'Green');
  assert.match(await ed.textContent('.ed-opts-moved'), /Answer 4 will move up to answer 3/);
  await ed.click('#q-form textarea'); // leaving the answers
  await ed.waitForFunction(() => document.querySelector('#q-form input[name=option2]').value === 'Green');
  assert.equal(await ed.inputValue('#q-form input[name=option3]'), '');
  assert.equal(await ed.isChecked('#q-form input[name=correct][value="2"]'), true);
  assert.match(await ed.textContent('.ed-opts-moved'), /Answer 4 moved up to answer 3/);
  await shot(ed, 'quick-editor-moved-up');
  await ed.click('#q-form button[value=done]');
  await ed.waitForSelector('#q-dialog:not([open])', { state: 'hidden' });
  await ed.click('.ed-qrow[data-c="0"][data-i="0"]');
  await ed.waitForSelector('#q-dialog[open] input[name=option0]');
  assert.deepEqual(await ed.$$eval('#q-form .ed-opts input[type=text]', (els) => els.map((e) => e.value)), ['Table', 'Chair', 'Green', '']);
  assert.equal(await ed.isChecked('#q-form input[name=correct][value="2"]'), true);
  assert.equal(await ed.isHidden('.ed-opts-moved'), true);
  // Two right answers (any of them counts): Green and Red. Emptying "Chair" moves both up, ticks and all.
  await ed.fill('#q-form textarea', 'Which of these is a colour?');
  await ed.fill('#q-form input[name=option3]', 'Red');
  await ed.check('#q-form input[name=correct][value="3"]');
  assert.equal(await ed.isChecked('#q-form input[name=correct][value="2"]'), true); // ticking one more keeps the first
  await ed.fill('#q-form input[name=option1]', '');
  await ed.click('#q-form textarea'); // leaving the answers
  await ed.waitForFunction(() => document.querySelector('#q-form input[name=option1]').value === 'Green');
  assert.deepEqual(await ed.$$eval('#q-form .ed-opts input[type=text]', (els) => els.map((e) => e.value)), ['Table', 'Green', 'Red', '']);
  assert.deepEqual(await ed.$$eval('#q-form input[name=correct]', (els) => els.map((e) => e.checked)), [false, true, true, false]);
  assert.equal(await ed.locator('.ed-opt.right').count(), 2);
  await shot(ed, 'quick-editor-two-right');
  // Every answer right isn't allowed.
  await ed.check('#q-form input[name=correct][value="0"]');
  await ed.waitForFunction(() => /not every answer can be right/.test(document.querySelector('#ed-problems').textContent));
  await ed.uncheck('#q-form input[name=correct][value="0"]');
  // The kind of question: "Tick all that are right" keeps the marks (and there every answer may be right);
  // "Put in order" has no marks, just the places; back to "Pick one" brings the marks back.
  assert.equal(await ed.isChecked('.ed-kind-pills input[value=choice]'), true);
  await ed.click('.ed-kind-pills label:has(> input[value=multi])');
  assert.match(await ed.textContent('.ed-opts'), /Players must tick exactly these/);
  await ed.check('#q-form input[name=correct][value="0"]');
  await ed.waitForFunction(() => !/not every answer can be right/.test(document.querySelector('#ed-problems').textContent));
  await ed.uncheck('#q-form input[name=correct][value="0"]');
  let kinds = { set: await savedSet(saved.id, (s) => s.sections[0].questions[0].type === 'multi' && s.sections[0].questions[0].correct?.length === 2) };
  assert.deepEqual(kinds.set.sections[0].questions[0], { question: 'Which of these is a colour?', type: 'multi', options: ['Table', 'Green', 'Red'], correct: [1, 2] });
  await shot(ed, 'quick-editor-tick');
  await ed.click('.ed-kind-pills label:has(> input[value=order])');
  assert.equal(await ed.locator('.ed-opt-right:visible').count(), 0);
  assert.deepEqual(await ed.$$eval('.ed-opt-n', (els) => els.filter((el) => !el.hidden).map((el) => el.textContent)), ['1.', '2.', '3.', '4.']);
  assert.match(await ed.textContent('.ed-opts'), /Write the answers in the right order/);
  kinds = { set: await savedSet(saved.id, (s) => s.sections[0].questions[0].type === 'order') };
  assert.deepEqual(kinds.set.sections[0].questions[0], { question: 'Which of these is a colour?', type: 'order', options: ['Table', 'Green', 'Red'] });
  await shot(ed, 'quick-editor-order');
  await ed.click('.ed-kind-pills label:has(> input[value=choice])');
  assert.equal(await ed.locator('.ed-opt.right').count(), 2);
  await ed.click('#q-form button[value=done]');
  await ed.waitForSelector('#q-dialog:not([open])', { state: 'hidden' });
  await ed.waitForFunction(() => document.querySelectorAll('.ed-qrow[data-c="0"][data-i="0"] .ed-qright').length === 2);
  assert.match(await ed.textContent('.ed-qrow[data-c="0"][data-i="0"]'), /Green.*Red/);
  const again = { set: await savedSet(saved.id, (s) => !s.sections[0].questions[0].type) };
  assert.deepEqual(again.set.sections[0].questions[0], { question: 'Which of these is a colour?', options: ['Table', 'Green', 'Red'], correct: [1, 2] });
  await shot(ed, 'quick-editor-sections-two-right');

  // ----- A word to spell (spelling-plan.md step 4): Anagram, Missing letters and Type the answer. The answer rows
  // give way to Answer, a preview and "Other spellings that count"; an anagram's letters are saved as they are
  // shown, and Shuffle again changes both; switching kind keeps what was written. -----
  {
    const third = (s) => s.sections[0].questions[2];
    const previewTiles = () => ed.$$eval('.ed-spell-preview .letter-tile', (els) => els.map((el) => el.textContent));
    const sorted = (list) => [...list].sort().join('');
    const problemsSay = (re) => ed.waitForFunction((src) => new RegExp(src).test(document.querySelector('#ed-problems').textContent), re.source);
    await ed.click('.ed-qrow[data-c="0"][data-i="2"]');
    await ed.waitForSelector('#q-dialog[open] input[name=option0]');
    assert.deepEqual(await ed.$$eval('.ed-kind-pills label', (els) => els.map((el) => [el.querySelector('input').value, el.textContent])), [
      ['choice', 'Pick one'],
      ['multi', 'Tick all that are right'],
      ['order', 'Put in order'],
      ['anagram', 'Anagram'],
      ['gaps', 'Missing letters'],
      ['spell', 'Type the answer'],
    ]);
    assert.ok(await ed.$$eval('.ed-kind-pills span', (els) => els.every((el) => el.getBoundingClientRect().height >= 48)), 'every kind pill is 48px high');
    assert.equal(await ed.isHidden('.ed-spell'), true);
    assert.equal(await ed.getAttribute('#q-form input[name=seconds]', 'placeholder'), '15');
    // Written as "pick one" first: the one right answer becomes the word.
    await ed.fill('#q-form textarea', 'A spice for buns');
    await ed.fill('#q-form input[name=option0]', 'Cardamom');
    await ed.fill('#q-form input[name=option1]', 'Pepper');
    await ed.check('#q-form input[name=correct][value="0"]');
    await ed.click('.ed-kind-pills label:has(> input[value=anagram])');
    assert.equal(await ed.isHidden('.ed-opts'), true);
    assert.equal(await ed.isVisible('.ed-spell'), true);
    assert.equal(await ed.inputValue('#q-form input[name=answer]'), 'Cardamom');
    assert.match(await ed.textContent('.ed-spell'), /3 to 20 letters.*The players get the letters like this.*Shuffle again.*Other spellings that count/s);
    let letters = await previewTiles();
    assert.equal(sorted(letters), sorted(lettersOf('Cardamom')));
    assert.notEqual(letters.join(''), 'CARDAMOM');
    // A word to spell gets at least 30 seconds, and the dialog says so.
    assert.equal(await ed.getAttribute('#q-form input[name=seconds]', 'placeholder'), '30');
    assert.match(await ed.textContent('.ed-quick-row'), /A word to spell gets at least 30 s/);
    let word = await savedSet(saved.id, (s) => third(s).type === 'anagram');
    assert.deepEqual(third(word), { question: 'A spice for buns', type: 'anagram', answer: 'Cardamom', scramble: letters.join('') });
    await shot(ed, 'quick-editor-anagram');
    for (const [w, hgt] of [[1280, 800], [390, 844]]) {
      await ed.setViewportSize({ width: w, height: hgt });
      assert.ok(await ed.evaluate(() => document.querySelector('#q-form').scrollWidth <= document.querySelector('#q-form').clientWidth), `${w}: the spelling fields fit the dialog`);
      await shot(ed, `quick-editor-anagram-${w}`);
    }
    await ed.setViewportSize({ width: 1366, height: 900 });
    // Shuffle again: other letters in the preview, and those are the ones saved.
    await ed.click('.ed-shuffle');
    const shuffled = await previewTiles();
    assert.notEqual(shuffled.join(''), letters.join(''));
    assert.equal(sorted(shuffled), sorted(letters));
    word = await savedSet(saved.id, (s) => third(s).scramble === shuffled.join(''));
    assert.equal(third(word).scramble, shuffled.join(''));
    assert.ok(await ed.$eval('.ed-shuffle', (el) => el.getBoundingClientRect().height >= 48 && !/^\+/.test(el.textContent)));
    // Other spellings that count: commas between, at most 5, and the letters stay as they were.
    await ed.fill('#q-form input[name=accept]', 'a1, b2, c3, d4, e5, f6');
    assert.equal(await ed.isVisible('.ed-accept-many'), true);
    assert.equal(await ed.textContent('.ed-accept-many'), 'Only the first 5 count');
    word = await savedSet(saved.id, (s) => third(s).accept?.length === 5);
    assert.deepEqual(third(word).accept, ['a1', 'b2', 'c3', 'd4', 'e5']);
    await ed.fill('#q-form input[name=accept]', 'cardamon,  Cardamum , , ');
    assert.equal(await ed.isHidden('.ed-accept-many'), true);
    word = await savedSet(saved.id, (s) => third(s).accept?.length === 2);
    assert.deepEqual(third(word), { question: 'A spice for buns', type: 'anagram', answer: 'Cardamom', accept: ['cardamon', 'Cardamum'], scramble: shuffled.join('') });
    assert.deepEqual(await previewTiles(), shuffled);
    // Another answer gets letters of its own; an answer that cannot be an anagram is said, and shows no letters.
    await ed.fill('#q-form input[name=answer]', 'Kardemomme');
    letters = await previewTiles();
    assert.equal(sorted(letters), sorted(lettersOf('Kardemomme')));
    word = await savedSet(saved.id, (s) => third(s).answer === 'Kardemomme');
    assert.equal(third(word).scramble, letters.join(''));
    await ed.fill('#q-form input[name=answer]', 'Aa');
    await problemsSay(/Warm-up, question 3: the answer must have 3 to 20 letters, and at least two different ones/);
    assert.equal(await ed.isHidden('.ed-spell-preview'), true);
    assert.equal(await ed.locator('.ed-spell small.bad').count(), 1);
    await shot(ed, 'quick-editor-anagram-bad');
    await ed.fill('#q-form input[name=answer]', '');
    await problemsSay(/Warm-up, question 3: write the answer/);
    await ed.fill('#q-form input[name=answer]', 'Cardamom');
    assert.equal(await ed.locator('.ed-spell small.bad').count(), 0);
    letters = await previewTiles();
    // Missing letters: an example with holes (the game picks them), nothing to shuffle and no letters saved.
    await ed.click('.ed-kind-pills label:has(> input[value=gaps])');
    assert.equal(await ed.inputValue('#q-form input[name=answer]'), 'Cardamom');
    assert.match(await ed.textContent('.ed-spell-preview'), /An example\. The game picks which letters to hide/);
    const holes = await ed.$$eval('.ed-spell-preview .slot', (els) => els.map((el) => (el.classList.contains('hole') ? null : el.textContent)));
    assert.equal(holes.length, 8);
    assert.equal(holes.filter((x) => x === null).length, 4);
    holes.forEach((x, k) => x !== null && assert.equal(x, 'CARDAMOM'[k]));
    assert.equal(await ed.locator('.ed-spell-preview .letter-tile, .ed-shuffle').count(), 0);
    word = await savedSet(saved.id, (s) => third(s).type === 'gaps');
    assert.deepEqual(third(word), { question: 'A spice for buns', type: 'gaps', answer: 'Cardamom', accept: ['cardamon', 'Cardamum'] });
    await shot(ed, 'quick-editor-gaps');
    await ed.fill('#q-form input[name=answer]', 'Ab');
    await problemsSay(/Warm-up, question 3: the answer must have 3 to 20 letters(?!,)/);
    await ed.fill('#q-form input[name=answer]', 'Cardamom');
    // Type the answer: no preview at all, and any answer with a letter will do.
    await ed.click('.ed-kind-pills label:has(> input[value=spell])');
    assert.equal(await ed.isHidden('.ed-spell-preview'), true);
    assert.match(await ed.textContent('.ed-spell'), /What the players must type/);
    word = await savedSet(saved.id, (s) => third(s).type === 'spell');
    assert.deepEqual(third(word), { question: 'A spice for buns', type: 'spell', answer: 'Cardamom', accept: ['cardamon', 'Cardamum'] });
    await ed.fill('#q-form input[name=answer]', '?!');
    await problemsSay(/Warm-up, question 3: the answer must have a letter or a number/);
    await ed.fill('#q-form input[name=answer]', 'Cardamom');
    await shot(ed, 'quick-editor-spell');
    // Back to "Pick one": the answers and the mark are as they were left, and nothing of the word is saved.
    await ed.click('.ed-kind-pills label:has(> input[value=choice])');
    assert.equal(await ed.isHidden('.ed-spell'), true);
    assert.deepEqual(await ed.$$eval('.ed-opts input[type=text]', (els) => els.map((e) => e.value)), ['Cardamom', 'Pepper', '', '']);
    assert.equal(await ed.isChecked('#q-form input[name=correct][value="0"]'), true);
    assert.equal(await ed.getAttribute('#q-form input[name=seconds]', 'placeholder'), '15');
    word = await savedSet(saved.id, (s) => !third(s).type);
    assert.deepEqual(third(word), { question: 'A spice for buns', options: ['Cardamom', 'Pepper'], correct: 0 });
    // And to the anagram again: the word, the other spellings and the letters are still there.
    await ed.click('.ed-kind-pills label:has(> input[value=anagram])');
    assert.equal(await ed.inputValue('#q-form input[name=answer]'), 'Cardamom');
    assert.equal(await ed.inputValue('#q-form input[name=accept]'), 'cardamon,  Cardamum , , ');
    assert.deepEqual(await previewTiles(), letters);
    const want = { question: 'A spice for buns', type: 'anagram', answer: 'Cardamom', accept: ['cardamon', 'Cardamum'], scramble: letters.join('') };
    word = await savedSet(saved.id, (s) => third(s).type === 'anagram');
    assert.deepEqual(third(word), want);
    await ed.click('#q-form button[value=done]');
    await ed.waitForSelector('#q-dialog:not([open])', { state: 'hidden' });
    // The row: the kind, the word and the 30 seconds.
    await ed.waitForFunction(() => document.querySelector('.ed-qrow[data-c="0"][data-i="2"] .ed-qright.word'));
    assert.match(await ed.textContent('.ed-qrow[data-c="0"][data-i="2"]'), /A spice for buns.*Anagram.*Cardamom.*30 s/);
    assert.equal(await ed.locator('.ed-qrow[data-c="0"][data-i="2"].bad').count(), 0);
    await shot(ed, 'quick-editor-sections-spelling');
    // Opened again and closed without a change, it is still the same anagram with the same letters: in the dialog,
    // through the API and in the file on disk.
    await ed.click('.ed-qrow[data-c="0"][data-i="2"]');
    await ed.waitForSelector('#q-dialog[open] .ed-spell-preview .letter-tile');
    assert.equal(await ed.isChecked('.ed-kind-pills input[value=anagram]'), true);
    assert.equal(await ed.inputValue('#q-form input[name=accept]'), 'cardamon, Cardamum');
    assert.deepEqual(await previewTiles(), letters);
    await ed.click('#q-form button[value=done]');
    await ed.waitForSelector('#q-dialog:not([open])', { state: 'hidden' });
    await ed.waitForFunction(() => document.querySelector('#ed-status').textContent === 'Saved');
    assert.deepEqual(third(await savedSet(saved.id, () => true)), want);
    assert.deepEqual(third(JSON.parse(readFileSync(join(dataDir, 'sets', `${saved.id}.json`), 'utf8'))), want);
    // An anagram that came without letters of its own (written by hand, or by an AI) gets the ones the dialog shows.
    const bare = structuredClone(await savedSet(saved.id, () => true));
    bare.sections[0].questions[3] = { question: 'A yellow fruit', type: 'anagram', answer: 'Banana' };
    await fetch(`${base}/api/sets/${saved.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ set: bare }) });
    await ed.reload();
    await ed.waitForSelector('.ed-qrow[data-c="0"][data-i="3"] .ed-qright.word');
    await ed.click('.ed-qrow[data-c="0"][data-i="3"]');
    await ed.waitForSelector('#q-dialog[open] .ed-spell-preview .letter-tile');
    const shown = (await previewTiles()).join('');
    await ed.click('#q-form button[value=done]');
    await ed.waitForSelector('#q-dialog:not([open])', { state: 'hidden' });
    const fourth = (await savedSet(saved.id, (s) => s.sections[0].questions[3].scramble)).sections[0].questions[3];
    assert.deepEqual(fourth, { question: 'A yellow fruit', type: 'anagram', answer: 'Banana', scramble: shown });
  }

  // ----- Making a Quick quiz with AI -----
  await ed.click('#ai-quiz');
  await ed.waitForSelector('#ai-dialog[open]');
  await ed.selectOption('#ai-form select[name=kind]', 'quick');
  assert.equal(await ed.locator('#ai-form select[name=categories]').isHidden(), true);
  await ed.selectOption('#ai-form select[name=sections]', '2');
  await ed.selectOption('#ai-form select[name=perSection]', '3');
  await ed.selectOption('#ai-form select[name=lang]', 'no');
  await ed.fill('#ai-form textarea[name=topics]', 'Film\nMusikk');
  // The number of sections sits above the topics (it decides how many to write), and the hint says the number.
  assert.deepEqual(await ed.$$eval('#ai-form select[name=sections], #ai-form textarea[name=topics]', (els) => els.map((el) => el.name)), ['sections', 'topics']);
  assert.match(await ed.textContent('.ai-topics small'), /^2 topics, one per line/);
  await ed.selectOption('#ai-form select[name=sections]', '1');
  assert.match(await ed.textContent('.ai-topics small'), /^One topic/);
  assert.match(await ed.textContent('.ai-too-many'), /Only the first 1 topics/);
  await ed.selectOption('#ai-form select[name=sections]', '2');
  await shot(ed, 'quick-editor-ai-dialog');
  const request = await ed.inputValue('#ai-request');
  assert.match(request, /Exactly 2 sections with exactly 3 questions each/);
  assert.match(request, /"Film", "Musikk"/);
  assert.match(request, /Norwegian \(bokmål\)/);
  assert.equal(await ed.textContent('.ai-fill'), 'Make the quiz');
  await shot(ed, 'quick-editor-ai-request');
  // Spelling questions are only asked for with the tick (off to begin with), and only a Quick quiz has it.
  assert.doesNotMatch(request, /anagram|SPELLING/i);
  assert.equal(await ed.isChecked('#ai-form input[name=spelling]'), false);
  assert.equal(await ed.textContent('#ai-form label.check:has(input[name=spelling])'), 'Spelling questions too (anagrams, missing letters, type the answer)');
  assert.ok(await ed.$eval('#ai-form label.check:has(input[name=spelling])', (el) => el.getBoundingClientRect().height >= 48));
  await ed.check('#ai-form input[name=spelling]');
  const spellingRequest = await ed.inputValue('#ai-request');
  assert.match(spellingRequest, /SPELLING QUESTIONS\n- About 1 in 4 questions is a spelling question/);
  assert.match(spellingRequest, /"type": "anagram", "answer": "Elefant"/);
  await ed.evaluate(() => document.querySelector('#ai-form input[name=spelling]').scrollIntoView({ block: 'center' }));
  await shot(ed, 'quick-editor-ai-dialog-spelling');
  await ed.selectOption('#ai-form select[name=kind]', 'board');
  assert.equal(await ed.locator('#ai-form input[name=spelling]').isHidden(), true);
  assert.doesNotMatch(await ed.inputValue('#ai-request'), /anagram|SPELLING/i);
  await ed.selectOption('#ai-form select[name=kind]', 'quick');
  assert.equal(await ed.isChecked('#ai-form input[name=spelling]'), true);
  // The reply is shaped like the owner's first real one (2026-10-11): no "type" on any question, a "tick all" question
  // with a list answer, a "put in order" question with the first option as its answer, and one that sounds like
  // "tick all" but has one answer (that one stays pick one and is flagged).
  const q = (question, options, answer) => ({ question, options, answer });
  const aiQuiz = {
    title: 'Film og musikk',
    sections: [
      {
        name: 'Film',
        questions: [
          q('Hvem regisserte Haisommer?', ['Lucas', 'Spielberg', 'Scorsese', 'Nolan'], 'Spielberg'),
          q('Hvilket år kom Titanic?', ['1995', '1997', '1999', '2001'], '1997'),
          q('Sant eller usant: Shrek er grønn.', ['Sant', 'Usant'], 'Sant'),
          q('Sorter disse Disney-filmene fra eldst til nyest.', ['Snøhvit og de syv dvergene', 'Den lille havfruen', 'Løvenes konge', 'Frost'], 'Snøhvit og de syv dvergene'),
        ],
      },
      {
        name: 'Musikk',
        questions: [
          q('Hvem sang Thriller?', ['Prince', 'Madonna', 'Michael Jackson', 'Sting'], 'Michael Jackson'),
          q('Hvor mange strenger har en fiolin?', ['Tre', 'Fire', 'Fem', 'Seks'], 'Fire'),
          q('Hvilket band ga ut Abbey Road?', ['Queen', 'ABBA', 'Oasis', 'The Beatles'], 'The Beatles'),
          q('Hvilke av disse bandene er norske?', ['a-ha', 'ABBA', 'Röyksopp', 'Oasis'], ['a-ha', 'Röyksopp']),
          q('Hvilke av disse artistene er svenske?', ['Sigrid', 'Zara Larsson', 'Aurora', 'Karpe'], 'Zara Larsson'),
          { question: 'Instrumentet med 88 tangenter.', type: 'anagram', answer: 'Piano' },
          { question: 'Hva heter hovedstaden i Norge?', answer: 'Oslo' },
        ],
      },
    ],
  };
  await ed.fill('#ai-reply', `Her er quizen!\n\n\`\`\`json\n${JSON.stringify(aiQuiz, null, 2)}\n\`\`\``);
  await ed.click('.ai-fill');
  await ed.waitForSelector('#ai-dialog:not([open])', { state: 'hidden' });
  await ed.waitForSelector('.ai-note');
  assert.equal(await ed.locator('.ed-sec').count(), 2);
  assert.match(await ed.textContent('.ed-qrow[data-c="1"][data-i="0"]'), /Michael Jackson/);
  assert.match(await ed.textContent('#ed-problems'), /Everything is ready to play/);
  // The note says what was read, and flags the one to check.
  assert.equal(await ed.textContent('.ai-summary'), 'Read 11 questions: 7 pick one, 1 tick all that are right, 1 put in order, 1 unscramble the letters, 1 type the answer.');
  assert.deepEqual(await ed.$$eval('.ai-suspect', (els) => els.map((el) => el.textContent)), ['Musikk, question 5: the question sounds like “tick all that are right”, but it was read as “pick one”. Check its kind.']);
  assert.match(await ed.textContent('.ed-qrow[data-c="0"][data-i="3"]'), /In order/);
  assert.match(await ed.textContent('.ed-qrow[data-c="1"][data-i="3"]'), /Tick all/);
  await ed.evaluate(() => document.querySelector('.ai-note').scrollIntoView({ block: 'center' }));
  await shot(ed, 'quick-editor-ai-summary');
  const madeId = (await (await fetch(`${base}/api/sets`)).json()).find((x) => x.title === 'Film og musikk').id;
  const madeSet = (await (await fetch(`${base}/api/sets/${madeId}`)).json()).set;
  assert.deepEqual(madeSet.sections[0].questions[3], { question: 'Sorter disse Disney-filmene fra eldst til nyest.', type: 'order', options: ['Snøhvit og de syv dvergene', 'Den lille havfruen', 'Løvenes konge', 'Frost'] });
  assert.deepEqual(madeSet.sections[1].questions[3], { question: 'Hvilke av disse bandene er norske?', type: 'multi', options: ['a-ha', 'ABBA', 'Röyksopp', 'Oasis'], correct: [0, 2] });
  assert.deepEqual(madeSet.sections[1].questions[4], { question: 'Hvilke av disse artistene er svenske?', options: ['Sigrid', 'Zara Larsson', 'Aurora', 'Karpe'], correct: 1 });
  // A word to spell keeps its word and gets no options; without a type and without options it is "type the answer".
  assert.deepEqual(madeSet.sections[1].questions[5], { question: 'Instrumentet med 88 tangenter.', type: 'anagram', answer: 'Piano' });
  assert.deepEqual(madeSet.sections[1].questions[6], { question: 'Hva heter hovedstaden i Norge?', type: 'spell', answer: 'Oslo' });
  assert.match(await ed.textContent('.ed-qrow[data-c="1"][data-i="5"]'), /Piano/);
  await ed.evaluate(() => scrollTo(0, 0));
  await shot(ed, 'quick-editor-ai-made');

  // ----- Share: a Quick quiz can be tried alone from its link ("Try it yourself", the /play page) -----
  await ed.click('.ed-head .ed-share');
  await ed.waitForSelector('#share-dialog[open] .share-row');
  assert.equal(await ed.textContent('#share-form .share-play'), 'Try it yourself');
  assert.match(await ed.getAttribute('#share-form .share-play', 'href'), /^\/play#local\.[a-z0-9-]+$/); // the saved quiz itself, played from this laptop
  assert.ok(await ed.$eval('#share-form .share-play', (el) => el.getBoundingClientRect().height >= 48));
  await shot(ed, 'quick-editor-share');
  const [tryIt] = await Promise.all([ed.context().waitForEvent('page'), ed.click('#share-form .share-play')]);
  tryIt.on('pageerror', (e) => errors.push(`try it: ${e.message}`));
  await tryIt.waitForSelector('body[data-play=start]', { state: 'attached' });
  assert.equal(await tryIt.textContent('#play-card .quiz-title'), await ed.inputValue('.ed-name input'));
  assert.equal(await tryIt.textContent('.play-go'), 'Start');
  assert.equal(await tryIt.getAttribute('body', 'data-local'), 'yes');
  await tryIt.close();
  await ed.bringToFront();
  await ed.click('#share-form .ed-dialog-actions button');
  await ed.waitForSelector('#share-dialog:not([open])', { state: 'attached' });

  // ----- Filling the empty spots of a Quick quiz with AI -----
  const holes = {
    v: 1,
    kind: 'quick',
    title: 'Half done',
    sections: [
      {
        name: 'Animals',
        questions: [
          { question: 'Which animal says moo?', options: ['Horse', 'Cow', 'Sheep', 'Pig'], correct: 1 },
          { question: 'How many legs does a spider have?', options: ['Six', 'Eight'], correct: 1 },
          { question: 'Which of these are mammals?', type: 'multi', options: ['Whale', 'Shark', 'Bat', 'Frog'] },
          { question: '', options: [] },
        ],
      },
      { name: '', questions: [{ question: 'Which planet is closest to the Sun?', options: ['Venus', 'Earth', 'Mercury', 'Mars'] }] },
    ],
  };
  const { id: holesId } = await (await fetch(`${base}/api/sets`, { method: 'POST', body: JSON.stringify({ set: holes }) })).json();
  await ed.goto(`${base}/editor#${holesId}`);
  await ed.reload(); // only the hash changed, so make the editor open that quiz
  await ed.waitForFunction(() => document.querySelector('.ed-name input')?.value === 'Half done');
  await ed.click('.ai-fill-open');
  await ed.waitForSelector('#ai-dialog[open]');
  assert.equal(await ed.inputValue('#ai-form input[name=target]'), '5'); // the most any section has, at least 5
  let missing = await ed.textContent('.ai-gaps');
  assert.match(missing, /Empty questions: 1/);
  assert.match(missing, /Questions missing answer options: 1/);
  assert.match(missing, /Questions without a right answer marked: 2/);
  assert.match(missing, /Sections without a name: 1/);
  assert.match(missing, /New questions to add: 5/);
  await ed.fill('#ai-form input[name=target]', '4');
  await ed.waitForFunction(() => document.querySelector('.ai-gaps').textContent.includes('New questions to add: 3'));
  const fillRequest = await ed.inputValue('#ai-request');
  assert.match(fillRequest, /"options": \["Six", "Eight", "", ""\], "answer": "Eight"/);
  assert.match(fillRequest, /3 of them are new questions/);
  assert.match(fillRequest, /in English, like the rest/);
  await shot(ed, 'quick-editor-fill-dialog');
  const fillReply = {
    title: 'Half done',
    sections: [
      {
        name: 'Animals',
        questions: [
          q('Which animal says moo?', ['Horse', 'Cow', 'Sheep', 'Pig'], 'Cow'),
          q('How many legs does a spider have?', ['Six', 'Eight', 'Ten', 'Twelve'], 'Eight'),
          { question: 'Which of these are mammals?', type: 'multi', options: ['Whale', 'Shark', 'Bat', 'Frog'], answer: ['Whale', 'Bat'] },
          q('Which bird cannot fly?', ['Eagle', 'Penguin', 'Sparrow', 'Owl'], 'Penguin'),
        ],
      },
      {
        name: 'Space',
        questions: [
          q('Which planet is closest to the Sun?', ['Venus', 'Earth', 'Mercury', 'Mars'], 'Mercury'),
          q('True or false: the Sun is a star.', ['True', 'False'], 'True'),
          { question: 'Put these in order, closest to the Sun first.', type: 'order', options: ['Mercury', 'Venus', 'Earth'] },
          q('How many moons does Mars have?', ['None', 'One', 'Two', 'Three'], 'Two'),
        ],
      },
    ],
  };
  await ed.fill('#ai-reply', '```json\n' + JSON.stringify(fillReply, null, 2) + '\n```');
  await ed.click('.ai-fill-gaps');
  await ed.waitForSelector('#ai-dialog:not([open])', { state: 'hidden' });
  await ed.waitForSelector('.ai-note');
  assert.match(await ed.textContent('.ai-note'), /Filled in with AI: 7 questions/);
  assert.match(await ed.textContent('.ai-note'), /3 of them are new questions/);
  assert.equal(await ed.textContent('.ai-summary'), 'Filled in or added: 7 questions: 5 pick one, 1 tick all that are right, 1 put in order.');
  assert.equal(await ed.locator('.ai-suspect').count(), 0);
  assert.deepEqual(await ed.$$eval('.ed-qrow.ai-filled', (els) => els.map((el) => `${el.dataset.c}-${el.dataset.i}`)), ['0-1', '0-2', '0-3', '1-0', '1-1', '1-2', '1-3']);
  assert.equal(await ed.inputValue('.ed-sec:nth-of-type(2) input[name=sectionName]'), 'Space');
  assert.match(await ed.textContent('.ed-qrow[data-c="0"][data-i="0"]'), /Cow/);
  assert.match(await ed.textContent('.ed-qrow[data-c="1"][data-i="2"]'), /1\.\s*Mercury/);
  assert.match(await ed.textContent('#ed-problems'), /Everything is ready to play/);
  await shot(ed, 'quick-editor-filled');
  const filledSet = await savedSet(holesId, (s) => s.sections[1]?.questions[2]?.type === 'order' && s.sections[0]?.questions[1]?.correct === 1);
  assert.deepEqual(filledSet.sections[0].questions[1], { question: 'How many legs does a spider have?', options: ['Six', 'Eight', 'Ten', 'Twelve'], correct: 1 });
  assert.deepEqual(filledSet.sections[0].questions[2].correct, [0, 2]);
  assert.deepEqual(filledSet.sections[1].questions[2], { question: 'Put these in order, closest to the Sun first.', type: 'order', options: ['Mercury', 'Venus', 'Earth'] });
  assert.equal(filledSet.sections[1].questions.length, 4);
  // Nothing missing any more: the number starts at 5 again (so 2 could still be added); at 4 the dialog says nothing is missing.
  await ed.click('.ai-fill-open');
  await ed.waitForSelector('#ai-dialog[open]');
  assert.match(await ed.textContent('.ai-gaps'), /^This is missing:New questions to add: 2$/);
  await ed.fill('#ai-form input[name=target]', '4');
  await ed.waitForFunction(() => document.querySelector('.ai-gaps').textContent.includes('Nothing is missing'));
  assert.equal(await ed.locator('.ai-fill-gaps').isDisabled(), true);
  await ed.fill('#ai-form input[name=target]', '6');
  await ed.waitForFunction(() => document.querySelector('.ai-gaps').textContent.includes('New questions to add: 4'));
  assert.equal(await ed.locator('.ai-fill-gaps').isDisabled(), false);
  await ed.click('#ai-form button[value=cancel]');
  await ed.waitForSelector('#ai-dialog:not([open])', { state: 'hidden' });

  // The new quiz can be played: it's in the lobby's picker after a restart of the game.
  srv.hub.dispatch({ type: 'restart' });
  await phase(host, 'lobby');
  await host.evaluate(() => window.dispatchEvent(new Event('focus')));
  await host.waitForFunction(() => [...document.querySelectorAll('#set-picker option')].some((o) => o.textContent === 'Film og musikk · Quick quiz' && !o.disabled));

  // ----- Spelling questions on the phones (spelling-plan.md step 2): letter tiles that fade as they are used, a real
  // keyboard, and a typing field. A game of its own on a second server with three phones; the quiz is saved through
  // the API, since the editor comes later. And on the TV and the host page (step 3): a 1080p TV, a 720p one and the
  // host laptop follow the same game: the places and the mixed-up letters, the word landing letter by letter at the
  // result, and for the host the word all along and what the players got wrong. -----
  {
    const srv2 = await startServer({ port: 3461, quiet: true, dataDir: mkdtempSync(join(tmpdir(), 'proquiz-spell-')) });
    const base2 = `http://127.0.0.1:${srv2.info.port}`;
    const st = () => srv2.hub.getState();
    const go = (action) => srv2.hub.dispatch(action);
    try {
      const quiz = {
        v: 1,
        kind: 'quick',
        title: 'Spelling test',
        lang: 'en',
        languages: ['no'],
        sections: [
          {
            name: 'Spell it',
            questions: [
              { question: 'A spice for buns. Unscramble it!', type: 'anagram', answer: 'Cardamom', translations: { no: { question: 'Et krydder til boller. Finn ordet!', answer: 'Kardemomme' } } },
              { question: 'Norwegian for blueberry jam', type: 'gaps', answer: 'Blåbærsyltetøy' },
              { question: 'What is the capital of Norway?', type: 'spell', answer: 'Oslo', seconds: 6 },
              { question: 'Norwegian for “the human rights”', type: 'anagram', answer: 'Menneskerettighetene' },
            ],
          },
        ],
      };
      const id = (await (await fetch(`${base2}/api/sets`, { method: 'POST', body: JSON.stringify({ set: quiz }) })).json()).id;
      const saved = await (await fetch(`${base2}/api/sets/${id}`)).json();
      assert.equal(saved.problems?.length ?? 0, 0, 'the spelling quiz is saved without problems');
      assert.deepEqual(saved.set.sections[0].questions.map((q) => [q.type, q.answer, 'options' in q]), [['anagram', 'Cardamom', false], ['gaps', 'Blåbærsyltetøy', false], ['spell', 'Oslo', false], ['anagram', 'Menneskerettighetene', false]]);
      go({ type: 'loadSet', set: saved.set, setId: id });

      const join = async (name, n, lang = null) => {
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
        const p = await ctx.newPage();
        p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
        p.on('console', (m) => m.type() === 'error' && errors.push(`${name}: ${m.text()}`));
        p.on('dialog', (d) => (errors.push(`${name}: a browser dialog appeared: ${d.message()}`), d.dismiss()));
        await p.goto(`${base2}/`);
        await p.waitForSelector('#join:not([hidden])');
        await p.fill('#name', name);
        await p.click(`#swatches label:nth-child(${n})`);
        if (lang) await p.click(`#lang-pills label:has(> input[value=${lang}])`);
        await p.click('#join-btn');
        await p.waitForSelector('#team:not([hidden])');
        return p;
      };
      // The TV (1080p and 720p) and the host page of this second game.
      const open2 = async (path, viewport, label) => {
        const ctx = await browser.newContext({ viewport });
        const p = await ctx.newPage();
        p.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
        p.on('console', (m) => m.type() === 'error' && errors.push(`${label}: ${m.text()}`));
        p.on('dialog', (d) => (errors.push(`${label}: a browser dialog appeared: ${d.message()}`), d.dismiss()));
        await p.goto(base2 + path);
        return p;
      };
      const host2 = await open2('/host', { width: 1366, height: 768 }, 'spelling host');
      const tv2 = await open2('/display', { width: 1920, height: 1080 }, 'spelling tv');
      const tv720 = await open2('/display', { width: 1280, height: 720 }, 'spelling tv 720p');
      const tvs = [[tv2, '1080p'], [tv720, '720p']];
      await host2.waitForSelector('#lobby:not([hidden])');
      for (const [page] of tvs) await page.waitForSelector('#lobby:not([hidden])');
      // What a TV shows of the word: the places (null = empty), the letters to pick from, and whether it all fits.
      const tvPlaces = (page) => page.$$eval('.tv-spell .tv-slot', (els) => els.map((el) => (el.classList.contains('hole') ? null : el.textContent)));
      const tvLetters = (page) => page.$$eval('.tv-spell .tv-letter', (els) => els.map((el) => el.textContent));
      const tvFits = async (page, label) => {
        const box = await page.evaluate(() => {
          const r = document.querySelector('.tv-spell').getBoundingClientRect();
          const rows = (sel) => new Set([...document.querySelectorAll(sel)].map((el) => el.offsetTop)).size; // (not moved by a letter's pop-in)
          const stage = document.querySelector('.tv-stage').getBoundingClientRect();
          return { in: r.left >= stage.left - 1 && r.right <= stage.right + 1 && r.bottom <= innerHeight && r.top >= 0, wide: document.documentElement.scrollWidth <= innerWidth, slotRows: rows('.tv-slot'), letterRows: rows('.tv-letter') };
        });
        assert.ok(box.in && box.wide, `the word fits the TV (${label})`);
        assert.ok(box.slotRows <= 1 && box.letterRows <= 1, `the places and the letters are one row each (${label}): ${JSON.stringify(box)}`);
      };
      const tvText = async (page) => (await page.innerText('#game')).replace(/\s+/g, '');
      const hostText = async (sel) => (await host2.innerText(sel)).replace(/\s+/g, ' ').trim();
      // The word has landed on a TV: every letter's animation is over.
      const landed = (page) => page.waitForFunction(() => document.querySelector('.tv-spell.result') && document.getAnimations().every((a) => a.playState !== 'running' || !a.effect?.target?.closest?.('.tv-spell, .quick-verdict')));

      const anna = await join('Anna', 1);
      const nils = await join('Nils', 6, 'no'); // reads the quiz in Norwegian
      const tore = await join('Tore', 3);
      const all = [anna, nils, tore];
      const idOf = (name) => st().teams.find((tm) => tm.name === name).id;
      const fitsWidth = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

      // The letter tiles: what the places show, the tiles with whether each is used, and a tap on a letter.
      const places = (p) => p.$$eval('.spell-slots .slot', (els) => els.map((el) => ({ hole: el.classList.contains('hole'), text: el.textContent })));
      const tiles = (p) => p.$$eval('.spell-letters .letter-tile', (els) => els.map((el) => ({ text: el.textContent, used: el.classList.contains('used'), off: el.getAttribute('aria-disabled') })));
      const tapLetter = async (p, letter) => {
        const i = (await tiles(p)).findIndex((tl) => tl.text === letter && !tl.used);
        assert.ok(i >= 0, `no unused tile with ${letter}`);
        await p.locator('.spell-letters .letter-tile').nth(i).tap();
      };
      const spellOut = async (p, word) => {
        const want = lettersOf(word);
        for (const [k, pl] of (await places(p)).entries()) if (pl.hole && !pl.text && want[k]) await tapLetter(p, want[k]);
      };
      const sorted = (list) => [...list].sort();
      const text = async (p) => (await p.innerText('#stage')).replace(/\s+/g, ' ');
      // From wherever the game is to the next question, open for answers.
      const openNext = async () => {
        for (let n = 0; n < 6 && st().phase !== 'ready'; n++) go({ type: 'next' });
        assert.equal(st().phase, 'ready');
        // Get ready: the question, and nothing of the word yet.
        await anna.waitForSelector('.ready-dots');
        assert.equal(await anna.locator('.spell, .spell-form, .choices').count(), 0);
        // Nothing of the word on a TV either, and the host has it already.
        for (const [page] of tvs) {
          await page.waitForSelector('.quick-ready');
          assert.equal(await page.locator('.tv-spell, .quick-opts').count(), 0);
          assert.doesNotMatch(await tvText(page), new RegExp(lettersOf(st().q.answer).join(''), 'i'));
        }
        await host2.waitForSelector('body[data-phase=ready] .host-quick .answer');
        assert.equal(await hostText('.host-quick .answer'), `Answer: ${st().q.answer}`);
        go({ type: 'next' });
        assert.equal(st().phase, 'open');
        for (const [page] of tvs) await page.waitForSelector('.quick-q.spelling:not(.settled)');
        await host2.waitForSelector('body[data-phase=open]', { state: 'attached' });
      };

      go({ type: 'start', seed: 21 });
      await anna.waitForSelector('.kicker'); // the section card
      await shot(anna, 'quick-spell-phone-section');

      // Question 1, an anagram. Anna and Tore get the English word's letters, Nils the Norwegian word's.
      await openNext();
      for (const p of all) await p.waitForSelector('.spell');
      assert.equal(await anna.textContent('.phone-question'), 'A spice for buns. Unscramble it!');
      assert.equal(await nils.textContent('.phone-question'), 'Et krydder til boller. Finn ordet!');
      assert.deepEqual((await tiles(anna)).map((tl) => tl.text), (await tiles(tore)).map((tl) => tl.text), 'the same mixed-up letters on every phone');
      assert.deepEqual(sorted((await tiles(anna)).map((tl) => tl.text)), sorted(lettersOf('Cardamom')));
      assert.deepEqual(sorted((await tiles(nils)).map((tl) => tl.text)), sorted(lettersOf('Kardemomme')));
      assert.equal(await anna.locator('.choices').count(), 0);
      assert.equal(await anna.isDisabled('#submit-answers'), true);
      assert.equal(await anna.getAttribute('.spell-slots', 'aria-live'), 'polite');
      // The TVs: the same mixed-up letters as the phones (the main language), eight empty places, no answer tiles.
      for (const [page, label] of tvs) {
        assert.deepEqual(await tvLetters(page), (await tiles(anna)).map((tl) => tl.text), `the phones' letters in the same order (${label})`);
        assert.deepEqual(await tvPlaces(page), Array(8).fill(null));
        assert.equal(await page.locator('.quick-opts, .quick-opt, .quick-bars').count(), 0);
        assert.equal(await page.textContent('.quick-style'), 'CBAUnscramble the letters');
        assert.doesNotMatch(await tvText(page), /CARDAMOM/i);
        await tvFits(page, label);
        await page.waitForTimeout(700); // the letters have popped in
      }
      await shot(tv2, 'quick-spell-tv-anagram');
      await shot(tv720, 'quick-spell-tv-anagram-720');
      // The host: the word, the kind, the Norwegian word in grey (Nils reads Norwegian), and what the TV shows.
      assert.equal(await hostText('.host-quick .pts-badge.kind'), 'Unscramble the letters');
      assert.equal(await hostText('.host-quick .host-trs.under-answer'), 'Kardemomme');
      assert.equal(await hostText('.host-quick .host-letters'), `On the TV: ${(await tvLetters(tv2)).join(' ')}`);
      assert.equal(await host2.locator('.host-opts, .host-wrong').count(), 0);
      await shot(host2, 'quick-spell-host-anagram');
      const small = await anna.$$eval('.letter-tile, .answer-bar .btn', (els) => els.map((el) => el.getBoundingClientRect()).filter((r) => r.width < 48 || r.height < 48).length);
      assert.equal(small, 0, 'every letter and button is at least 48px');
      await shot(anna, 'quick-spell-phone-anagram');
      // Anna taps: each letter fades out of the row, a repeated one a copy at a time.
      for (const letter of 'CAR') await tapLetter(anna, letter);
      await tapLetter(anna, 'M');
      await anna.waitForTimeout(120);
      await shot(anna, 'quick-spell-phone-fading'); // the M in the middle of its fade
      await anna.waitForTimeout(350);
      let now = await tiles(anna);
      assert.equal(now.filter((tl) => tl.used && tl.off === 'true').length, 4);
      assert.equal(now.filter((tl) => tl.text === 'M' && tl.used).length, 1, 'one M of the two');
      assert.equal(now.filter((tl) => tl.text === 'A' && tl.used).length, 1, 'one A of the two');
      assert.equal(await anna.$eval('.letter-tile.used', (el) => getComputedStyle(el).borderTopStyle), 'dashed');
      await shot(anna, 'quick-spell-phone-typing');
      // Backspace brings the M back; Clear empties the word.
      await anna.tap('#spell-back');
      assert.equal((await places(anna)).map((pl) => pl.text).join(''), 'CAR');
      assert.equal((await tiles(anna)).filter((tl) => tl.text === 'M' && tl.used).length, 0);
      await anna.tap('#clear-picks');
      assert.equal((await tiles(anna)).filter((tl) => tl.used).length, 0);
      await spellOut(anna, 'Cardamo');
      assert.equal(await anna.isDisabled('#submit-answers'), true); // one place is still empty
      await spellOut(anna, 'Cardamom');
      await anna.tap('#submit-answers');
      await anna.waitForFunction(() => /Answer locked in/.test(document.querySelector('#stage').innerText));
      assert.equal(await text(anna), 'Answer locked in You wrote: CARDAMOM Was it fast enough?');
      assert.deepEqual(st().q.answers[idOf('Anna')].text, 'CARDAMOM');
      await shot(anna, 'quick-spell-phone-locked');
      // Tore has a real keyboard (a laptop joined as a player): small letters, a letter that isn't there, Backspace, Enter.
      await tore.keyboard.press('z');
      assert.equal(await tore.locator('.spell-letters.nope').count(), 1);
      for (const key of 'cardx') await tore.keyboard.press(key);
      assert.equal((await places(tore)).map((pl) => pl.text).join(''), 'CARD');
      await tore.keyboard.press('Enter'); // not whole yet
      await tore.keyboard.press('m');
      await tore.keyboard.press('Backspace');
      for (const key of 'amom') await tore.keyboard.press(key);
      assert.ok((await tiles(tore)).every((tl) => tl.used));
      await tore.keyboard.press('Enter');
      await tore.waitForFunction(() => /Answer locked in/.test(document.querySelector('#stage').innerText));
      // Nils spells the Norwegian word wrong. Everyone has answered, so the question closes.
      for (const letter of 'KARDEMOMEM') await tapLetter(nils, letter);
      await nils.waitForTimeout(350);
      await shot(nils, 'quick-spell-phone-norwegian');
      await nils.tap('#submit-answers');
      for (const p of all) await p.waitForSelector('.verdict-badge');
      assert.equal(st().phase, 'result');
      const score = (name) => st().teams.find((tm) => tm.name === name).score;
      assert.ok(score('Anna') >= 500 && score('Tore') >= 500 && score('Nils') === 0);
      assert.match(await text(anna), /^✓ .*Right! \+[\d ]+ points You wrote: CARDAMOM /);
      assert.equal(await anna.locator('.right-was').count(), 0);
      assert.match(await text(nils), /^✗ Feil Du skrev: KARDEMOMEM Riktig svar: Kardemomme /); // the word in his language, as the page is
      await anna.waitForTimeout(600);
      await shot(anna, 'quick-spell-phone-result-right');
      await shot(nils, 'quick-spell-phone-result-wrong');
      // The TVs: the word lands in its places, then "2 of 3 got it right" and the fastest; no bars. Glass on and off.
      for (const [page, label] of tvs) {
        await landed(page);
        assert.deepEqual(await tvPlaces(page), lettersOf('Cardamom'), label);
        assert.equal(await page.locator('.tv-spell.result .tv-slot.filled').count(), 8);
        assert.equal(await page.locator('.quick-bars, .quick-opts, .tv-letter, .tv-spell-written').count(), 0);
        assert.match((await page.innerText('.quick-verdict')).replace(/\s+/g, ' '), /^2 of 3 got it right .*(Anna|Tore)/);
        assert.equal(await page.locator('.quick-verdict .fastest .plate').count(), 1);
        await tvFits(page, label);
      }
      await shot(tv2, 'quick-spell-tv-anagram-result');
      await shot(tv720, 'quick-spell-tv-anagram-result-720');
      go({ type: 'settings', settings: { glass: false } });
      for (const [page] of tvs) await page.waitForSelector('body:not(.glass)');
      await shot(tv2, 'quick-glass-off-spell-tv-anagram-result');
      // The host: what the one who got it wrong wrote (a player's own text, so only ever text), with how many.
      await host2.waitForSelector('body[data-phase=result] .host-wrong', { state: 'attached' });
      assert.deepEqual(await host2.$$eval('.host-wrong li', (els) => els.map((el) => [el.querySelector('span').textContent, el.querySelector('b').textContent, el.children.length])), [['KARDEMOMEM', '×1', 2]]);
      assert.match(await hostText('.host-quick .host-status'), /^2 of 3 got it right/);
      await shot(host2, 'quick-spell-host-anagram-result');
      await host2.keyboard.press('Space'); // the standings between questions, with the host's own key
      await anna.waitForSelector('.verdict-badge', { state: 'detached' });
      assert.equal(st().phase, 'ranks');

      // Question 2, missing letters, with "Show question and answers on the phones" off: Anna and Tore get a typing
      // field (the letters are on the TV); Nils reads another language, so he keeps the letters.
      go({ type: 'settings', settings: { quickPhoneText: false } });
      await openNext();
      await anna.waitForSelector('#spell-input');
      await tore.waitForSelector('#spell-input');
      await nils.waitForSelector('.spell');
      assert.equal(await anna.locator('.spell, .phone-question').count(), 0);
      assert.equal(await anna.textContent('.spell-on-tv'), 'The letters are on the TV');
      const field = await anna.$eval('#spell-input', (el) => [el.getAttribute('autocorrect'), el.getAttribute('autocapitalize'), el.getAttribute('spellcheck'), parseFloat(getComputedStyle(el).fontSize) >= 16]);
      assert.deepEqual(field, ['off', 'off', 'false', true]);
      assert.equal(await anna.isDisabled('#submit-answers'), true);
      const jam = lettersOf('Blåbærsyltetøy');
      const holes = await places(nils);
      assert.equal(holes.filter((pl) => pl.hole).length, 7);
      assert.ok(holes.every((pl, k) => (pl.hole ? pl.text === '' : pl.text === jam[k])));
      assert.deepEqual(sorted((await tiles(nils)).map((tl) => tl.text)), sorted(jam.filter((_, k) => holes[k].hole)));
      await shot(nils, 'quick-spell-phone-gaps');
      // The TVs (glass off): the word with its holes and the seven missing letters. The phones without the texts
      // have only this to go by.
      for (const [page, label] of tvs) {
        assert.deepEqual(await tvPlaces(page), holes.map((pl) => (pl.hole ? null : pl.text)), label);
        assert.deepEqual(await tvLetters(page), (await tiles(nils)).map((tl) => tl.text));
        assert.equal(await page.textContent('.quick-style'), 'A_CFill in the missing letters');
        await tvFits(page, label);
        await page.waitForTimeout(600);
      }
      await shot(tv2, 'quick-glass-off-spell-tv-gaps');
      await shot(tv720, 'quick-glass-off-spell-tv-gaps-720');
      assert.equal(await hostText('.host-quick .host-letters'), `On the TV: ${holes.map((pl) => (pl.hole ? '_' : pl.text)).join('')} ${(await tvLetters(tv2)).join(' ')}`);
      await shot(host2, 'quick-glass-off-spell-host-gaps');
      go({ type: 'settings', settings: { glass: true } });
      for (const [page] of tvs) await page.waitForSelector('body.glass');
      await anna.fill('#spell-input', 'blåbærsyltetøy');
      assert.equal(await anna.isDisabled('#submit-answers'), false);
      await shot(anna, 'quick-spell-phone-type');
      await anna.tap('#submit-answers');
      await anna.waitForFunction(() => /Answer locked in/.test(document.querySelector('#stage').innerText));
      assert.equal(await text(anna), 'Answer locked in You wrote: blåbærsyltetøy Was it fast enough?');
      await tore.fill('#spell-input', 'blabarsyltetoy'); // å is not a, ø is not o
      await tore.keyboard.press('Enter');
      await spellOut(nils, 'Blåbærsyltetøy');
      await nils.waitForTimeout(350);
      await shot(nils, 'quick-spell-phone-gaps-filled');
      await nils.tap('#submit-answers');
      for (const p of all) await p.waitForSelector('.verdict-badge');
      assert.match(await text(anna), /^✓ .*Right! \+[\d ]+ points .*You wrote: blåbærsyltetøy /);
      assert.match(await text(nils), /^✓ .*Du skrev: BLÅBÆRSYLTETØY /);
      // A phone without the texts is told it was wrong, and is not sent the word (it is on the TV).
      assert.match(await text(tore), /^✗ Wrong You wrote: blabarsyltetoy Place 3 of 3 /);
      assert.equal(await tore.locator('.right-was').count(), 0);
      await tore.waitForTimeout(600);
      await shot(tore, 'quick-spell-phone-result-no-text');
      // The word is on the TV: the letters that were given stay, the seven others land.
      for (const [page, label] of tvs) {
        await landed(page);
        assert.deepEqual(await tvPlaces(page), jam, label);
        assert.equal(await page.locator('.tv-spell.result .tv-slot.filled').count(), 7);
        assert.equal(await page.locator('.tv-spell.result .tv-slot.given').count(), 7);
        await tvFits(page, label);
      }
      await shot(tv2, 'quick-spell-tv-gaps-result');
      assert.deepEqual(await host2.$$eval('.host-wrong li span', (els) => els.map((el) => el.textContent)), ['blabarsyltetoy']);
      go({ type: 'settings', settings: { quickPhoneText: true } });

      // Question 3, type the answer (6 seconds): Anna is wrong, Nils is right, Tore is too slow.
      await openNext();
      for (const p of all) await p.waitForSelector('#spell-input');
      assert.equal(await anna.locator('.spell, .spell-on-tv').count(), 0);
      assert.equal(await anna.textContent('.phone-question'), 'What is the capital of Norway?');
      // "Type the answer": the TV gives no letters and no places, only what to do.
      for (const [page] of tvs) {
        assert.equal(await page.locator('.tv-spell, .quick-opts').count(), 0);
        assert.equal(await page.textContent('.quick-style'), 'ABCType the answer');
        assert.doesNotMatch(await tvText(page), /OSLO/i);
      }
      await shot(tv720, 'quick-spell-tv-type-720');
      assert.equal(await hostText('.host-quick .pts-badge.kind'), 'Type the answer');
      assert.equal(await host2.locator('.host-letters').count(), 0);
      await anna.fill('#spell-input', 'Bergen');
      await anna.keyboard.press('Enter');
      await nils.fill('#spell-input', ' OSLO ');
      await nils.tap('#submit-answers');
      await tore.fill('#spell-input', 'Os'); // typed, never sent
      for (const p of all) await p.waitForSelector('.verdict-badge', { timeout: 10000 });
      assert.match(await text(anna), /^✗ Wrong You wrote: Bergen The right answer: Oslo /);
      assert.match(await text(nils), /^✓ .*Du skrev: OSLO /);
      assert.match(await text(tore), /^✗ Too slow! The right answer: Oslo /);
      assert.equal(await tore.locator('.own-text').count(), 0);
      await tore.waitForTimeout(600);
      await shot(tore, 'quick-spell-phone-result-slow');
      for (const [page, label] of tvs) {
        await landed(page);
        assert.deepEqual(await tvPlaces(page), lettersOf('Oslo'), label);
        assert.match((await page.innerText('.quick-verdict')).replace(/\s+/g, ' '), /^1 of 3 got it right .*Nils/);
      }
      await shot(tv2, 'quick-spell-tv-type-result');
      assert.deepEqual(await host2.$$eval('.host-wrong li span', (els) => els.map((el) => el.textContent)), ['Bergen']);
      await shot(host2, 'quick-spell-host-type-result');

      // Question 4: twenty letters fit a phone, also a narrow one.
      await openNext();
      await anna.waitForSelector('.spell');
      assert.equal((await tiles(anna)).length, 20);
      // Twenty letters are one row on a TV, also at 720p.
      for (const [page, label] of tvs) {
        assert.equal((await tvLetters(page)).length, 20);
        assert.equal((await tvPlaces(page)).length, 20);
        await tvFits(page, label);
        await page.waitForTimeout(1300);
      }
      await shot(tv2, 'quick-spell-tv-20-letters');
      await shot(tv720, 'quick-spell-tv-20-letters-720');
      await spellOut(anna, 'Menneskerett');
      await anna.waitForTimeout(350);
      for (const width of [320, 390]) {
        await anna.setViewportSize({ width, height: width === 320 ? 640 : 844 });
        await anna.waitForTimeout(200);
        assert.ok(await fitsWidth(anna), `twenty letters fit ${width}px`);
        const sizes = await anna.$$eval('.letter-tile:not(.used), .answer-bar .btn', (els) => els.map((el) => el.getBoundingClientRect()).filter((r) => r.width < 48 || r.height < 48).length);
        assert.equal(sizes, 0, `every letter is at least 48px at ${width}px`);
        const rows = await anna.$$eval('.spell-slots .slot', (els) => new Set(els.map((el) => el.offsetTop)).size); // (offsetTop: not moved by a letter still popping in)
        assert.equal(rows, 2, `twenty places are two rows of ten at ${width}px`);
        await anna.screenshot({ path: `${shots}/quick-spell-phone-20-letters-${width}.png`, fullPage: true });
      }
      await spellOut(anna, 'Menneskerettighetene');
      await anna.tap('#submit-answers');
      await anna.waitForFunction(() => /Answer locked in/.test(document.querySelector('#stage').innerText));
      assert.match(await text(anna), /You wrote: MENNESKERETTIGHETENE/);
      assert.ok(await fitsWidth(anna));
      // The others don't answer: the host moves on, and the last result goes to the podium.
      go({ type: 'timeout' }); // (too early: nothing happens)
      assert.equal(st().phase, 'open');
      for (const name of ['Nils', 'Tore']) go({ type: 'answer', teamId: idOf(name), text: 'menneskerettighetene' });
      await anna.waitForSelector('.verdict-badge.right');
      assert.match(await text(anna), /You wrote: MENNESKERETTIGHETENE/);
      await shot(anna, 'quick-spell-phone-20-letters-result');
      for (const [page, label] of tvs) {
        await landed(page);
        assert.deepEqual(await tvPlaces(page), lettersOf('Menneskerettighetene'), label);
        assert.match((await page.innerText('.quick-verdict')).replace(/\s+/g, ' '), /^3 of 3 got it right/);
        await tvFits(page, label);
      }
      await shot(tv2, 'quick-spell-tv-20-letters-result');
      await shot(tv720, 'quick-spell-tv-20-letters-result-720');
      assert.equal(await host2.locator('.host-wrong').count(), 0); // nobody got it wrong
      // The host and the TVs in Norwegian.
      go({ type: 'settings', settings: { lang: 'no' } });
      await tv2.waitForFunction(() => /Riktig svar/.test(document.querySelector('.tv-spell-label')?.textContent ?? ''));
      await host2.waitForFunction(() => document.querySelector('.host-quick .pts-badge.kind')?.textContent === 'Finn ordet i bokstavene');
      await landed(tv2);
      await shot(tv2, 'quick-spell-tv-20-letters-result-no');
      go({ type: 'settings', settings: { lang: 'en' } });
      await host2.waitForFunction(() => document.querySelector('.host-quick .pts-badge.kind')?.textContent === 'Unscramble the letters');
      await host2.click('.controls .btn-primary'); // the last result goes straight to the podium
      await host2.waitForSelector('body[data-phase=over]', { state: 'attached' });
      assert.equal(st().phase, 'over');
      await anna.waitForSelector('.medal');
      for (const p of [...all, host2, tv2, tv720]) await p.context().close();
    } finally {
      await srv2.close();
    }
  }

  // A too-long name in the picker would still have been cut off: report it rather than fail.
  if (!picker.fits) console.log('note: the lobby quiz picker cuts off "Sample quick quiz · Quick quiz"');
  assert.deepEqual(errors, []);
  console.log('e2e-quick: all good. Screenshots in test/screenshots/quick-*.png');
} catch (err) {
  for (const ctx of browser.contexts()) for (const pg of ctx.pages()) console.log(pg.url(), '→', (await pg.textContent('body')).replace(/\s+/g, ' ').slice(0, 300));
  console.log(errors);
  throw err;
} finally {
  await browser.close();
  await srv.close();
}
