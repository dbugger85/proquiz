// Browser test for single-screen mode: the host laptop and phones, but no separate TV screen.
//   npm run e2e   (runs this after the other browser tests)

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { startServer } from '../server.js';
import { COLORS } from '../lib/game.js';

const shots = fileURLToPath(new URL('./screenshots', import.meta.url));
const srv = await startServer({ port: 3458, quiet: true, dataDir: mkdtempSync(join(tmpdir(), 'proquiz-single-')) });
const base = `http://127.0.0.1:${srv.info.port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
const errors = [];
const state = () => srv.hub.getState();

async function open(path, viewport, label) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`${label}: ${m.text()}`));
  await page.goto(base + path);
  return page;
}

try {
  const host = await open('/host', { width: 1366, height: 768 }, 'host');
  host.on('dialog', (d) => {
    errors.push(`host: a browser ${d.type()} appeared: ${d.message()}`); // ProQuiz asks with its own pop-ups now
    d.dismiss().catch(() => {});
  });
  const phones = [];
  for (const [name, n] of [['Quizzy Rascals', 0], ['Blue Steel', 1]]) {
    const p = await open('/', { width: 390, height: 844 }, name);
    await p.waitForSelector('#join:not([hidden])');
    await p.fill('#name', name);
    await p.click(`#swatches label:nth-child(${n + 1})`);
    await p.click('#join-btn');
    await p.waitForSelector('#team:not([hidden])');
    phones.push(p);
  }
  const [red, blue] = phones;

  await host.click('#start');
  await host.waitForSelector('body[data-phase=board]');
  // No TV screen is open, so the laptop shows the TV view with the controls underneath.
  await host.waitForSelector('.stage-area:not([hidden]) iframe');
  const tv = host.frameLocator('.stage-area iframe');
  await tv.locator('.tv-board button.tile').first().waitFor();
  assert.equal(await host.locator('.host-game').count(), 0);

  // Click a tile on the big board.
  await tv.locator('.tv-board .col:nth-child(1) button.tile').nth(1).click(); // Capitals 200
  await host.waitForSelector('body[data-phase=reading]');
  await tv.locator('.tv-q').waitFor();
  // The answer is nowhere on the screen.
  assert.doesNotMatch(await host.locator('body').innerText(), /Rome/);
  assert.doesNotMatch(await tv.locator('body').innerText(), /Rome/);
  await host.waitForTimeout(500);
  await host.screenshot({ path: `${shots}/single-1-question.png` });

  // Keys work even after clicking inside the TV view (they are passed on).
  await tv.locator('body').press('Space');
  await host.waitForSelector('body[data-phase=armed]');
  await red.waitForSelector('.buzzer.live');
  await red.click('.buzzer');
  await host.waitForSelector('body[data-phase=answering]');
  await host.keyboard.press('y');
  await host.waitForSelector('body[data-phase=revealed]');
  await tv.locator('.tv-q .answer').waitFor();
  assert.match(await tv.locator('.tv-q .answer').innerText(), /Rome/);

  // H peeks at the host view (with the answer and a warning), and H again goes back.
  await host.keyboard.press('h');
  await host.waitForSelector('.host-game .peek-note');
  assert.match(await host.locator('.host-q .answer').innerText(), /Rome/);
  await host.screenshot({ path: `${shots}/single-2-host-view.png` });
  await host.keyboard.press('h');
  await host.waitForSelector('.stage-area:not([hidden])');
  assert.equal(await host.locator('.host-game').count(), 0);

  // Undo goes back one step: from the reveal to Red answering.
  await host.keyboard.press('u');
  await host.waitForSelector('body[data-phase=answering]');
  await host.keyboard.press('y');
  await host.waitForSelector('body[data-phase=revealed]');
  await host.keyboard.press('Space');
  await host.waitForSelector('body[data-phase=board]');

  // Opening a separate TV screen turns this page back into the host view.
  const realTv = await open('/display', { width: 1280, height: 720 }, 'tv');
  await host.waitForSelector('.host-game .host-board');
  assert.equal(await host.locator('.stage-area').count(), 0);
  assert.equal(await host.locator('.peek-note').count(), 0);
  await realTv.close();
  await host.waitForSelector('.stage-area:not([hidden]) iframe');

  assert.equal(state().teams.find((t) => t.name === 'Quizzy Rascals').score, 200);

  // Main menu in the middle of the game: the lobby offers to continue, the phones are asked to join again,
  // and a new team that joins now plays on with zero points.
  await host.click('#menu-btn');
  await host.waitForSelector('dialog.pq-modal[open]'); // it asks first, over the TV view
  assert.match(await host.textContent('dialog.pq-modal[open]'), /Leave the game\?[\s\S]*Go to main menu/);
  await host.waitForTimeout(250);
  await host.screenshot({ path: `${shots}/dialog-single-screen.png` });
  await host.click('dialog.pq-modal[open] button[value=ok]');
  await host.waitForSelector('body[data-phase=lobby]');
  await host.waitForSelector('#resume:not([hidden])');
  await host.waitForSelector('#menu-btn[hidden]', { state: 'attached' });
  await red.waitForSelector('#join:not([hidden])');
  assert.equal(await red.inputValue('#name'), 'Quizzy Rascals'); // the form remembers the team
  await red.click('#join-btn');
  await red.waitForSelector('#team:not([hidden])');
  const green = await open('/', { width: 390, height: 844 }, 'green');
  await green.waitForSelector('#join:not([hidden])');
  await green.fill('#name', 'Late Greens');
  await green.click('#swatches label:nth-child(3)');
  await green.click('#join-btn');
  await green.waitForSelector('#team:not([hidden])');
  await host.screenshot({ path: `${shots}/single-3-main-menu.png` });
  await host.click('#resume-yes');
  await host.waitForSelector('body[data-phase=board]');
  assert.equal(state().teams.find((t) => t.name === 'Quizzy Rascals').score, 200);
  assert.equal(state().teams.find((t) => t.name === 'Late Greens').score, 0);
  assert.equal(state().teams.length, 3);
  await blue.waitForSelector('#team:not([hidden])'); // Blue never re-joined, and is back in its team
  await green.screenshot({ path: `${shots}/single-4-late-team.png` });

  // ----- Hosting from a phone (390×844) with no TV: the host view with the answers, one column, controls at the bottom -----
  await host.close();
  const handCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  // (Headless Chromium grants no real Wake Lock: a pretend one counts the requests.)
  await handCtx.addInitScript(() => {
    window.__wake = 0;
    Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => ((window.__wake += 1), { released: false, addEventListener() {} }) }, configurable: true });
  });
  const hand = await handCtx.newPage();
  hand.on('pageerror', (e) => errors.push(`phone host: ${e.message}`));
  hand.on('console', (m) => m.type() === 'error' && errors.push(`phone host: ${m.text()}`));
  hand.on('dialog', (d) => {
    errors.push(`phone host: a browser ${d.type()} appeared: ${d.message()}`);
    d.dismiss().catch(() => {});
  });
  await hand.goto(`${base}/host`);
  const phase = (p, timeout = 8000) => hand.waitForSelector(`body[data-phase=${p}]`, { state: 'attached', timeout });
  // Everything the host can press is on screen, at least 48px, and nothing is wider than the window.
  const fits = async (name) => {
    const bad = await hand.evaluate(() => {
      const out = [];
      if (document.documentElement.scrollWidth > document.documentElement.clientWidth) out.push('the page is wider than the window');
      for (const el of document.querySelectorAll('.controls .btn, .host-main button, .host-bar .btn')) {
        const r = el.getBoundingClientRect();
        if (!el.getClientRects().length) continue;
        if (r.height < 48 || r.width < 48) out.push(`small: ${el.textContent}`);
        if (r.left < 0 || r.right > innerWidth + 0.5) out.push(`off the side: ${el.textContent}`);
      }
      for (const el of document.querySelectorAll('.controls .btn')) {
        const r = el.getBoundingClientRect();
        if (r.top < 0 || r.bottom > innerHeight + 0.5) out.push(`off screen: ${el.textContent}`);
      }
      return out;
    });
    assert.deepEqual(bad, [], name);
  };
  const snap = async (name) => {
    await hand.waitForTimeout(300);
    await fits(name);
    await hand.screenshot({ path: `${shots}/${name}.png` });
  };
  await phase('board');
  // The host view by itself (no TV view, no red warning), and the screen is asked to stay on after the first tap.
  await hand.waitForSelector('.host-game .host-board');
  assert.equal(await hand.locator('.stage-area').count(), 0, 'the TV view is not even loaded');
  assert.equal(await hand.locator('.peek-note').count(), 0);
  await snap('host-phone-board-1-board');
  await hand.tap('.host-board .col:nth-child(1) .tile:nth-child(4)'); // Capitals 300
  await phase('reading');
  assert.ok((await hand.evaluate(() => window.__wake)) >= 1, 'the host page asks the screen to stay on');
  assert.match(await hand.locator('.host-q .answer').innerText(), /\S/);
  await snap('host-phone-board-2-reading');
  await hand.tap('.controls .btn-primary');
  await phase('armed');
  await snap('host-phone-board-3-armed');
  await red.waitForSelector('.buzzer.live');
  await red.click('.buzzer');
  await phase('answering');
  assert.equal(await hand.isVisible('.controls .btn-good'), true);
  assert.equal(await hand.isVisible('.controls .btn-bad'), true);
  await snap('host-phone-board-4-answering');
  await hand.tap('.controls .btn-good');
  await phase('revealed');
  await snap('host-phone-board-5-revealed');
  // The switch to the TV view (for mirroring the phone) and back.
  await hand.tap('.controls .view-switch');
  await hand.waitForSelector('.stage-area:not([hidden]) iframe');
  await hand.frameLocator('.stage-area iframe').locator('.tv-q .answer').waitFor();
  await snap('host-phone-board-6-tv-view');
  await hand.tap('.controls .view-switch');
  await hand.waitForSelector('.host-game .host-q');
  assert.equal(await hand.locator('.peek-note').count(), 0);
  await hand.tap('.controls .btn-primary');
  await phase('board');
  // The final round: bets and answers straight through the server, the judging on the phone.
  await hand.tap('.controls .btn:has-text("End")');
  await hand.waitForSelector('dialog.pq-modal[open]');
  await hand.waitForTimeout(250);
  await hand.screenshot({ path: `${shots}/host-phone-dialog.png` });
  await hand.tap('dialog.pq-modal[open] button[value=ok]');
  // (The sample quiz has a round 2: its intro, its board, and that one ended too.)
  await phase('round2');
  await snap('host-phone-board-6b-round2');
  await hand.tap('.controls .btn-primary');
  await phase('board');
  await hand.tap('.controls .btn:has-text("End")');
  await hand.waitForSelector('dialog.pq-modal[open]');
  await hand.tap('dialog.pq-modal[open] button[value=ok]');
  await phase('finalWager');
  for (const tm of state().teams) if (!(tm.id in state().final.wagers)) srv.hub.dispatch({ type: 'wager', teamId: tm.id, amount: 0 });
  await snap('host-phone-board-7-final-wager');
  await hand.tap('.controls .btn-primary');
  await phase('finalQuestion');
  for (const tm of state().teams) srv.hub.dispatch({ type: 'finalAnswer', teamId: tm.id, text: tm.name === 'Blue Steel' ? 'Hardangerfjorden, I think, or maybe not' : 'Sognefjorden' });
  await snap('host-phone-board-8-final-question');
  await hand.tap('.controls .btn-primary');
  await phase('finalJudge');
  assert.equal(await hand.locator('.controls .team-btn').count(), 0, 'the rows have the buttons already');
  await hand.tap('.final-row:nth-child(1) .btn-good');
  await hand.waitForSelector('.final-row:nth-child(1) .btn-good.on');
  await hand.tap('.final-row:nth-child(2) .btn-bad');
  await hand.waitForSelector('.final-row:nth-child(2) .btn-bad.on');
  await snap('host-phone-board-9-final-judge');
  await hand.tap('.controls .btn-primary');
  await hand.waitForSelector('dialog.pq-modal[open]'); // one team is not judged yet
  await hand.tap('dialog.pq-modal[open] button[value=ok]');
  await phase('over');
  await snap('host-phone-board-10-over');
  await hand.tap('.controls .btn-primary');
  await hand.waitForSelector('dialog.pq-modal[open]');
  await hand.tap('dialog.pq-modal[open] button[value=ok]');
  await phase('lobby');

  // The lobby on the phone: honest words about the TV. A board quiz has to reach the players somehow.
  await hand.waitForSelector('#tv-need:not([hidden])');
  assert.equal(await hand.textContent('#tv-need'), 'Players need to see the questions. Read them aloud, or open the TV link on any screen');
  assert.equal(await hand.isVisible('#join-hint'), false, 'no "drag the TV window" on a phone');
  assert.equal(await hand.isVisible('#tv-share .share-copy'), true);
  await hand.evaluate(() => document.querySelector('#url').scrollIntoView({ block: 'start' }));
  await snap('host-phone-lobby-board');
  // A Quick quiz that shows the questions on the phones needs no TV; with that turned off it does.
  await hand.selectOption('#set-picker', 'quick-sample');
  await hand.waitForSelector('body[data-mode=quick]', { state: 'attached' });
  await hand.waitForFunction(() => document.querySelector('#tv-need').textContent.startsWith('No TV needed'));
  await hand.evaluate(() => document.querySelector('#url').scrollIntoView({ block: 'start' }));
  await snap('host-phone-lobby-quick');
  srv.hub.dispatch({ type: 'settings', settings: { quickPhoneText: false } });
  await hand.waitForFunction(() => document.querySelector('#tv-need').textContent.startsWith('Players need to see'));
  srv.hub.dispatch({ type: 'settings', settings: { quickPhoneText: true, lang: 'no' } });
  await hand.waitForFunction(() => document.querySelector('#tv-need').textContent.startsWith('Dere trenger ingen TV'));
  srv.hub.dispatch({ type: 'settings', settings: { lang: 'en' } });
  await hand.waitForFunction(() => document.querySelector('#tv-need').textContent.startsWith('No TV needed'));
  // With a TV open the words go away.
  const lobbyTv = await open('/display', { width: 1280, height: 720 }, 'lobby tv');
  await hand.waitForSelector('#tv-need[hidden]', { state: 'attached' });
  await lobbyTv.close();
  await hand.waitForSelector('#tv-need:not([hidden])');

  // A Quick quiz from the phone, no TV: the right answer is marked for the host from the start.
  await hand.evaluate(() => document.querySelector('#start').scrollIntoView({ block: 'center' }));
  await hand.tap('#start');
  await phase('section');
  await hand.waitForSelector('.host-game');
  assert.equal(await hand.locator('.stage-area:not([hidden])').count(), 0, 'the host view again in a new game');
  await snap('host-phone-quick-1-section');
  await hand.tap('.controls .btn-primary');
  await phase('ready');
  await snap('host-phone-quick-2-ready');
  await hand.tap('.controls .btn-primary');
  await phase('open');
  assert.ok((await hand.locator('.host-quick .quick-opt.right, .host-quick .right').count()) >= 1, 'the host sees the right answer while it is open');
  const [first, ...rest] = state().teams;
  srv.hub.dispatch({ type: 'answer', teamId: first.id, option: state().q.correct[0] });
  await hand.waitForSelector('.score-row.answered');
  await snap('host-phone-quick-3-open');
  for (const tm of rest) srv.hub.dispatch({ type: 'answer', teamId: tm.id, option: (state().q.correct[0] + 1) % 4 });
  await phase('result');
  await snap('host-phone-quick-4-result');
  await hand.tap('.controls .btn-primary');
  await phase('ranks');
  await snap('host-phone-quick-5-ranks');
  // The scores are a tap away, with Adjust big enough for a thumb.
  await hand.tap('.host-side .side-toggle');
  await hand.waitForSelector('.host-side.open .score-row .tools button');
  assert.deepEqual(await hand.$$eval('.host-side .tools button', (els) => els.filter((el) => el.getClientRects().length && el.getBoundingClientRect().height < 48).map((el) => el.textContent)), []);
  await snap('host-phone-quick-6-scores');
  await hand.tap('.host-side .side-toggle');
  // On to the end through the server (the same steps the button sends).
  for (let k = 0; k < 200 && state().phase !== 'over'; k++) srv.hub.dispatch({ type: 'next', now: Date.now() });
  await phase('over');
  await snap('host-phone-quick-7-over');
  await handCtx.close();

  // ----- A spelling question with no TV: the laptop shows the TV view (the places and the mixed-up letters, then
  // the word), and H shows the host view with the word and what was written wrong. (spelling-plan.md step 3) -----
  {
    const quiz = { v: 1, kind: 'quick', title: 'Spelling, one screen', lang: 'en', sections: [{ name: 'Spell it', questions: [{ question: 'A spice for buns', type: 'anagram', answer: 'Cardamom', accept: ['Cardamon'] }, { question: 'The capital of Norway', type: 'spell', answer: 'Oslo' }] }] };
    const id = (await (await fetch(`${base}/api/sets`, { method: 'POST', body: JSON.stringify({ set: quiz }) })).json()).id;
    const saved = await (await fetch(`${base}/api/sets/${id}`)).json();
    srv.hub.dispatch({ type: 'restart' });
    srv.hub.dispatch({ type: 'loadSet', set: saved.set, setId: id });
    const laptop = await open('/host', { width: 1366, height: 768 }, 'host (spelling)');
    laptop.on('dialog', (d) => (errors.push(`host (spelling): a browser ${d.type()} appeared: ${d.message()}`), d.dismiss().catch(() => {})));
    const at = (p) => laptop.waitForSelector(`body[data-phase=${p}]`, { state: 'attached', timeout: 8000 });
    await at('lobby');
    if (state().teams.length < 2) for (const [k, name] of ['Quizzy Rascals', 'Blue Steel'].entries()) if (!state().teams.some((tm) => tm.name === name)) srv.hub.dispatch({ type: 'join', teamId: `spell-${k}`, name, color: COLORS[k + 4] });
    srv.hub.dispatch({ type: 'start', seed: 21 });
    await at('section');
    await laptop.waitForSelector('.stage-area:not([hidden]) iframe');
    const screen = laptop.frameLocator('.stage-area iframe');
    srv.hub.dispatch({ type: 'next' });
    await at('ready');
    await screen.locator('.quick-ready .quick-style.anagram').waitFor();
    srv.hub.dispatch({ type: 'next' });
    await at('open');
    await screen.locator('.tv-spell .tv-letter').first().waitFor();
    assert.equal(await screen.locator('.tv-spell .tv-letter').count(), 8);
    assert.equal(await screen.locator('.tv-spell .tv-slot.hole').count(), 8);
    assert.doesNotMatch((await laptop.locator('body').innerText()).replace(/\s+/g, ''), /CARDAMOM/i);
    assert.doesNotMatch((await screen.locator('body').innerText()).replace(/\s+/g, ''), /CARDAMOM/i);
    await laptop.waitForTimeout(700);
    await laptop.screenshot({ path: `${shots}/single-spell-1-open.png` });
    const [one, two] = state().teams;
    srv.hub.dispatch({ type: 'answer', teamId: one.id, text: 'cardamon' }); // the other spelling counts
    srv.hub.dispatch({ type: 'answer', teamId: two.id, text: 'Cardigan' });
    for (const tm of state().teams.slice(2)) srv.hub.dispatch({ type: 'answer', teamId: tm.id, text: 'Cardigan' });
    await at('result');
    await screen.locator('.tv-spell.result').waitFor();
    assert.equal((await screen.locator('.tv-spell.result .tv-slot').allTextContents()).join(''), 'CARDAMOM');
    await laptop.waitForTimeout(2200); // the letters have landed
    await laptop.screenshot({ path: `${shots}/single-spell-2-result.png` });
    // H: the host view, with the word, the other spelling, and the wrong answer as text.
    await laptop.keyboard.press('h');
    await laptop.waitForSelector('.host-game .host-quick .answer');
    assert.equal((await laptop.innerText('.host-quick .answer')).replace(/\s+/g, ' '), 'Answer: Cardamom');
    assert.equal((await laptop.innerText('.host-quick .host-also')).replace(/\s+/g, ' '), 'Also counts: Cardamon');
    assert.deepEqual(await laptop.$$eval('.host-wrong li span', (els) => els.map((el) => el.textContent)), ['Cardigan']);
    await laptop.screenshot({ path: `${shots}/single-spell-3-host-view.png` });
    await laptop.keyboard.press('h');
    await laptop.waitForSelector('.stage-area:not([hidden]) iframe');
    // "Type the answer": nothing but the question on the screen until the result.
    for (let k = 0; k < 6 && state().phase !== 'open'; k++) srv.hub.dispatch({ type: 'next' });
    await at('open');
    await screen.locator('.quick-q.spelling .quick-style.spell').waitFor();
    assert.equal(await screen.locator('.tv-spell, .quick-opts').count(), 0);
    for (const tm of state().teams) srv.hub.dispatch({ type: 'answer', teamId: tm.id, text: 'oslo' });
    await at('result');
    assert.equal((await screen.locator('.tv-spell.result .tv-slot').allTextContents()).join(''), 'OSLO');
    await laptop.close();
  }

  assert.deepEqual(errors, []);
  console.log('e2e single screen: all good. Screenshots in test/screenshots/single-*');
} catch (err) {
  console.log(errors);
  throw err;
} finally {
  await browser.close();
  await srv.close();
}
