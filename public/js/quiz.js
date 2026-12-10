// The website's "You got a quiz" page: /quiz#<the quiz, packed> (lib/sharelink.js). The quiz is read from the
// address here in the browser (the part after the # never reaches a server), shown as a small preview, and added to
// this browser's quizzes with the same import a quiz file goes through. Everything in a link is somebody else's
// text: it is only ever put on the page as text (h() and textContent), never as HTML.
import { decodeShare, ShareError } from '/lib/sharelink.js';
import { validateSet, modeOf } from '/lib/validate.js';
import { canPlayAlone } from '/lib/alone.js';
import { summary } from '/lib/store-core.js';
import { createBrowserStore } from './store-browser.js';
import { t, countText, setLang, guessLang, translatePage } from './i18n.js';
import { $, h, fill } from './ui.js';

const LANG_KEY = 'proquiz.lang'; // shared with the front page, the host page and the editor
const LAST_SET = 'proquiz.lastSet'; // the quiz the host page chooses when it opens (host.js)
const SHOWN_NAMES = 6;

// What the page shows: 'loading', 'quiz' ({ pkg, left, fragment }), 'adding', 'added' ({ id }) or 'bad' ({ code }).
// `fragment` is the link as it was opened (the address loses it once the quiz is added).
let state = { step: 'loading' };

function useLang(code) {
  setLang(code);
  translatePage();
  document.documentElement.lang = code === 'no' ? 'nb' : 'en';
  for (const id of ['en', 'no']) $(`#lang-${id}`).classList.toggle('on', code === id);
  try {
    localStorage.setItem(LANG_KEY, code);
  } catch {
    // private mode: nothing remembered
  }
  render();
}

// The quiz as a few lines: its name, what kind it is, how many questions, the first line of the description and
// the first category or section names.
function preview({ pkg, left }, problems) {
  const set = pkg.set;
  const about = summary('', set, false, 0);
  const groups = modeOf(set) === 'quick' ? set.sections : set.categories;
  const names = (Array.isArray(groups) ? groups : []).map((x) => (typeof x?.name === 'string' ? x.name.trim() : '')).filter(Boolean);
  const shown = names.slice(0, SHOWN_NAMES).join(' · ') + (names.length > SHOWN_NAMES ? ' …' : '');
  return [
    h('h2', { class: 'quiz-title' }, String(set.title ?? '').trim() || t('edNewQuizTitle')),
    h('p', { class: 'quiz-meta' }, `${t(about.kind === 'quick' ? 'quickTag' : 'quizKindBoard')} · ${countText('edQuestions', about.questions)}`),
    about.description ? h('p', { class: 'quiz-desc' }, about.description) : null,
    shown ? h('p', { class: 'quiz-names' }, shown) : null,
    left.length || problems
      ? h('div', { class: 'share-note' }, left.length ? h('p', { class: 'quiz-no-media' }, t('quizNoMedia', { n: left.length })) : null, problems ? h('p', { class: 'quiz-fix' }, t('quizNeedsFixing')) : null)
      : null,
  ];
}

// "Play it yourself": a Quick quiz can be played alone, right from the link (the /play page, play.js). The same
// link goes along, so a challenge in it (a friend's score) is still there.
const playLink = (cls = '') => (canPlayAlone(state.pkg.set, state.left) ? h('a', { class: `btn quiz-play${cls}`, href: `/play#${state.fragment}` }, t('aloneKicker')) : null);

function render() {
  const card = $('#quiz-card');
  if (state.step === 'loading') return fill(card);
  if (state.step === 'bad') {
    return fill(
      card,
      h('h2', {}, t('dlgLinkTitle')),
      h('p', { class: 'quiz-bad' }, t(state.code)),
      h('div', { class: 'home-actions' }, h('a', { class: 'btn btn-primary', href: '/' }, t('quizHome'))),
    );
  }
  const problems = validateSet(state.pkg.set).length > 0;
  if (state.step === 'added') {
    const id = encodeURIComponent(state.id);
    // A quiz that still needs fixing can't be chosen in the lobby, so it only opens in the editor.
    const host = problems ? null : h('a', { class: 'btn btn-primary quiz-host', href: '/host', onclick: rememberForHost }, t('quizHost'));
    return fill(
      card,
      h('h1', { class: 'quiz-added' }, `✓ ${t('quizAdded')}`),
      ...preview(state, problems),
      h('div', { class: 'home-actions' }, host, h('a', { class: `btn quiz-edit${problems ? ' btn-primary' : ''}`, href: `/editor#${id}` }, t('quizEdit')), playLink(' quiz-play-wide')),
    );
  }
  const add = h('button', { class: 'btn btn-primary quiz-add', type: 'button', disabled: state.step === 'adding', onclick: addQuiz }, t('quizAdd'));
  fill(
    card,
    h('h1', {}, t('quizGotTitle')),
    ...preview(state, problems),
    state.failed ? h('p', { class: 'error', role: 'alert' }, t('quizAddFailed')) : null,
    h('div', { class: 'home-actions' }, add, playLink()),
    h('p', { class: 'quiz-laptop' }, t('quizLaptop')),
  );
}

// The host page opens with the quiz chosen last time: make that this one.
function rememberForHost() {
  try {
    localStorage.setItem(LAST_SET, state.id);
  } catch {
    // no storage: the host picks it in the list
  }
}

// Into this browser's quizzes, through the same import as a quiz file (the store announces it, so an open host
// lobby or editor sees it). The link is then taken out of the address, so a reload doesn't add it a second time.
async function addQuiz() {
  if (state.step !== 'quiz') return;
  state = { ...state, step: 'adding', failed: false };
  render();
  try {
    const { ids } = await createBrowserStore().importPackage(state.pkg);
    state = { ...state, step: 'added', id: ids[0] };
    history.replaceState(null, '', location.pathname);
  } catch {
    state = { ...state, step: 'quiz', failed: true };
  }
  render();
}

let saved = null;
try {
  saved = localStorage.getItem(LANG_KEY);
} catch {
  saved = null;
}
useLang(saved === 'no' || saved === 'en' ? saved : guessLang());
$('#lang-en').addEventListener('click', () => useLang('en'));
$('#lang-no').addEventListener('click', () => useLang('no'));

const fragment = location.hash.replace(/^#/, '').trim();
decodeShare(fragment)
  .then((got) => (state = { step: 'quiz', ...got, fragment }))
  .catch((err) => (state = { step: 'bad', code: err instanceof ShareError ? err.code : 'share-bad' }))
  .then(render);
