// The website's "You got a quiz" page: /quiz#<the quiz, packed> (lib/sharelink.js). The quiz is read from the
// address here in the browser (the part after the # never reaches a server), shown as a small preview, and added to
// this browser's quizzes with the same import a quiz file goes through. Everything in a link is somebody else's
// text: it is only ever put on the page as text (h() and textContent), never as HTML.
//
// The same page at /q/<CODE> opens a short link (docs/dev/web.md "Short links"): the quiz is then fetched from the
// website, with its cover, and Add to my quizzes fetches its pictures and clips into this browser first.
import { decodeShare, ShareError } from '/lib/sharelink.js';
import { validateSet, modeOf } from '/lib/validate.js';
import { canPlayAlone } from '/lib/alone.js';
import { summary } from '/lib/store-core.js';
import { shortCodeOf, playAddress, readChallengeFragment } from '/lib/shortlink.js';
import { readShort, fetchShortFiles, shortFileUrl, ShortError, makeShort, rememberedShort, rememberShort, site } from './shortshare.js';
import { shareRow } from './share.js';
import { createBrowserStore } from './store-browser.js';
import { t, countText, setLang, guessLang, translatePage } from './i18n.js';
import { $, h, fill } from './ui.js';
import { reportBox } from './report.js';

const LANG_KEY = 'proquiz.lang'; // shared with the front page, the host page and the editor
const LAST_SET = 'proquiz.lastSet'; // the quiz the host page chooses when it opens (host.js)
const SHOWN_NAMES = 6;

