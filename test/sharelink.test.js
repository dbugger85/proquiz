// Quiz links (lib/sharelink.js): a quiz goes into a link and comes back as its text-only copy; the list of
// questions that lost a picture or clip; the plain kind for browsers that can't pack; and everything a link from
// a stranger could try (garbage, cut off, too new, too long, a tiny link that unpacks into something huge, file names).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { encodeShare, decodeShare, textOnly, isShareLink, shareUrl, ShareError, WEBSITE, MAX_SHARE_CHARS, MAX_READ_CHARS, MAX_SET_BYTES, LINK_VERSION } from '../lib/sharelink.js';
import { clean, packageSets, BUILT_IN } from '../lib/store-core.js';
import { FORMAT_VERSION } from '../lib/fileformat.js';
import { usedFiles, validateSet } from '../lib/validate.js';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const QUIZZES = [...BUILT_IN.map((id) => [id, read(`../sets/${id}.json`)]), ...['barnequiz-2', 'lynquiz-barn'].map((n) => [n, read(`../examples/${n}.proquiz.json`).set])];
const b64 = (buf) => Buffer.from(buf).toString('base64url');
const packed = (data) => `d1.${b64(deflateRawSync(Buffer.from(typeof data === 'string' ? data : JSON.stringify(data))))}`;
const plain = (data) => `j1.${b64(Buffer.from(typeof data === 'string' ? data : JSON.stringify(data)))}`;
const code = (promise, want) => assert.rejects(promise, (err) => err instanceof ShareError && err.code === want);

const board = () => ({
  v: 1,
  title: 'Med bilder',
  description: 'Hei',
  cover: 'cover.jpg',
  credits: { 'a.png': { title: 'A', author: 'Ada', license: 'CC BY 4.0', source: 'openverse', sourceUrl: 'https://openverse.org/image/1' } },
  lang: 'no',
  languages: ['en'],
  categories: [
    {
      name: 'Dyr',
      translations: { en: { name: 'Animals' } },
      questions: [
        { value: 100, question: 'Hvilket dyr?', answer: 'Rev', image: 'a.png', unveil: 10, unveilStyle: 'blur', translations: { en: { question: 'Which animal?', answer: 'Fox' } } },
        { value: 200, question: 'Uten bilde', answer: 'Ja', answerImage: 'b.png' },
        { value: 300, question: 'Hvilken sang?', answer: 'Den', audio: 'c.mp3', audioStart: 2, audioLength: 10, special: 'triple' },
      ],
    },
  ],
  round2: { categories: [{ name: 'To', questions: [{ value: 200, question: 'q', answer: 'a' }, { value: 400, question: 'Se her', answer: 'a', image: 'd.png' }] }] },
  final: { category: 'Finale', question: 'Hvem er dette?', answer: 'Hun', image: 'e.png', answerImage: 'f.png' },
});
const quick = () => ({
  v: 1,
  kind: 'quick',
  title: 'Lyn',
  cover: 'cover.jpg',
  sections: [
    { name: 'En', questions: [{ question: 'q1', options: ['a', 'b'], correct: 0 }, { question: 'q2', options: ['a', 'b'], correct: 1, image: 'x.png', unveil: 5 }] },
    { name: 'To', questions: [{ question: 'q3', options: ['a', 'b', 'c'], type: 'order', audio: 'y.mp3', audioStart: 1 }] },
  ],
});

test('every sample and example survives the link as its text-only copy, and the result imports', async () => {
  for (const [name, set] of QUIZZES) {
    const made = await encodeShare(set);
    assert.match(made.fragment, /^d1\.[A-Za-z0-9_-]+$/, name);
    assert.equal(made.chars, made.fragment.length);
    assert.ok(made.chars <= MAX_SHARE_CHARS, `${name}: ${made.chars} characters`);
    const { pkg, left } = await decodeShare(shareUrl(WEBSITE, made.fragment));
    const want = textOnly(set);
    assert.deepEqual(pkg, { proquiz: FORMAT_VERSION, set: want.set }, name);
    assert.deepEqual(pkg.set, clean(want.set), `${name}: already tidy`);
    assert.deepEqual(left, want.left, name);
    assert.deepEqual(left, made.left, name);
    assert.deepEqual(usedFiles(pkg.set), [], `${name}: no files`);
    assert.deepEqual(packageSets(pkg), { sets: [{ set: pkg.set }], files: {} });
    assert.deepEqual(validateSet(pkg.set), validateSet(want.set));
  }
});

