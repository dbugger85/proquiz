// Quiz links (lib/sharelink.js): a quiz goes into a link and comes back as its text-only copy; the list of
// questions that lost a picture or clip; the plain kind for browsers that can't pack; and everything a link from
// a stranger could try (garbage, cut off, too new, too long, a tiny link that unpacks into something huge, file names).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { inflateRawSync } from 'node:zlib';
import { encodeShare, decodeShare, textOnly, isShareLink, shareUrl, playUrl, tidyChallenge, ShareError, WEBSITE, MAX_SHARE_CHARS, CHALLENGE_ROOM, MAX_CHALLENGE_NAME, MAX_READ_CHARS, MAX_SET_BYTES, LINK_VERSION } from '../lib/sharelink.js';
import { clean, packageSets, BUILT_IN } from '../lib/store-core.js';
import { FORMAT_VERSION, upgradeExport } from '../lib/fileformat.js';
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

// ----- challenge links (lib/alone.js, the /play page): the sender's score travels in the same link -----

test('a challenge goes into the link and comes back, with the quiz and the left-out list', async () => {
  const challenge = { name: 'Kari', right: 12, of: 15, points: 9450 };
  const made = await encodeShare(quick(), { challenge });
  assert.match(made.fragment, /^d1\.[A-Za-z0-9_-]+$/);
  assert.deepEqual(made.challenge, challenge);
  assert.equal(playUrl(WEBSITE, made.fragment), `https://proquiz.dbugger85.workers.dev/play#${made.fragment}`);
  assert.equal(playUrl('http://localhost:3460/', 'd1.abc'), 'http://localhost:3460/play#d1.abc');
  assert.equal(isShareLink(playUrl(WEBSITE, made.fragment)), true, 'the Import window still knows it');
  const back = await decodeShare(playUrl(WEBSITE, made.fragment));
  assert.deepEqual(back.challenge, challenge);
  assert.deepEqual(back.pkg, { proquiz: FORMAT_VERSION, set: textOnly(quick()).set });
  assert.deepEqual(back.left, [{ s: 0, i: 1 }, { s: 1, i: 0 }]);
  assert.deepEqual(Object.keys(back), ['pkg', 'left', 'challenge']);

  // A link without one, and an ordinary encodeShare(): no challenge, and nothing about it in the link.
  const plainLink = await encodeShare(quick());
  assert.equal(plainLink.challenge, null);
  assert.equal((await decodeShare(plainLink.fragment)).challenge, null);
  assert.doesNotMatch(inflateRawSync(Buffer.from(plainLink.fragment.slice(3), 'base64url')).toString(), /challenge/);
  assert.equal((await encodeShare(quick(), {})).fragment, plainLink.fragment);
  assert.equal((await encodeShare(quick(), { challenge: null })).fragment, plainLink.fragment);

  // No name is fine ("Somebody got …"), and so is a score of nothing.
  const anon = await decodeShare((await encodeShare(quick(), { challenge: { right: 0, of: 1, points: 0 } })).fragment);
  assert.deepEqual(anon.challenge, { name: '', right: 0, of: 1, points: 0 });
});

test('the quiz from a link goes into a new challenge link with the same left-out list', async () => {
  // The friend's page has only what the link gave: a text-only quiz and `left`. Their own challenge passes it on.
  const first = await decodeShare((await encodeShare(quick(), { challenge: { name: 'A', right: 1, of: 1, points: 700 } })).fragment);
  assert.deepEqual(textOnly(first.pkg.set).left, [], 'the quiz from a link has no pictures to find');
  const again = await encodeShare(first.pkg.set, { left: first.left, challenge: { name: 'B', right: 0, of: 1, points: 0 } });
  assert.deepEqual(again.left, first.left);
  const second = await decodeShare(again.fragment);
  assert.deepEqual(second.left, first.left);
  assert.deepEqual(second.pkg, first.pkg);
  assert.deepEqual(second.challenge, { name: 'B', right: 0, of: 1, points: 0 });
  // A list of the wrong kind or with rubbish in it is tidied on the way in; a quiz with its pictures keeps its own.
  assert.deepEqual((await encodeShare(first.pkg.set, { left: [{ s: 0, i: 1 }, { r: 1, c: 0, i: 0 }, 'x', { s: -1, i: 0 }] })).left, [{ s: 0, i: 1 }]);
  assert.deepEqual((await encodeShare(first.pkg.set, { left: 'nope' })).left, []);
  assert.deepEqual((await encodeShare(quick(), { left: [{ s: 0, i: 0 }] })).left, [{ s: 0, i: 1 }, { s: 1, i: 0 }]);
});

