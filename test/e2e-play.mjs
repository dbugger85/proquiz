// Browser test of playing a Quick quiz alone (the /play page, docs/dev/web.md "Play alone"): one phone-sized page
// against the laptop server, with quiz links made here by encodeShare(). The timers are real, so the fixture's
// questions have 5 seconds and the test waits on screens (body[data-play]), never on time.
//
//   npm run e2e:play
//
// Needs Chromium (CHROMIUM=/path/to/chromium if not /usr/bin/chromium). Screenshots: test/screenshots/play-*.png.

import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { startServer } from '../server.js';
import { encodeShare, decodeShare, WEBSITE } from '../lib/sharelink.js';
import { lettersOf } from '../lib/spelling.js';

const shots = fileURLToPath(new URL('./screenshots', import.meta.url));
mkdirSync(shots, { recursive: true });

const srv = await startServer({ port: 3460, quiet: true, dataDir: mkdtempSync(join(tmpdir(), 'proquiz-play-')) });
const base = `http://127.0.0.1:${srv.info.port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
const errors = [];

// Two sections, six questions, one of which needs a picture (so a link leaves it out); English with Norwegian.
const quiz = {
  v: 1,
  kind: 'quick',
  title: 'Play test',
  lang: 'en',
  languages: ['no'],
  translations: { no: { title: 'Spilletest' } },
  endLink: { url: 'https://example.com/neste-quiz', text: 'Sign up for the next quiz' }, // the "link at the end"
  sections: [
    {
      name: 'Warm-up',
      seconds: 5,
      translations: { no: { name: 'Oppvarming' } },
      questions: [
        { question: 'Which of these is a fruit?', options: ['Apple', 'Hammer', 'Cloud', 'Shoe'], correct: 0, translations: { no: { question: 'Hvilken av disse er en frukt?', options: ['Eple', 'Hammer', 'Sky', 'Sko'] } } },
        { question: 'Which flag is this?', options: ['Norway', 'Sweden'], correct: 0, image: 'sample-flag-japan.svg' },
        { question: 'What is 2 + 2?', options: ['3', '4', '5'], correct: 1 },
      ],
    },
    {
      name: 'Harder',
      seconds: 5,
      questions: [
        { question: 'Which colour is the sky on a clear day?', options: ['Blue', 'Green'], correct: 0 },
        { question: 'Which of these are even numbers?', type: 'multi', options: ['2', '3', '4', '5'], correct: [0, 2] },
        { question: 'Put these in order, smallest first.', type: 'order', options: ['One', 'Two', 'Three'] },
      ],
    },
  ],
};
const single = { v: 1, kind: 'quick', title: 'Just one', sections: [{ name: 'Only', seconds: 5, questions: [{ question: 'Yes or no?', options: ['Yes', 'No'], correct: 0 }] }] };
// One of the host's own quizzes with a cover, a picture, a slowly appearing picture and a trimmed sound clip (the
// built-in sample's files, which the laptop serves at /files/): played whole in local mode (/play#local.<id>).
const local = {
  v: 1,
  kind: 'quick',
  title: 'With pictures',
  cover: 'sample-mercury.svg',
  sections: [
    {
      name: 'Only',
      seconds: 8,
      questions: [
        { question: 'Which planet is this?', options: ['Mercury', 'Mars'], correct: 0, image: 'sample-mercury.svg' },
        { question: 'Which flag is appearing?', options: ['Japan', 'Norway'], correct: 0, image: 'sample-flag-japan.svg', unveil: 6, unveilStyle: 'blur' },
        { question: 'Which song is this?', options: ['Twinkle', 'Jingle'], correct: 0, audio: 'sample-twinkle.mp3', audioStart: 1, audioLength: 2 },
        { question: 'What is 1 + 1?', options: ['2', '3'], correct: 0 },
      ],
    },
  ],
};
const board = JSON.parse(readFileSync(new URL('../sets/sample.json', import.meta.url), 'utf8'));

// Spelling questions (spelling-plan.md): two anagrams (repeated letters; æ, ø and å), "missing letters" with a
// space in the word, "type the answer", a 20-letter anagram, and a typed one nobody answers (its own 5 seconds).
const spelling = {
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
        { question: 'Norwegian for blueberry jam', type: 'anagram', answer: 'Blåbærsyltetøy' },
        { question: 'The city that never sleeps', type: 'gaps', answer: 'New York' },
        { question: 'What is the capital of Norway?', type: 'spell', answer: 'Oslo' },
        { question: 'Norwegian for “the human rights”', type: 'anagram', answer: 'Menneskerettighetene' },
        { question: 'What is the capital of Sweden?', type: 'spell', answer: 'Stockholm', seconds: 5 },
      ],
    },
  ],
};
// The letter tiles: what the places show ('' for an empty one; the gaps between words are not places), the tiles
// with whether each is used, and a tap on the first unused tile with a letter.
const places = (page) => page.$$eval('.spell-slots .slot', (els) => els.map((el) => ({ hole: el.classList.contains('hole'), text: el.textContent })));
const tiles = (page) => page.$$eval('.spell-letters .letter-tile', (els) => els.map((el) => ({ text: el.textContent, used: el.classList.contains('used'), off: el.getAttribute('aria-disabled') })));
async function tapLetter(page, letter) {
  const i = (await tiles(page)).findIndex((tl) => tl.text === letter && !tl.used);
  assert.ok(i >= 0, `no unused tile with ${letter}`);
  await page.locator('.spell-letters .letter-tile').nth(i).tap();
}
// Fills every empty place with the letter `word` has there (so the given letters of "missing letters" are skipped;
// a shorter text fills only the first places).
async function spellOut(page, word) {
  const want = lettersOf(word);
  for (const [k, pl] of (await places(page)).entries()) if (pl.hole && !pl.text && want[k]) await tapLetter(page, want[k]);
}
// A key the test keyboard doesn't have (æ, ø, å) comes as the event a Norwegian keyboard makes.
const pressKey = (page, key) => (/^[a-z0-9]$/i.test(key) || key.length > 1 ? page.keyboard.press(key) : page.evaluate((k) => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })), key));
const sorted = (list) => [...list].sort();

// `sheet: true` pretends the browser has a share sheet (what it was given is kept in window.__shared).
async function open(path, viewport, label, { sheet = false, ...options } = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: viewport.width < 500 ? 2 : 1, locale: 'en-US', hasTouch: viewport.width < 500, ...options });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  if (sheet) {
    await ctx.addInitScript(() => {
      window.__shared = [];
      navigator.share = async (data) => void window.__shared.push({ ...data });
    });
  }
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`${label}: ${m.text()}`));
  page.on('dialog', (d) => (errors.push(`${label}: a browser dialog appeared: ${d.message()}`), d.dismiss()));
  await page.goto(base + path);
  return page;
}
// Every screenshot also checks that no "null"/"undefined" leaked onto the screen, and that nothing is wider than it.
async function shot(page, name) {
  const text = await page.evaluate(() => document.body.innerText);
  const bad = text.match(/[^\n]*(\b((?<!under )null|undefined|NaN)\b|\[object \w+\])[^\n]*/);
  assert.equal(bad, null, `${name} shows a broken value: ${JSON.stringify(bad?.[0])}`);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${name} is wider than the screen`);
  await page.screenshot({ path: `${shots}/${name}.png` });
}
const screen = (page, name, timeout = 8000) => page.waitForSelector(`body[data-play=${name}]`, { state: 'attached', timeout });
const stageText = async (page) => (await page.innerText('#stage')).replace(/\s+/g, ' ');
const labels = (page) => page.$$eval('.choices .choice', (els) => els.map((b) => b.getAttribute('aria-label')));
// The words of the WhatsApp button, with the link cut off after its #; and the link itself.
const waText = async (page) => decodeURIComponent((await page.getAttribute('#play-share a.share-whatsapp', 'href')).replace('https://wa.me/?text=', ''));
const waWords = async (page) => (await waText(page)).replace(/#.*$/, '#');
const shareReady = (page) => page.waitForSelector('#play-share[data-state=ready]');
// Plays the one-question quiz (`single`) from its start screen or from Play again to the end: 'Yes' is right.
async function playSingle(page, answer) {
  await page.click('.play-go:visible, .play-next:visible');
  await screen(page, 'answer');
  await page.click(`.choice[aria-label="${answer}"]`);
  await screen(page, 'result');
}
// The background music's tune right now (music.js writes it on <body>), or null when there is none.
const music = (page) => page.getAttribute('body', 'data-music');
const tune = (page, name, timeout = 6000) => page.waitForSelector(`body[data-music=${name}]`, { state: 'attached', timeout });
const quiet = (page) => page.waitForSelector('body:not([data-music])', { state: 'attached' });
const points = async (page, sel = '#play-points') => Number((await page.textContent(sel)).replace(/\s/g, '').match(/-?\d+/)[0]);
// Every button and button-like link that shows is at least 48px high (and 48px wide).
async function tapTargets(page, name) {
  const small = await page.$$eval('button, a.btn, .pills span', (els) =>
    els
      .filter((el) => el.offsetParent !== null)
      .map((el) => [el.id || el.className || el.textContent, Math.round(el.getBoundingClientRect().width), Math.round(el.getBoundingClientRect().height)])
      .filter(([, w, hgt]) => w < 48 || hgt < 48),
  );
  assert.deepEqual(small, [], `${name}: tap targets under 48px`);
}

try {
  const made = await encodeShare(quiz);
  assert.deepEqual(made.left, [{ s: 0, i: 1 }]);

  // ----- The start screen -----
  const page = await open(`/play#${made.fragment}`, { width: 390, height: 844 }, 'play');
  await screen(page, 'start');
  assert.equal(await page.title(), 'A quiz challenge on ProQuiz');
  assert.equal(await page.textContent('#play-card h1'), 'Play it yourself');
  assert.equal(await page.textContent('.quiz-title'), 'Play test');
  assert.equal(await page.textContent('.quiz-meta'), 'Quick quiz · 5 questions'); // the picture question is not counted
  assert.equal(await page.textContent('.play-left-out'), 'Questions left out because they need a picture or sound: 1');
  assert.equal(await page.textContent('.play-lang legend'), 'Read the questions in:');
  assert.deepEqual(await page.$$eval('.play-lang input', (els) => els.map((i) => [i.value, i.checked])), [['en', true], ['no', false]]);
  assert.equal(await page.textContent('.play-go'), 'Start');
  assert.equal(await page.isHidden('#play-game'), true);
  assert.equal(await page.getAttribute('#wordmark', 'href'), null); // the laptop has no front page to go to
  await tapTargets(page, 'start');
  await shot(page, 'play-start');
  assert.equal(await music(page), null, 'no music before the Start tap');
  assert.equal(await page.locator('.end-link').count(), 0);

  // Norwegian: the page's own texts change, the quiz stays as it is until its language is picked.
  await page.click('#lang-no');
  assert.equal(await page.textContent('#play-card h1'), 'Spill selv');
  assert.equal(await page.textContent('.quiz-meta'), 'Lynquiz · 5 spørsmål');
  assert.equal(await page.textContent('.play-left-out'), 'Spørsmål som er utelatt fordi de trenger et bilde eller en lyd: 1');
  assert.equal(await page.textContent('.play-lang legend'), 'Les spørsmålene på:');
  assert.equal(await page.textContent('.quiz-title'), 'Play test');
  await page.click('.play-lang label:has(input[value=no])');
  assert.equal(await page.textContent('.quiz-title'), 'Spilletest');
  await shot(page, 'play-start-no');
  await page.click('.play-lang label:has(input[value=en])');
  await page.click('#lang-en');
  assert.equal(await page.textContent('.quiz-title'), 'Play test');

  // The sound button: on at first, and its choice is remembered.
  assert.equal(await page.getAttribute('#sound-btn', 'aria-pressed'), 'true');
  assert.equal(await page.getAttribute('#sound-btn', 'aria-label'), 'Turn the sound off');
  await page.click('#sound-btn');
  assert.equal(await page.getAttribute('#sound-btn', 'aria-pressed'), 'false');
  assert.equal(await page.getAttribute('#sound-btn', 'aria-label'), 'Turn the sound on');
  await page.reload();
  await screen(page, 'start');
  assert.equal(await page.getAttribute('#sound-btn', 'aria-pressed'), 'false');
  await page.click('#sound-btn');
  assert.equal(await page.getAttribute('#sound-btn', 'aria-pressed'), 'true');

  // ----- Start: two sections, so the first section's card -----
  await page.click('.play-go');
  await screen(page, 'section');
  assert.equal(await page.isHidden('#play-card'), true);
  assert.equal(await page.textContent('#play-title'), 'Play test');
  assert.match(await stageText(page), /^Section 1 of 2 Warm-up 2 questions Next$/);
  assert.equal(await points(page), 0);
  await tapTargets(page, 'section');
  await shot(page, 'play-section');
  // The background music of a real Quick quiz starts with the game: the board tune on a section's card.
  await tune(page, 'board');
  // The speaker button turns it off together with the sound effects, and on again.
  await page.click('#sound-btn');
  await quiet(page);
  await page.click('#sound-btn');
  await tune(page, 'board');
  // A hidden tab is quiet, and the music is back when the page shows again.
  const hide = (hidden) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await hide(true);
  await quiet(page);
  await page.waitForTimeout(400); // and it stays quiet (the music is looked at a few times a second)
  assert.equal(await music(page), null);
  await hide(false);
  await tune(page, 'board');
  await page.click('.play-next');

  // ----- Question 1: get ready, then the answers; a right answer -----
  await screen(page, 'ready');
  assert.equal(await page.textContent('#play-where'), 'Question 1 of 5');
  assert.equal(await page.textContent('.phone-question'), 'Which of these is a fruit?');
  assert.equal(await page.locator('.choices').count(), 0);
  assert.equal(await page.locator('.countdown').count(), 1);
  assert.equal(await music(page), 'thinking'); // the ticking tune while a question shows
  await shot(page, 'play-ready');
  await screen(page, 'answer');
  assert.deepEqual(await labels(page), ['Apple', 'Hammer', 'Cloud', 'Shoe']); // every tile is named by its text
  assert.equal(await page.locator('.countdown').count(), 1);
  await tapTargets(page, 'answer');
  await shot(page, 'play-question');
  // The tap answers at once, and the result is drawn under the finger: that same tap must not press Next too.
  await page.tap('.choice[aria-label="Apple"]');
  await screen(page, 'result');
  await page.waitForTimeout(800); // the badge has popped in and the flash is over (and a stray second press would have moved on by now)
  assert.equal(await page.getAttribute('body', 'data-play'), 'result');
  assert.equal(await page.textContent('#play-where'), 'Question 1 of 5');
  assert.equal(await page.locator('.verdict-badge.right').count(), 1);
  assert.equal(await music(page), 'calm'); // the soft tune after the answer
  assert.equal(await page.locator('.end-link').count(), 0);
  const first = await points(page);
  assert.ok(first > 500 && first <= 1000, `speed points for a right answer: ${first}`);
  assert.equal((await stageText(page)).replace(/ /g, ' '), `✓ Right! +${first} points 1 of 1 right · ${first} points Next question`);
  assert.equal(await page.locator('.right-was').count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement?.className), 'btn btn-ink play-next'); // Enter moves on
  await tapTargets(page, 'result');
  await shot(page, 'play-result-right');
  await page.tap('.play-next');

  // ----- Question 2: the keys. 1 picks the first answer (wrong), Enter moves on -----
  await screen(page, 'ready');
  assert.equal(await page.textContent('#play-where'), 'Question 2 of 5'); // the picture question is skipped
  assert.equal(await page.textContent('.phone-question'), 'What is 2 + 2?');
  await page.keyboard.press('Enter'); // a question can't be skipped
  assert.equal(await page.getAttribute('body', 'data-play'), 'ready');
  await screen(page, 'answer');
  await page.keyboard.press('1');
  await screen(page, 'result');
  assert.equal(await page.locator('.verdict-badge.wrong').count(), 1);
  assert.equal((await stageText(page)).replace(/ /g, ' '), `✗ Wrong The right answer: 4 1 of 2 right · ${first} points Next question`);
  assert.equal(await points(page), first);
  await page.waitForTimeout(400);
  await shot(page, 'play-result-wrong');
  await page.keyboard.press('Enter');

  // ----- Section 2's card, then a question nobody answers: too slow -----
  await screen(page, 'section');
  assert.match(await stageText(page), /^Section 2 of 2 Harder 3 questions Next$/);
  await page.keyboard.press('Enter');
  await screen(page, 'ready');
  assert.equal(await page.textContent('#play-where'), 'Question 3 of 5');
  await screen(page, 'answer');
  assert.deepEqual(await labels(page), ['Blue', 'Green']);
  await tune(page, 'hot'); // the last three seconds: the ticking tune speeds up
  await screen(page, 'result', 9000);
  assert.equal((await stageText(page)).replace(/ /g, ' '), `✗ Too slow! The right answer: Blue 1 of 3 right · ${first} points Next question`);
  await page.waitForTimeout(400);
  await shot(page, 'play-result-slow');
  await page.tap('.play-next');

  // ----- Tick all that are right: 1 and 3 with the keys, Enter is Submit -----
  await screen(page, 'answer', 9000);
  assert.equal(await page.textContent('#play-where'), 'Question 4 of 5');
  assert.equal(await page.isDisabled('#submit-answers'), true);
  await page.keyboard.press('Enter'); // nothing ticked: nothing is sent
  assert.equal(await page.getAttribute('body', 'data-play'), 'answer');
  await page.keyboard.press('1');
  await page.keyboard.press('2');
  await page.keyboard.press('3');
  await page.keyboard.press('2'); // unticked again
  assert.deepEqual(await page.$$eval('.choice', (els) => els.map((b) => b.getAttribute('aria-pressed'))), ['true', 'false', 'true', 'false']);
  await tapTargets(page, 'tick');
  await shot(page, 'play-tick');
  await page.keyboard.press('Enter');
  await screen(page, 'result');
  assert.match(await stageText(page), /^✓ Right! \+[\d\s]+ points 2 of 4 right · [\d\s]+ points Next question$/);
  await page.tap('.play-next');

  // ----- Put in order: the tiles are shuffled, so tap them by their texts; the last question -----
  await screen(page, 'answer', 9000);
  assert.equal(await page.textContent('#play-where'), 'Question 5 of 5');
  assert.deepEqual((await labels(page)).toSorted(), ['One', 'Three', 'Two']);
  for (const name of ['One', 'Two', 'Three']) await page.tap(`.choice[aria-label="${name}"]`);
  await shot(page, 'play-order');
  await page.tap('#submit-answers');
  await screen(page, 'result');
  await page.waitForTimeout(400);
  assert.equal(await page.getAttribute('body', 'data-play'), 'result'); // the Submit tap did not press the button under it
  assert.match(await stageText(page), /^✓ Right! \+[\d\s]+ points 3 of 5 right · [\d\s]+ points See your result$/);
  const total = await points(page);
  assert.ok(total > first + 1000 && total <= 3000, `three right answers: ${total}`);
  await page.tap('.play-next');

  // ----- The end -----
  await screen(page, 'over');
  assert.equal(await page.textContent('.play-you-got'), 'You got 3 of 5');
  assert.equal(await points(page, '.play-end-points'), total);
  assert.equal(await page.textContent('#play-where'), '');
  assert.equal(await page.textContent('.play-next'), 'Play again');
  assert.equal(await page.locator('.play-add').count(), 0); // "Add to my quizzes" is the website's
  // No challenge in this link: nobody to beat, but the score can be sent as one.
  assert.equal(await page.locator('.play-outcome, .play-versus').count(), 0);
  assert.equal(await page.textContent('.play-dare-head'), 'Challenge a friend');
  await page.waitForSelector('#play-share[data-state=ready]');
  // The quiz's "link at the end": a button with its text, a real link that opens in a new tab.
  assert.equal(await page.textContent('a.play-end-link .end-link-text'), 'Sign up for the next quiz');
  assert.equal(await page.getAttribute('a.play-end-link', 'href'), 'https://example.com/neste-quiz');
  assert.equal(await page.getAttribute('a.play-end-link', 'target'), '_blank');
  assert.match(await page.getAttribute('a.play-end-link', 'rel'), /noopener/);
  assert.equal(await music(page), 'over'); // the party tune of a real game's end (it comes in after the fanfare)
  await tapTargets(page, 'end');
  await page.waitForTimeout(300);
  await shot(page, 'play-end');
  await page.locator('a.play-end-link').scrollIntoViewIfNeeded();
  await shot(page, 'play-end-link');
  await page.evaluate(() => scrollTo(0, 0));
  // Norwegian at the end too.
  await page.click('#lang-no');
  assert.equal(await page.textContent('.play-you-got'), 'Du fikk 3 av 5');
  assert.equal(await page.textContent('.play-next'), 'Spill igjen');
  assert.equal(await page.textContent('.play-dare-head'), 'Utfordre en venn');
  assert.equal(await page.textContent('.play-name span'), 'Navnet ditt (vennen din ser det)');
  await page.waitForSelector('#play-share[data-state=ready]');
  assert.equal(await waWords(page), `Jeg fikk 3 av 5 på Play test. Klarer du å slå meg? ${WEBSITE}/play#`);
  assert.equal(await page.textContent('.play-opens-on'), 'Lenken åpnes på proquiz.dbugger85.workers.dev');
  await page.click('#lang-en');

  // ----- Play again: a new game from the first section's card -----
  await page.tap('.play-next');
  await screen(page, 'section');
  assert.equal(await points(page), 0);
  assert.match(await stageText(page), /^Section 1 of 2 Warm-up/);

  // ----- A Norwegian phone: Norwegian texts, and the quiz read in Norwegian because it has it -----
  const nb = await open(`/play#${made.fragment}`, { width: 390, height: 844 }, 'play-nb', { locale: 'nb-NO' });
  await screen(nb, 'start');
  assert.equal(await nb.textContent('#play-card h1'), 'Spill selv');
  assert.equal(await nb.textContent('.quiz-title'), 'Spilletest');
  assert.deepEqual(await nb.$$eval('.play-lang input', (els) => els.map((i) => [i.value, i.checked])), [['en', false], ['no', true]]);
  await nb.click('.play-go');
  await screen(nb, 'section');
  assert.match(await stageText(nb), /^Del 1 av 2 Oppvarming 2 spørsmål Neste$/);
  assert.equal(await nb.textContent('#play-title'), 'Spilletest');
  await nb.tap('.play-next');
  await screen(nb, 'answer', 9000);
  assert.equal(await nb.textContent('#play-where'), 'Spørsmål 1 av 5');
  assert.equal(await nb.textContent('.phone-question'), 'Hvilken av disse er en frukt?');
  assert.deepEqual(await labels(nb), ['Eple', 'Hammer', 'Sky', 'Sko']);
  await nb.tap('.choice[aria-label="Sko"]');
  await screen(nb, 'result');
  assert.equal((await stageText(nb)).replace(/ /g, ' '), '✗ Feil Riktig svar: Eple 0 av 1 riktige · 0 poeng Neste spørsmål');
  await nb.waitForTimeout(400);
  await shot(nb, 'play-result-no');
  await nb.context().close();

  // ----- A quiz with one section and one question: straight to the question, and "1 question" -----
  const one = await open(`/play#${(await encodeShare(single)).fragment}`, { width: 390, height: 844 }, 'play-one');
  await screen(one, 'start');
  assert.equal(await one.textContent('.quiz-meta'), 'Quick quiz · 1 question');
  assert.equal(await one.locator('.play-lang').count(), 0);
  assert.equal(await one.locator('.share-note').count(), 0);
  await one.keyboard.press('Enter'); // Enter is Start
  await screen(one, 'ready');
  assert.equal(await one.textContent('#play-where'), 'Question 1 of 1');
  await screen(one, 'answer');
  await one.tap('.choice[aria-label="Yes"]');
  await screen(one, 'result');
  assert.equal(await one.textContent('.play-next'), 'See your result');
  await one.tap('.play-next');
  await screen(one, 'over');
  assert.equal(await one.textContent('.play-you-got'), 'You got 1 of 1');
  assert.equal(await one.locator('.end-link').count(), 0); // this quiz has no link at the end

  // ----- Challenge a friend: the name field and the share row on the end screen -----
  // (this page has no share sheet: WhatsApp and Copy link)
  assert.equal(await one.textContent('.play-dare-head'), 'Challenge a friend');
  assert.equal(await one.textContent('.play-name span'), 'Your name (your friend sees it)');
  assert.equal(await one.inputValue('.play-name input'), '');
  await shareReady(one);
  assert.deepEqual(await one.$$eval('#play-share .btn', (els) => els.map((el) => el.textContent)), ['WhatsApp', 'Copy link']);
  assert.equal(await one.textContent('.play-opens-on'), 'The link opens on proquiz.dbugger85.workers.dev'); // a laptop's link opens on the website
  const myPoints = await points(one, '.play-end-points');
  const noName = await decodeShare(await waText(one));
  assert.deepEqual(noName.challenge, { name: '', right: 1, of: 1, points: myPoints });
  // A name, typed: the row is remade with it (and the field keeps its text and the focus meanwhile).
  await one.click('.play-name input');
  await one.keyboard.type('Kari', { delay: 20 });
  await shareReady(one);
  assert.equal(await one.inputValue('.play-name input'), 'Kari');
  assert.equal(await one.evaluate(() => document.activeElement?.tagName), 'INPUT');
  assert.equal(await one.evaluate(() => localStorage.getItem('proquiz.aloneName')), 'Kari');
  assert.equal(await waWords(one), `I got 1 of 1 on Just one. Can you beat me? ${WEBSITE}/play#`);
  await one.click('#play-share .share-copy');
  await one.waitForFunction(() => document.querySelector('#play-share .share-copy').textContent === 'Copied');
  const dareLink = await one.evaluate(() => navigator.clipboard.readText());
  assert.match(dareLink, /^https:\/\/proquiz\.dbugger85\.workers\.dev\/play#d1\.[\w-]+$/);
  assert.ok((await waText(one)).endsWith(dareLink));
  assert.deepEqual((await decodeShare(dareLink)).challenge, { name: 'Kari', right: 1, of: 1, points: myPoints });
  assert.equal(await one.getAttribute('body', 'data-play'), 'over'); // typing 1 in a name is not an answer, Enter not Play again
  await one.keyboard.press('Enter'); // Enter in the field only closes the keyboard
  assert.equal(await one.getAttribute('body', 'data-play'), 'over');
  // The language buttons redraw the screen: the name stays, and the message follows the language.
  await one.click('#lang-no');
  assert.equal(await one.inputValue('.play-name input'), 'Kari');
  await shareReady(one);
  assert.equal(await waWords(one), `Jeg fikk 1 av 1 på Just one. Klarer du å slå meg? ${WEBSITE}/play#`);
  await one.click('#lang-en');
  await shareReady(one);
  await tapTargets(one, 'end with the share row');
  assert.deepEqual(await one.$$eval('.play-name input', (els) => els.map((el) => Math.round(el.getBoundingClientRect().height)).filter((x) => x < 48)), []);
  await one.evaluate(() => document.activeElement?.blur());
  await one.waitForTimeout(300);
  await shot(one, 'play-end-share');

  // ----- The friend opens the copied link (on this server instead of the website): the score to beat -----
  const friend = await open(`/play#${dareLink.split('#')[1]}`, { width: 390, height: 844 }, 'friend', { sheet: true });
  await screen(friend, 'start');
  assert.equal(await friend.textContent('#play-card h1'), 'You have been challenged');
  assert.equal(await friend.textContent('.play-dare'), 'Kari got 1 of 1. Can you beat that?');
  assert.equal(await friend.locator('#play-card b, #play-game b').count(), 0, 'a name is only ever text');
  assert.equal(await friend.textContent('.play-go'), 'Take the challenge');
  await tapTargets(friend, 'challenge start');
  await shot(friend, 'play-challenge-start');
  await friend.click('#lang-no');
  assert.equal(await friend.textContent('#play-card h1'), 'Du har fått en utfordring');
  assert.equal(await friend.textContent('.play-dare'), 'Kari fikk 1 av 1. Klarer du å slå det?');
  assert.equal(await friend.textContent('.play-go'), 'Ta utfordringen');
  await friend.click('#lang-en');
  // A wrong answer: Kari is still ahead. The line under the running score says what to beat.
  await playSingle(friend, 'No');
  assert.equal(await friend.textContent('.play-to-beat'), 'To beat: Kari, 1 of 1');
  await friend.tap('.play-next');
  await screen(friend, 'over');
  assert.equal(await friend.textContent('.play-outcome'), 'Kari is still ahead');
  assert.equal(await friend.locator('.play-you-got').count(), 0);
  const sides = async (page) => (await page.$$eval('.play-side', (els) => els.map((el) => [...el.children].map((c) => c.textContent.replace(/\s/g, ' ')).join(' | '))));
  assert.deepEqual(await sides(friend), ['You | 0 of 1 | 0 points', `Kari | 1 of 1 | ${myPoints} points`]);
  assert.equal(await friend.locator('#play-game b').count(), 0);
  // The share row sends the friend's own score, so the challenge can go back. This browser has a share sheet.
  await shareReady(friend);
  assert.deepEqual(await friend.$$eval('#play-share .btn', (els) => els.map((el) => el.textContent)), ['Share', 'WhatsApp', 'Copy link']);
  await friend.click('#play-share .share-native');
  await friend.waitForFunction(() => window.__shared.length === 1);
  const sheet = (await friend.evaluate(() => window.__shared))[0];
  assert.equal(sheet.title, 'Just one');
  assert.equal(sheet.text, await waText(friend));
  assert.equal(sheet.text.replace(/#.*$/, '#'), `I got 0 of 1 on Just one. Can you beat me? ${WEBSITE}/play#`);
  assert.deepEqual((await decodeShare(sheet.text)).challenge, { name: '', right: 0, of: 1, points: 0 });
  await tapTargets(friend, 'end, lost');
  await friend.waitForTimeout(300);
  await shot(friend, 'play-end-lost');
  await friend.click('#lang-no');
  assert.equal(await friend.textContent('.play-outcome'), 'Kari leder fortsatt');
  assert.deepEqual((await sides(friend)).map((x) => x.split(' | ')[0]), ['Du', 'Kari']);
  await friend.click('#lang-en');
  await friend.context().close();

  // ----- Win and draw, against a link made here: Ola got 0 of 1 -----
  const single2 = (challenge) => encodeShare(single, { challenge }).then((x) => `/play#${x.fragment}`);
  // A name that looks like page code is shown as plain text, never as code (kept out of the screenshots).
  const tricky = await open(await single2({ name: '<b>Kari</b>', right: 1, of: 1, points: 900 }), { width: 390, height: 844 }, 'tricky');
  await screen(tricky, 'start');
  assert.equal(await tricky.textContent('.play-dare'), '<b>Kari</b> got 1 of 1. Can you beat that?');
  assert.equal(await tricky.locator('#play-card b, #play-game b').count(), 0, 'a name is only ever text');
  await tricky.context().close();
  const rival = await open(await single2({ name: 'Ola', right: 0, of: 1, points: 0 }), { width: 390, height: 844 }, 'rival');
  await screen(rival, 'start');
  assert.equal(await rival.textContent('.play-dare'), 'Ola got 0 of 1. Can you beat that?');
  await playSingle(rival, 'Yes');
  assert.equal(await rival.textContent('.play-to-beat'), 'To beat: Ola, 0 of 1');
  await rival.tap('.play-next');
  await screen(rival, 'over');
  assert.equal(await rival.textContent('.play-outcome'), 'You beat Ola');
  assert.equal((await sides(rival))[1], 'Ola | 0 of 1 | 0 points');
  await rival.click('#lang-no');
  assert.equal(await rival.textContent('.play-outcome'), 'Du slo Ola');
  await rival.click('#lang-en');
  await shareReady(rival);
  await rival.waitForTimeout(900); // the flash of the last right answer is over
  await shot(rival, 'play-end-won');
  // Play again, wrong this time: the same right answers and the same points is a draw.
  await playSingle(rival, 'No');
  await rival.tap('.play-next');
  await screen(rival, 'over');
  assert.equal(await rival.textContent('.play-outcome'), 'A draw with Ola');
  await rival.click('#lang-no');
  assert.equal(await rival.textContent('.play-outcome'), 'Uavgjort mot Ola');
  await rival.click('#lang-en');
  await rival.waitForTimeout(300);
  await shot(rival, 'play-end-draw');
  // The same right answers: the points decide.
  await rival.goto(base + (await single2({ name: 'Ola', right: 1, of: 1, points: 1000000 })));
  await rival.reload();
  await screen(rival, 'start');
  await playSingle(rival, 'Yes');
  await rival.tap('.play-next');
  await screen(rival, 'over');
  assert.equal(await rival.textContent('.play-outcome'), 'Ola is still ahead');
  assert.equal((await sides(rival))[1], 'Ola | 1 of 1 | 1 000 000 points');

  // ----- A challenge without a name -----
  await rival.goto(base + (await single2({ name: '', right: 0, of: 1, points: 0 })));
  await rival.reload();
  await screen(rival, 'start');
  assert.equal(await rival.textContent('.play-dare'), 'Somebody got 0 of 1. Can you beat that?');
  await rival.click('#lang-no');
  assert.equal(await rival.textContent('.play-dare'), 'Noen fikk 0 av 1. Klarer du å slå det?');
  await rival.click('#lang-en');
  await playSingle(rival, 'Yes');
  assert.equal(await rival.textContent('.play-to-beat'), 'To beat: 0 of 1');
  await rival.tap('.play-next');
  await screen(rival, 'over');
  assert.equal(await rival.textContent('.play-outcome'), 'You won the challenge');
  assert.equal((await sides(rival))[1], 'The challenger | 0 of 1 | 0 points');

  // ----- A challenge that belongs to another quiz (its number of questions is wrong) is not shown -----
  await rival.goto(base + (await single2({ name: 'Ola', right: 3, of: 7, points: 100 })));
  await rival.reload();
  await screen(rival, 'start');
  assert.equal(await rival.locator('.play-dare').count(), 0);
  assert.equal(await rival.textContent('#play-card h1'), 'Play it yourself');
  assert.equal(await rival.textContent('.play-go'), 'Start');
  await playSingle(rival, 'No');
  assert.equal(await rival.locator('.play-to-beat').count(), 0);
  await rival.tap('.play-next');
  await screen(rival, 'over');
  assert.equal(await rival.textContent('.play-you-got'), 'You got 0 of 1');
  assert.equal(await rival.locator('.play-outcome').count(), 0);
  await rival.context().close();

  // ----- A link that doesn't work, and no link at all -----
  await one.goto(`${base}/play#d1.this-is-not-a-quiz`);
  await one.reload();
  await screen(one, 'bad');
  assert.equal(await one.textContent('#play-card h2'), 'Can’t open that link');
  assert.equal(await one.textContent('.quiz-bad'), 'This quiz link does not work. Ask for it again, or for the quiz as a file');
  await shot(one, 'play-bad-link');
  assert.equal(await music(one), null);

  // ----- No link at all (/play, the front page's "Play alone"): a list of the quizzes here that can be played alone.
  // On the laptop that is the host's own Quick quizzes and the sample in the page's language. Not listed: a board
  // quiz, an archived quiz and one with problems. A quiz where every question needs a picture is listed: a quiz
  // from this list is played from here, with its pictures and clips. -----
  const make = async (set) => (await (await fetch(`${base}/api/sets`, { method: 'POST', body: JSON.stringify({ set }) })).json()).id;
  await make(quiz);
  await make({ ...single, title: 'Broken', sections: [{ name: 'Only', questions: [{ question: 'No right answer?', options: ['Yes', 'No'] }] }] });
  await make({ ...board, title: 'A board of my own' });
  await make({ ...single, title: 'Only pictures', sections: [{ name: 'Only', questions: [{ question: 'Which flag?', options: ['Yes', 'No'], correct: 0, image: 'sample-mercury.svg' }] }] });
  const localId = await make(local);
  const away = await make({ ...single, title: 'Put away' });
  await fetch(`${base}/api/sets/${away}/archived`, { method: 'PUT', body: JSON.stringify({ archived: true }) });
  await one.goto(`${base}/play`);
  await screen(one, 'pick');
  await one.waitForSelector('.play-picks');
  assert.equal(await one.textContent('.play-pick-head'), 'Play a quiz alone');
  const rows = (pg) => pg.$$eval('.play-pick', (els) => els.map((a) => [a.querySelector('.play-pick-title').textContent, a.querySelector('.play-pick-meta').textContent]));
  assert.deepEqual(
    (await rows(one)).sort((a, b) => (a[1].includes('Sample') ? 1 : b[1].includes('Sample') ? -1 : a[0].localeCompare(b[0]))),
    [['Only pictures', '1 question'], ['Play test', '6 questions'], ['With pictures', '4 questions'], ['Sample quick quiz', '16 questions · Sample']],
  );
  assert.equal((await rows(one)).at(-1)[0], 'Sample quick quiz'); // your own first
  assert.equal(await one.locator('.play-go').count(), 0);
  await tapTargets(one, 'picker');
  await shot(one, 'play-picker');
  // Norwegian: the page's texts, and the Norwegian sample instead of the English one.
  await one.click('#lang-no');
  assert.equal(await one.textContent('.play-pick-head'), 'Spill en quiz alene');
  assert.deepEqual((await rows(one)).map(([title]) => title).sort(), ['Lynquiz-eksempel', 'Only pictures', 'Play test', 'With pictures']);
  await one.click('#lang-en');
  // Tapping a quiz opens its start screen in local mode: every question is played, so no left-out note …
  await one.click('.play-pick:has-text("Play test")');
  await screen(one, 'start');
  assert.equal(await one.textContent('.quiz-title'), 'Play test');
  assert.equal(await one.textContent('.quiz-meta'), 'Quick quiz · 6 questions');
  assert.equal(await one.locator('.play-left-out').count(), 0);
  assert.match(one.url(), /\/play#local\.[a-z0-9-]+$/);
  assert.equal(await one.getAttribute('body', 'data-local'), 'yes');
  // … and Back in the browser is the list again; the sample plays too.
  await one.goBack();
  await screen(one, 'pick');
  await one.click('.play-pick:has-text("Sample quick quiz")');
  await screen(one, 'start');
  assert.equal(await one.textContent('.quiz-title'), 'Sample quick quiz');
  await one.click('.play-go');
  await screen(one, 'section');
  await tune(one, 'board');

  // ----- Local mode: one of the host's own quizzes, played from here with its cover, pictures and sound clip -----
  const clip = (pg) => pg.evaluate(async () => (await import('/js/clip.js')).clipTime());
  const clipIs = (pg, what, timeout = 8000) =>
    pg.waitForFunction(
      async (what) => {
        const c = await import('/js/clip.js');
        return what === 'playing' ? c.clipPlaying() : what === 'ended' ? c.clipEnded() : !c.clipPlaying();
      },
      what,
      { timeout },
    );
  const loaded = (pg, sel) => pg.waitForFunction((sel) => document.querySelector(sel)?.naturalWidth > 0, sel);
  const outside = [];
  one.on('request', (r) => !r.url().startsWith(base) && !/^(data|blob):/.test(r.url()) && outside.push(r.url()));
  await one.goto(`${base}/play`);
  await screen(one, 'pick');
  await one.click('.play-pick:has-text("With pictures")');
  await screen(one, 'start');
  assert.equal(one.url(), `${base}/play#local.${localId}`);
  assert.equal(await one.getAttribute('body', 'data-local'), 'yes');
  assert.equal(await one.textContent('#play-card h1'), 'Play it yourself');
  assert.equal(await one.textContent('.quiz-meta'), 'Quick quiz · 4 questions'); // all of them
  assert.equal(await one.locator('.play-left-out').count(), 0);
  await loaded(one, '.play-cover'); // the cover picture
  assert.equal(await one.getAttribute('.play-cover', 'src'), '/files/sample-mercury.svg');
  await tapTargets(one, 'local start');
  await shot(one, 'play-local-start');

  // A picture: with the question from "get ready", through the answers, and still there at the result.
  await one.click('.play-go');
  await screen(one, 'ready');
  await loaded(one, '#stage img.play-img');
  assert.equal(await one.getAttribute('#stage img.play-img', 'src'), '/files/sample-mercury.svg');
  assert.equal(await one.textContent('.phone-question'), 'Which planet is this?');
  await screen(one, 'answer');
  await loaded(one, '#stage img.play-img');
  assert.equal(await music(one), 'thinking');
  await tapTargets(one, 'local picture');
  await shot(one, 'play-local-picture');
  await one.click('.choice[aria-label="Mercury"]');
  await screen(one, 'result');
  await loaded(one, '#stage img.play-img.settled');
  await shot(one, 'play-local-result');
  await one.click('.play-next');

  // A slowly appearing picture: a canvas that stays hidden through "get ready", sharpens while the answers are
  // open, and is the clear picture at the result.
  await screen(one, 'ready');
  await one.waitForSelector('#stage canvas.play-img.unveil.blur[data-step]');
  assert.equal(await one.getAttribute('#stage canvas.unveil', 'data-pct'), '0');
  assert.equal(await one.locator('#stage img.play-img').count(), 0);
  await screen(one, 'answer');
  await one.waitForFunction(() => Number(document.querySelector('#stage canvas.unveil')?.dataset.pct) >= 30);
  assert.ok(Number(await one.getAttribute('#stage canvas.unveil', 'data-pct')) < 100);
  assert.ok(Number(await one.getAttribute('#stage canvas.unveil', 'data-blur')) > 0);
  await shot(one, 'play-local-unveil');
  await one.click('.choice[aria-label="Norway"]');
  await screen(one, 'result');
  assert.equal(await one.locator('#stage canvas').count(), 0);
  await loaded(one, '#stage img.play-img.settled');
  assert.equal(await one.getAttribute('#stage img.play-img', 'src'), '/files/sample-flag-japan.svg');
  await shot(one, 'play-local-unveil-result');
  await one.click('.play-next');

  // A sound clip: it plays from "get ready" (its trimmed part: from 1 s, for 2 s), the music is quiet meanwhile,
  // "Play the sound again" starts it over, and the speaker button stops it.
  await screen(one, 'ready');
  await clipIs(one, 'playing');
  assert.ok((await clip(one)).time >= 0.9, 'the clip starts at its start');
  assert.equal(await music(one), 'silent');
  assert.equal(await one.textContent('.play-clip-again'), 'Play the sound again');
  await one.waitForSelector('.play-clip .clip-viz.on');
  await screen(one, 'answer');
  assert.equal(await music(one), 'silent');
  await clipIs(one, 'ended');
  let at = await clip(one);
  assert.ok(at.paused && at.time > 2.8 && at.time < 3.4, `the trimmed part stops by itself: ${at.time}`);
  await one.waitForSelector('.play-clip .clip-viz:not(.on)');
  await one.click('.play-clip-again');
  await clipIs(one, 'playing');
  at = await clip(one);
  assert.ok(at.time < 2.5, `again from its start: ${at.time}`);
  await tapTargets(one, 'local clip');
  await shot(one, 'play-local-clip');
  await one.click('#sound-btn'); // sound off: the clip stops, and its button offers to turn the sound on
  await clipIs(one, 'quiet');
  assert.equal(await one.textContent('.play-clip-again'), 'Turn the sound on to listen');
  await one.click('.play-clip-again');
  assert.equal(await one.getAttribute('#sound-btn', 'aria-pressed'), 'true');
  assert.equal(await one.textContent('.play-clip-again'), 'Play the sound again');
  await one.click('.choice[aria-label="Twinkle"]');
  await screen(one, 'result');
  await clipIs(one, 'quiet');
  assert.equal((await clip(one)).paused, true);
  await one.click('.play-next');
  await screen(one, 'answer', 9000);
  assert.equal(await one.locator('#stage .play-img, #stage .play-clip').count(), 0); // a plain question
  assert.equal(await music(one), 'thinking'); // and the music is back
  await one.click('.choice[aria-label="2"]');
  await screen(one, 'result');
  await one.click('.play-next');

  // The end: the whole score, and a challenge that carries only the question without a picture or sound.
  await screen(one, 'over');
  assert.equal(await one.textContent('.play-you-got'), 'You got 3 of 4');
  assert.equal(await one.textContent('.play-dare-sub'), 'Your friend only gets the questions without pictures or sound: 1. On those you got 1 of 1');
  await shareReady(one);
  assert.match(await waWords(one), /^I got 1 of 1 on With pictures\. Can you beat me\? /);
  const sent = await decodeShare((await waText(one)).replace(/^.*#/, ''));
  assert.deepEqual(sent.left, [{ s: 0, i: 0 }, { s: 0, i: 1 }, { s: 0, i: 2 }]);
  assert.deepEqual({ right: sent.challenge.right, of: sent.challenge.of }, { right: 1, of: 1 });
  assert.ok(sent.challenge.points > 0 && sent.challenge.points < (await points(one, '.play-end-points')), 'only that question’s points');
  assert.doesNotMatch(JSON.stringify(sent.pkg), /sample-|\.svg|\.mp3/); // no pictures travel
  await tapTargets(one, 'local end');
  await shot(one, 'play-local-end');
  await one.click('#lang-no');
  assert.equal(await one.textContent('.play-dare-sub'), 'Vennen din får bare spørsmålene uten bilder eller lyd: 1. På dem fikk du 1 av 1');
  await one.click('#lang-en');
  // The friend opens that link: text-only as before, one question, and the challenge fits it.
  const friendUrl = (await waText(one)).replace(/^.*(\/play#)/, `${base}$1`);
  const pal = await open(friendUrl.replace(base, ''), { width: 390, height: 844 }, 'play-local-friend');
  await screen(pal, 'start');
  assert.equal(await pal.getAttribute('body', 'data-local'), 'no');
  assert.equal(await pal.textContent('.play-dare'), 'Kari got 1 of 1. Can you beat that?');
  assert.equal(await pal.textContent('.quiz-meta'), 'Quick quiz · 1 question');
  assert.equal(await pal.textContent('.play-left-out'), 'Questions left out because they need a picture or sound: 3');
  assert.equal(await pal.locator('.play-cover, .play-img').count(), 0);
  await pal.context().close();

  // A quiz where every question needs a picture can be played here, but there is nothing to send as a challenge.
  await one.goto(`${base}/play`);
  await screen(one, 'pick');
  await one.click('.play-pick:has-text("Only pictures")');
  await screen(one, 'start');
  await one.click('.play-go');
  await screen(one, 'answer', 9000);
  await one.click('.choice[aria-label="Yes"]');
  await screen(one, 'result');
  await one.click('.play-next');
  await screen(one, 'over');
  assert.equal(await one.textContent('.play-no-dare'), 'Every question here needs a picture or sound, so this quiz can’t be sent as a challenge');
  assert.equal(await one.locator('#play-share, .play-name, .play-dare-head').count(), 0);
  await shot(one, 'play-local-no-dare');
  assert.deepEqual(outside, [], 'nothing is loaded from the internet');

  // The same quiz once a short link was made for it in the editor's Share window (remembered in this browser, the
  // quiz unchanged since): the challenge is that short link with the whole score after the #, so the friend gets
  // every question with its picture. Nothing is sent anywhere from here.
  const onlyId = one.url().split('#local.')[1];
  await one.evaluate(async (id) => {
    const { rememberShort } = await import('/js/shortshare.js');
    const { set } = await (await fetch(`/api/sets/${id}`)).json();
    await rememberShort(id, set, { code: 'K7M2XQ4R', key: 'only-this-browser', expires: Date.now() + 86_400_000 });
  }, onlyId);
  await one.reload();
  await screen(one, 'start');
  await one.click('.play-go');
  await screen(one, 'answer', 9000);
  await one.click('.choice[aria-label="Yes"]');
  await screen(one, 'result');
  await one.click('.play-next');
  await screen(one, 'over');
  assert.equal(await one.locator('.play-no-dare, .play-dare-sub').count(), 0);
  await shareReady(one);
  assert.match(await waText(one), new RegExp(`^I got 1 of 1 on Only pictures\\. Can you beat me\\? ${WEBSITE}/p/K7M2XQ4R#c1\\.1\\.1\\.\\d+\\.`));
  assert.match(await one.textContent('.play-opens-on'), /The link opens on proquiz\.dbugger85\.workers\.dev/);
  await shot(one, 'play-local-short-dare');
  await one.evaluate(() => localStorage.removeItem('proquiz.shares'));
  assert.deepEqual(outside, [], 'nothing is loaded from the internet');

  // A quiz that is not here (or a board quiz) in local mode: a short message and the way back to the list.
  const before = errors.length;
  await one.goto(`${base}/play#local.not-a-quiz-here`);
  await screen(one, 'bad');
  assert.match(errors.splice(before).join(), /^play-one: Failed to load resource: .* 404/); // the browser notes the laptop's "no such quiz"
  assert.equal(await one.textContent('#play-card h2'), 'Can’t find that quiz');
  assert.equal(await one.textContent('.quiz-bad'), 'This quiz is not saved on this device');
  await tapTargets(one, 'local missing');
  await one.click('.play-to-picks');
  await screen(one, 'pick');
  await one.goto(`${base}/play#local.sample`);
  await screen(one, 'cant');
  assert.equal(await one.textContent('.play-cant'), 'Only a Quick quiz can be played alone. A board quiz needs a host who judges the answers');
  assert.equal(await one.locator('.play-open').count(), 0);

  // ----- A board quiz can't be played alone: a short explanation and a way to the quiz itself -----
  const boardLink = await encodeShare(board);
  await one.goto(`${base}/play#${boardLink.fragment}`);
  await screen(one, 'cant');
  assert.equal(await one.textContent('#play-card h2'), 'This quiz can’t be played alone');
  assert.equal(await one.textContent('.play-cant'), 'Only a Quick quiz can be played alone. A board quiz needs a host who judges the answers');
  assert.equal(await one.getAttribute('.play-open', 'href'), `${WEBSITE}/quiz#${boardLink.fragment}`);
  assert.equal(await one.locator('.play-go').count(), 0);
  await tapTargets(one, 'board');
  await shot(one, 'play-board-link');
  // A quiz where every question needs a picture.
  const pictures = { ...single, sections: [{ ...single.sections[0], questions: [{ ...single.sections[0].questions[0], image: 'x.png' }] }] };
  await one.goto(`${base}/play#${(await encodeShare(pictures)).fragment}`);
  await screen(one, 'cant');
  assert.match(await one.textContent('.play-cant'), /^Every question in this quiz needs a picture or sound/);
  await one.context().close();

  // ----- Spelling questions: letter tiles to tap (they fade as they are used), a real keyboard, a typing field -----
  {
    const sp = await open(`/play#${(await encodeShare(spelling)).fragment}`, { width: 390, height: 844 }, 'play-spell');
    await screen(sp, 'start');
    assert.equal(await sp.textContent('.quiz-meta'), 'Quick quiz · 6 questions');
    await sp.click('.play-lang label:has(> input[value=en])'); // (the test browser is English already)
    await sp.click('.play-go');

    // Question 1, an anagram with letters that repeat (CARDAMOM: two A, two M). Nothing is given away at "get ready".
    await screen(sp, 'ready');
    assert.equal(await sp.locator('.spell, .choices').count(), 0);
    await screen(sp, 'answer');
    assert.equal(await sp.locator('.choices').count(), 0);
    assert.equal(await sp.textContent('.phone-question'), 'A spice for buns. Unscramble it!');
    assert.deepEqual(await places(sp), Array.from({ length: 8 }, () => ({ hole: true, text: '' })));
    assert.deepEqual(sorted((await tiles(sp)).map((tl) => tl.text)), sorted(lettersOf('Cardamom')));
    assert.notEqual((await tiles(sp)).map((tl) => tl.text).join(''), 'CARDAMOM', 'the letters are mixed up');
    assert.ok((await tiles(sp)).every((tl) => !tl.used && tl.off === 'false'));
    assert.equal(await sp.isDisabled('#submit-answers'), true);
    assert.equal(await sp.isDisabled('#clear-picks'), true);
    assert.equal(await sp.isDisabled('#spell-back'), true);
    assert.equal(await sp.getAttribute('.spell-slots', 'aria-live'), 'polite');
    assert.match(await stageText(sp), /Tap the letters to spell the word ⌫ Clear Submit$/);
    await tapTargets(sp, 'anagram');
    await shot(sp, 'play-spell-anagram');
    // One M: only one of the two M tiles fades (dimmed, a dashed edge and aria-disabled), and it stays in its place.
    const order = (await tiles(sp)).map((tl) => tl.text);
    await tapLetter(sp, 'M');
    let now = await tiles(sp);
    assert.deepEqual(now.map((tl) => tl.text), order);
    assert.equal(now.filter((tl) => tl.text === 'M' && tl.used && tl.off === 'true').length, 1);
    assert.equal(now.filter((tl) => tl.used).length, 1);
    assert.deepEqual((await places(sp)).map((pl) => pl.text), ['M', '', '', '', '', '', '', '']);
    // A tap on the faded tile does nothing; the second M goes next.
    await sp.locator('.spell-letters .letter-tile.used').tap({ force: true }); // (Playwright itself won't tap an aria-disabled button)
    assert.equal((await tiles(sp)).filter((tl) => tl.used).length, 1);
    await tapLetter(sp, 'M');
    await tapLetter(sp, 'A');
    assert.equal((await tiles(sp)).filter((tl) => tl.text === 'M' && tl.used).length, 2);
    assert.equal((await tiles(sp)).filter((tl) => tl.text === 'A' && tl.used).length, 1);
    const fade = await sp.$eval('.letter-tile.used', (el) => ({ style: getComputedStyle(el).borderTopStyle, time: getComputedStyle(el).transitionDuration }));
    assert.equal(fade.style, 'dashed');
    assert.match(fade.time, /0\.28s/, 'the used tile fades');
    await sp.waitForTimeout(120); // in the middle of the fade of the last one
    await shot(sp, 'play-spell-anagram-fading');
    await sp.waitForTimeout(350);
    assert.ok(Number(await sp.$eval('.letter-tile.used', (el) => getComputedStyle(el).opacity)) < 0.5);
    await shot(sp, 'play-spell-anagram-typing');
    // Backspace brings the last letter back, Clear all of them.
    await sp.tap('#spell-back');
    assert.deepEqual((await places(sp)).map((pl) => pl.text).join(''), 'MM');
    assert.equal((await tiles(sp)).filter((tl) => tl.text === 'A' && tl.used).length, 0);
    await sp.tap('#clear-picks');
    assert.equal((await tiles(sp)).filter((tl) => tl.used).length, 0);
    assert.equal(await sp.isDisabled('#spell-back'), true);
    // The whole word: Submit wakes up only with the last letter.
    for (const letter of 'CARDAMO') await tapLetter(sp, letter);
    assert.equal(await sp.isDisabled('#submit-answers'), true);
    await tapLetter(sp, 'M');
    assert.equal(await sp.isDisabled('#submit-answers'), false);
    assert.ok((await tiles(sp)).every((tl) => tl.used));
    await sp.tap('#submit-answers');
    await screen(sp, 'result');
    await sp.waitForTimeout(700);
    assert.equal(await sp.getAttribute('body', 'data-play'), 'result'); // the same tap did not press Next
    const got = await points(sp);
    assert.ok(got >= 500 && got <= 1000);
    assert.equal((await stageText(sp)).replace(/ /g, ' '), `✓ Right! +${got} points You wrote: CARDAMOM 1 of 1 right · ${got} points Next question`);
    await shot(sp, 'play-spell-result-right');
    await sp.tap('.play-next');

    // Question 2 on a real keyboard, in small letters, with æ, ø and å. A letter that is not there shakes the row.
    await screen(sp, 'answer', 9000);
    assert.deepEqual(sorted((await tiles(sp)).map((tl) => tl.text)), sorted(lettersOf('Blåbærsyltetøy')));
    await pressKey(sp, 'x');
    assert.equal(await sp.locator('.spell-letters.nope').count(), 1);
    assert.equal((await tiles(sp)).filter((tl) => tl.used).length, 0);
    for (const key of 'blåbær') await pressKey(sp, key);
    assert.equal((await places(sp)).map((pl) => pl.text).join(''), 'BLÅBÆR');
    assert.equal((await tiles(sp)).filter((tl) => tl.text === 'B' && tl.used).length, 2);
    await pressKey(sp, 'å'); // the only Å is used
    assert.equal((await places(sp)).map((pl) => pl.text).join(''), 'BLÅBÆR');
    await pressKey(sp, 'Enter'); // not whole yet: nothing is sent
    assert.equal(await sp.getAttribute('body', 'data-play'), 'answer');
    await pressKey(sp, 's');
    await pressKey(sp, 'Backspace');
    await pressKey(sp, 'Backspace');
    assert.equal((await places(sp)).map((pl) => pl.text).join(''), 'BLÅBÆ');
    for (const key of 'rsyltetøy') await pressKey(sp, key);
    await sp.waitForTimeout(350);
    await shot(sp, 'play-spell-keyboard');
    await pressKey(sp, 'Enter'); // Submit
    await screen(sp, 'result');
    assert.match(await stageText(sp), /^✓ Right! .* You wrote: BLÅBÆRSYLTETØY 2 of 2 right/);
    await pressKey(sp, 'Enter'); // Next

    // Question 3, missing letters: about half of NEW YORK is there, the rest are tiles. The wrong way round is wrong.
    await screen(sp, 'answer', 9000);
    const gaps = await places(sp);
    const nyc = lettersOf('New York');
    assert.equal(gaps.length, 7);
    assert.equal(await sp.locator('.spell-slots .slot-sep').count(), 1);
    assert.equal(gaps.filter((pl) => pl.hole).length, 4);
    assert.ok(gaps.every((pl, k) => (pl.hole ? pl.text === '' : pl.text === nyc[k])), 'the letters given are in their places');
    const hidden = nyc.filter((_, k) => gaps[k].hole);
    assert.deepEqual(sorted((await tiles(sp)).map((tl) => tl.text)), sorted(hidden));
    assert.match(await stageText(sp), /Tap the letters to fill the gaps/);
    await sp.waitForTimeout(300);
    await shot(sp, 'play-spell-gaps');
    for (const letter of hidden.toReversed()) await tapLetter(sp, letter);
    const wrote = (await places(sp)).map((pl) => pl.text).join('');
    await sp.waitForTimeout(350);
    await shot(sp, 'play-spell-gaps-filled');
    await sp.tap('#submit-answers');
    await screen(sp, 'result');
    assert.equal(await sp.locator('.verdict-badge.wrong').count(), 1);
    assert.equal(await sp.textContent('.own-text b'), `${wrote.slice(0, 3)} ${wrote.slice(3)}`);
    assert.equal(await sp.textContent('.right-was'), 'The right answer:New York');
    assert.match(await stageText(sp), /^✗ Wrong You wrote: .* The right answer: New York 2 of 3 right/);
    await sp.waitForTimeout(500);
    await shot(sp, 'play-spell-result-wrong');
    await sp.tap('.play-next');

    // Question 4, type the answer: one field that the phone's keyboard must leave alone; nothing says how long the word is.
    await screen(sp, 'answer', 9000);
    assert.equal(await sp.locator('.spell, .choices').count(), 0);
    const field = await sp.$eval('#spell-input', (el) => ({ auto: [el.getAttribute('autocorrect'), el.getAttribute('autocapitalize'), el.getAttribute('spellcheck'), el.getAttribute('autocomplete')], size: parseFloat(getComputedStyle(el).fontSize), focused: document.activeElement === el, max: el.maxLength }));
    assert.deepEqual(field, { auto: ['off', 'off', 'false', 'off'], size: field.size, focused: true, max: 60 });
    assert.ok(field.size >= 16);
    assert.equal(await sp.locator('.spell-on-tv').count(), 0);
    assert.equal(await sp.isDisabled('#submit-answers'), true);
    await sp.keyboard.type('   ');
    assert.equal(await sp.isDisabled('#submit-answers'), true);
    await sp.fill('#spell-input', '');
    await sp.keyboard.type('oslo');
    assert.equal(await sp.isDisabled('#submit-answers'), false);
    await tapTargets(sp, 'type the answer');
    await shot(sp, 'play-spell-type');
    await sp.keyboard.press('Enter');
    await screen(sp, 'result');
    assert.match(await stageText(sp), /^✓ Right! .* You wrote: oslo 3 of 4 right/);
    await sp.waitForTimeout(600);
    assert.equal(await sp.getAttribute('body', 'data-play'), 'result'); // that Enter did not press Next as well
    await sp.keyboard.press('Enter');

    // Question 5: twenty letters fit a phone, also a narrow one, with every tile 48px.
    await screen(sp, 'answer', 9000);
    assert.equal((await tiles(sp)).length, 20);
    for (const width of [320, 390]) {
      await sp.setViewportSize({ width, height: width === 320 ? 640 : 844 });
      await sp.waitForTimeout(200);
      await tapTargets(sp, `twenty letters at ${width}px`);
      const rows = await sp.$$eval('.spell-slots .slot', (els) => new Set(els.map((el) => Math.round(el.getBoundingClientRect().top))).size);
      assert.equal(rows, 2, 'twenty places are two rows of ten');
      await shot(sp, `play-spell-20-letters-${width}`);
      const widths = await sp.$$eval('.spell-slots .slot', (els) => els.map((el) => Math.round(el.getBoundingClientRect().width)));
      assert.ok(Math.min(...widths) >= 19, `places at ${width}px: ${widths}`);
      await shot(sp, `play-spell-20-letters-${width}`);
    }
    await spellOut(sp, 'Menneskerettighet');
    await sp.waitForTimeout(350);
    await shot(sp, 'play-spell-20-letters-typing');
    await sp.setViewportSize({ width: 320, height: 640 });
    await spellOut(sp, 'Menneskerettighetene');
    await sp.waitForTimeout(350);
    await shot(sp, 'play-spell-20-letters-320-full');
    await sp.setViewportSize({ width: 390, height: 844 });
    await sp.locator('.letter-tile').first().focus(); // as after a mouse click on a tile: Enter is still Submit
    await sp.keyboard.press('Enter');
    await screen(sp, 'result');
    assert.match(await stageText(sp), /^✓ Right! .* You wrote: MENNESKERETTIGHETENE 4 of 5 right/);
    await sp.waitForTimeout(500);
    await shot(sp, 'play-spell-20-letters-result');
    await sp.tap('.play-next');

    // Question 6: something is typed but never sent. Too slow, and the word is shown.
    await screen(sp, 'answer', 9000);
    await sp.keyboard.type('Stock');
    await screen(sp, 'result', 9000);
    assert.equal(await sp.locator('.own-text').count(), 0);
    assert.match(await stageText(sp), /^✗ Too slow! The right answer: Stockholm 4 of 6 right/);
    await sp.waitForTimeout(500);
    await shot(sp, 'play-spell-result-slow');
    await sp.tap('.play-next');
    await screen(sp, 'over');
    assert.equal(await sp.textContent('.play-you-got'), 'You got 4 of 6');
    await sp.context().close();

    // In Norwegian: the translated word's own letters, and Norwegian words on the buttons.
    const spNo = await open(`/play#${(await encodeShare(spelling)).fragment}`, { width: 390, height: 844 }, 'play-spell-nb', { locale: 'nb-NO' });
    await screen(spNo, 'start');
    await spNo.click('.play-go');
    await screen(spNo, 'answer', 9000);
    assert.equal(await spNo.textContent('.phone-question'), 'Et krydder til boller. Finn ordet!');
    assert.deepEqual(sorted((await tiles(spNo)).map((tl) => tl.text)), sorted(lettersOf('Kardemomme')));
    assert.match(await stageText(spNo), /Trykk på bokstavene for å stave ordet ⌫ Tøm Send inn$/);
    assert.equal(await spNo.getAttribute('#spell-back', 'aria-label'), 'Fjern den siste bokstaven');
    for (const letter of 'KARDEMOMEM') await tapLetter(spNo, letter);
    await spNo.waitForTimeout(350);
    await shot(spNo, 'play-spell-no');
    await spNo.tap('#submit-answers');
    await screen(spNo, 'result');
    assert.match(await stageText(spNo), /^✗ Feil Du skrev: KARDEMOMEM Riktig svar: Kardemomme 0 av 1 riktige/);
    await spNo.waitForTimeout(500);
    await shot(spNo, 'play-spell-no-result');
    await spNo.context().close();

    // With reduced motion a used tile dims at once, without the fade.
    const calm = await open(`/play#${(await encodeShare(spelling)).fragment}`, { width: 390, height: 844 }, 'play-spell-calm', { reducedMotion: 'reduce' });
    await screen(calm, 'start');
    await calm.click('.play-go');
    await screen(calm, 'answer', 9000);
    await tapLetter(calm, 'C');
    const dim = await calm.$eval('.letter-tile.used', (el) => ({ time: getComputedStyle(el).transitionDuration, off: el.getAttribute('aria-disabled') }));
    assert.match(dim.time, /^0\.001s/);
    assert.equal(dim.off, 'true');
    await calm.context().close();
  }

  // ----- A laptop screen -----
  const wide = await open(`/play#${made.fragment}`, { width: 1366, height: 768 }, 'play-wide');
  await screen(wide, 'start');
  await shot(wide, 'play-desktop-start');
  await wide.click('.play-go');
  await screen(wide, 'section');
  await wide.click('.play-next');
  await screen(wide, 'answer', 9000);
  await shot(wide, 'play-desktop');
  await wide.click('.choice[aria-label="Hammer"]'); // a mouse click answers, and does not press Next as well
  await screen(wide, 'result');
  await wide.waitForTimeout(400);
  assert.equal(await wide.getAttribute('body', 'data-play'), 'result');
  await shot(wide, 'play-desktop-result');

  assert.deepEqual(errors, []);
  console.log('e2e-play: all good. Screenshots in test/screenshots/play-*.png');
} catch (err) {
  for (const ctx of browser.contexts()) for (const pg of ctx.pages()) console.log(pg.url().slice(0, 80), '→', (await pg.textContent('body')).replace(/\s+/g, ' ').slice(0, 300));
  console.log(errors);
  throw err;
} finally {
  await browser.close();
  await srv.close();
}
