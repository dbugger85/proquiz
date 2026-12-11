// A Quick quiz played alone: /play#<the quiz, packed> (docs/dev/web.md "Play alone", docs/dev/solo-plan.md). The
// quiz is read from the address here in the browser (lib/sharelink.js), and the game runs here too: lib/alone.js
// is the ordinary Quick rules with one player, so there is no room, no host and no TV. The screens are a player's
// phone from a real game (the same classes, and the same answer buttons from quickparts.js).
//
//
// /play#local.<quiz id> is one of your own quizzes, played on the device it is saved on ("local mode"): the quiz
// and its pictures and clips are read from this browser's store on the website, and from the laptop's own server
// there (only the host's own browser may). It is played whole, with the cover, the pictures (also the slowly
// appearing ones) and the sound clips. Nothing is sent anywhere, and a link from somebody else stays text-only.
//
// /p/<CODE> is a short link (docs/dev/web.md "Short links"): the quiz is fetched from the website and played whole
// too, its pictures and clips read straight from the website; a challenge is then `#c1.…` after the code.
// A short link also has a top list (docs/dev/leaderboard-plan.md): the start screen asks for a name (it may stay
// empty), a finished game played under a name is sent to the website once, and the end screen shows the list.
// A long link and local mode have no list, and send nothing.
//
// Everything in a link is somebody else's text: it is only ever put on the page as text (h() and textContent).
import { decodeShare, encodeShare, shareUrl, playUrl, ShareError, WEBSITE, MAX_CHALLENGE_NAME } from '/lib/sharelink.js';
import { startAlone, stepAlone, aloneView, aloneMedia, resultOf, resultOn, playable, canPlayAlone, challengeFits, compare } from '/lib/alone.js';
import { shownQuizzes, ID } from '/lib/store-core.js';
import { validateSet, modeOf, usedFiles, IMAGE_NAME } from '/lib/validate.js';
import { COLORS } from '/lib/game.js';
import { mainLang, languagesOf, languageName, flagUrl, browserLang, textOf } from '/lib/languages.js';
import { t, pts, countText, setLang, getLang, guessLang, translatePage, licenseName } from './i18n.js';
import { $, h, fill, inkFor, countdown, runCountdowns, endLinkButton } from './ui.js';
import { answerParts, mineRight, rightWas, ownText, spellKey } from './quickparts.js';
import { sounds, unlockAudio } from './sounds.js';
import { syncMusic, stopMusic } from './music.js';
import { syncClip, stopClip, preloadClips, setClipSource, forgetClips, clipPlaying } from './clip.js';
import { unveilCanvas, runUnveil } from './unveil.js';
import { keepAwake } from './wake.js';
import { HOSTED } from './env.js';
import { shareRow } from './share.js';
import { shortCodeOf, quizAddress, playAddress, readChallengeFragment } from '/lib/shortlink.js';
import { readShort, shortFileUrl, ShortError, rememberedShort, readScores, sendScore } from './shortshare.js';
import { tidyScoreName, DEVICE_ID } from '/lib/leaderboard.js';
import { reportBox } from './report.js';

const LANG_KEY = 'proquiz.lang'; // shared with the front page, the host page and the editor
const SOUND_KEY = 'proquiz.aloneSound'; // '0' when the sound (the effects and the music) is turned off here
const NAME_KEY = 'proquiz.aloneName'; // the name typed on the start screen (the top list) or the end screen (a challenge), for next time
const DEVICE_KEY = 'proquiz.device'; // a random id for this browser: a top list keeps one row per name and device
const COLOR = COLORS[4]; // the "phone" is one colour, like a player's in a game

