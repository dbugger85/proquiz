// Short quiz links from the browser's side (docs/dev/shortlink-plan.md, docs/dev/web.md "Short links"): a quiz
// kept on the website behind an 8-character code, with its pictures and clips. Here: reading one (the "You got a
// quiz" page quiz.js, the play-alone page play.js, and the editor's Import), making and removing one (the editor's
// Share window, on the host's own press only), and the links this browser remembers having made. The rules both
// ends share are in lib/shortlink.js.
//
// What comes back is somebody else's quiz: the pages only ever put its text on the page as text.
import { WEBSITE, textOnly } from '/lib/sharelink.js';
import { FORMAT_VERSION } from '/lib/fileformat.js';
import { usedFiles, validateSet } from '/lib/validate.js';
import { clean } from '/lib/store-core.js';
import { shareFileName, renameFiles, SHARE_FILE, SHARE_CODE, MAX_SHARE_FILE, MAX_SHARE_MEDIA, MAX_SHARE_FILES } from '/lib/shortlink.js';
import { HOSTED } from './env.js';

// Where the shared quizzes are: this site on the website, the website's address from the laptop version.
export const site = () => (HOSTED ? '' : WEBSITE);

// Reading: 'share-gone' (the link is not there: expired, removed or never made), 'share-checking' (it has been
// reported and is hidden until the owner has looked at it) or 'share-offline' (the website could not be reached,
// or answered something else). Making: the website's own code ('share-busy', 'share-full',
// 'share-has-problems', 'share-too-big', …), or 'share-offline'. SHORT_CODES are the ones with words in i18n.js.
export class ShortError extends Error {
  constructor(code) {
    super(code);
    this.name = 'ShortError';
    this.code = code;
  }
}

// The address of one of a shared quiz's pictures or clips. On the website it is this site's own, so an <img> or
// an <audio> can point straight at it.
export const shortFileUrl = (code, name) => `${site()}/q/${code}/files/${encodeURIComponent(name)}`;

export const SHORT_CODES = ['share-gone', 'share-checking', 'share-offline', 'share-busy', 'share-full', 'share-has-problems', 'share-too-big', 'share-too-new', 'share-bad-media', 'share-bad-file', 'share-bad-key', 'share-play-only'];

async function ask(url) {
  let res;
  try {
    res = await fetch(url);
  } catch {
    throw new ShortError('share-offline');
  }
  if (res.status === 404) throw new ShortError((await errorOf(res)) === 'share-checking' ? 'share-checking' : 'share-gone');
  if (!res.ok) throw new ShortError('share-offline');
  return res;
}

// The website's own word for what went wrong (`{ error }`), or null.
async function errorOf(res) {
  try {
    const code = (await res.json()).error;
    return typeof code === 'string' && /^[a-z-]{1,40}$/.test(code) ? code : null;
  } catch {
    return null;
  }
}

// The shared quiz: { proquiz, set, left, media, expires, playOnly }. `playOnly` is true for a link its maker made
// "Only for playing": the pages then offer no way of adding the quiz, and the editor's Import refuses it. `code` is the upper-case code (shortCodeOf() in
// lib/shortlink.js gives it). `set` has its files named by their content, `left` is the questions that are left
// out when it was shared without its pictures ([] mostly), `media` is [{ name, size }]. Reading it also keeps the
// link alive (the website pushes its end out).
export async function readShort(code) {
  const res = await ask(`${site()}/q/${code}/quiz.json`);
  let got;
  try {
    got = await res.json();
  } catch {
    throw new ShortError('share-offline');
  }
  if (!got || typeof got !== 'object' || !got.set || typeof got.set !== 'object') throw new ShortError('share-offline');
  const media = (Array.isArray(got.media) ? got.media : []).filter((f) => f && typeof f.name === 'string').map((f) => ({ name: f.name, size: Number(f.size) || 0 }));
  return { proquiz: got.proquiz, set: got.set, left: Array.isArray(got.left) ? got.left : [], media, expires: got.expires, playOnly: got.playOnly === true };
}

// One of its pictures or clips, as a Blob (for keeping it in this device's quizzes).
export async function fetchShortFile(code, name) {
  const res = await ask(shortFileUrl(code, name));
  try {
    return await res.blob();
  } catch {
    throw new ShortError('share-offline');
  }
}

// Every file of a shared quiz, a few at a time, each handed to `keep(name, blob)` (which may be async).
// `onProgress(done, total)` is called before the first and after each one. Throws ShortError when one can't be had.
export async function fetchShortFiles(code, names, keep, onProgress = () => {}) {
  const todo = [...names];
  let done = 0;
  onProgress(0, names.length);
  const worker = async () => {
    while (todo.length) {
      const name = todo.shift();
      await keep(name, await fetchShortFile(code, name));
      onProgress(++done, names.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, names.length) }, worker));
}

// ----- the top list of a short link (docs/dev/leaderboard-plan.md; the play-alone page) -----

const SCORE_WAIT_MS = 8000; // the end screen doesn't wait longer than this for the list

