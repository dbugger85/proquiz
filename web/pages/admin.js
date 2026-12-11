// The owner's page for reported quizzes: /admin/reports on the website (docs/dev/safety-plan.md). It asks for the
// owner's password (the SHARE_ADMIN secret) here in the page and keeps it in sessionStorage, so it is gone when
// the tab is closed; the website checks it on every request and stores nothing. Each reported quiz is shown with
// its reports, its cover and its name, can be looked through (its texts, pictures and clips, read with the
// password, which also works while the quiz is hidden), and is then kept or removed.
//
// A quiz is somebody else's text and files: the texts only go on the page as text (h()), the pictures as <img>.
import { t, countText, setLang, guessLang, translatePage } from '/js/i18n.js';
import { $, h, fill, ask } from '/js/ui.js';
import { usedFiles, modeOf, IMAGE_NAME } from '/lib/validate.js';

const LANG_KEY = 'proquiz.lang';
const PASS_KEY = 'proquiz.admin';
const REASON = { explicit: 'reportExplicit', illegal: 'reportIllegal', other: 'reportOther' };

// 'loading', 'unset' (no password is set on the website), 'locked' ({ error }: the password form), 'list' ({ items })
// or 'offline'. An item is { code, n, hidden, info, cover, look }: `info` from the quiz's own object (null while it
// is read, false when the quiz is gone), `cover` an object URL, `look` the quiz laid out ({ set, files }) once asked for.
let state = { step: 'loading' };
let password = '';
const urls = []; // object URLs made for pictures and clips, let go of when the list is read again

const read = (store, key) => {
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
};
const forget = () => {
  password = '';
  try {
    sessionStorage.removeItem(PASS_KEY);
  } catch {
    // nothing was kept
  }
};

// One request with the password. → the Response; throws 'offline'.
async function call(path, init = {}) {
  try {
    return await fetch(path, { ...init, headers: { ...(password && { Authorization: `Bearer ${password}` }), ...init.headers } });
  } catch {
    throw new Error('offline');
  }
}
const errorOf = async (res) => {
  try {
    return (await res.json()).error;
  } catch {
    return null;
  }
};
async function blobUrl(code, name) {
  const res = await call(`/q/${code}/files/${encodeURIComponent(name)}`);
  if (!res.ok) return null;
  const url = URL.createObjectURL(await res.blob());
  urls.push(url);
  return url;
}

// The list of reported quizzes, or the reason there is none to show.
async function load(tried = false) {
  for (const url of urls.splice(0)) URL.revokeObjectURL(url);
  let res;
  try {
    res = await call('/api/share/reports');
  } catch {
    state = { step: 'offline' };
    return render();
  }
  if (res.ok) {
    const got = await res.json().catch(() => null);
    const items = (Array.isArray(got?.reports) ? got.reports : []).map((r) => ({ code: String(r.code), n: Number(r.n) || 0, hidden: Boolean(r.hidden), info: null, cover: null, look: null }));
    state = { step: 'list', items };
    render();
    return Promise.all(items.map(details));
  }
  const error = await errorOf(res);
  if (error === 'admin-unset') state = { step: 'unset' };
  else if (res.status === 429) state = { step: 'locked', error: 'adminBusy' };
  else if (res.status === 401) {
    forget();
    state = { step: 'locked', error: tried ? 'adminWrong' : null };
  } else state = { step: 'offline' };
  render();
}

// One reported quiz: its reports, name and cover, from the quiz's own object.
async function details(item) {
  try {
    const res = await call(`/api/share/${item.code}/reports`);
    item.info = res.ok ? await res.json() : false;
    if (item.info && typeof item.info.cover === 'string') item.cover = await blobUrl(item.code, item.info.cover);
  } catch {
    item.info = false;
  }
  if (state.step === 'list' && state.items.includes(item)) render();
}

// "Look at the quiz": every text, picture and clip in it.
async function look(item) {
  if (item.look) {
    item.look = null;
    return render();
  }
  try {
    const res = await call(`/q/${item.code}/quiz.json`);
    if (!res.ok) throw new Error('gone');
    const { set } = await res.json();
    const files = {};
    for (const name of usedFiles(set)) files[name] = await blobUrl(item.code, name);
    item.look = { set, files };
  } catch {
    item.info = false;
  }
  render();
}

async function keep(item) {
  if (!(await ask({ title: t('adminKeepTitle'), text: t('adminKeepText'), ok: t('adminKeep') }))) return;
  await call(`/api/share/${item.code}/reports`, { method: 'DELETE' }).catch(() => null);
  load();
}
async function remove(item) {
  if (!(await ask({ title: t('adminRemoveTitle'), text: t('adminRemoveText'), ok: t('adminRemove'), danger: true }))) return;
  await call(`/api/share/${item.code}`, { method: 'DELETE' }).catch(() => null);
  load();
}