// What came out of the address: { step: 'pick' } (no link at all: the list of quizzes to choose from, see `picks`),
// { step: 'loading' }, { step: 'bad', code }, { step: 'cant', why, fragment } (a quiz
// that can't be played alone) or { step: 'ok', set, left, of, challenge, fragment }. `set` and `left` are kept
// exactly as the link had them (a challenge link is made from the same two, see encodeShare()); `of` is the number
// of questions that are played; `challenge` is the sender's score when the link has one that fits this quiz.
// In local mode (#local.<id>) an 'ok', 'cant' or 'bad' link also has `local`: for 'ok' it is { id, shareLeft, short } (`short` is the code of a short link made for it here, or null):
// `shareLeft` is the questions a text-only link of this quiz leaves out (null when the quiz is too big for a
// link). `left` is then empty: every question is played.
// A short link (/p/<CODE>) has `short`: { code, playOnly } (`playOnly`: its maker shared it only for playing, so
// "Add to my quizzes" is not offered), and no `fragment`; { step: 'gone' } is one that has expired,
// { step: 'checking' } one that was reported and is hidden until the owner has looked at it.
// A quiz that is played with its pictures and clips (local mode, and a short link that has them) has `files`:
// { names, url, release }: the quiz's files, where the page reads one (`url(name)`), and `release()` to let go
// of them. Without `files` the quiz is text-only.
let link = { step: 'loading' };
let loadSeq = 0;
// The picker's quizzes (/play without a link): null while they are being found, then [{ id, builtIn, title, of }]
// for every Quick quiz here that can be played alone.
let picks = null;
let pickSeq = 0;
let canMake = HOSTED; // is there an editor to send somebody to from here? (on the laptop only for the host's own browser)
let textLang = null; // the language the questions are read in (a quiz with translations), chosen on the start screen
let game = null; // the game (lib/alone.js) from the Start tap on; null on the start screen
const newDraft = () => ({ picks: [], text: '', sent: false });
let draft = newDraft(); // the ticks of the question showing, or its letters or typed text (answerParts())
let timer = null; // the one timer for game.deadline
let shown = ''; // the screen last drawn, so focus only moves when the screen changes
let soundOn = true;
let myName = ''; // the name field on the start and the end screen (kept here, because every render() redraws them)
let playedAs = ''; // the name the games from this start screen are played under, for the top list ('' = not on the list)
// The top list of the short link, for the end screen: { game, state: 'wait' | 'ok' | 'fail', data } for this
// finished game (`data` from the website: { top, count, me, improved }, see shortshare.js).
let board = null;
let device = null; // this browser's id (DEVICE_KEY), made the first time a score is sent
// The challenge link with my score: { game, name, fragment } once it is made for this finished game and this name
// (`fragment` null when it could not be made). Made ahead of the tap, since a share sheet only opens straight from one.
let dare = null;
let dareSeq = 0;
let dareTimer = null;
let plays = 0; // games started on this page, so a clip starts over when the same question comes again
let clipKey = null; // the clip question showing, and how many times "play it again" was pressed on it
let replays = 0;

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
// A question's own sound clip (local mode) needs quiet, as in a real game: no music from "get ready" to the result.
function music() {
  clip();
  const g = game?.game;
  if (!g || !soundOn || document.hidden) return stopMusic();
  syncMusic({ phase: g.phase, deadline: g.deadline, clip: media()?.clip ?? null, settings: { music: true, musicVolume: g.settings.musicVolume } }, Date.now());
}

// ----- the question's picture and sound clip (local mode and short links: a quiz from a long link has none) -----

const media = () => (game && link.files ? aloneMedia(game) : null);

// The clip follows the game like on the TV (clip.js): it starts with the question, a trimmed clip stops by itself,
// and it stops at the result. It is quiet with the sound button off and while the tab is hidden. A new question
// always comes from a tap (Start or Next), which is what lets a phone play it.
function clip() {
  const m = media();
  if (!m?.clip || !m.media) {
    clipKey = null;
    return stopClip();
  }
  const key = `${plays}-${m.key}`;
  if (key !== clipKey) {
    clipKey = key;
    replays = 0;
  }
  syncClip({ clip: m.clip, media: { playing: m.media.playing && soundOn && !document.hidden, seq: m.media.seq + replays } }, key);
  for (const viz of document.querySelectorAll('#stage .clip-viz')) viz.classList.toggle('on', clipPlaying());
}

// The pictures, loaded when the quiz is opened so none pops in late (and kept for drawing the slow ones).
const images = new Map(); // file → Image
function imageFor(file) {
  if (!images.has(file)) {
    const im = new Image();
    if (link.files) im.src = link.files.url(file);
    images.set(file, im);
  }
  return images.get(file);
}
runUnveil(() => Date.now(), imageFor);