test('a bad challenge comes back as null while the quiz still reads; the name is tidied', async () => {
  const ok = { name: 'Kari', right: 3, of: 5, points: 2500 };
  const bad = [
    'Kari got 3',
    5,
    [],
    [ok],
    {},
    { ...ok, right: '3' },
    { ...ok, of: '5' },
    { ...ok, points: '2500' },
    { ...ok, right: 6 },
    { ...ok, right: -1 },
    { ...ok, right: 2.5 },
    { ...ok, of: 0 },
    { ...ok, of: 301, right: 301 },
    { ...ok, points: -1 },
    { ...ok, points: 1000001 },
    { ...ok, points: 12.5 },
    { ...ok, points: null },
    { name: 'Kari', right: 3, of: 5 },
    { name: 'Kari', points: 100 },
  ];
  for (const challenge of bad) {
    assert.equal(tidyChallenge(challenge), null, JSON.stringify(challenge));
    for (const link of [packed({ proquiz: 1, set: quick(), challenge }), plain({ proquiz: 1, set: quick(), challenge })]) {
      const back = await decodeShare(link);
      assert.equal(back.challenge, null, JSON.stringify(challenge));
      assert.deepEqual(back.pkg.set, textOnly(quick()).set);
    }
    assert.equal((await encodeShare(quick(), { challenge })).challenge, null, 'and it never goes into a link');
  }
  for (const nothing of [null, undefined]) assert.equal(tidyChallenge(nothing), null);

  // The name is somebody else's text: one line, no control or direction characters, at most 20 letters.
  const name = (text) => tidyChallenge({ ...ok, name: text })?.name;
  assert.equal(name('  Kari   Nordmann \n'), 'Kari Nordmann');
  assert.equal(name('Ka\u0000ri\u0007\u001b[31m\u009f'), 'Kari[31m');
  assert.equal(name('line\none\ttwo\r\nthree'), 'line one two three');
  assert.equal(name('‮evil⁦‏'), 'evil');
  assert.equal(name('x'.repeat(200)), 'x'.repeat(MAX_CHALLENGE_NAME));
  assert.equal(MAX_CHALLENGE_NAME, 20);
  assert.equal(name('1234567890123456789 extra'), '1234567890123456789', 'no space left at the end after the cut');
  assert.equal(Array.from(name('😀'.repeat(30))).length, 20, 'emoji are not cut in half');
  assert.equal(name('<b>Ola</b>'), '<b>Ola</b>', 'kept as text: the page must show it with textContent');
  for (const none of [undefined, null, 5, {}, ['Kari'], '', '   ', '\u0000']) assert.equal(name(none), '', JSON.stringify(none));
  // Only the four fields come through, and the tidy name travels.
  const sneaky = packed({ proquiz: 1, set: quick(), challenge: { ...ok, name: ' Ka\u0001ri ', extra: '<script>', html: true } });
  assert.deepEqual((await decodeShare(sneaky)).challenge, ok);
  assert.deepEqual((await encodeShare(quick(), { challenge: { ...ok, name: 'x'.repeat(50), extra: 1 } })).challenge, { ...ok, name: 'x'.repeat(20) });
  // The edges that are allowed.
  for (const fine of [{ name: '', right: 0, of: 1, points: 0 }, { name: 'A', right: 300, of: 300, points: 1000000 }]) assert.deepEqual(tidyChallenge(fine), fine);
});

test('an older ProQuiz reads a challenge link as an ordinary quiz link', async () => {
  // A copy of how decodeShare() read a link before the challenge field existed (version 2.5.0).
  const oldDecode = (fragment) => {
    const data = JSON.parse(inflateRawSync(Buffer.from(fragment.slice(fragment.indexOf('.') + 1), 'base64url')).toString());
    const tidy = textOnly(upgradeExport(data).set).set;
    return { pkg: { proquiz: FORMAT_VERSION, set: tidy }, left: data.left ?? [] };
  };
  const { fragment } = await encodeShare(quick(), { challenge: { name: 'Kari', right: 1, of: 1, points: 900 } });
  assert.match(fragment, new RegExp(`^d${LINK_VERSION}\\.`), 'the same kind and version of link');
  assert.equal(LINK_VERSION, 1);
  const old = oldDecode(fragment);
  assert.deepEqual(old.pkg, { proquiz: FORMAT_VERSION, set: textOnly(quick()).set });
  assert.deepEqual(old.left, [{ s: 0, i: 1 }, { s: 1, i: 0 }]);
  assert.deepEqual(packageSets(old.pkg), { sets: [{ set: old.pkg.set }], files: {} }, 'and it imports');
  assert.deepEqual(old.pkg, (await decodeShare(fragment)).pkg);
});

