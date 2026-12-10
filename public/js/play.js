// A Quick quiz played alone: /play#<the quiz, packed> (docs/dev/web.md "Play alone", docs/dev/solo-plan.md). The
// quiz is read from the address here in the browser (lib/sharelink.js), and the game runs here too: lib/alone.js
// is the ordinary Quick rules with one player, so there is no room, no host and no TV. The screens are a player's
// phone from a real game (the same classes, and the same answer buttons from quickparts.js).
//
// Everything in a link is somebody else's text: it is only ever put on the page as text (h() and textContent).
import { decodeShare, encodeShare, shareUrl, playUrl, ShareError, WEBSITE, MAX_CHALLENGE_NAME } from '/lib/sharelink.js';
import { startAlone, stepAlone, aloneView, resultOf, playable, canPlayAlone, challengeFits, compare } from '/lib/alone.js';
import { shownQuizzes } from '/lib/store-core.js';
import { validateSet, modeOf } from '/lib/validate.js';
import { COLORS } from '/lib/game.js';
import { mainLang, languagesOf, languageName, flagUrl, browserLang, textOf } from '/lib/languages.js';
import { t, pts, countText, setLang, getLang, guessLang, translatePage } from './i18n.js';
import { $, h, fill, inkFor, countdown, runCountdowns, endLinkButton } from './ui.js';
import { choiceButtons, mineRight, rightWas } from './quickparts.js';
import { sounds, unlockAudio } from './sounds.js';
import { syncMusic, stopMusic } from './music.js';
import { keepAwake } from './wake.js';
import { HOSTED } from './env.js';
import { shareRow } from './share.js';

const LANG_KEY = 'proquiz.lang'; // shared with the front page, the host page and the editor
const SOUND_KEY = 'proquiz.aloneSound'; // '0' when the sound (the effects and the music) is turned off here
const NAME_KEY = 'proquiz.aloneName'; // the name typed on the end screen, for the next challenge
const COLOR = COLORS[4]; // the "phone" is one colour, like a player's in a game

// What came out of the address: { step: 'pick' } (no link at all: the list of quizzes to choose from, see `picks`),
// { step: 'loading' }, { step: 'bad', code }, { step: 'cant', why, fragment } (a quiz
// that can't be played alone) or { step: 'ok', set, left, of, challenge, fragment }. `set` and `left` are kept
// exactly as the link had them (a challenge link is made from the same two, see encodeShare()); `of` is the number
// of questions that are played; `challenge` is the sender's score when the link has one that fits this quiz.
let link = { step: 'loading' };
// The picker's quizzes (/play without a link): null while they are being found, then [{ id, builtIn, title, of,
// fragment }] for every Quick quiz here that can be played alone and fits in a link.
let picks = null;
let pickSeq = 0;
let canMake = HOSTED; // is there an editor to send somebody to from here? (on the laptop only for the host's own browser)
let textLang = null; // the language the questions are read in (a quiz with translations), chosen on the start screen
let game = null; // the game (lib/alone.js) from the Start tap on; null on the start screen
let draft = { picks: [], sent: false }; // the ticks of the question showing (choiceButtons())
let timer = null; // the one timer for game.deadline
let shown = ''; // the screen last drawn, so focus only moves when the screen changes
let soundOn = true;
let myName = ''; // the name field on the end screen (kept here, because every render() redraws the stage)
// The challenge link with my score: { game, name, fragment } once it is made for this finished game and this name
// (`fragment` null when it could not be made). Made ahead of the tap, since a share sheet only opens straight from one.
let dare = null;
let dareSeq = 0;
let dareTimer = null;

const read = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // private mode
  }
};
const remember = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // private mode: nothing remembered
  }
};

// ----- the page's own language, and the sound button -----

function useLang(code) {
  setLang(code);
  document.documentElement.lang = code === 'no' ? 'nb' : 'en';
  for (const id of ['en', 'no']) $(`#lang-${id}`).classList.toggle('on', code === id);
  remember(LANG_KEY, code);
  render();
}