// Lets go of the files of the quiz that was open (the pictures, the clips, and on the website their object URLs).
function releaseFiles() {
  forgetClips();
  images.clear();
  link.files?.release();
}

// The question's picture: a slowly appearing one is a canvas until the result (blocks or a blur, see unveil.js),
// else the picture itself.
function picture(m, settled = false) {
  if (!m?.image) return null;
  if (m.unveil && !settled) {
    const canvas = unveilCanvas({ image: m.image, unveil: m.unveil }, `play-${plays}-${m.key}`);
    canvas.classList.add('play-img');
    return canvas;
  }
  return h('img', { class: `play-img${settled ? ' settled' : ''}`, src: link.files.url(m.image), alt: '' });
}

// "Listen": moving bars while the clip plays, and a button to hear it again (with the sound off: to turn it on).
function clipRow(m) {
  if (!m?.clip) return null;
  const again = () => {
    if (!soundOn) return $('#sound-btn').click();
    replays++;
    clip();
  };
  return h(
    'div',
    { class: 'play-clip' },
    h('div', { class: `clip-viz${clipPlaying() ? ' on' : ''}`, 'aria-hidden': 'true' }, [1, 2, 3, 4, 5].map(() => h('span'))),
    h('button', { class: 'btn btn-ink btn-small play-clip-again', type: 'button', onclick: again }, t(soundOn ? 'aloneClipAgain' : 'aloneClipSoundOn')),
  );
}

// Who made a picture or a song clip found with the editor's search: shown with the result, as on the TV.
function credits(m) {
  const source = (c) => t(c.source === 'wikimedia' ? 'picSourceWikimedia' : 'picSourceOpenverse');
  const pic = m?.credit;
  const song = m?.clipCredit;
  return [
    pic ? h('p', { class: 'small play-credit', dir: 'auto' }, pic.author ? t('picCreditLine', { author: pic.author, license: licenseName(pic.license), source: source(pic) }) : t('picCreditNoAuthor', { license: licenseName(pic.license), source: source(pic) })) : null,
    song ? h('p', { class: 'small play-credit', dir: 'auto' }, t('songCreditLine', { author: song.author || t('songUnknownArtist'), source: t('songSourceDeezer') })) : null,
  ];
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
  if (view.status === 'over' && before !== 'over') loadBoard(); // the game is finished: once, here
  if (view.status !== 'answer') draft = newDraft();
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
  plays++;
  draft = newDraft();
  board = null;
  game = startAlone(link.set, { left: link.left, lang: textLang, seed: Math.floor(Math.random() * 2 ** 31), now: Date.now() });
  render();
  arm();
}

// The start screen's Start: the name in its field (a short link only) is the one this game, and every "Play again"
// after it, is played under. Empty means not on the top list, and a name typed later for a challenge doesn't change that.
function begin() {
  playedAs = link.short ? tidyScoreName(myName) : '';
  startGame();
}

const next = () => step({ type: 'next', now: Date.now() });
const answer = (e, payload) => step({ type: 'answer', ...payload, now: Date.now() });

// ----- the screens -----