test('a challenge link may be 300 characters longer, so a quiz that just fits as a quiz link still gets one', async () => {
  assert.equal(CHALLENGE_ROOM, 300);
  // Text that does not pack well, grown one question at a time until the quiz link is within 150 characters of the cap.
  let seed = 11;
  const word = (n = 40) => Array.from({ length: n }, () => String.fromCharCode(97 + ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % 26))).join('');
  const question = (n) => ({ question: word(n), options: [word(), word()], correct: 0 });
  const set = { v: 1, kind: 'quick', title: 'Akkurat', sections: [{ name: 'S', questions: [] }] };
  const size = async (s) => {
    try {
      return (await encodeShare(s)).chars;
    } catch (err) {
      assert.equal(err.code, 'share-too-big');
      return Infinity;
    }
  };
  const withMore = (q) => ({ ...set, sections: [...set.sections.slice(0, -1), { ...set.sections.at(-1), questions: [...set.sections.at(-1).questions, q] }] });
  for (let guard = 0; guard < 400; guard++) {
    if (set.sections.at(-1).questions.length === 30) set.sections.push({ name: 'S', questions: [] });
    const next = withMore(question(40));
    if ((await size(next)) > MAX_SHARE_CHARS) break;
    set.sections = next.sections;
  }
  const chars = await size(set);
  assert.ok(chars <= MAX_SHARE_CHARS && chars > MAX_SHARE_CHARS - 200, `the quiz link has ${chars} characters`);
  const longest = { name: 'W'.repeat(20), right: 299, of: 300, points: 1000000 };
  const made = await encodeShare(set, { challenge: longest });
  assert.ok(made.chars > chars, 'the challenge takes some room');
  assert.ok(made.chars <= chars + 150, `and not much: ${made.chars - chars} characters`);
  assert.deepEqual((await decodeShare(made.fragment)).challenge, longest);

  // A quiz just over the cap has no quiz link, but a challenge link that came with it can still be passed on.
  const add = (to, q) => {
    const at = to.sections.findIndex((sec) => sec.questions.length < 30);
    return { ...to, sections: at < 0 ? [...to.sections, { name: 'S', questions: [q] }] : to.sections.map((sec, i) => (i === at ? { ...sec, questions: [...sec.questions, q] } : sec)) };
  };
  let over = set;
  for (let guard = 0; guard < 50 && (await size(over)) <= MAX_SHARE_CHARS; guard++) over = add(over, { question: word(10), options: [word(5), word(5)], correct: 0 });
  await code(encodeShare(over), 'share-too-big');
  const passedOn = await encodeShare(over, { challenge: longest });
  assert.ok(passedOn.chars > MAX_SHARE_CHARS && passedOn.chars <= MAX_SHARE_CHARS + CHALLENGE_ROOM, `${passedOn.chars} characters`);
  assert.deepEqual((await decodeShare(passedOn.fragment)).pkg.set, over);

  // The room is only for the challenge: a much bigger quiz gets neither kind of link.
  let big = over;
  for (let k = 0; k < 6; k++) big = add(big, question(100));
  await code(encodeShare(big), 'share-too-big');
  await code(encodeShare(big, { challenge: longest }), 'share-too-big');
});

test('spelling questions travel in a link with their answer, other spellings, mixed-up letters and translations; one with a clip is left out', async () => {
  const set = {
    v: 1,
    kind: 'quick',
    title: 'Stavelek',
    lang: 'no',
    languages: ['en'],
    sections: [
      {
        name: 'Ord',
        questions: [
          { question: 'Et krydder', type: 'anagram', answer: 'Kardemomme', scramble: 'MOKARDEMEM', translations: { en: { question: 'A spice', answer: 'Cardamom' } } },
          { question: 'Et bær', type: 'gaps', answer: 'Blåbær', accept: ['blaabaer'], image: 'x.png', unveil: 5 },
          { question: 'Hvilken sang?', type: 'spell', answer: 'Yesterday', audio: 'y.mp3', audioStart: 2 },
          { question: 'En by', type: 'spell', answer: 'New York', accept: ['NYC'], seconds: 15, points: 2000 },
        ],
      },
    ],
  };
  assert.deepEqual(validateSet(set), []);
  const { set: text, left } = textOnly(set);
  assert.deepEqual(left, [{ s: 0, i: 1 }, { s: 0, i: 2 }]);
  assert.deepEqual(usedFiles(text), []);
  assert.deepEqual(text.sections[0].questions, [
    { question: 'Et krydder', type: 'anagram', answer: 'Kardemomme', scramble: 'MOKARDEMEM', translations: { en: { question: 'A spice', answer: 'Cardamom' } } },
    { question: 'Et bær', type: 'gaps', answer: 'Blåbær', accept: ['blaabaer'] },
    { question: 'Hvilken sang?', type: 'spell', answer: 'Yesterday' },
    { question: 'En by', type: 'spell', answer: 'New York', accept: ['NYC'], seconds: 15, points: 2000 },
  ]);
  const { fragment } = await encodeShare(set);
  const back = await decodeShare(fragment);
  assert.deepEqual(back.left, left);
  const [{ set: opened }] = packageSets(back.pkg).sets;
  assert.deepEqual(clean(opened), text);
  assert.deepEqual(validateSet(clean(opened)), []);
});
