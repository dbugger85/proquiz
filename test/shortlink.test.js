// Short quiz links (lib/shortlink.js, docs/dev/shortlink-plan.md): the codes and what a paste is read as, the
// challenge after the #, including a name a stranger made up, renaming a quiz's files, everything the website
// refuses in a shared quiz (checkShare), and files that aren't what their name says (fileKindOk, audioKind).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  SHARE_CODE_LENGTH,
  SHARE_CODE,
  DAY_MS,
  SHARE_DAYS,
  SHARE_REFRESH_DAYS,
  MAX_SHARE_FILE,
  MAX_SHARE_MEDIA,
  MAX_SHARE_FILES,
  SHARE_BUDGET,
  SHARE_FILE,
  newShareCode,
  normalizeShareCode,
  senderOf,
  shortCodeOf,
  quizAddress,
  playAddress,
  challengeFragment,
  readChallengeFragment,
  shareExpiry,
  shouldRefresh,
  renameFiles,
  shareFileName,
  fileHashOk,
  fileKindOk,
  checkShare,
} from '../lib/shortlink.js';
import { ShareError, WEBSITE, MAX_SET_BYTES, MAX_CHALLENGE_NAME, encodeShare, isShareLink } from '../lib/sharelink.js';
import { CODE_ALPHABET, MAX_ROOM_FILE } from '../lib/room.js';
import { audioKind, imageKind } from '../lib/mime.js';
import { clean, BUILT_IN } from '../lib/store-core.js';
import { usedFiles, validateSet } from '../lib/validate.js';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const refuses = (body, want) => assert.throws(() => checkShare(body), (err) => err instanceof ShareError && err.code === want, `expected ${want}`);
const bytes = (...parts) => Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? [...Buffer.from(p, 'latin1')] : p)));
const n = (ch, ext) => `${ch.repeat(16)}.${ext}`; // a file name of the right shape

// The smallest real starts of every kind of file a quiz may have.
const HEAD = {
  png: bytes([0x89], 'PNG\r\n', [0x1a, 0x0a], [0, 0, 0, 13], 'IHDR'),
  jpg: bytes([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10], 'JFIF', [0]),
  gif: bytes('GIF89a', [1, 0, 1, 0]),
  webp: bytes('RIFF', [0x24, 0, 0, 0], 'WEBPVP8 '),
  svg: bytes('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"></svg>'),
  mp3: bytes([0xff, 0xfb, 0x90, 0x00, 0, 0, 0, 0]),
  m4a: bytes([0, 0, 0, 0x20], 'ftypM4A ', [0, 0, 0, 0]),
  aac: bytes([0xff, 0xf1, 0x50, 0x80, 0x00, 0x1f, 0xfc]),
  ogg: bytes('OggS', [0, 2, 0, 0, 0, 0, 0, 0]),
  wav: bytes('RIFF', [0x24, 0, 0, 0], 'WAVEfmt '),
  webm: bytes([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01]),
};
const HTML = bytes('<!DOCTYPE html><html><script>alert(1)</script></html>');

const board = () => ({
  v: 1,
  title: 'Med bilder',
  cover: n('c', 'jpg'),
  credits: { [n('a', 'png')]: { title: 'A', author: 'Ada', license: 'CC BY 4.0', source: 'openverse', sourceUrl: 'https://openverse.org/image/1' } },
  categories: [
    {
      name: 'Dyr',
      questions: [
        { value: 100, question: 'Hvilket dyr?', answer: 'Rev', image: n('a', 'png'), unveil: 10 },
        { value: 200, question: 'Uten bilde', answer: 'Ja', answerImage: n('b', 'webp') },
        { value: 300, question: 'Hvilken sang?', answer: 'Den', audio: n('d', 'mp3'), audioStart: 2, audioLength: 10 },
      ],
    },
  ],
  round2: { categories: [{ name: 'To', questions: [{ value: 200, question: 'Se her', answer: 'a', image: n('e', 'gif') }] }] },
  final: { category: 'Finale', question: 'Hvem?', answer: 'Hun', image: n('a', 'png'), answerImage: n('f', 'svg') },
});
const mediaFor = (set, size = 1000) => usedFiles(set).map((name) => ({ name, size }));
const spelling = () => ({
  v: 1,
  kind: 'quick',
  title: 'Ord',
  sections: [
    {
      name: 'Ord',
      questions: [
        { question: 'Et krydder', type: 'anagram', answer: 'Kardemomme' },
        { question: 'Et bær', type: 'gaps', answer: 'Blåbær', accept: ['blaabaer'], image: n('a', 'png') },
        { question: 'En by', type: 'spell', answer: 'New York', seconds: 10 },
        { question: 'Vanlig', options: ['a', 'b'], correct: 0, audio: n('b', 'ogg') },
      ],
    },
  ],
});