const quizTitle = () => textOf(link.set, textLang, 'title').trim() || t('edNewQuizTitle');
// Where "the quiz itself" opens: the website's "You got a quiz" page (the laptop version has no such page).
const quizPage = () => (link.short ? quizAddress(location.origin, link.short.code) : shareUrl(HOSTED ? location.origin : WEBSITE, link.fragment));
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
  const code = shortCode();
  if (code) {
    // A short link's challenge is only the score after the #: made at once, and nothing is stored for it.
    dare = { game: forGame, name, fragment: null, url: playAddress(link.short ? location.origin : shortSite, code, { name, ...mine }) };
    return drawShare(mine);
  }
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
  if (!dare.fragment && !dare.url) {
    if (field) field.hidden = true;
    box.dataset.state = 'none';
    return fill(box, h('p', { class: 'small play-no-link' }, t('aloneNoLink')));
  }
  const title = quizTitle();
  box.dataset.state = 'ready';
  fill(
    box,
    shareRow({ text: t('aloneDareMessage', { right: mine.right, of: mine.of, title }), url: dare.url ?? playUrl(HOSTED ? location.origin : WEBSITE, dare.fragment), title }),
    // A link made in the laptop version opens on the website, as quiz links do.
    HOSTED ? null : h('p', { class: 'small play-opens-on' }, t('shareOpensOn', { site: WEBSITE.replace(/^https?:\/\//, '') })),
  );
}

// The score a challenge carries. A quiz played with its pictures and clips (local mode) is sent as a text-only
// link, so the friend plays only the questions that survive in it: the score on those (resultOn()).
// Not when the quiz has a short link made here (below): the friend then gets every question.
const dareScore = (mine) => (!link.local?.short && link.local?.shareLeft?.length ? resultOn(game, link.local.shareLeft) : mine);
// The short link a challenge goes out as: the one this page was opened from, or, for a quiz kept on this device
// (local mode), the one made for it in the editor's Share window, when the quiz is unchanged since and the link
// has time left (shortlink-plan.md decision 13). Nothing is ever uploaded from here.
const shortCode = () => link.short?.code ?? link.local?.short ?? null;
const shortSite = HOSTED ? location.origin : WEBSITE;

// The end screen between the score and Play again: "Challenge a friend", the name field and the share row.
function endChallenge(full) {
  const mine = dareScore(full);
  // Every question needs a picture or sound: there is nothing to send.
  if (mine.of === 0) return [h('p', { class: 'small play-no-dare' }, t('aloneNoDare'))];
  const input = h('input', { type: 'text', maxlength: String(MAX_CHALLENGE_NAME), autocomplete: 'nickname', autocapitalize: 'words', enterkeyhint: 'done', spellcheck: 'false' });
  input.value = myName;
  input.addEventListener('input', () => {
    myName = tidyName(input.value);
    remember(NAME_KEY, myName);
    if (shortCode()) return void makeDare(mine); // nothing to wait for
    drawShare(mine); // greyed until the new link is ready
    clearTimeout(dareTimer);
    dareTimer = setTimeout(() => {
      dareTimer = null;
      makeDare(mine);
    }, 250);
  });
  input.addEventListener('keydown', (e) => e.key === 'Enter' && input.blur());
  const box = h('div', { id: 'play-share', class: 'play-share', 'data-state': 'busy' });
  const parts = [
    h('h2', { class: 'play-dare-head' }, t('aloneDareHead')),
    // The friend plays fewer questions than I did: say so, and what I got on those.
    mine.of !== full.of ? h('p', { class: 'small play-dare-sub' }, t('aloneDareSub', { n: mine.of, right: mine.right })) : null,
    h('label', { class: 'play-name' }, h('span', {}, t('aloneName')), input),
    box,
  ];
  // After the nodes are on the page (render() puts them there right after this returns).
  queueMicrotask(() => {
    if (dare && dare.game === game && dare.name === myName) drawShare(mine);
    else if (!dareTimer) makeDare(mine);
  });
  return parts;
}

// ----- the top list of a short link (docs/dev/leaderboard-plan.md) -----
// Everyone who plays the link under a name is on one list, kept on the website with the quiz. The names on it are
// other people's text: they only ever go through h(), which makes text, never HTML.

// The start screen's name field: remembered from last time, and it may stay empty (then the game is not listed).
function nameField() {
  if (!link.short) return null;
  const input = h('input', { type: 'text', maxlength: String(MAX_CHALLENGE_NAME), autocomplete: 'nickname', autocapitalize: 'words', enterkeyhint: 'go', spellcheck: 'false' });
  input.value = myName;
  input.addEventListener('input', () => {
    myName = tidyName(input.value);
    remember(NAME_KEY, myName);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    begin();
  });
  return h('label', { class: 'play-as' }, h('span', {}, t('aloneTopName')), input, h('small', { class: 'play-as-hint' }, t('aloneTopHint')));
}

// This browser's own id: random, says nothing about anybody, and only tells the list that two games came from
// the same place. In private mode it lasts as long as the page.
function deviceId() {
  if (device) return device;
  const kept = read(DEVICE_KEY);
  device = kept && DEVICE_ID.test(kept) ? kept : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  if (device !== kept) remember(DEVICE_KEY, device);
  return device;
}

// The game has just ended: with a name the score is sent (once), and the list comes back; without, it is only read.
// A list that can't be reached is no more than a small line: the game has ended as it should either way.
async function loadBoard() {
  if (!link.short) return;
  const forGame = game;
  board = { game: forGame, state: 'wait', data: null };
  let data = null;
  try {
    data = playedAs ? await sendScore(link.short.code, { name: playedAs, ...resultOf(forGame), device: deviceId() }) : await readScores(link.short.code);
  } catch {
    data = null;
  }
  if (game !== forGame) return;
  board = { game: forGame, state: data ? 'ok' : 'fail', data };
  drawBoard();
}

const boardRow = (r, of) =>
  h(
    'li',
    { class: `play-top-row${r.me ? ' mine' : ''}`, ...(r.me && { 'aria-current': 'true' }) },
    h('span', { class: 'play-top-rank' }, String(r.rank)),
    h('span', { class: 'play-top-name', dir: 'auto' }, r.name),
    h('span', { class: 'play-top-right' }, t('aloneOfRight', { right: r.right, of })),
    h('span', { class: 'play-top-points' }, pts(r.points)),
  );

// Fills the list's own element on the end screen (only that, so the name field below keeps its text and the focus).
function drawBoard() {
  const box = $('#play-top');
  if (!box) return;
  const now = board && board.game === game ? board : { state: 'wait' };
  box.dataset.state = now.state;
  const head = h('h2', { class: 'play-top-head' }, t('aloneTopHead'));
  if (now.state === 'wait') return fill(box, head, h('p', { class: 'small play-top-wait' }, t('aloneTopWait')));
  if (now.state === 'fail') return fill(box, head, h('p', { class: 'small play-top-fail' }, t('aloneTopFail')));
  const { top, count, me, improved } = now.data;
  const of = resultOf(game).of;
  fill(
    box,
    head,
    me ? h('p', { class: 'play-top-place' }, t('aloneTopPlace', { rank: me.rank, count })) : null,
    me && !improved ? h('p', { class: 'small play-top-kept' }, t('aloneTopKept')) : null,
    count === 0 ? h('p', { class: 'small play-top-empty' }, t('aloneTopEmpty')) : null,
    count > 0
      ? h(
          'ol',
          { class: 'play-top-list' },
          top.map((r) => boardRow(r, of)),
          // My own row is further down than the list goes: it comes last, after a gap.
          me && !top.some((r) => r.me) ? [h('li', { class: 'play-top-gap', 'aria-hidden': 'true' }, '…'), boardRow({ ...me, me: true }, of)] : null,
        )
      : null,
    playedAs ? null : h('p', { class: 'small play-top-anon' }, t('aloneTopAnon')),
  );
}

// The end screen's top list (a short link only): an element of its own, filled by drawBoard().
function endBoard() {
  if (!link.short) return null;
  queueMicrotask(drawBoard); // after the node is on the page (render() puts it there right after this returns)
  return h('div', { id: 'play-top', class: 'play-top', 'data-state': 'wait' });
}

// ----- the picker: /play without a link (the front page's "Play alone") -----
// The Quick quizzes kept here that can be played alone: the browser's own on the website, the host's on the laptop
// (only the host's own browser may list them; any other gets an empty list), and the sample in the page's language.
// Archived quizzes, board quizzes and quizzes with problems are left out. Each row is a #local.<id> link, so the
// quiz is played from here with its pictures and clips (local mode, loadLocal()).
async function findPicks() {
  const seq = ++pickSeq;
  const found = [];
  try {
    const { api, store } = await import('./quizapi.js');
    const list = await (store ? store.list() : api.list()); // the store itself on the website: no pictures are loaded for a list of names
    canMake = true;
    for (const q of list) {
      if (q.kind !== 'quick' || q.archived || q.problems) continue;
      try {
        const { set } = await readQuiz(api, store, q.id);
        if (!canPlayAlone(set)) continue;
        found.push({ id: q.id, builtIn: Boolean(q.builtIn), title: String(set.title ?? '').trim(), of: playable(set).of });
      } catch {
        // it could not be read: not listed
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
            { class: 'play-pick', href: `#local.${q.id}` },
            h('b', { class: 'play-pick-title', dir: 'auto' }, q.title || t('edNewQuizTitle')),
            h('small', { class: 'play-pick-meta' }, [countText('edQuestions', q.of), q.builtIn ? t('alonePickSample') : null].filter(Boolean).join(' · ')),
          ),
        ),
      ),
    ),
  );
}

// One quiz from this device: the browser's store on the website (without loading its files), the laptop's /api/.
async function readQuiz(api, store, id) {
  const found = await (store ? store.get(id) : api.get(id));
  if (!found) throw new Error('not-found');
  return found;
}

// "Play a quiz alone": back to the list of the quizzes kept here (local mode's way out of a dead end).
const toPicker = () => h('div', { class: 'home-actions' }, h('a', { class: 'btn btn-primary play-to-picks', href: '/play' }, t('alonePickTitle')));

function startCard() {
  const card = $('#play-card');
  card.classList.toggle('play-start', link.step === 'ok');
  card.classList.toggle('play-picker', link.step === 'pick');
  if (link.step === 'pick') return pickCard(card);
  if (link.step === 'loading') return fill(card);
  if (link.step === 'gone') return fill(card, h('h2', { class: 'quiz-gone', tabindex: '-1' }, t('share-gone')), h('p', { class: 'quiz-bad' }, t('shareGoneText')), home());
  if (link.step === 'checking') return fill(card, h('h2', { class: 'quiz-checking', tabindex: '-1' }, t('share-checking')), h('p', { class: 'quiz-bad' }, t('shareCheckingText')), home());
  if (link.step === 'bad' && link.local) return fill(card, h('h2', { tabindex: '-1' }, t('aloneNotHereTitle')), h('p', { class: 'quiz-bad' }, t('aloneNotHere')), toPicker());
  if (link.step === 'bad') return fill(card, h('h2', { tabindex: '-1' }, t('dlgLinkTitle')), h('p', { class: 'quiz-bad' }, t(link.code)), home());
  if (link.step === 'cant') {
    const why = { board: 'aloneBoard', fixing: 'aloneNeedsFixing', nothing: 'aloneNothing' }[link.why];
    return fill(
      card,
      h('h2', { tabindex: '-1' }, t('aloneCantTitle')),
      h('p', { class: 'play-cant' }, t(why)),
      link.local ? toPicker() : link.short?.playOnly ? home() : h('div', { class: 'home-actions' }, h('a', { class: 'btn btn-primary play-open', href: quizPage() }, t('aloneOpenQuiz'))),
    );
  }
  fill(
    card,
    h('h1', {}, t(link.challenge ? 'aloneDareKicker' : 'aloneKicker')),
    ...startLead(),
    // The quiz's cover picture (local mode and short links: a long link has no pictures).
    link.files && link.set.cover ? h('img', { class: 'play-cover', src: link.files.url(link.set.cover), alt: '' }) : null,
    h('h2', { class: 'quiz-title', dir: 'auto', tabindex: '-1' }, quizTitle()),
    h('p', { class: 'quiz-meta' }, `${t('quickTag')} · ${countText('edQuestions', link.of)}`),
    link.left.length ? h('div', { class: 'share-note' }, h('p', { class: 'play-left-out' }, t('aloneLeftOut', { n: link.left.length }))) : null,
    langField(),
    nameField(),
    h('div', { class: 'home-actions' }, h('button', { class: 'btn btn-primary play-go', type: 'button', 'data-primary': '', onclick: begin }, t(link.challenge ? 'aloneTakeIt' : 'aloneStart'))),
    // A quiz kept on the website: the rule for sharing, and a way to report this one.
    link.short ? reportBox(link.short.code, render) : null,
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
  const m = media();
  if (s === 'ready') {
    return [
      picture(m),
      h('p', { class: 'phone-question', dir: 'auto', role: 'heading', 'aria-level': '1', tabindex: '-1' }, q.question),
      clipRow(m),
      h('div', { class: 'ready-dots', 'aria-hidden': 'true' }, h('span'), h('span'), h('span')),
      h('p', { class: 'small' }, t('quickGetReady')),
      countdown(view),
    ];
  }
  if (s === 'answer') {
    return [
      picture(m),
      h('p', { class: 'phone-question', dir: 'auto', role: 'heading', 'aria-level': '1', tabindex: '-1' }, q.question),
      clipRow(m),
      ...answerParts({ q, draft, onAnswer: answer }),
      countdown(view),
    ];
  }
  if (s === 'result') {
    const right = mineRight(q);
    const last = view.played === view.of;
    return [
      h('div', { class: `verdict-badge ${right ? 'right' : 'wrong'}` }, h('span', { class: 'mark', 'aria-hidden': 'true' }, right ? '✓' : '✗')),
      h('div', { class: 'big', role: 'heading', 'aria-level': '1' }, right ? t('quickRight') : q.mine === null ? t('quickTooSlow') : t('quickWrong')),
      right && q.points ? h('p', { class: 'result' }, t('quickPlus', { n: pts(q.gained) })) : null,
      !q.points ? h('p', { class: 'small' }, t('quickNoPointsQ')) : null,
      ownText(q),
      !right ? rightWas(q) : null,
      picture(m, true), // the picture, clear now
      ...credits(m),
      runningScore(view),
      toBeat(),
      nextButton(t(last ? 'aloneSeeResult' : 'aloneNextQuestion')),
    ];
  }
  if (s === 'over') {
    const mine = resultOf(game);
    return [
      ...endHead(mine),
      endBoard(),
      ...endChallenge(mine),
      endLinkButton(view.endLink, 'btn btn-ink end-link play-end-link'), // the quiz's "link at the end"
      nextButton(t('alonePlayAgain'), startGame),
      // The website keeps quizzes in the browser; the laptop version adds a quiz from a link in its editor (Import).
      HOSTED && !link.local && !link.short?.playOnly ? h('a', { class: 'btn btn-quiet play-add', href: quizPage() }, t('quizAdd')) : null, // (your own quiz is here already)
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
  document.body.dataset.local = link.local ? 'yes' : 'no';
  music();
  if (screen === shown) return;
  shown = screen;
  // A new screen: the keyboard (and a screen reader) lands on the Next button after an answer, else on the heading.
  const root = playing ? $('#stage') : $('#play-card');
  const to = (playing && aloneView(game).status === 'result' ? root.querySelector('[data-primary]') : null) ?? root.querySelector('[tabindex="-1"]');
  to?.focus({ preventScroll: true });
}

// ----- keys: 1–4 pick or tick an answer, Enter is Submit, Start or Next; a spelling question's letters are typed -----

// The answer tiles and Submit act on the press (pointerdown, as on the phone), which the keyboard doesn't make.
const press = (el) => el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));

document.addEventListener('keydown', (e) => {
  if (game && spellKey(e)) return; // the letter tiles: a letter, Backspace, or Enter once the word is whole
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

// Reading in the browser's language when the quiz has it, else in the quiz's main language.
function chooseTextLang(set) {
  const mine = browserLang(navigator.language);
  textLang = languagesOf(set).includes(mine) ? mine : mainLang(set);
}

// Local mode: one of the quizzes kept on this device, with its files. On the website they come out of the
// browser's store as object URLs (let go of again in releaseFiles()); on the laptop from its own server (/api/ for
// the quiz, which only the host's own browser may read, and /files/ for the pictures and clips). The quiz is
// checked as before a real game. A text-only link is made once, only to learn which questions a challenge keeps.
async function loadLocal(id, seq) {
  let next = { step: 'bad', local: { id } };
  try {
    const { api, store } = await import('./quizapi.js');
    const { set } = await readQuiz(api, store, id);
    if (modeOf(set) !== 'quick') next = { step: 'cant', why: 'board', local: { id } };
    else if (!canPlayAlone(set)) next = { step: 'cant', why: 'fixing', local: { id } };
    else {
      const names = usedFiles(set);
      if (store) await store.warm(names);
      let shareLeft = null;
      try {
        shareLeft = (await encodeShare(set)).left;
      } catch {
        shareLeft = null; // too big for a link: no challenge can be sent (the end screen says so)
      }
      const files = { names, url: (name) => api.fileUrl(name), release: () => store?.release(names) };
      const kept = await rememberedShort(id, set); // a short link made for it in the editor (with its pictures)
      next = { step: 'ok', set, left: [], of: playable(set).of, challenge: null, fragment: `local.${id}`, local: { id, shareLeft, short: kept && !kept.plain ? kept.code : null }, files };
    }
  } catch {
    // not here (or not this browser's to read): the message says so
  }
  if (seq !== loadSeq) return next.files?.release();
  link = next;
  if (link.step === 'ok') {
    chooseTextLang(link.set);
    openFiles();
  }
  render();
}

// The quiz that was just opened has files: the clips are read from where they are, and the pictures and clips
// start loading now, so none pops in late.
function openFiles() {
  setClipSource(link.files.url);
  for (const name of link.files.names) if (IMAGE_NAME.test(name)) imageFor(name);
  preloadClips(link.set.sections.flatMap((sec) => sec.questions.filter((q) => q.audio).map((q) => q.audio)));
}

// What is at stake in every link: can this quiz be played alone? → null, or why not.
const whyNot = (set, of) => (modeOf(set) !== 'quick' ? 'board' : validateSet(set).length ? 'fixing' : of === 0 ? 'nothing' : null);

// A short link: /p/<CODE>, with the sender's score after the # when it is a challenge. The quiz comes from the
// website (which only keeps finished quizzes, but it is checked here as well), and its pictures and clips are read
// from there as they are needed: the same site, so <img> and <audio> point straight at them.
async function loadShort(code, seq) {
  let next;
  try {
    const { set, left, media, playOnly } = await readShort(code);
    const of = modeOf(set) === 'quick' ? playable(set, left).of : 0;
    const why = whyNot(set, of);
    // `playOnly`: the maker shared it "Only for playing", so this page never offers the quiz itself.
    if (why) next = { step: 'cant', why, short: { code, playOnly } };
    else {
      const dared = readChallengeFragment(location.hash);
      const names = media.map((f) => f.name);
      const files = names.length ? { names, url: (name) => shortFileUrl(code, name), release: () => {} } : null;
      next = { step: 'ok', set, left, of, challenge: challengeFits(dared, of) ? dared : null, fragment: null, short: { code, playOnly }, files };
    }
  } catch (err) {
    next = err instanceof ShortError && err.code === 'share-checking' ? { step: 'checking' } : err instanceof ShortError && err.code === 'share-gone' ? { step: 'gone' } : { step: 'bad', code: 'share-offline' };
  }
  if (seq !== loadSeq) return;
  link = next;
  if (link.step === 'ok') {
    chooseTextLang(link.set);
    if (link.files) openFiles();
  }
  render();
}

async function load() {
  const seq = ++loadSeq;
  clearTimeout(timer);
  game = null;
  releaseFiles(); // of the quiz that was open
  if (/^\/[qp]\//i.test(location.pathname)) {
    // A short link (the website serves this page at /p/<CODE>). Something that can't be a code is shown as an
    // expired link, without asking the website.
    const code = shortCodeOf(location.pathname);
    link = code ? { step: 'loading' } : { step: 'gone' };
    render();
    return code ? loadShort(code, seq) : undefined;
  }
  const fragment = location.hash.replace(/^#/, '').trim();
  if (!fragment) {
    // No link at all: choose one of the quizzes kept here.
    link = { step: 'pick' };
    render();
    return findPicks();
  }
  link = { step: 'loading' };
  const local = /^local\.(.+)$/.exec(fragment);
  if (local) {
    if (ID.test(local[1])) return loadLocal(local[1], seq);
    link = { step: 'bad', local: { id: null } };
    return render();
  }
  try {
    const { pkg, left, challenge } = await decodeShare(fragment);
    if (seq !== loadSeq) return;
    const set = pkg.set;
    const of = modeOf(set) === 'quick' ? playable(set, left).of : 0;
    const why = whyNot(set, of);
    if (why) link = { step: 'cant', why, fragment };
    else {
      link = { step: 'ok', set, left, of, challenge: challengeFits(challenge, of) ? challenge : null, fragment };
      chooseTextLang(set);
    }
  } catch (err) {
    if (seq !== loadSeq) return;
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
  if (game) render(); // the clip's button says something else with the sound off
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
addEventListener('pagehide', releaseFiles);
addEventListener('pageshow', (e) => e.persisted && load()); // back from the browser's page cache: read the files again

const saved = read(LANG_KEY);
useLang(saved === 'no' || saved === 'en' ? saved : guessLang());
load();