function showSound() {
  const btn = $('#sound-btn');
  btn.setAttribute('aria-pressed', soundOn ? 'true' : 'false');
  btn.setAttribute('aria-label', t(soundOn ? 'aloneSoundOff' : 'aloneSoundOn'));
  btn.title = t(soundOn ? 'aloneSoundOff' : 'aloneSoundOn');
}

const play = (name) => soundOn && sounds[name]();

// ----- the background music: the same tunes as a real Quick quiz (music.js), following this game -----
// It starts with the game (so after the Start tap, which is what lets a browser play sound), follows the phase
// (the ticking tune speeds up in the last seconds, the party tune after the fanfare at the end), and is quiet when
// the sound button is off, on the start screen and while the tab is hidden. `body[data-music]` says which tune.
function music() {
  const g = game?.game;
  if (!g || !soundOn || document.hidden) return stopMusic();
  syncMusic({ phase: g.phase, deadline: g.deadline, clip: null, settings: { music: true, musicVolume: g.settings.musicVolume } }, Date.now());
}
setInterval(music, 250); // "time is nearly up" comes without a new screen, and the sound may only just have been let through

// ----- the clock: one timer for the game's deadline -----

function arm() {
  clearTimeout(timer);
  const deadline = game?.game.deadline;
  if (typeof deadline === 'number') timer = setTimeout(onClock, Math.max(0, deadline - Date.now()) + 10);
}
// The deadline may have passed (or not quite: a hidden tab's timers are slow and early ones happen), so ask the rules.
function onClock() {
  if (game && !step({ type: 'timeout', now: Date.now() })) arm();
}

// One step of the game. False when nothing happened.
function step(action) {
  const before = aloneView(game).status;
  const next = stepAlone(game, action);
  if (next === game) return false;
  game = next;
  const view = aloneView(game);
  if (view.status !== 'answer') draft = { picks: [], sent: false };
  if (view.status !== before) react(view);
  render();
  arm();
  return true;
}

// The sound and the little shake or flash when the screen changes, as on a phone in a game.
function react(view) {
  const panel = $('#play-game');
  const again = (cls) => {
    panel.classList.remove('cheer', 'shake');
    void panel.offsetWidth; // restart the animation
    panel.classList.add(cls);
  };
  if (view.status === 'answer') play('armed');
  else if (view.status === 'result') {
    const right = mineRight(view.q);
    play(right ? 'correct' : 'wrong');
    again(right ? 'cheer' : 'shake');
    navigator.vibrate?.(right ? [60, 40, 60, 40, 160] : [300]);
  } else if (view.status === 'over') play('fanfare');
}

// Ticks in the last three seconds of the time to answer.
let lastTick = null;
setInterval(() => {
  const g = game?.game;
  if (!soundOn || g?.phase !== 'open' || g.deadline == null) return (lastTick = null);
  const left = Math.ceil((g.deadline - Date.now()) / 1000);
  if (left !== lastTick && left >= 1 && left <= 3) sounds.tick();
  lastTick = left;
}, 50);

// ----- starting -----

// On the Start tap (a tap lets the browser play sound and keep the screen on). The deadline of the first question
// counts from now, and "put in order" questions are shuffled differently every time.
function startGame() {
  if (link.step !== 'ok') return;
  unlockAudio();
  keepAwake();
  clearTimeout(dareTimer); // a link still being made for the last game
  dareTimer = null;
  dareSeq++;
  draft = { picks: [], sent: false };
  game = startAlone(link.set, { left: link.left, lang: textLang, seed: Math.floor(Math.random() * 2 ** 31), now: Date.now() });
  render();
  arm();
}

const next = () => step({ type: 'next', now: Date.now() });
const answer = (e, payload) => step({ type: 'answer', ...payload, now: Date.now() });

// ----- the screens -----

