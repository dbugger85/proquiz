// Short quiz links (docs/dev/shortlink-plan.md): a quiz kept on the website for 90 days, with its pictures and
// clips, behind an 8-character code. These are the rules both ends share: the website's Worker (web/shelf.js,
// web/share.js) and the pages that make and open a link (public/js/shortshare.js). Pure: no DOM and no Node
// modules; randomness and hashing come from globalThis.crypto.
//
//   <site>/q/<CODE>                                   the "You got a quiz" page for a shared quiz
//   <site>/p/<CODE>                                   the same quiz on the play-alone page
//   <site>/p/<CODE>#c1.<right>.<of>.<points>.<name>   … with a challenge: the sender's score (name URI-encoded).
//                                                     Nothing after the # reaches the server.

import { CODE_ALPHABET, MAX_ROOM_FILE } from './room.js';
import { clean, looksLikeSet } from './store-core.js';
import { modeOf, usedFiles, validateSet } from './validate.js';
import { FORMAT_VERSION, formatVersionOf, upgradeExport } from './fileformat.js';
import { imageKind, audioKind } from './mime.js';
import { ShareError, MAX_SET_BYTES, tidyChallenge, tidyLeft } from './sharelink.js';
import { canPlayAlone } from './alone.js';

export const SHARE_CODE_LENGTH = 8; // 32 symbols each: 40 random bits
export const SHARE_CODE = new RegExp(`^[${CODE_ALPHABET}]{${SHARE_CODE_LENGTH}}$`);
export const DAY_MS = 24 * 60 * 60 * 1000;
export const SHARE_DAYS = 90; // how long a shared quiz is kept
export const SHARE_REFRESH_DAYS = 60; // opening it pushes the end out again, but only when fewer days than this are left
export const MAX_SHARE_FILE = MAX_ROOM_FILE; // one picture or clip (8 MB)
export const MAX_SHARE_MEDIA = 24 * 1024 * 1024; // all of one quiz's pictures and clips together
export const MAX_SHARE_FILES = 150; // pictures and clips in one quiz
export const SHARE_BUDGET = 4 * 1024 * 1024 * 1024; // every shared quiz on the website together
// A shared file is named by its content: the first 16 hex characters of its sha256, and its kind.
export const SHARE_FILE = /^[0-9a-f]{16}\.(png|jpg|gif|webp|svg|mp3|m4a|aac|ogg|oga|opus|wav|webm)$/;
export const CHALLENGE_VERSION = 1;
const MAX_FRAGMENT = 400; // the longest challenge that is read (20 letters of 4 bytes, URI-encoded, is 240)

// ----- codes and addresses -----

// A fresh random code. 256 is a multiple of the 32 symbols, so every symbol is equally likely.
export function newShareCode() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(SHARE_CODE_LENGTH));
  let code = '';
  for (const b of bytes) code += CODE_ALPHABET[b & 31];
  return code;
}

// What someone typed, as a code: upper case, spaces and dashes dropped. The code, or null when it can't be one
// (a code never has 0, O, 1 or I).
export function normalizeShareCode(text) {
  const code = String(text ?? '').toUpperCase().replace(/[\s-]/g, '');
  return SHARE_CODE.test(code) ? code : null;
}