const whole = (n) => (Number.isInteger(n) && n >= 0 ? n : 0);
const scoreRow = (r) => ({ rank: whole(r?.rank) || 1, name: typeof r?.name === 'string' ? r.name : '', right: whole(r?.right), points: whole(r?.points), me: r?.me === true });
// The website's answer, tidied: { top: [{ rank, name, right, points, me }], count, me: <my row> | null, improved }.
// The names are other people's text: show them as text only.
async function board(res) {
  let got;
  try {
    got = await res.json();
  } catch {
    throw new ShortError('share-offline');
  }
  if (!got || typeof got !== 'object' || !Array.isArray(got.top)) throw new ShortError('share-offline');
  return { top: got.top.slice(0, 50).map(scoreRow), count: whole(got.count), me: got.me && typeof got.me === 'object' ? scoreRow(got.me) : null, improved: got.improved === true };
}
const scoresUrl = (code) => `${site()}/q/${code}/scores`;
const giveUp = () => (typeof AbortSignal?.timeout === 'function' ? { signal: AbortSignal.timeout(SCORE_WAIT_MS) } : {});

// The top list of a shared quiz, as anybody may read it (`me` is null). Throws ShortError.
export async function readScores(code) {
  let res;
  try {
    res = await fetch(scoresUrl(code), giveUp());
  } catch {
    throw new ShortError('share-offline');
  }
  if (!res.ok) throw new ShortError(res.status === 404 ? 'share-gone' : 'share-offline');
  return board(res);
}

// One finished game onto the list: `score` is { name, right, of, points, device }. The list comes back, with `me`
// (this name's row on this device: its best score) and `improved` (is it this game's score?). Throws ShortError.
export async function sendScore(code, score) {
  let res;
  try {
    res = await fetch(scoresUrl(code), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(score), ...giveUp() });
  } catch {
    throw new ShortError('share-offline');
  }
  if (!res.ok) throw new ShortError(res.status === 404 ? 'share-gone' : 'share-offline');
  return board(res);
}

// ----- reporting a shared quiz (docs/dev/safety-plan.md; report.js) -----

// "Report this quiz": `reason` is 'explicit', 'illegal' or 'other'. The website counts one report per sender.
// Throws ShortError when it could not be sent.
export async function sendReport(code, reason) {
  let res;
  try {
    res = await fetch(`${site()}/q/${code}/report`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) });
  } catch {
    throw new ShortError('share-offline');
  }
  if (!res.ok) throw new ShortError((await errorOf(res)) ?? 'share-offline');
}

// ----- making a link (the editor's Share window) -----

// A request that changes something on the website: the answer, or ShortError with the website's own code.
async function send(method, path, { body, headers } = {}) {
  let res;
  try {
    res = await fetch(`${site()}${path}`, { method, headers, body });
  } catch {
    throw new ShortError('share-offline');
  }
  if (res.ok) return res;
  let code = null;
  try {
    code = (await res.json()).error;
  } catch {
    code = null;
  }
  throw new ShortError(typeof code === 'string' && /^[a-z-]{1,40}$/.test(code) ? code : 'share-offline');
}

const extOf = (name) => String(name).slice(String(name).lastIndexOf('.') + 1).toLowerCase();