const quizTitle = () => textOf(link.set, textLang, 'title').trim() || t('edNewQuizTitle');
// Where "the quiz itself" opens: the website's "You got a quiz" page (the laptop version has no such page).
const quizPage = () => shareUrl(HOSTED ? location.origin : WEBSITE, link.fragment);
const home = () => (HOSTED ? h('div', { class: 'home-actions' }, h('a', { class: 'btn btn-primary', href: '/' }, t('quizHome'))) : null);

// "Read the questions in:" with a pill per language, when the quiz has translations.
function langField() {
  const offered = [mainLang(link.set), ...languagesOf(link.set)];
  if (offered.length < 2) return null;
  const pick = (code) => {
    textLang = code;
    render();
  };
  return h(
    'fieldset',
    { class: 'lang-field play-lang' },
    h('legend', {}, t('readIn')),
    h(
      'div',
      { class: 'pills lang-pills' },
      offered.map((code) =>
        h(
          'label',
          {},
          h('input', { type: 'radio', name: 'play-lang', value: code, checked: code === textLang, onchange: () => pick(code) }),
          h('span', { lang: code }, h('img', { class: 'flag', src: flagUrl(code), alt: '', 'aria-hidden': 'true' }), languageName(code)),
        ),
      ),
    ),
  );
}

// ----- the challenge (solo-plan.md Step 4) -----
// `link.challenge` is the sender's score ({ name, right, of, points }) when the link has one that fits this quiz.
// The name is somebody else's text: it only ever goes through t() into h(), which makes text, never HTML.

const theirName = () => link.challenge.name || t('aloneThem');

// The start screen's first line: "Kari got 12 of 15. Can you beat that?"
function startLead() {
  const c = link.challenge;
  if (!c) return [];
  return [h('p', { class: 'play-dare', dir: 'auto' }, t('aloneDareLead', { name: c.name || t('aloneSomebody'), right: c.right, of: c.of }))];
}

// A small line under the running score while playing.
function toBeat() {
  const c = link.challenge;
  if (!c) return null;
  return h('p', { class: 'small play-to-beat', dir: 'auto' }, t(c.name ? 'aloneToBeat' : 'aloneToBeatAnon', { name: c.name, right: c.right, of: c.of }));
}

// The top of the end screen. Without a challenge: "You got 12 of 15" and the points. With one: who won, and both
// scores side by side.
function endHead(mine) {
  const c = link.challenge;
  if (!c) {
    return [
      h('div', { class: 'big play-you-got', role: 'heading', 'aria-level': '1', tabindex: '-1' }, t('aloneYouGot', { right: mine.right, of: mine.of })),
      h('p', { class: 'result play-end-points' }, t('points', { n: pts(mine.points) })),
    ];
  }
  const how = compare(mine, c);
  const key = { won: 'aloneWon', lost: 'aloneLost', draw: 'aloneDraw' }[how] + (c.name ? '' : 'Anon');
  const side = (cls, who, score) =>
    h(
      'div',
      { class: `play-side ${cls}` },
      h('span', { class: 'play-side-name', dir: 'auto' }, who),
      h('span', { class: 'play-side-right' }, t('aloneOfRight', { right: score.right, of: score.of })),
      h('span', { class: 'play-side-points' }, t('points', { n: pts(score.points) })),
    );
  return [
    h('div', { class: `big play-outcome play-${how}`, role: 'heading', 'aria-level': '1', tabindex: '-1', dir: 'auto' }, t(key, { name: c.name })),
    h('div', { class: 'play-versus' }, side('play-mine', t('aloneYou'), mine), side('play-theirs', theirName(), c)),
  ];
}

const tidyName = (text) => String(text ?? '').slice(0, MAX_CHALLENGE_NAME);