// ----- constants -----

test('the caps are the ones in the plan', () => {
  assert.equal(SHARE_CODE_LENGTH, 8);
  assert.equal(SHARE_DAYS, 90);
  assert.equal(SHARE_REFRESH_DAYS, 60);
  assert.equal(MAX_SHARE_FILE, MAX_ROOM_FILE);
  assert.equal(MAX_SHARE_MEDIA, 24 * 1024 * 1024);
  assert.equal(MAX_SHARE_FILES, 150);
  assert.equal(SHARE_BUDGET, 4 * 1024 ** 3);
  for (const ext of ['png', 'jpg', 'gif', 'webp', 'svg', 'mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wav', 'webm']) assert.ok(SHARE_FILE.test(n('0', ext)), ext);
  for (const bad of ['0123456789abcdef.jpeg', '0123456789ABCDEF.png', '0123456789abcde.png', '0123456789abcdef0.png', '0123456789abcdef.PNG', '0123456789abcdef.html', '0123456789abcdef.mp4', 'logo-0123456789abcdef.png', '../0123456789abcdef.png', '0123456789abcdef.png\n'])
    assert.ok(!SHARE_FILE.test(bad), bad);
});

// ----- codes -----

test('a new code is 8 symbols from the room alphabet, and random', () => {
  const seen = new Set();
  const used = new Set();
  for (let i = 0; i < 400; i++) {
    const code = newShareCode();
    assert.match(code, SHARE_CODE);
    assert.equal(code.length, 8);
    assert.equal(normalizeShareCode(code), code);
    seen.add(code);
    for (const ch of code) used.add(ch);
  }
  assert.equal(seen.size, 400);
  assert.equal(used.size, CODE_ALPHABET.length); // every symbol turns up
});

test('normalizeShareCode: upper case, spaces and dashes dropped, misreads refused', () => {
  assert.equal(normalizeShareCode('k7m2xq4r'), 'K7M2XQ4R');
  assert.equal(normalizeShareCode(' K7M2-XQ4R '), 'K7M2XQ4R');
  for (const bad of ['', null, undefined, 'K7M2XQ4', 'K7M2XQ4RR', 'K7M2XQ40', 'K7M2XQ4O', 'K7M2XQ41', 'K7M2XQ4I', 'K7M2XQ4!', 12345678, {}]) assert.equal(normalizeShareCode(bad), null, String(bad));
});

test('shortCodeOf: a pasted /q/ or /p/ address or a bare code, whatever the site', async () => {
  const yes = [
    'K7M2XQ4R',
    '  k7m2xq4r\n',
    'https://quiz.primetime.re/q/K7M2XQ4R',
    'https://quiz.primetime.re/p/K7M2XQ4R',
    'http://localhost:8787/q/K7M2XQ4R',
    'https://proquiz.example.workers.dev/q/K7M2XQ4R', // a link from before the website moved
    'quiz.primetime.re/q/K7M2XQ4R',
    'https://another.example/q/k7m2xq4r',
    '/q/K7M2XQ4R',
    '/p/K7M2XQ4R/',
    'https://quiz.primetime.re/p/K7M2XQ4R#c1.12.15.9450.Kari',
    'https://quiz.primetime.re/p/K7M2XQ4R#c1.12.15.9450.Kari%20Nordmann',
    'https://quiz.primetime.re/q/K7M2XQ4R?utm=x',
    'HTTPS://QUIZ.PRIMETIME.RE/Q/K7M2XQ4R',
    'https://quiz.primetime.re/q/K7M2\nXQ4R', // a line break from a chat app
    quizAddress(WEBSITE, 'K7M2XQ4R'),
    playAddress(WEBSITE, 'K7M2XQ4R', { name: 'Kari', right: 1, of: 2, points: 3 }),
  ];
  for (const text of yes) assert.equal(shortCodeOf(text), 'K7M2XQ4R', text);
  const long = `${WEBSITE}/quiz#${(await encodeShare(read('../sets/sample.json'))).fragment}`;
  assert.ok(isShareLink(long));
  const no = [
    '',
    null,
    undefined,
    'hello you', // eight letters with a space in a sentence is not a code
    'K7M2XQ4', // too short
    'K7M2XQ40', // a zero is never in a code
    'https://quiz.primetime.re/q/K7M2XQ40',
    'https://quiz.primetime.re/r/K7M2XQ4R',
    'https://quiz.primetime.re/q/K7M2XQ4R/quiz.json',
    'https://quiz.primetime.re/q/K7M2XQ4RR',
    'https://quiz.primetime.re/x/q/K7M2XQ4R',
    'https://quiz.primetime.re/quiz',
    'q/K7M2XQ4R',
    long,
    long.slice(long.indexOf('#') + 1),
    `https://x.example/q/K7M2XQ4R#${'a'.repeat(3000)}`,
  ];
  for (const text of no) assert.equal(shortCodeOf(text), null, String(text).slice(0, 80));
});

