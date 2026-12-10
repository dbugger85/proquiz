// Spelling questions in a Quick quiz ('anagram', 'gaps' and 'spell', see validate.js): what counts as a letter, when
// two answers are the same, and the two shuffles (the mixed-up letters and the hidden places). Pure, with no
// imports, no DOM and no random of its own: the shuffles take a number (`mix`, drawn once per question by
// openQuestion() in quick.js from the game's seeded random), so undo, resume and every language give the same
// result. Shared by the rules, the checks, and the pages.

// The letters of a text, as a list: NFC, upper case, then every letter or digit with the marks that belong to it
// (so a Thai or Hindi letter keeps its marks, and "é" is one letter). Spaces, hyphens, apostrophes and other
// signs are left out. Nothing is folded: Å is not A, and É is not E.
export function lettersOf(text) {
  return upper(text).match(/[\p{L}\p{N}]\p{M}*/gu) ?? [];
}

const upper = (text) => (typeof text === 'string' ? text : '').normalize('NFC').toUpperCase().normalize('NFC');

// A text as one key: two answers match exactly when their keys are the same ("" for a text without letters).
export const keyOf = (text) => lettersOf(text).join('');
export const sameAnswer = (a, b) => keyOf(a) !== '' && keyOf(a) === keyOf(b);

// The answer as the places a player sees: [{ letter }] for a letter and [{ sep }] for what stands between words
// (' ' or '-'; a run of spaces and hyphens is one of them, a hyphen winning). Nothing before the first letter or
// after the last, and other signs (apostrophes, full stops) are left out.
export function partsOf(text) {
  const out = [];
  let sep = null;
  for (const m of upper(text).matchAll(/([\p{L}\p{N}]\p{M}*)|([\s\-‐-―]+)/gu)) {
    if (m[1]) {
      if (sep && out.length) out.push({ sep });
      sep = null;
      out.push({ letter: m[1] });
    } else if (sep !== '-') sep = /[-‐-―]/.test(m[2]) ? '-' : ' ';
  }
  return out;
}

// A small seeded random generator (mulberry32, as nextRandom() in crazy.js): next() gives a number in [0, 1).
function seeded(mix) {
  let a = (Number.isFinite(mix) ? Math.floor(mix) : 0) >>> 0;
  return () => {
    let t = (a = (a + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(list, next) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// The letters mixed up (a new list). The same letters and `mix` always give the same order, and never the order
// they came in, unless that can't be helped (one letter, or all of them the same).
export function scramble(letters, mix) {
  const out = shuffled(letters, seeded(mix));
  // One step round is another order whenever the letters are not all the same.
  if (same(out, letters) && out.length > 1) out.push(out.shift());
  return out;
}

// "Missing letters": which letters are hidden, as their places in `letters`, sorted. About half of them, at least
// one and never all (none for a text without letters; the only letter of a one-letter text).
export function hiddenPlaces(letters, mix) {
  const n = letters.length;
  if (n === 0) return [];
  const count = Math.max(1, Math.min(n - 1, Math.round(n / 2)));
  const places = shuffled(Array.from({ length: n }, (_, k) => k), seeded((Math.floor(Number(mix) || 0) ^ 0x9e3779b9) >>> 0));
  return places.slice(0, count).sort((a, b) => a - b);
}

// Is `saved` a mixed-up order of the answer the maker may keep? The same letters, and not the answer itself.
export function scrambleOk(saved, answer) {
  const a = lettersOf(answer);
  const s = lettersOf(saved);
  return s.length > 0 && !same(s, a) && same([...s].sort(), [...a].sort());
}

// What the players get for a spelling question: { slots, letters }.
//   slots    one entry per place of the answer: null for a place to fill, or what is already there (a given letter
//            in "missing letters", and the space or hyphen between words in both kinds)
//   letters  the row to pick from, mixed up: every letter for an anagram, the hidden ones for "missing letters"
// `saved` (anagram only) is the maker's own order, used when it still fits the answer. Any other kind gets
// neither (null): "type the answer" gives no letters away, not even how many there are.
export function puzzleOf(type, answer, mix, saved = null) {
  if (type !== 'anagram' && type !== 'gaps') return null;
  const parts = partsOf(answer);
  const letters = parts.filter((p) => p.letter).map((p) => p.letter);
  if (type === 'anagram') {
    return { slots: parts.map((p) => (p.letter ? null : p.sep)), letters: saved && scrambleOk(saved, answer) ? lettersOf(saved) : scramble(letters, mix) };
  }
  const hidden = new Set(hiddenPlaces(letters, mix));
  let k = -1;
  const slots = parts.map((p) => (p.letter ? (hidden.has(++k) ? null : p.letter) : p.sep));
  return { slots, letters: scramble(letters.filter((_, i) => hidden.has(i)), mix) };
}