// Makes the link for this finished game and the name as it is now, then draws the share row.
async function makeDare(mine) {
  const seq = ++dareSeq;
  const forGame = game;
  const name = myName;
  let fragment = null;
  try {
    const made = await encodeShare(link.set, { left: link.left, challenge: { name, ...mine } });
    if (made.challenge) fragment = made.fragment;
  } catch {
    fragment = null; // too long for a link
  }
  if (seq !== dareSeq || game !== forGame) return;
  dare = { game: forGame, name, fragment };
  drawShare(mine);
}

// Fills the share row's own element (only that: the name field beside it keeps its text and the focus). While the
// link for a new name is being made, the old row stays, greyed and not tappable.
function drawShare(mine) {
  const box = $('#play-share');
  if (!box) return;
  const ready = dare && dare.game === game && dare.name === myName;
  if (!ready) return void (box.dataset.state = 'busy');
  const field = $('#stage .play-name');
  if (!dare.fragment) {
    if (field) field.hidden = true;
    box.dataset.state = 'none';
    return fill(box, h('p', { class: 'small play-no-link' }, t('aloneNoLink')));
  }
  const title = quizTitle();
  box.dataset.state = 'ready';
  fill(
    box,
    shareRow({ text: t('aloneDareMessage', { right: mine.right, of: mine.of, title }), url: playUrl(HOSTED ? location.origin : WEBSITE, dare.fragment), title }),
    // A link made in the laptop version opens on the website, as quiz links do.
    HOSTED ? null : h('p', { class: 'small play-opens-on' }, t('shareOpensOn', { site: WEBSITE.replace(/^https?:\/\//, '') })),
  );
}

// The end screen between the score and Play again: "Challenge a friend", the name field and the share row.
function endChallenge(mine) {
  const input = h('input', { type: 'text', maxlength: String(MAX_CHALLENGE_NAME), autocomplete: 'nickname', autocapitalize: 'words', enterkeyhint: 'done', spellcheck: 'false' });
  input.value = myName;
  input.addEventListener('input', () => {
    myName = tidyName(input.value);
    remember(NAME_KEY, myName);
    drawShare(mine); // greyed until the new link is ready
    clearTimeout(dareTimer);
    dareTimer = setTimeout(() => {
      dareTimer = null;
      makeDare(mine);
    }, 250);
  });
  input.addEventListener('keydown', (e) => e.key === 'Enter' && input.blur());
  const box = h('div', { id: 'play-share', class: 'play-share', 'data-state': 'busy' });
  const parts = [h('h2', { class: 'play-dare-head' }, t('aloneDareHead')), h('label', { class: 'play-name' }, h('span', {}, t('aloneName')), input), box];
  // After the nodes are on the page (render() puts them there right after this returns).
  queueMicrotask(() => {
    if (dare && dare.game === game && dare.name === myName) drawShare(mine);
    else if (!dareTimer) makeDare(mine);
  });
  return parts;
}

// ----- the picker: /play without a link (the front page's "Play alone") -----
// The Quick quizzes kept here that can be played alone: the browser's own on the website, the host's on the laptop
// (only the host's own browser may list them; any other gets an empty list), and the sample in the page's language.
// Archived quizzes, board quizzes, quizzes with problems and quizzes too big for a link are left out. Each row is
// an ordinary /play#… link made with encodeShare(), so tapping one shows the usual start screen (with the note
// about questions that need a picture or sound).
async function findPicks() {
  const seq = ++pickSeq;
  const found = [];
  try {
    const { api } = await import('./quizapi.js');
    const list = await api.list();
    canMake = true;
    for (const q of list) {
      if (q.kind !== 'quick' || q.archived || q.problems) continue;
      try {
        const { set } = await api.get(q.id);
        const made = await encodeShare(set);
        if (!canPlayAlone(set, made.left)) continue;
        found.push({ id: q.id, builtIn: Boolean(q.builtIn), title: String(set.title ?? '').trim(), of: playable(set, made.left).of, fragment: made.fragment });
      } catch {
        // too big for a link, or it could not be read: not listed
      }
    }
  } catch {
    // no list to be had (a phone on the laptop's Wi-Fi is not allowed to read the host's quizzes)
  }
  if (seq !== pickSeq) return;
  picks = [...found.filter((q) => !q.builtIn), ...found.filter((q) => q.builtIn)]; // your own first, then the sample
  if (link.step === 'pick') render();
}

function pickCard(card) {
  const head = [h('h2', { class: 'play-pick-head', role: 'heading', 'aria-level': '1', tabindex: '-1' }, t('alonePickTitle'))];
  if (!picks) return fill(card, ...head, h('p', { class: 'play-pick-wait' }, t('alonePickLoading')));
  const rows = shownQuizzes(picks, getLang()); // only the sample in the page's language
  if (!rows.length) {
    return fill(
      card,
      ...head,
      h('p', { class: 'play-pick-empty' }, t('alonePickEmpty')),
      canMake ? h('div', { class: 'home-actions' }, h('a', { class: 'btn btn-primary play-pick-make', href: '/editor' }, t('homeMake'))) : null,
    );
  }
  fill(
    card,
    ...head,
    h('p', { class: 'play-pick-lead' }, t('alonePickLead')),
    h(
      'ul',
      { class: 'play-picks' },
      rows.map((q) =>
        h(
          'li',
          {},
          h(
            'a',
            { class: 'play-pick', href: `#${q.fragment}` },
            h('b', { class: 'play-pick-title', dir: 'auto' }, q.title || t('edNewQuizTitle')),
            h('small', { class: 'play-pick-meta' }, [countText('edQuestions', q.of), q.builtIn ? t('alonePickSample') : null].filter(Boolean).join(' · ')),
          ),
        ),
      ),
    ),
  );
}

function startCard() {
  const card = $('#play-card');
  card.classList.toggle('play-start', link.step === 'ok');
  card.classList.toggle('play-picker', link.step === 'pick');
  if (link.step === 'pick') return pickCard(card);
  if (link.step === 'loading') return fill(card);
  if (link.step === 'bad') return fill(card, h('h2', { tabindex: '-1' }, t('dlgLinkTitle')), h('p', { class: 'quiz-bad' }, t(link.code)), home());
  if (link.step === 'cant') {
    const why = { board: 'aloneBoard', fixing: 'aloneNeedsFixing', nothing: 'aloneNothing' }[link.why];
    return fill(
      card,
      h('h2', { tabindex: '-1' }, t('aloneCantTitle')),
      h('p', { class: 'play-cant' }, t(why)),
      h('div', { class: 'home-actions' }, h('a', { class: 'btn btn-primary play-open', href: quizPage() }, t('aloneOpenQuiz'))),
    );
  }
  fill(
    card,
    h('h1', {}, t(link.challenge ? 'aloneDareKicker' : 'aloneKicker')),
    ...startLead(),
    h('h2', { class: 'quiz-title', dir: 'auto', tabindex: '-1' }, quizTitle()),
    h('p', { class: 'quiz-meta' }, `${t('quickTag')} · ${countText('edQuestions', link.of)}`),
    link.left.length ? h('div', { class: 'share-note' }, h('p', { class: 'play-left-out' }, t('aloneLeftOut', { n: link.left.length }))) : null,
    langField(),
    h('div', { class: 'home-actions' }, h('button', { class: 'btn btn-primary play-go', type: 'button', 'data-primary': '', onclick: startGame }, t(link.challenge ? 'aloneTakeIt' : 'aloneStart'))),
  );
}

const runningScore = (view) => h('p', { class: 'play-score' }, t('aloneScore', { right: view.right, of: view.played, points: pts(view.score) }));
// The button that moves on. An answer is sent on the press, and the result is drawn at once, so this button can
// appear right under the finger: the tap that answered must not also press it. It therefore acts only on a tap that
// began on the button itself (or on the keyboard, whose click has `detail` 0).
function nextButton(label, act = next) {
  let pressed = false;
  return h('button', { class: 'btn btn-ink play-next', type: 'button', 'data-primary': '', onpointerdown: () => (pressed = true), onclick: (e) => (pressed || e.detail === 0) && act() }, label);
}

function stage(view) {
  const s = view.status;
  const q = view.q;
  if (s === 'section') {
    const sec = view.sections[view.pos?.s];
    return [
      h('p', { class: 'kicker' }, t('quickSectionOf', { n: (view.pos?.s ?? 0) + 1, total: view.sections.length })),
      h('div', { class: 'big', dir: 'auto', role: 'heading', 'aria-level': '1', tabindex: '-1' }, sec?.name ?? ''),
      h('p', { class: 'small' }, countText('quickNQuestions', sec?.n ?? 0)),
      nextButton(t('aloneNext')),
    ];
  }
  if (s === 'ready') {
    return [
      h('p', { class: 'phone-question', dir: 'auto', role: 'heading', 'aria-level': '1', tabindex: '-1' }, q.question),
      h('div', { class: 'ready-dots', 'aria-hidden': 'true' }, h('span'), h('span'), h('span')),
      h('p', { class: 'small' }, t('quickGetReady')),
      countdown(view),
    ];
  }
  if (s === 'answer') {
    return [h('p', { class: 'phone-question', dir: 'auto', role: 'heading', 'aria-level': '1', tabindex: '-1' }, q.question), ...choiceButtons({ q, draft, onAnswer: answer }), countdown(view)];
  }
  if (s === 'result') {
    const right = mineRight(q);
    const last = view.played === view.of;
    return [
      h('div', { class: `verdict-badge ${right ? 'right' : 'wrong'}` }, h('span', { class: 'mark', 'aria-hidden': 'true' }, right ? '✓' : '✗')),
      h('div', { class: 'big', role: 'heading', 'aria-level': '1' }, right ? t('quickRight') : q.mine === null ? t('quickTooSlow') : t('quickWrong')),
      right && q.points ? h('p', { class: 'result' }, t('quickPlus', { n: pts(q.gained) })) : null,
      !q.points ? h('p', { class: 'small' }, t('quickNoPointsQ')) : null,
      !right ? rightWas(q) : null,
      runningScore(view),
      toBeat(),
      nextButton(t(last ? 'aloneSeeResult' : 'aloneNextQuestion')),
    ];
  }
  if (s === 'over') {
    const mine = resultOf(game);
    return [
      ...endHead(mine),
      ...endChallenge(mine),
      endLinkButton(view.endLink, 'btn btn-ink end-link play-end-link'), // the quiz's "link at the end"
      nextButton(t('alonePlayAgain'), startGame),
      // The website keeps quizzes in the browser; the laptop version adds a quiz from a link in its editor (Import).
      HOSTED ? h('a', { class: 'btn btn-quiet play-add', href: quizPage() }, t('quizAdd')) : null,
    ];
  }
  return [];
}

function render() {
  translatePage();
  showSound();
  const playing = Boolean(game);
  $('#play-card').hidden = playing;
  $('#play-game').hidden = !playing;
  let screen = link.step === 'pick' ? `pick ${picks ? 'ready' : 'wait'}` : link.step;
  if (!playing) startCard();
  else {
    const view = aloneView(game);
    const asking = view.status === 'ready' || view.status === 'answer' || view.status === 'result';
    $('#play-title').textContent = quizTitle();
    $('#play-where').textContent = asking ? t('quickQuestionOf', { n: view.status === 'result' ? view.played : view.played + 1, total: view.of }) : '';
    $('#play-points').textContent = t('points', { n: pts(view.score) });
    $('#stage').replaceChildren(...stage(view).filter(Boolean));
    screen = `${view.status} ${view.played}`;
  }
  document.body.dataset.play = playing ? aloneView(game).status : link.step === 'ok' ? 'start' : link.step;
  music();
  if (screen === shown) return;
  shown = screen;
  // A new screen: the keyboard (and a screen reader) lands on the Next button after an answer, else on the heading.
  const root = playing ? $('#stage') : $('#play-card');
  const to = (playing && aloneView(game).status === 'result' ? root.querySelector('[data-primary]') : null) ?? root.querySelector('[tabindex="-1"]');
  to?.focus({ preventScroll: true });
}

// ----- keys: 1–4 pick or tick an answer, Enter is Submit, Start or Next -----

// The answer tiles and Submit act on the press (pointerdown, as on the phone), which the keyboard doesn't make.
const press = (el) => el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  const grid = game ? $('#stage .choices') : null;
  if (grid && /^[1-4]$/.test(e.key)) {
    const tile = grid.children[Number(e.key) - 1];
    if (!tile) return;
    e.preventDefault();
    if (grid.classList.contains('picking')) tile.click();
    else press(tile);
    return;
  }
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const on = e.target instanceof Element ? e.target.closest('button, a, input, select, textarea') : null;
  const pressable = (el) => el?.matches('.choices:not(.picking) .choice, #submit-answers');
  if (pressable(on)) {
    e.preventDefault();
    if (!on.disabled) press(on);
    return;
  }
  if (on || e.key !== 'Enter') return; // a focused button or link handles its own keys
  const submit = game ? $('#stage #submit-answers') : null;
  const primary = $(game ? '#stage [data-primary]' : '#play-card [data-primary]');
  if (submit && !submit.disabled) press(submit);
  else if (primary) primary.click();
  else return;
  e.preventDefault();
});

// ----- reading the link -----

async function load() {
  clearTimeout(timer);
  game = null;
  const fragment = location.hash.replace(/^#/, '').trim();
  if (!fragment) {
    // No link at all: choose one of the quizzes kept here.
    link = { step: 'pick' };
    render();
    return findPicks();
  }
  link = { step: 'loading' };
  try {
    const { pkg, left, challenge } = await decodeShare(fragment);
    const set = pkg.set;
    const of = modeOf(set) === 'quick' ? playable(set, left).of : 0;
    const why = modeOf(set) !== 'quick' ? 'board' : validateSet(set).length ? 'fixing' : of === 0 ? 'nothing' : null;
    if (why) link = { step: 'cant', why, fragment };
    else {
      link = { step: 'ok', set, left, of, challenge: challengeFits(challenge, of) ? challenge : null, fragment };
      // Read it in the browser's language when the quiz has it, else in the quiz's main language.
      const mine = browserLang(navigator.language);
      textLang = languagesOf(set).includes(mine) ? mine : mainLang(set);
    }
  } catch (err) {
    link = { step: 'bad', code: err instanceof ShareError ? err.code : 'share-bad' };
  }
  render();
}

soundOn = read(SOUND_KEY) !== '0';
myName = tidyName(read(NAME_KEY));
$('#sound-btn').addEventListener('click', () => {
  soundOn = !soundOn;
  remember(SOUND_KEY, soundOn ? '1' : '0');
  if (soundOn) unlockAudio();
  showSound();
  music();
});
// A phone may put the sound to sleep when the page was away (iPhone Safari does): any tap during a game wakes it.
document.addEventListener('pointerdown', () => soundOn && game && unlockAudio(), true);
$('#lang-en').addEventListener('click', () => useLang('en'));
$('#lang-no').addEventListener('click', () => useLang('no'));
if (!HOSTED) $('#wordmark').removeAttribute('href'); // the laptop's front page is a game's join form
$('#play-game').style.setProperty('--team', COLOR);
$('#play-game').style.setProperty('--team-ink', inkFor(COLOR));

runCountdowns(() => Date.now());
document.addEventListener('visibilitychange', () => {
  music(); // quiet while the tab is hidden, back when it shows again
  if (!document.hidden && game) onClock();
});
addEventListener('hashchange', load);

const saved = read(LANG_KEY);
useLang(saved === 'no' || saved === 'en' ? saved : guessLang());
load();