const ADDRESS = /^(?:(?:https?:\/\/)?[^/\s?#]+)?\/[qp]\/([A-Za-z0-9]{8})\/?(?:[?#].*)?$/i;

// The code in something pasted: a short link's address (`…/q/<CODE>` or `…/p/<CODE>`, with or without `https://`
// and the site's name, which is not looked at; a challenge after the # is fine), or the bare code. Null for
// anything else, a long quiz link (`/quiz#d1…`) included, so the Import window can try this first.
export function shortCodeOf(text) {
  const raw = String(text ?? '').trim();
  if (raw.length > 2000) return null;
  if (/^[A-Za-z0-9]{8}$/.test(raw)) return normalizeShareCode(raw);
  const m = ADDRESS.exec(raw.replace(/\s+/g, '')); // a paste may have added line breaks
  return m ? normalizeShareCode(m[1]) : null;
}

const base = (origin) => String(origin ?? '').replace(/\/+$/, '');
// The address of a shared quiz. `origin` is the site ('' gives an address on this site: `/q/<CODE>`).
export const quizAddress = (origin, code) => `${base(origin)}/q/${code}`;
// … and on the play-alone page, with a challenge ({ name, right, of, points }) when one is given and valid.
export function playAddress(origin, code, challenge) {
  const dare = challenge === undefined || challenge === null ? null : challengeFragment(challenge);
  return `${base(origin)}/p/${code}${dare ? `#${dare}` : ''}`;
}

// ----- the challenge after the # -----

// A challenge as the part after the #: `c1.<right>.<of>.<points>.<name>`, or null when it isn't a valid one
// (tidyChallenge() in lib/sharelink.js decides). The name may be empty.
export function challengeFragment(c) {
  const dare = tidyChallenge(c);
  if (!dare) return null;
  const name = dare.name.replace(/[\ud800-\udfff]/gu, ''); // half a character can't be encoded
  return `c${CHALLENGE_VERSION}.${dare.right}.${dare.of}.${dare.points}.${encodeURIComponent(name)}`;
}

// … and back: { name, right, of, points } or null. `hash` is location.hash, with or without its #. The name is a
// stranger's text: it comes out of tidyChallenge() as one short line of plain text, to be shown as text only.
export function readChallengeFragment(hash) {
  const text = String(hash ?? '').replace(/^#/, '');
  if (text.length > MAX_FRAGMENT) return null;
  const m = /^c(\d{1,4})\.(\d{1,3})\.(\d{1,3})\.(\d{1,7})(?:\.(.*))?$/s.exec(text);
  if (!m || Number(m[1]) !== CHALLENGE_VERSION) return null;
  let name;
  try {
    name = decodeURIComponent(m[5] ?? '');
  } catch {
    return null; // a cut-off or made-up % code
  }
  return tidyChallenge({ name, right: Number(m[2]), of: Number(m[3]), points: Number(m[4]) });
}

// ----- who is sending -----

// The sender the website counts its limits for, from an internet address. An IPv4 address is one sender. An IPv6
// address is its network (the first 64 bits): a home or a phone has a whole network of addresses to itself, and
// would otherwise be a new sender with every one of them. '' for no address.
export function senderOf(ip) {
  const text = String(ip ?? '').trim().toLowerCase().slice(0, 64);
  if (!text.includes(':')) return text;
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text); // an IPv4 address written as IPv6
  if (mapped) return mapped[1];
  const [head, tail] = text.split('::');
  const first = head ? head.split(':') : [];
  const last = tail ? tail.split(':') : [];
  const groups = tail === undefined ? first : [...first, ...Array(Math.max(0, 8 - first.length - last.length)).fill('0'), ...last];
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

// ----- how long a shared quiz lives -----

// When a quiz shared (or opened) at `now` stops working. `ttl` is for the tests (the Worker's SHARE_TTL_MS).
export const shareExpiry = (now, ttl = SHARE_DAYS * DAY_MS) => now + ttl;
// Should an open at `now` push the end out? Only when less than SHARE_REFRESH_DAYS of the SHARE_DAYS are left
// (the same share of a shorter `ttl`), so a popular quiz costs at most one write a month.
export const shouldRefresh = (expires, now, ttl = SHARE_DAYS * DAY_MS) => expires - now < (ttl * SHARE_REFRESH_DAYS) / SHARE_DAYS;

// ----- file names -----

const FILE_FIELDS = ['image', 'answerImage', 'audio'];

// A copy of `set` with its pictures and clips renamed: `map` is { <old name>: <new name> } (or a Map). Every place
// a file is named follows: `image`, `answerImage` and `audio` of each question (both boards, a Quick quiz's
// sections, the final), the `cover`, and the keys of `credits`. A name that isn't in the map stays. Two files
// that become one (the same content) keep the first one's credit. `set` itself is not changed.
export function renameFiles(set, map) {
  if (!set || typeof set !== 'object') return set;
  const to = map instanceof Map ? map : new Map(Object.entries(map ?? {}));
  const name = (x) => (typeof x === 'string' && typeof to.get(x) === 'string' ? to.get(x) : x);
  const question = (q) => {
    if (!q || typeof q !== 'object') return q;
    const out = { ...q };
    for (const k of FILE_FIELDS) if (k in out) out[k] = name(out[k]);
    return out;
  };
  const groups = (list) => (Array.isArray(list) ? list.map((g) => (g && typeof g === 'object' && Array.isArray(g.questions) ? { ...g, questions: g.questions.map(question) } : g)) : list);
  const out = { ...set };
  if ('cover' in out) out.cover = name(out.cover);
  if ('categories' in out) out.categories = groups(out.categories);
  if ('sections' in out) out.sections = groups(out.sections);
  if (out.round2 && typeof out.round2 === 'object') out.round2 = { ...out.round2, categories: groups(out.round2.categories) };
  if (out.final && typeof out.final === 'object') out.final = question(out.final);
  if (out.credits && typeof out.credits === 'object' && !Array.isArray(out.credits)) {
    const credits = {};
    for (const [k, v] of Object.entries(out.credits)) if (!(name(k) in credits)) credits[name(k)] = v;
    out.credits = credits;
  }
  return out;
}

const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
// The name a shared file gets: `<first 16 hex of its sha256>.<ext>` (`ext` without the dot; jpeg becomes jpg).
// Needs crypto.subtle (https or localhost, which is where links are made).
export async function shareFileName(bytes, ext) {
  const kind = String(ext ?? '').toLowerCase().replace(/^\./, '');
  return `${hex(await globalThis.crypto.subtle.digest('SHA-256', bytes)).slice(0, 16)}.${kind === 'jpeg' ? 'jpg' : kind}`;
}
// Is `name` a shared file's name, and the one these bytes must have?
export async function fileHashOk(name, bytes) {
  if (typeof name !== 'string' || !SHARE_FILE.test(name)) return false;
  return (await shareFileName(bytes, name.slice(17))) === name;
}

const AUDIO_KINDS = { mp3: 'mp3', m4a: 'm4a', aac: 'aac', ogg: 'ogg', oga: 'ogg', opus: 'ogg', wav: 'wav', webm: 'webm' };
// Are these bytes really what the name's ending says (lib/mime.js looks at the bytes)? A page of HTML called
// `.jpg` is not. False for a name that isn't a shared file's name.
export function fileKindOk(name, bytes) {
  if (typeof name !== 'string' || !SHARE_FILE.test(name) || !bytes || !bytes.length) return false;
  const ext = name.slice(17);
  return ext in AUDIO_KINDS ? audioKind(bytes) === AUDIO_KINDS[ext] : imageKind(bytes) === ext;
}

// ----- what the website accepts -----

// The body of `POST /api/share` ({ proquiz?, set, left?, playOnly?, media: [{ name, size }] }) checked and tidied:
// { set, left, playOnly, media, setBytes, mediaBytes }. `playOnly` ("Only for playing") is true only when the body
// says exactly `true` and the quiz can be played alone (canPlayAlone()): anything else is an ordinary share.
// `set` is `clean()`ed, `left` tidied (lib/sharelink.js), `media`
// has only `name` and `size`, sorted by name; `setBytes` is the quiz's JSON text in bytes, `mediaBytes` the files
// together. Throws ShareError with one of these codes:
//   'not-a-quiz'          not a quiz at all (or an export format this ProQuiz can't read)
//   'share-too-new'       made by a newer ProQuiz than the website runs
//   'share-has-problems'  the editor would list problems (validateSet()): only finished quizzes are shared
//   'share-bad-media'     the media list isn't exactly the quiz's files (usedFiles()), a name isn't
//                         `<16 hex>.<ext>` (SHARE_FILE), a size isn't a whole number above 0, or a name is there twice
//   'share-too-big'       the quiz's text over MAX_SET_BYTES, more than MAX_SHARE_FILES files, one file over
//                         MAX_SHARE_FILE, or all of them over MAX_SHARE_MEDIA
export function checkShare(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ShareError('not-a-quiz');
  let raw = body.set;
  if (body.proquiz !== undefined) {
    const format = formatVersionOf(body);
    if (format === null) throw new ShareError('not-a-quiz');
    if (format > FORMAT_VERSION) throw new ShareError('share-too-new');
    try {
      raw = upgradeExport({ proquiz: body.proquiz, set: body.set }).set;
    } catch {
      throw new ShareError('not-a-quiz');
    }
  }
  if (!looksLikeSet(raw)) throw new ShareError('not-a-quiz');
  let set;
  try {
    set = clean(raw);
  } catch {
    throw new ShareError('not-a-quiz');
  }
  const setBytes = new TextEncoder().encode(JSON.stringify(set)).length;
  if (setBytes > MAX_SET_BYTES) throw new ShareError('share-too-big');
  if (validateSet(set).length) throw new ShareError('share-has-problems');

  const list = body.media === undefined || body.media === null ? [] : body.media;
  if (!Array.isArray(list)) throw new ShareError('share-bad-media');
  if (list.length > MAX_SHARE_FILES) throw new ShareError('share-too-big');
  const sizes = new Map();
  for (const f of list) {
    if (!f || typeof f !== 'object' || typeof f.name !== 'string' || !SHARE_FILE.test(f.name)) throw new ShareError('share-bad-media');
    if (!Number.isInteger(f.size) || f.size < 1 || sizes.has(f.name)) throw new ShareError('share-bad-media');
    sizes.set(f.name, f.size);
  }
  const used = usedFiles(set);
  if (used.length !== sizes.size || !used.every((name) => sizes.has(name))) throw new ShareError('share-bad-media');
  let mediaBytes = 0;
  for (const size of sizes.values()) {
    if (size > MAX_SHARE_FILE) throw new ShareError('share-too-big');
    mediaBytes += size;
  }
  if (mediaBytes > MAX_SHARE_MEDIA) throw new ShareError('share-too-big');
  const media = [...sizes].map(([name, size]) => ({ name, size })).sort((a, b) => (a.name < b.name ? -1 : 1));
  const left = tidyLeft(body.left, modeOf(set) === 'quick');
  return { set, left, playOnly: body.playOnly === true && canPlayAlone(set, left), media, setBytes, mediaBytes };
}