test('textOnly: no pictures, clips, cover or credits anywhere; left lists exactly the questions that had a picture or clip', () => {
  const b = textOnly(board());
  assert.deepEqual(b.left, [{ r: 1, c: 0, i: 0 }, { r: 1, c: 0, i: 2 }, { r: 2, c: 0, i: 1 }, { r: 'final' }]);
  assert.equal(b.cover, true);
  assert.doesNotMatch(JSON.stringify(b.set), /image|audio|unveil|cover|credits|\.png|\.mp3|\.jpg/i);
  assert.equal(b.set.description, 'Hei');
  assert.equal(b.set.categories[0].questions[2].special, 'triple');
  assert.deepEqual(b.set.categories[0].questions[0].translations, { en: { question: 'Which animal?', answer: 'Fox' } }, 'translations stay');
  assert.deepEqual(b.set.categories[0].translations, { en: { name: 'Animals' } });
  assert.equal(b.set.final.question, 'Hvem er dette?');

  const q = textOnly(quick());
  assert.deepEqual(q.left, [{ s: 0, i: 1 }, { s: 1, i: 0 }]);
  assert.equal(q.cover, true);
  assert.doesNotMatch(JSON.stringify(q.set), /image|audio|unveil|cover|\.png|\.mp3/i);
  assert.equal(q.set.sections[1].questions[0].type, 'order');

  // Only an answer picture: harmless, not listed. And the original is never changed.
  const only = { v: 1, title: 'x', categories: [{ name: 'A', questions: [{ value: 100, question: 'q', answer: 'a', answerImage: 'b.png' }] }] };
  const before = JSON.stringify(only);
  assert.deepEqual(textOnly(only), { set: { v: 1, title: 'x', categories: [{ name: 'A', questions: [{ value: 100, question: 'q', answer: 'a' }] }] }, left: [], cover: false });
  assert.equal(JSON.stringify(only), before);
  assert.deepEqual(textOnly(null).left, []);
});

test('left travels in the link, for a board and a Quick quiz', async () => {
  for (const set of [board(), quick()]) {
    const made = await encodeShare(set);
    assert.equal(made.cover, true);
    const { pkg, left } = await decodeShare(made.fragment);
    assert.deepEqual(left, textOnly(set).left);
    assert.deepEqual(pkg.set, textOnly(set).set);
  }
});

test('without CompressionStream the link is the plain kind, and it still opens', async () => {
  const keep = globalThis.CompressionStream;
  globalThis.CompressionStream = undefined;
  let made;
  try {
    made = await encodeShare(board());
  } finally {
    globalThis.CompressionStream = keep;
  }
  assert.match(made.fragment, /^j1\./);
  const { pkg, left } = await decodeShare(made.fragment);
  assert.deepEqual(pkg.set, textOnly(board()).set);
  assert.equal(left.length, 4);
  // A packed link on a browser that can't unpack: a clear code. A plain one still opens there.
  const packedLink = (await encodeShare(board())).fragment;
  const keepD = globalThis.DecompressionStream;
  globalThis.DecompressionStream = undefined;
  try {
    await code(decodeShare(packedLink), 'share-old-browser');
    assert.equal((await decodeShare(made.fragment)).pkg.set.title, 'Med bilder');
  } finally {
    globalThis.DecompressionStream = keepD;
  }
});