test('quizAddress and playAddress', () => {
  assert.equal(quizAddress(WEBSITE, 'K7M2XQ4R'), 'https://quiz.primetime.re/q/K7M2XQ4R');
  assert.equal(quizAddress('http://localhost:8787/', 'K7M2XQ4R'), 'http://localhost:8787/q/K7M2XQ4R');
  assert.equal(quizAddress('', 'K7M2XQ4R'), '/q/K7M2XQ4R');
  assert.equal(playAddress(WEBSITE, 'K7M2XQ4R'), 'https://quiz.primetime.re/p/K7M2XQ4R');
  assert.equal(playAddress('', 'K7M2XQ4R', null), '/p/K7M2XQ4R');
  assert.equal(playAddress(WEBSITE, 'K7M2XQ4R', { name: 'Kari', right: 12, of: 15, points: 9450 }), 'https://quiz.primetime.re/p/K7M2XQ4R#c1.12.15.9450.Kari');
  assert.equal(playAddress(WEBSITE, 'K7M2XQ4R', { name: 'Kari', right: 16, of: 15, points: 1 }), 'https://quiz.primetime.re/p/K7M2XQ4R'); // not a real score: no challenge
});

// ----- the challenge -----

test('a challenge goes into the part after the # and comes back', () => {
  const c = { name: 'Kari', right: 12, of: 15, points: 9450 };
  assert.equal(challengeFragment(c), 'c1.12.15.9450.Kari');
  assert.deepEqual(readChallengeFragment('c1.12.15.9450.Kari'), c);
  assert.deepEqual(readChallengeFragment('#c1.12.15.9450.Kari'), c);
  for (const name of ['', 'Kari Nordmann', 'Åse & Øyvind', 'a.b.c', '100%', '#1', 'Ola/Kari?', '👩‍🚀 Li', '李小龍', 'x'.repeat(MAX_CHALLENGE_NAME)]) {
    const dare = { name, right: 0, of: 300, points: 1000000 };
    const fragment = challengeFragment(dare);
    assert.match(fragment, /^c1\.0\.300\.1000000\.[A-Za-z0-9%_.!~*'()-]*$/, name); // nothing a link would break on
    assert.deepEqual(readChallengeFragment(fragment), dare, name);
    assert.deepEqual(readChallengeFragment(`#${fragment}`), dare, name);
  }
  assert.deepEqual(readChallengeFragment('c1.1.2.3'), { name: '', right: 1, of: 2, points: 3 }); // the name may be missing
  assert.deepEqual(readChallengeFragment('c1.1.2.3.'), { name: '', right: 1, of: 2, points: 3 });
});

test('a challenge that is not a real score makes no fragment, and none is read', () => {
  for (const bad of [null, undefined, 'x', [], {}, { name: 'A', right: 3, of: 2, points: 1 }, { name: 'A', right: 1, of: 0, points: 1 }, { name: 'A', right: 1, of: 2, points: -1 }, { name: 'A', right: 1.5, of: 2, points: 1 }, { name: 'A', right: 1, of: 301, points: 1 }, { name: 'A', right: 1, of: 2, points: 1000001 }])
    assert.equal(challengeFragment(bad), null, JSON.stringify(bad));
  const no = [
    '',
    null,
    undefined,
    '#',
    'c1',
    'c1.1.2',
    'c1.3.2.1.A', // more right than questions
    'c1.1.0.1.A',
    'c1.1.301.1.A',
    'c1.1.2.1000001.A',
    'c1.-1.2.1.A',
    'c1.1.2.1e3.A',
    'c1.1.5.2.1.A'.replace('1.5', '1,5'),
    'c1. 1.2.3.A',
    'c2.1.2.3.A', // a newer kind of challenge
    'c0.1.2.3.A',
    'C1.1.2.3.A',
    'd1.1.2.3.A',
    'c1.1.2.3.%', // a broken % code
    'c1.1.2.3.%E0%A4%A',
    'c1.1.2.3.%C3%28',
    `c1.1.2.3.${'a'.repeat(500)}`,
    'd1.eJyrVkrLz1eyUkpKLFKqBQAdegQ0',
  ];
  for (const text of no) assert.equal(readChallengeFragment(text), null, String(text).slice(0, 60));
});

test("a stranger's name in a challenge comes out as one short line of plain text", () => {
  const read = (name) => readChallengeFragment(`c1.1.2.3.${name}`);
  // Markup stays text (the page shows it with textContent); it is only cut to the name's length.
  assert.equal(read(encodeURIComponent('<b>Kari</b>')).name, '<b>Kari</b>');
  assert.equal(read('<b>Kari</b>').name, '<b>Kari</b>'); // typed into the address by hand, not encoded
  assert.equal(read(encodeURIComponent('<img src=x onerror=alert(1)>')).name, '<img src=x onerror=a');
  assert.equal(read(encodeURIComponent('<script>alert(1)</script>')).name.length, MAX_CHALLENGE_NAME);
  // Line breaks, control characters and direction marks are gone.
  assert.equal(read('Kari%0A%0DNordmann').name, 'Kari Nordmann');
  assert.equal(read('Ka%00ri%1B%7F').name, 'Kari');
  assert.equal(read(encodeURIComponent('‮irаK⁦')).name, 'irаK');
  assert.equal(read('%20%20%20').name, '');
  // Long names are cut by whole characters.
  const long = read(encodeURIComponent('😀'.repeat(30)));
  assert.equal(Array.from(long.name).length, MAX_CHALLENGE_NAME);
  assert.equal(read(encodeURIComponent('😀'.repeat(50))), null); // far longer than any real link: not read at all
  // Dots and further "fields" belong to the name.
  assert.deepEqual(read('a.9.9.9'), { name: 'a.9.9.9', right: 1, of: 2, points: 3 });
  // Half a character (a lone surrogate) can't break making a link.
  assert.equal(challengeFragment({ name: 'Ka\ud83dri', right: 1, of: 2, points: 3 }), 'c1.1.2.3.Kari');
  // A name that isn't text counts as empty.
  assert.equal(challengeFragment({ name: { toString: () => '<b>' }, right: 1, of: 2, points: 3 }), 'c1.1.2.3.');
});

// ----- lifetime -----

test('senderOf: an IPv4 address is one sender, an IPv6 address counts as its network', () => {
  assert.equal(senderOf('203.0.113.7'), '203.0.113.7');
  assert.equal(senderOf(' 203.0.113.7 '), '203.0.113.7');
  assert.equal(senderOf('::ffff:203.0.113.7'), '203.0.113.7', 'an IPv4 address written as IPv6');
  // Every address of one home network (the first 64 bits) is the same sender, however it is written.
  const home = senderOf('2001:db8:85a3:1:1111:2222:3333:4444');
  assert.equal(home, '2001:db8:85a3:1::/64');
  assert.equal(senderOf('2001:0DB8:85A3:0001::9'), home);
  assert.equal(senderOf('2001:db8:85a3:1:ffff:ffff:ffff:ffff'), home);
  assert.notEqual(senderOf('2001:db8:85a3:2::9'), home, 'the network next door is somebody else');
  assert.equal(senderOf('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(senderOf('::1'), '0:0:0:0::/64');
  assert.equal(senderOf('fe80::1:2:3:4:5'), 'fe80:0:0:1::/64');
  assert.equal(senderOf(''), '');
  assert.equal(senderOf(null), '');
  assert.equal(senderOf(undefined), '');
});

test('a shared quiz lives 90 days, and an open pushes the end out only in the last 60', () => {
  const now = Date.UTC(2026, 11, 11);
  const expires = shareExpiry(now);
  assert.equal(expires, now + 90 * DAY_MS);
  assert.equal(shouldRefresh(expires, now), false); // just made
  assert.equal(shouldRefresh(expires, now + 29 * DAY_MS), false);
  assert.equal(shouldRefresh(expires, now + 30 * DAY_MS), false); // exactly 60 days left
  assert.equal(shouldRefresh(expires, now + 30 * DAY_MS + 1), true);
  assert.equal(shouldRefresh(expires, now + 89 * DAY_MS), true);
  // A short life for the tests keeps the same share.
  assert.equal(shareExpiry(now, 9000), now + 9000);
  assert.equal(shouldRefresh(now + 9000, now + 2999, 9000), false);
  assert.equal(shouldRefresh(now + 9000, now + 3001, 9000), true);
});

// ----- renaming files -----

test('renameFiles: every place a file is named follows, and the quiz itself is untouched', () => {
  const set = { ...board(), cover: 'cover.JPG' };
  set.categories[0].questions[0].image = 'rev.png';
  set.categories[0].questions[1].answerImage = 'svar.webp';
  set.categories[0].questions[2].audio = 'sang.mp3';
  set.round2.categories[0].questions[0].image = 'to.gif';
  set.final.image = 'rev.png';
  set.final.answerImage = 'slutt.svg';
  set.credits = { 'rev.png': { title: 'Rev', author: 'Ada' }, 'sang.mp3': { title: 'Sang', author: 'Band' }, 'unused.png': { title: 'x' } };
  const before = structuredClone(set);
  const map = { 'cover.JPG': n('c', 'jpg'), 'rev.png': n('a', 'png'), 'svar.webp': n('b', 'webp'), 'sang.mp3': n('d', 'mp3'), 'to.gif': n('e', 'gif'), 'slutt.svg': n('f', 'svg') };
  const out = renameFiles(set, map);
  assert.deepEqual(set, before);
  assert.equal(out.cover, n('c', 'jpg'));
  assert.equal(out.categories[0].questions[0].image, n('a', 'png'));
  assert.equal(out.categories[0].questions[0].unveil, 10);
  assert.equal(out.categories[0].questions[1].answerImage, n('b', 'webp'));
  assert.equal(out.categories[0].questions[2].audio, n('d', 'mp3'));
  assert.equal(out.categories[0].questions[2].audioStart, 2);
  assert.equal(out.round2.categories[0].questions[0].image, n('e', 'gif'));
  assert.equal(out.final.image, n('a', 'png'));
  assert.equal(out.final.answerImage, n('f', 'svg'));
  assert.deepEqual(Object.keys(out.credits), [n('a', 'png'), n('d', 'mp3'), 'unused.png']);
  assert.deepEqual(out.credits[n('a', 'png')], { title: 'Rev', author: 'Ada' });
  assert.deepEqual(usedFiles(out).sort(), Object.values(map).sort());
  assert.deepEqual(renameFiles(set, new Map(Object.entries(map))), out); // a Map works too
  // The same again changes nothing, and a quiz that names no files comes back equal.
  assert.deepEqual(renameFiles(out, map), out);
  assert.deepEqual(renameFiles(set, {}), set);
  assert.deepEqual(renameFiles(set), set);
});

test('renameFiles: a Quick quiz, two files that become one, and odd input', () => {
  const quick = { v: 1, kind: 'quick', title: 'Q', cover: 'a.png', credits: { 'a.png': { title: 'first' }, 'b.png': { title: 'second' } }, sections: [{ name: 'S', questions: [{ question: 'q', options: ['a', 'b'], correct: 0, image: 'a.png', audio: 'c.ogg' }, { question: 'q', options: ['a', 'b'], correct: 1, image: 'b.png' }, null] }, null] };
  const out = renameFiles(quick, { 'a.png': n('1', 'png'), 'b.png': n('1', 'png'), 'c.ogg': n('2', 'ogg') });
  assert.equal(out.cover, n('1', 'png'));
  assert.equal(out.sections[0].questions[0].image, n('1', 'png'));
  assert.equal(out.sections[0].questions[0].audio, n('2', 'ogg'));
  assert.equal(out.sections[0].questions[1].image, n('1', 'png'));
  assert.equal(out.sections[0].questions[2], null);
  assert.equal(out.sections[1], null);
  assert.deepEqual(out.credits, { [n('1', 'png')]: { title: 'first' } });
  // Names that only look like object keys are not looked up in the wrong place.
  assert.equal(renameFiles({ categories: [], cover: 'constructor' }, {}).cover, 'constructor');
  assert.equal(renameFiles({ categories: [], cover: 'toString' }, {}).cover, 'toString');
  assert.equal(renameFiles({ categories: [], cover: 5 }, { 5: 'x.png' }).cover, 5);
  assert.equal(renameFiles(null, {}), null);
  // Every sample survives an empty rename exactly.
  for (const id of BUILT_IN) assert.deepEqual(renameFiles(read(`../sets/${id}.json`), {}), read(`../sets/${id}.json`), id);
});

// ----- names and bytes -----

test('shareFileName and fileHashOk: a file is named by its content', async () => {
  const name = await shareFileName(HEAD.png, 'png');
  assert.equal(name, `${createHash('sha256').update(HEAD.png).digest('hex').slice(0, 16)}.png`);
  assert.match(name, SHARE_FILE);
  assert.equal(await shareFileName(HEAD.jpg, '.JPEG'), `${createHash('sha256').update(HEAD.jpg).digest('hex').slice(0, 16)}.jpg`);
  assert.equal(await shareFileName(HEAD.png.buffer, 'png'), name); // an ArrayBuffer works too
  assert.equal(await fileHashOk(name, HEAD.png), true);
  assert.equal(await fileHashOk(name, HEAD.gif), false);
  assert.equal(await fileHashOk(name.replace('.png', '.gif'), HEAD.png), true); // the hash is right; the kind is fileKindOk's job
  assert.equal(await fileHashOk(n('0', 'png'), HEAD.png), false);
  assert.equal(await fileHashOk('picture.png', HEAD.png), false);
  assert.equal(await fileHashOk(null, HEAD.png), false);
});

test('audioKind: what a clip really is', () => {
  for (const kind of ['mp3', 'm4a', 'aac', 'ogg', 'wav', 'webm']) assert.equal(audioKind(HEAD[kind]), kind, kind);
  for (const kind of ['png', 'jpg', 'gif', 'webp', 'svg']) {
    assert.equal(audioKind(HEAD[kind]), null, kind);
    assert.equal(imageKind(HEAD[kind]), kind, kind);
  }
  for (const kind of ['mp3', 'm4a', 'aac', 'ogg', 'wav', 'webm']) assert.equal(imageKind(HEAD[kind]), null, kind);
  assert.equal(audioKind(HTML), null);
  assert.equal(audioKind(new Uint8Array(0)), null);
  assert.equal(audioKind(new Uint8Array(64)), null);
  assert.equal(audioKind(bytes('RIFF', [0, 0, 0, 0], 'AVI LIST')), null);
  assert.equal(audioKind(bytes([0xff, 0xff, 0xff, 0xff])), null); // sync bits but no real layer or version
  // An ID3 tag first: the frame behind it decides; a tag alone, or one longer than the bytes, counts as MP3.
  const tag = (size, ...rest) => bytes('ID3', [4, 0, 0, 0, 0, size >> 7, size & 0x7f], new Array(size).fill(0), ...rest);
  assert.equal(audioKind(tag(0, HEAD.mp3)), 'mp3');
  assert.equal(audioKind(tag(300, [...HEAD.mp3])), 'mp3');
  assert.equal(audioKind(tag(300, [...HEAD.aac])), 'aac');
  assert.equal(audioKind(tag(0)), 'mp3');
  assert.equal(audioKind(bytes('ID3', [4, 0, 0, 0x7f, 0x7f, 0x7f, 0x7f])), 'mp3');
  assert.equal(audioKind(bytes('ID3', [4])), 'mp3');
  assert.equal(audioKind(Buffer.from(HEAD.ogg)), 'ogg'); // a Node Buffer too
});

test('fileKindOk: the bytes must be what the name says', () => {
  for (const [kind, head] of Object.entries(HEAD)) assert.equal(fileKindOk(n('a', kind), head), true, kind);
  assert.equal(fileKindOk(n('a', 'oga'), HEAD.ogg), true);
  assert.equal(fileKindOk(n('a', 'opus'), HEAD.ogg), true);
  // A page of HTML called .jpg (or anything else) is refused.
  for (const ext of ['jpg', 'png', 'gif', 'webp', 'svg', 'mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wav', 'webm']) assert.equal(fileKindOk(n('a', ext), HTML), false, ext);
  assert.equal(fileKindOk(n('a', 'svg'), bytes('<html><svg></svg></html>')), false);
  // One real kind under another kind's name is refused too.
  for (const [kind, head] of Object.entries(HEAD)) for (const ext of Object.keys(HEAD)) if (ext !== kind) assert.equal(fileKindOk(n('a', ext), head), false, `${kind} as .${ext}`);
  // Only a shared file's name counts, and never nothing.
  assert.equal(fileKindOk('picture.png', HEAD.png), false);
  assert.equal(fileKindOk(n('a', 'jpeg'), HEAD.jpg), false);
  assert.equal(fileKindOk(n('a', 'png'), new Uint8Array(0)), false);
  assert.equal(fileKindOk(n('a', 'png'), null), false);
  assert.equal(fileKindOk(null, HEAD.png), false);
});

// ----- checkShare -----

test('checkShare: a board quiz with its files comes back cleaned', () => {
  const set = { ...board(), junk: 'x' };
  const media = mediaFor(clean(set), 1234).reverse().map((m) => ({ ...m, extra: 'dropped' }));
  const out = checkShare({ proquiz: 1, set, media });
  assert.deepEqual(out.set, clean(board()));
  assert.equal(out.set.junk, undefined);
  assert.deepEqual(out.left, []);
  assert.deepEqual(out.media, usedFiles(out.set).sort().map((name) => ({ name, size: 1234 })));
  assert.equal(out.media.length, 6);
  assert.equal(out.mediaBytes, 6 * 1234);
  assert.equal(out.setBytes, Buffer.byteLength(JSON.stringify(out.set)));
  assert.ok(out.set.credits[n('a', 'png')]);
  assert.deepEqual(checkShare({ set, media }).set, out.set); // without the format number
});

test('checkShare: a quiz without files, with the list of questions that lost one', () => {
  const sample = read('../sets/quick-sample.json');
  const text = JSON.parse(JSON.stringify(sample));
  delete text.cover;
  delete text.credits;
  for (const sec of text.sections) for (const q of sec.questions) for (const k of ['image', 'answerImage', 'audio', 'audioStart', 'audioLength', 'unveil', 'unveilStyle']) delete q[k];
  const out = checkShare({ proquiz: 1, set: text, left: [{ s: 0, i: 2 }, { s: 99999, i: 0 }, 'x', { r: 1, c: 0, i: 0 }], media: [] });
  assert.deepEqual(out.left, [{ s: 0, i: 2 }]);
  assert.deepEqual(out.media, []);
  assert.equal(out.mediaBytes, 0);
  assert.deepEqual(checkShare({ set: text }).media, []); // no list at all is an empty one
  assert.deepEqual(checkShare({ set: text, media: null, left: 'x' }).left, []);
});

test('checkShare: "Only for playing" is kept only as `true`, and only for a quiz that can be played alone', () => {
  const sample = read('../sets/quick-sample.json');
  const text = JSON.parse(JSON.stringify(sample));
  delete text.cover;
  delete text.credits;
  for (const sec of text.sections) for (const q of sec.questions) for (const k of ['image', 'answerImage', 'audio', 'audioStart', 'audioLength', 'unveil', 'unveilStyle']) delete q[k];
  assert.equal(checkShare({ set: text, playOnly: true }).playOnly, true);
  assert.equal(checkShare({ set: text }).playOnly, false); // not asked for: a share as always
  for (const odd of [false, 'true', 1, 'yes', {}, null]) assert.equal(checkShare({ set: text, playOnly: odd }).playOnly, false, String(odd));
  // A board quiz has no play page, so a play-only link to it would open nothing.
  assert.equal(checkShare({ set: board(), media: mediaFor(clean(board()), 10), playOnly: true }).playOnly, false);
  // … and neither has a Quick quiz whose every question was left out.
  const all = text.sections.flatMap((sec, s) => sec.questions.map((q, i) => ({ s, i })));
  assert.equal(checkShare({ set: text, left: all, playOnly: true }).playOnly, false);
});

test('checkShare: a spelling quiz with a picture and a clip passes', () => {
  const set = spelling();
  assert.deepEqual(validateSet(clean(set)), []);
  const out = checkShare({ proquiz: 1, set, media: [{ name: n('b', 'ogg'), size: 5 }, { name: n('a', 'png'), size: 7 }] });
  assert.deepEqual(out.set, clean(set));
  assert.deepEqual(out.set.sections[0].questions.map((q) => q.type ?? 'choice'), ['anagram', 'gaps', 'spell', 'choice']);
  assert.equal(out.set.sections[0].questions[1].answer, 'Blåbær');
  assert.deepEqual(out.media, [{ name: n('a', 'png'), size: 7 }, { name: n('b', 'ogg'), size: 5 }]);
  assert.equal(out.mediaBytes, 12);
});

test('checkShare refuses what is not a quiz', () => {
  for (const body of [null, undefined, 'quiz', 5, [], {}, { set: null }, { set: 'x' }, { set: [] }, { set: { title: 'No questions' } }, { proquiz: 1 }, { proquiz: 1, sets: [{ set: board() }] }]) refuses(body, 'not-a-quiz');
  for (const proquiz of [0, -1, 1.5, '1', null, {}]) refuses({ proquiz, set: board(), media: mediaFor(board()) }, 'not-a-quiz');
  refuses({ proquiz: 2, set: board(), media: mediaFor(board()) }, 'share-too-new');
  refuses({ proquiz: 999, set: {} }, 'share-too-new');
});

test('checkShare refuses a quiz the editor would list problems for', () => {
  const each = (change) => {
    const set = board();
    change(set);
    refuses({ proquiz: 1, set, media: mediaFor(clean(set)) }, 'share-has-problems');
  };
  each((s) => (s.title = ''));
  each((s) => (s.categories[0].questions[0].answer = ''));
  each((s) => (s.categories[0].name = ' '));
  each((s) => (s.categories = []));
  each((s) => (s.final.answer = ''));
  each((s) => (s.categories[0].questions[0].image = 'not a picture.exe'));
  each((s) => (s.categories[0].questions[2].audio = n('d', 'png'))); // a picture where a clip belongs
  const quick = spelling();
  quick.sections[0].questions[0].answer = 'aaaa'; // can't be mixed up
  refuses({ set: quick, media: mediaFor(clean(quick)) }, 'share-has-problems');
  const empty = spelling();
  empty.sections[0].questions[3].options = ['a'];
  refuses({ set: empty, media: mediaFor(clean(empty)) }, 'share-has-problems');
  refuses({ set: { kind: 'quick', title: 'x', sections: [] } }, 'share-has-problems');
});

test('checkShare refuses a media list that is not exactly the quiz’s files', () => {
  const set = board();
  const good = mediaFor(set);
  assert.equal(good.length, 6);
  const bad = (media) => refuses({ proquiz: 1, set, media }, 'share-bad-media');
  bad(undefined);
  bad([]);
  bad('files');
  bad({ [good[0].name]: 1000 });
  bad(good.slice(1)); // one missing
  bad([...good, { name: n('9', 'png'), size: 10 }]); // one the quiz doesn't name: no free file hosting
  bad([...good.slice(1), { name: n('9', 'png'), size: 10 }]); // the right number, the wrong file
  bad([...good, good[0]]); // twice
  bad([...good.slice(1), good[1]]);
  bad([...good.slice(1), null]);
  bad([...good.slice(1), good[0].name]);
  bad([...good.slice(1), { name: good[0].name }]);
  for (const size of [0, -5, 1.5, '1000', null, NaN, Infinity]) bad([...good.slice(1), { name: good[0].name, size }]);
  bad([...good.slice(1), { name: good[0].name.toUpperCase(), size: 10 }]);
  // A quiz whose own file names aren't content names (straight from the editor, not renamed) is refused.
  for (const name of ['fox.png', 'ABCDEF0123456789.png', n('a', 'jpeg'), `logo-${n('a', 'png')}`]) {
    const own = board();
    own.categories[0].questions[0].image = name;
    own.final.image = name;
    assert.deepEqual(validateSet(clean(own)), [], name);
    refuses({ set: own, media: mediaFor(clean(own)) }, 'share-bad-media');
  }
  // A text-only quiz may not bring files.
  refuses({ set: read('../sets/quick-sample.json'), media: [] }, 'share-bad-media'); // the sample names files that aren't sent
  const text = spelling();
  delete text.sections[0].questions[1].image;
  delete text.sections[0].questions[3].audio;
  refuses({ set: text, media: [{ name: n('a', 'png'), size: 10 }] }, 'share-bad-media');
});

test('checkShare refuses what is too big', () => {
  const set = board();
  const good = mediaFor(set);
  const big = (body) => refuses(body, 'share-too-big');
  // One file over the cap, by one byte; exactly the cap is fine.
  big({ set, media: [{ ...good[0], size: MAX_SHARE_FILE + 1 }, ...good.slice(1)] });
  assert.equal(checkShare({ set, media: [{ ...good[0], size: MAX_SHARE_FILE }, ...good.slice(1)] }).mediaBytes, MAX_SHARE_FILE + 5000);
  // All of them together: 6 files of 4 MB are exactly 24 MB, one byte more is too much.
  const four = good.map((m) => ({ ...m, size: MAX_SHARE_MEDIA / 6 }));
  assert.equal(checkShare({ set, media: four }).mediaBytes, MAX_SHARE_MEDIA);
  big({ set, media: [{ ...four[0], size: four[0].size + 1 }, ...four.slice(1)] });
  big({ set, media: [{ ...good[0], size: Number.MAX_SAFE_INTEGER }, ...good.slice(1)] });
  // Too many files in the list (a quiz can name more than 150: a Quick quiz has room for 300 questions).
  const hexName = (i, ext) => `${i.toString(16).padStart(16, '0')}.${ext}`;
  const many = (count) => ({
    v: 1,
    kind: 'quick',
    title: 'Mange',
    sections: Array.from({ length: Math.ceil(count / 30) }, (_, s) => ({
      name: `Del ${s + 1}`,
      questions: Array.from({ length: Math.min(30, count - s * 30) }, (_, i) => ({ question: 'q', options: ['a', 'b'], correct: 0, image: hexName(s * 30 + i, 'png') })),
    })),
  });
  assert.equal(checkShare({ set: many(MAX_SHARE_FILES), media: mediaFor(many(MAX_SHARE_FILES), 10) }).media.length, MAX_SHARE_FILES);
  big({ set: many(MAX_SHARE_FILES + 1), media: mediaFor(many(MAX_SHARE_FILES + 1), 10) });
  // The quiz's own text over the cap (counted in bytes, after tidying).
  const fat = { v: 1, kind: 'quick', title: 'Stor', sections: Array.from({ length: 10 }, (_, s) => ({ name: `Del ${s}`, questions: Array.from({ length: 30 }, () => ({ question: 'æ'.repeat(1100), options: ['a', 'b'], correct: 0 })) })) };
  assert.ok(JSON.stringify(clean(fat)).length < MAX_SET_BYTES); // under the cap in letters, over it in bytes
  assert.ok(Buffer.byteLength(JSON.stringify(clean(fat))) > MAX_SET_BYTES);
  big({ proquiz: 1, set: fat, media: [] });
});

test('checkShare: every sample quiz passes once its files have content names', async () => {
  for (const id of BUILT_IN) {
    const set = read(`../sets/${id}.json`);
    const map = {};
    for (const name of usedFiles(set)) map[name] = await shareFileName(new TextEncoder().encode(name), name.slice(name.lastIndexOf('.') + 1));
    const renamed = renameFiles(set, map);
    const out = checkShare({ proquiz: 1, set: renamed, media: mediaFor(renamed, 2048) });
    assert.deepEqual(out.set, clean(renamed), id);
    assert.equal(out.media.length, usedFiles(set).length, id);
    assert.deepEqual(validateSet(out.set), [], id);
    // Renaming loses nothing: back again is the sample.
    assert.deepEqual(clean(renameFiles(renamed, Object.fromEntries(Object.entries(map).map(([a, b]) => [b, a])))), clean(set), id);
  }
});