// What the page shows: 'loading', 'quiz' ({ pkg, left, fragment }), 'adding', 'added' ({ id }), 'bad' ({ code })
// 'gone' (a short link that has expired or was removed) or 'checking' (one that was reported and is hidden for now).
// `fragment` is the link as it was opened (the address loses it once the quiz is added). A quiz from a short link
// has `short` instead: { code, names, dare }: its code, its pictures and clips, and the challenge that was after
// the # ('' or '#c1…'), which goes along to the play page. While its files are fetched, `progress` is { done, total }.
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
function preview({ pkg, left, short }, problems) {
  const set = pkg.set;
  const about = summary('', set, false, 0);
  const groups = modeOf(set) === 'quick' ? set.sections : set.categories;
  const names = (Array.isArray(groups) ? groups : []).map((x) => (typeof x?.name === 'string' ? x.name.trim() : '')).filter(Boolean);
  const shown = names.slice(0, SHOWN_NAMES).join(' · ') + (names.length > SHOWN_NAMES ? ' …' : '');
  return [
    // A short link has the pictures: the cover, straight from the website.
    short && typeof set.cover === 'string' && short.names.includes(set.cover) ? h('img', { class: 'quiz-cover', src: shortFileUrl(short.code, set.cover), alt: '' }) : null,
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
// From a short link it is /p/<CODE>, where the pictures and clips are played too.
const playHref = () => (state.short ? playAddress('', state.short.code) + state.short.dare : `/play#${state.fragment}`);
const playLink = (cls = '') => (canPlayAlone(state.pkg.set, state.left) ? h('a', { class: `btn quiz-play${cls}`, href: playHref() }, t('aloneKicker')) : null);

// "Share with friends": a link to the play page for a quiz that can be played alone, so friends play it without
// getting the quiz. A short link has one already (/p/<CODE>). A long link (the kind the Claude skill makes) gets a
// short link made here, "Only for playing", the first time; this browser remembers it, so a second tap or a reload
// gives the same link. `friends` is null, { step: 'busy' }, { step: 'made', url } or { step: 'failed', code }.
let friends = null;
const FRIENDS_ID = (hash) => `got:${hash}`;
async function fragmentHash() {
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(state.fragment));
  return [...new Uint8Array(sum)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function shareWithFriends() {
  if (friends?.step === 'busy') return;
  if (state.short) {
    friends = { step: 'made', url: playAddress(site() || location.origin, state.short.code) };
    return render();
  }
  friends = { step: 'busy' };
  render();
  try {
    // No crypto.subtle (a phone on the laptop's Wi-Fi address): made each time instead of remembered.
    const id = await fragmentHash().then(FRIENDS_ID, () => null);
    let made = id ? await rememberedShort(id, state.pkg.set) : null;
    if (!made) {
      made = await makeShort(state.pkg.set, { plain: true, playOnly: true });
      if (id) await rememberShort(id, state.pkg.set, made);
    }
    friends = { step: 'made', url: playAddress(site() || location.origin, made.code) };
  } catch (err) {
    friends = { step: 'failed', code: err instanceof ShortError ? err.code : 'share-offline' };
  }
  render();
}
function friendsBox(problems) {
  if (problems || !canPlayAlone(state.pkg.set, state.left)) return null;
  if (friends?.step === 'made') {
    const title = String(state.pkg.set.title ?? '').trim() || t('edNewQuizTitle');
    return h(
      'div',
      { class: 'quiz-friends' },
      h('h3', {}, t('quizFriends')),
      h('p', { class: 'share-address', dir: 'ltr' }, friends.url.replace(/^https?:\/\//, '')),
      shareRow({ text: t('sharePlayMessage', { title }), url: friends.url, title }),
      h('p', { class: 'muted share-small' }, t('quizFriendsText')),
    );
  }
  return h(
    'div',
    { class: 'quiz-friends' },
    h('button', { class: 'btn quiz-friends-make', type: 'button', disabled: friends?.step === 'busy', onclick: shareWithFriends }, friends?.step === 'busy' ? t('shareMaking') : t('quizFriends')),
    friends?.step === 'failed' ? h('p', { class: 'error', role: 'alert' }, t(friends.code)) : null,
  );
}

function render() {
  const card = $('#quiz-card');
  if (state.step === 'loading') return fill(card);
  if (state.step === 'gone') {
    return fill(
      card,
      h('h2', { class: 'quiz-gone' }, t('share-gone')),
      h('p', { class: 'quiz-bad' }, t('shareGoneText')),
      h('div', { class: 'home-actions' }, h('a', { class: 'btn btn-primary', href: '/' }, t('quizHome'))),
    );
  }
  if (state.step === 'checking') {
    return fill(
      card,
      h('h2', { class: 'quiz-checking' }, t('share-checking')),
      h('p', { class: 'quiz-bad' }, t('shareCheckingText')),
      h('div', { class: 'home-actions' }, h('a', { class: 'btn btn-primary', href: '/' }, t('quizHome'))),
    );
  }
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
      friendsBox(problems),
    );
  }
  const add = h('button', { class: 'btn btn-primary quiz-add', type: 'button', disabled: state.step === 'adding', onclick: addQuiz }, t('quizAdd'));
  fill(
    card,
    h('h1', {}, t('quizGotTitle')),
    ...preview(state, problems),
    state.failed ? h('p', { class: 'error', role: 'alert' }, t(state.failed === 'share-offline' ? 'share-offline' : 'quizAddFailed')) : null,
    state.progress ? h('p', { class: 'quiz-getting', role: 'status' }, t('quizGettingFiles', { n: state.progress.done, total: state.progress.total })) : null,
    h('div', { class: 'home-actions' }, add, playLink()),
    friendsBox(problems),
    h('p', { class: 'quiz-laptop' }, t('quizLaptop')),
    // A quiz kept on the website: the rule for sharing, and a way to report this one.
    state.short ? reportBox(state.short.code, render) : null,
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
    const store = createBrowserStore();
    if (state.short?.names.length) await getFiles(store, state.short);
    const { ids } = await store.importPackage(state.pkg);
    state = { ...state, step: 'added', id: ids[0], progress: null };
    // A short link's address becomes plain /quiz, so a reload neither asks the website nor adds the quiz again.
    history.replaceState(null, '', state.short ? '/quiz' : location.pathname);
  } catch (err) {
    if (err instanceof ShortError && err.code === 'share-gone') state = { step: 'gone' }; // it ran out, or was removed, in the meantime
    else if (err instanceof ShortError && err.code === 'share-checking') state = { step: 'checking' }; // … or was reported and hidden
    else state = { ...state, step: 'quiz', progress: null, failed: err instanceof ShortError ? err.code : true };
  }
  render();
}

// A short link's pictures and clips, into this browser's store before the quiz itself, with "3 of 12" on the page.
// The store names a file by its content, which is the name the quiz already uses; anything else is not kept as
// the quiz's file, so it counts as a failure.
async function getFiles(store, { code, names }) {
  const keep = async (name, blob) => {
    if ((await store.addFile(name, blob)).name !== name) throw new Error('not-that-file');
  };
  await fetchShortFiles(code, names, keep, (done, total) => {
    if (state.step !== 'adding') return; // one file failed and the page moved on
    state = { ...state, progress: { done, total } };
    render();
  });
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

// /q/<CODE> (the Worker serves this page there): a short link. Something that can't be a code is shown as an
// expired link without asking the website.
async function openShort() {
  const code = shortCodeOf(location.pathname);
  if (!code) return { step: 'gone' };
  try {
    const { proquiz, set, left, media, playOnly } = await readShort(code);
    const dare = readChallengeFragment(location.hash) ? location.hash : '';
    // A link made "Only for playing" has no page for adding the quiz: straight on to the play page (and Back
    // doesn't come here again).
    if (playOnly) {
      location.replace(playAddress('', code) + dare);
      return { step: 'loading' };
    }
    return { step: 'quiz', pkg: { proquiz, set }, left, short: { code, names: media.map((f) => f.name), dare } };
  } catch (err) {
    if (err instanceof ShortError && err.code === 'share-checking') return { step: 'checking' };
    return err instanceof ShortError && err.code === 'share-gone' ? { step: 'gone' } : { step: 'bad', code: 'share-offline' };
  }
}

const fragment = location.hash.replace(/^#/, '').trim();
const opened = /^\/[qp]\//i.test(location.pathname)
  ? openShort()
  : decodeShare(fragment)
      .then((got) => ({ step: 'quiz', ...got, fragment }))
      .catch((err) => ({ step: 'bad', code: err instanceof ShareError ? err.code : 'share-bad' }));
opened.then((next) => {
  state = next;
  render();
});
