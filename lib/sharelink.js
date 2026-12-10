// A quiz as a link: the whole quiz, without its pictures and clips, packed into the part of the address after the
// `#` (which a browser never sends to a server). Pure: no DOM, and the same code runs in the browser and in the tests.
//
//   <site>/quiz#d1.<base64url>     d = packed with deflate-raw, j = plain (a browser without CompressionStream)
//                                  1 = the link version (LINK_VERSION)
//
// Inside is the JSON text of { proquiz: FORMAT_VERSION, set, left? }: a one-quiz .proquiz.json without `files`
// (docs/file-format.md), so what decodeShare() returns goes straight into the ordinary import. `left` lists the
// questions that lost a picture or a clip on the way (they may not make sense without it).

import { clean, looksLikeSet } from './store-core.js';
import { modeOf } from './validate.js';
import { FORMAT_VERSION, formatVersionOf, upgradeExport } from './fileformat.js';

export const LINK_VERSION = 1;
export const WEBSITE = 'https://proquiz.dbugger85.workers.dev'; // where a link made in the laptop version opens
export const MAX_SHARE_CHARS = 12000; // the longest link that is made (the part after the #)
export const MAX_READ_CHARS = 64000; // the longest link that is read
export const MAX_SET_BYTES = 600 * 1024; // the most unpacked text that is read (the same cap as a quiz in a room, lib/hub.js)
const MAX_LEFT = 400; // entries of `left` that are kept when reading

// Thrown with a `code`: 'share-too-big' (no link for this quiz), 'share-bad' (not a quiz link, or a broken one),
// 'share-too-new' (made by a newer ProQuiz), 'share-old-browser' (this browser can't unpack a packed link).
export class ShareError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

export const shareUrl = (origin, fragment) => `${String(origin).replace(/\/+$/, '')}/quiz#${fragment}`;

// The fields that name a file or only make sense with one.
const MEDIA = ['image', 'answerImage', 'audio', 'audioStart', 'audioLength', 'unveil', 'unveilStyle'];
const bare = (q) => {
  if (!q || typeof q !== 'object') return q;
  const out = { ...q };
  for (const k of MEDIA) delete out[k];
  return out;
};
const needsFile = (q) => Boolean(q && typeof q === 'object' && (q.image || q.audio));

// A text-only copy of a quiz: { set, left, cover }. `set` is tidied (`clean()`) and has no pictures, clips, cover or
// credits anywhere. `left` has one entry per question that had a picture or a clip to go with the question:
// { r: 1 | 2 | 'final', c, i } for a board quiz ('final' has no c and i), { s, i } for a Quick quiz. A lost answer
// picture or cover alone is harmless and not listed; `cover` says whether a cover was dropped. Translations stay.
export function textOnly(set) {
  const left = [];
  const copy = { ...(set && typeof set === 'object' ? set : {}) };
  const cover = typeof copy.cover === 'string' && copy.cover !== '';
  delete copy.cover;
  delete copy.credits;
  const list = (x) => (Array.isArray(x) ? x : []);
  if (modeOf(copy) === 'quick') {
    copy.sections = list(copy.sections).map((sec, s) => ({
      ...sec,
      questions: list(sec?.questions).map((q, i) => {
        if (needsFile(q)) left.push({ s, i });
        return bare(q);
      }),
    }));
  } else {
    const board = (cats, r) =>
      list(cats).map((cat, c) => ({
        ...cat,
        questions: list(cat?.questions).map((q, i) => {
          if (needsFile(q)) left.push({ r, c, i });
          return bare(q);
        }),
      }));
    copy.categories = board(copy.categories, 1);
    if (copy.round2) copy.round2 = { ...copy.round2, categories: board(copy.round2.categories, 2) };
    if (copy.final) {
      if (needsFile(copy.final)) left.push({ r: 'final' });
      copy.final = bare(copy.final);
    }
  }
  return { set: clean(copy), left, cover };
}

// ----- bytes ↔ base64url (no Buffer, so it runs in a browser) -----

function toBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromBase64Url(text) {
  const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// Runs `bytes` through a (de)compression stream and returns what comes out, at most `max` bytes (more throws).
async function pump(stream, bytes, max = Infinity) {
  const writer = stream.writable.getWriter();
  writer.write(bytes).catch(() => {}); // a failure shows up on the reading side
  writer.close().catch(() => {});
  const reader = stream.readable.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      reader.cancel().catch(() => {});
      throw new ShareError('share-bad');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

// ----- making a link -----

// The text-only copy of `set` as the part of a link after the #: { fragment, chars, left, cover }. Packed when the
// browser can (kind `d`), plain otherwise (kind `j`, about three times longer). Throws ShareError('share-too-big')
// when it is longer than MAX_SHARE_CHARS.
export async function encodeShare(set) {
  const { set: text, left, cover } = textOnly(set);
  const bytes = new TextEncoder().encode(JSON.stringify({ proquiz: FORMAT_VERSION, set: text, ...(left.length && { left }) }));
  let kind = 'j';
  let body = bytes;
  if (typeof CompressionStream === 'function') {
    try {
      body = await pump(new CompressionStream('deflate-raw'), bytes);
      kind = 'd';
    } catch {
      body = bytes; // a browser that has the stream but not this format: the plain kind
    }
  }
  const fragment = `${kind}${LINK_VERSION}.${toBase64Url(body)}`;
  if (fragment.length > MAX_SHARE_CHARS) throw new ShareError('share-too-big');
  return { fragment, chars: fragment.length, left, cover };
}

// ----- reading a link -----

const SHAPE = /^([a-z])(\d{1,4})\.([A-Za-z0-9_-]+)$/;
// The part after the last # (or the whole text), without any spaces or line breaks a paste may have added.
const fragmentOf = (text) => {
  const tidy = String(text ?? '').replace(/\s+/g, '');
  return tidy.slice(tidy.lastIndexOf('#') + 1);
};

// Does this text look like a quiz link (a whole one, or only the part after the #)? For the Import window.
export function isShareLink(text) {
  const m = SHAPE.exec(fragmentOf(text));
  return Boolean(m && m[3].length >= 8);
}

const whole = (n) => Number.isInteger(n) && n >= 0 && n < 1000;
function tidyLeft(left, quick) {
  if (!Array.isArray(left)) return [];
  const out = [];
  for (const x of left.slice(0, MAX_LEFT)) {
    if (!x || typeof x !== 'object') continue;
    if (quick) {
      if (whole(x.s) && whole(x.i)) out.push({ s: x.s, i: x.i });
    } else if (x.r === 'final') out.push({ r: 'final' });
    else if ((x.r === 1 || x.r === 2) && whole(x.c) && whole(x.i)) out.push({ r: x.r, c: x.c, i: x.i });
  }
  return out;
}

// A link (or the part after its #) back into { pkg, left }: `pkg` is { proquiz, set }, ready for the ordinary
// import (`packageSets()` / `importPackage()`), and `left` is the list from textOnly(). The quiz is passed through
// textOnly() again, so a link can never bring file names. Throws ShareError: 'share-bad', 'share-too-new' or
// 'share-old-browser'.
export async function decodeShare(text) {
  const fragment = fragmentOf(text);
  if (fragment.length > MAX_READ_CHARS) throw new ShareError('share-bad');
  const m = SHAPE.exec(fragment);
  if (!m) throw new ShareError('share-bad');
  const [, kind, version, body] = m;
  if (Number(version) > LINK_VERSION) throw new ShareError('share-too-new');
  if (Number(version) < 1 || (kind !== 'd' && kind !== 'j')) throw new ShareError('share-bad');
  if (kind === 'd' && typeof DecompressionStream !== 'function') throw new ShareError('share-old-browser');
  let data;
  try {
    let bytes = fromBase64Url(body);
    if (kind === 'd') bytes = await pump(new DecompressionStream('deflate-raw'), bytes, MAX_SET_BYTES);
    if (bytes.length > MAX_SET_BYTES) throw new ShareError('share-bad');
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new ShareError('share-bad'); // not base64, cut off, not packed data, too big, or not JSON
  }
  const format = formatVersionOf(data);
  if (format === null) throw new ShareError('share-bad');
  if (format > FORMAT_VERSION) throw new ShareError('share-too-new');
  let set;
  try {
    set = upgradeExport(data).set;
  } catch {
    throw new ShareError('share-bad');
  }
  if (!looksLikeSet(set)) throw new ShareError('share-bad');
  const tidy = textOnly(set).set;
  return { pkg: { proquiz: FORMAT_VERSION, set: tidy }, left: tidyLeft(data.left, modeOf(tidy) === 'quick') };
}