test('a pasted link with spaces and line breaks opens; isShareLink knows one', async () => {
  const { fragment } = await encodeShare(board());
  const url = shareUrl(WEBSITE, fragment);
  assert.equal(url, `https://proquiz.dbugger85.workers.dev/quiz#${fragment}`);
  assert.equal(shareUrl('http://localhost:8787/', 'd1.abc'), 'http://localhost:8787/quiz#d1.abc');
  const messy = `  ${url.slice(0, 60)}\n${url.slice(60, 200)} \r\n\t${url.slice(200)}\n`;
  assert.equal((await decodeShare(messy)).pkg.set.title, 'Med bilder');
  assert.equal((await decodeShare(`#${fragment}`)).pkg.set.title, 'Med bilder'); // location.hash
  for (const yes of [url, messy, fragment, `#${fragment}`]) assert.equal(isShareLink(yes), true);
  for (const no of ['', null, 'hello', 'https://example.com/', 'https://proquiz.dbugger85.workers.dev/r/ABC234', '{"v":1,"title":"x"}', 'd1.', 'd1.a b!']) assert.equal(isShareLink(no), false, String(no));
});

test('garbage, a cut-off link, a newer link, an over-long one and a newer file format are refused with a code', async () => {
  const { fragment } = await encodeShare(board());
  for (const bad of ['', null, undefined, 'hello', 'https://example.com/quiz', 'd1.', 'x1.AAAA', 'd0.AAAA', 'd1.!!!!', 'd1.AAAA', 'j1.AAAA', fragment.slice(0, -40), fragment.slice(0, 30), packed('not json'), packed([1, 2]), packed({ v: 1, title: 'no header', categories: [] }), packed({ proquiz: 1 }), packed({ proquiz: 1, set: { title: 'x' } }), plain({ proquiz: 1, set: 5 })]) {
    await code(decodeShare(bad), 'share-bad');
  }
  await code(decodeShare(fragment.replace(/^d1/, `d${LINK_VERSION + 1}`)), 'share-too-new');
  await code(decodeShare(packed({ proquiz: FORMAT_VERSION + 1, set: board() })), 'share-too-new');
  await code(decodeShare(`j1.${'A'.repeat(MAX_READ_CHARS)}`), 'share-bad');
});

test('a quiz too big for a link gets no link', async () => {
  // Text that does not pack well: many different long words.
  let seed = 7;
  const word = () => Array.from({ length: 60 }, () => String.fromCharCode(97 + ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % 26))).join('');
  const big = { v: 1, kind: 'quick', title: 'Stor', sections: Array.from({ length: 10 }, (_, s) => ({ name: `S${s}`, questions: Array.from({ length: 30 }, () => ({ question: word() + word(), options: [word(), word(), word(), word()], correct: 0 })) })) };
  await code(encodeShare(big), 'share-too-big');
});

test('a small link that unpacks into something huge is refused', async () => {
  const bomb = packed({ proquiz: 1, set: { v: 1, title: 'x'.repeat(MAX_SET_BYTES + 5000), categories: [] } });
  assert.ok(bomb.length < 3000, `the link itself is small (${bomb.length})`);
  await code(decodeShare(bomb), 'share-bad');
  const much = packed(' '.repeat(30 * 1024 * 1024) + '{"proquiz":1,"set":{"v":1,"title":"x","categories":[]}}');
  assert.ok(much.length < MAX_READ_CHARS);
  await code(decodeShare(much), 'share-bad');
});

test('a link whose quiz names files, or carries files and unknown fields, comes out without them', async () => {
  const sneaky = { proquiz: 1, app: '9.9.9', set: { ...board(), evil: '<img src=x>' }, files: { 'a.png': 'AAAA' }, left: [{ r: 1, c: 0, i: 0 }, { r: 3, c: 0, i: 0 }, { r: 1, c: -1, i: 0 }, { r: 1, c: 0, i: 1.5 }, 'x', null, { s: 0, i: 0 }, { r: 'final', c: 9 }] };
  for (const link of [packed(sneaky), plain(sneaky)]) {
    const { pkg, left } = await decodeShare(link);
    assert.deepEqual(Object.keys(pkg), ['proquiz', 'set']);
    assert.deepEqual(pkg.set, textOnly(board()).set);
    assert.deepEqual(usedFiles(pkg.set), []);
    assert.deepEqual(left, [{ r: 1, c: 0, i: 0 }, { r: 'final' }], 'only well-formed entries of this kind of quiz');
    assert.deepEqual(packageSets(pkg).files, {});
  }
  const many = { proquiz: 1, set: quick(), left: Array.from({ length: 5000 }, () => ({ s: 0, i: 0 })) };
  assert.equal((await decodeShare(packed(many))).left.length, 400);
});