// Puts `set` on the website behind a new code, with its pictures and clips, and gives { code, key, expires, plain,
// playOnly } (`playOnly: true` asks for a link that can only be played; the website's answer says whether it is one)
// once it can be opened (never before: a half-sent quiz can't be read by anyone). `fileBlob(name)` gives one of the
// quiz's files as a Blob. `set` itself is never changed: a JPG or PNG photo over 1920 px is shrunk into a copy, and
// every file is sent under its content's name (lib/shortlink.js), in a renamed copy of the quiz.
//   { tooBig: true }   the pictures and clips are more than a short link takes: nothing was sent. Ask again with
//                      `plain: true` for a link without them (a text-only copy, like a long link; `left` goes along)
// `onProgress({ step: 'files' | 'send', done, total })` says how far it is. Throws ShortError.
export async function makeShort(set, { fileBlob, onProgress = () => {}, plain = false, playOnly = false } = {}) {
  let quiz = clean(set);
  if (validateSet(quiz).length) throw new ShortError('share-has-problems'); // the website would say the same
  let left = [];
  const files = new Map(); // the name it is sent under → Blob
  if (plain) ({ set: quiz, left } = textOnly(quiz));
  else {
    const names = usedFiles(quiz);
    if (names.length > MAX_SHARE_FILES) return { tooBig: true };
    const { shrinkPicture } = names.length ? await import('./store-browser.js') : {};
    const renamed = new Map();
    let bytes = 0;
    let done = 0;
    onProgress({ step: 'files', done, total: names.length });
    for (const name of names) {
      let blob;
      try {
        blob = await fileBlob(name);
      } catch {
        blob = null;
      }
      if (!blob) throw new ShortError('share-bad-file'); // a file the quiz names is not here
      const small = await shrinkPicture(new File([blob], name, { type: blob.type }));
      const sentAs = await shareFileName(await small.arrayBuffer(), extOf(small.name));
      if (!SHARE_FILE.test(sentAs) || !small.size) throw new ShortError('share-bad-file');
      if (small.size > MAX_SHARE_FILE) return { tooBig: true };
      if (!files.has(sentAs)) bytes += small.size;
      if (bytes > MAX_SHARE_MEDIA) return { tooBig: true };
      files.set(sentAs, small);
      renamed.set(name, sentAs);
      onProgress({ step: 'files', done: ++done, total: names.length });
    }
    quiz = renameFiles(quiz, renamed);
  }
  const media = [...files].map(([name, blob]) => ({ name, size: blob.size }));
  const body = JSON.stringify({ proquiz: FORMAT_VERSION, set: quiz, ...(left.length && { left }), ...(playOnly && { playOnly: true }), media });
  let made;
  try {
    made = await (await send('POST', '/api/share', { headers: { 'Content-Type': 'application/json' }, body })).json();
  } catch (err) {
    // Too big with its pictures: offered without them. Too big even as text is an error like the others.
    if (err instanceof ShortError && err.code === 'share-too-big' && files.size) return { tooBig: true };
    throw err instanceof ShortError ? err : new ShortError('share-offline');
  }
  if (!made || !SHARE_CODE.test(made.code) || typeof made.key !== 'string') throw new ShortError('share-offline');
  const todo = (Array.isArray(made.need) ? made.need : []).filter((name) => files.has(name));
  const total = todo.length;
  let sent = 0;
  if (total) onProgress({ step: 'send', done: 0, total });
  const worker = async () => {
    while (todo.length) {
      const name = todo.shift();
      await send('PUT', `/api/share/${made.code}/files/${encodeURIComponent(name)}`, { headers: { 'x-proquiz-share': made.key }, body: await files.get(name).arrayBuffer() });
      onProgress({ step: 'send', done: ++sent, total });
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(3, total) }, worker));
  } catch (err) {
    todo.length = 0;
    removeShort(made.code, made.key).catch(() => {}); // the half-sent quiz is of no use (the website forgets it anyway)
    throw err;
  }
  return { code: made.code, key: made.key, expires: Number(made.expires) || 0, plain: Boolean(plain), left, playOnly: made.playOnly === true };
}

// "Stop sharing this link": gone from the website at once. A link that is gone already counts as removed.
export async function removeShort(code, key) {
  try {
    await send('DELETE', `/api/share/${code}`, { headers: { 'x-proquiz-share': key } });
  } catch (err) {
    if (!(err instanceof ShortError) || err.code !== 'share-gone') throw err;
  }
}

// ----- the links made in this browser -----
// localStorage `proquiz.shares`: { <quiz id>: { hash, code, key, expires, plain, playOnly } }, the 50 newest. `hash` is of
// the quiz as it was sent, so an edited quiz gets a new link; `key` is what lets this browser stop sharing it;
// `plain` marks a link made without the pictures, `playOnly` one that can only be played. Only this browser knows them (the website has no list).
const SHARES_KEY = 'proquiz.shares';
const MAX_REMEMBERED = 50;

function readShares() {
  try {
    const got = JSON.parse(localStorage.getItem(SHARES_KEY) ?? '{}');
    return got && typeof got === 'object' && !Array.isArray(got) ? got : {};
  } catch {
    return {};
  }
}
function writeShares(all) {
  const newest = Object.entries(all).sort((a, b) => (b[1].expires ?? 0) - (a[1].expires ?? 0)).slice(0, MAX_REMEMBERED);
  try {
    localStorage.setItem(SHARES_KEY, JSON.stringify(Object.fromEntries(newest)));
  } catch {
    // no storage: the link is simply not remembered
  }
}

const hexOf = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function quizHash(set) {
  return hexOf(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(clean(set)))));
}

// The link made here for this quiz as it is now: { code, key, expires, plain, playOnly }, or null (none, the quiz was
// changed since, or its time is up). Nothing is asked of the website.
export async function rememberedShort(id, set, now = Date.now()) {
  const kept = readShares()[id];
  if (!kept || !SHARE_CODE.test(kept.code) || !(kept.expires > now)) return null;
  try {
    if (kept.hash !== (await quizHash(set))) return null;
  } catch {
    return null; // no crypto.subtle (not https or localhost)
  }
  return { code: kept.code, key: kept.key, expires: kept.expires, plain: Boolean(kept.plain), playOnly: kept.playOnly === true };
}
export async function rememberShort(id, set, { code, key, expires, plain, playOnly }) {
  try {
    writeShares({ ...readShares(), [id]: { hash: await quizHash(set), code, key, expires, ...(plain && { plain: true }), ...(playOnly && { playOnly: true }) } });
  } catch {
    // not remembered
  }
}
export function forgetShort(id) {
  const all = readShares();
  if (!(id in all)) return;
  delete all[id];
  writeShares(all);
}