const text = (x) => (typeof x === 'string' ? x.trim() : '');
// The quiz, laid out to be read through: each group's name, each question with its answer, pictures and clip.
function review({ set, files }) {
  const file = (name) => {
    const url = typeof name === 'string' ? files[name] : null;
    if (!url) return null;
    return IMAGE_NAME.test(name) ? h('img', { class: 'admin-pic', src: url, alt: '' }) : h('audio', { class: 'admin-clip', src: url, controls: true, preload: 'none' });
  };
  const question = (q) => {
    if (!q || typeof q !== 'object') return null;
    const options = Array.isArray(q.options) ? q.options.map(text).filter(Boolean) : [];
    const right = [q.correct].flat().filter(Number.isInteger).map((i) => options[i]).filter(Boolean);
    const answer = text(q.answer) || text(q.word) || right.join(', ');
    return h(
      'li',
      { class: 'admin-q' },
      h('p', { class: 'admin-q-text', dir: 'auto' }, text(q.question) || '–'),
      options.length ? h('p', { class: 'small admin-q-options', dir: 'auto' }, options.join(' · ')) : null,
      answer ? h('p', { class: 'small admin-q-answer', dir: 'auto' }, t('adminAnswer', { text: answer })) : null,
      file(q.image),
      file(q.answerImage),
      file(q.audio),
    );
  };
  const group = (g) => (g && typeof g === 'object' ? [h('h3', { class: 'admin-group', dir: 'auto' }, text(g.name) || '–'), h('ul', { class: 'admin-qs' }, (Array.isArray(g.questions) ? g.questions : []).map(question))] : null);
  const groups = modeOf(set) === 'quick' ? set.sections : [...(set.categories ?? []), ...(set.round2?.categories ?? [])];
  return h(
    'div',
    { class: 'admin-look' },
    text(set.description) ? h('p', { class: 'admin-desc', dir: 'auto' }, text(set.description)) : null,
    (Array.isArray(groups) ? groups : []).map(group),
    set.final ? h('ul', { class: 'admin-qs' }, question(set.final)) : null,
  );
}

function card(item) {
  const head = h('p', { class: 'admin-code' }, h('b', {}, item.code), ` · ${countText('adminReports', item.n)} · `, h('span', { class: item.hidden ? 'admin-hidden' : 'admin-shown' }, t(item.hidden ? 'adminHidden' : 'adminShown')));
  if (item.info === false) return h('section', { class: 'home-card admin-card', 'data-code': item.code }, head, h('p', { class: 'admin-gone' }, t('adminGone')));
  const info = item.info;
  const reasons = info ? Object.entries(info.reasons ?? {}).filter(([k]) => k in REASON).map(([k, n]) => `${t(REASON[k])}: ${n}`) : [];
  return h(
    'section',
    { class: 'home-card admin-card', 'data-code': item.code },
    h('div', { class: 'admin-top' }, item.cover ? h('img', { class: 'admin-cover', src: item.cover, alt: '' }) : null, h('div', { class: 'admin-about' }, h('h2', { class: 'admin-name', dir: 'auto' }, info ? text(info.title) || t('edNewQuizTitle') : '…'), head, reasons.length ? h('p', { class: 'admin-reasons' }, reasons.join(' · ')) : null)),
    h(
      'div',
      { class: 'admin-actions' },
      h('button', { class: 'btn admin-look-btn', type: 'button', 'aria-expanded': item.look ? 'true' : 'false', onclick: () => look(item) }, t('adminLook')),
      h('button', { class: 'btn admin-keep', type: 'button', onclick: () => keep(item) }, t('adminKeep')),
      h('button', { class: 'btn btn-bad admin-remove', type: 'button', onclick: () => remove(item) }, t('adminRemove')),
    ),
    item.look ? review(item.look) : null,
  );
}

function render() {
  translatePage();
  document.title = `${t('adminTitle')} · ProQuiz`;
  const box = $('#admin');
  document.body.dataset.admin = state.step;
  if (state.step === 'loading') return fill(box);
  if (state.step === 'unset') return fill(box, h('section', { class: 'home-card' }, h('p', { class: 'admin-unset' }, t('adminUnset'))));
  if (state.step === 'offline') return fill(box, h('section', { class: 'home-card' }, h('p', { class: 'error', role: 'alert' }, t('adminOffline')), h('button', { class: 'btn', type: 'button', onclick: () => load() }, t('shareTryAgain'))));
  if (state.step === 'locked') {
    const input = h('input', { id: 'admin-pass', type: 'password', autocomplete: 'current-password', required: true });
    const open = (e) => {
      e.preventDefault();
      password = input.value;
      if (!password) return;
      try {
        sessionStorage.setItem(PASS_KEY, password);
      } catch {
        // kept for this page only
      }
      load(true);
    };
    fill(
      box,
      h('form', { class: 'home-card admin-lock', onsubmit: open }, h('label', { class: 'admin-pass' }, h('span', {}, t('adminPassword')), input), state.error ? h('p', { class: 'error', role: 'alert' }, t(state.error)) : null, h('button', { class: 'btn btn-primary', type: 'submit' }, t('adminOpen'))),
    );
    return input.focus();
  }
  fill(
    box,
    state.items.length ? state.items.map(card) : h('section', { class: 'home-card' }, h('p', { class: 'admin-none' }, t('adminNone'))),
    h('button', { class: 'btn btn-quiet admin-lock-btn', type: 'button', onclick: () => (forget(), load()) }, t('adminLock')),
  );
}

function useLang(code) {
  setLang(code);
  document.documentElement.lang = code === 'no' ? 'nb' : 'en';
  for (const id of ['en', 'no']) $(`#lang-${id}`).classList.toggle('on', code === id);
  try {
    localStorage.setItem(LANG_KEY, code);
  } catch {
    // private mode: nothing remembered
  }
  render();
}
$('#lang-en').addEventListener('click', () => useLang('en'));
$('#lang-no').addEventListener('click', () => useLang('no'));
const saved = read(localStorage, LANG_KEY);
password = read(sessionStorage, PASS_KEY) ?? '';
useLang(saved === 'no' || saved === 'en' ? saved : guessLang());
load();
