// A quiz's "link at the end" (`endLink: { url, text? }`): what counts as a web address, how clean() tidies it, that
// it survives a save, an export and a quiz link, and who gets it when (the TV and the phones only once the game is
// over; the host all along).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateSet, endLinkOk, cleanEndLink, MAX_LINK_URL, MAX_LINK_TEXT } from '../lib/validate.js';
import { clean } from '../lib/store-core.js';
import { encodeShare, decodeShare, textOnly } from '../lib/sharelink.js';
import { apply, newGame, COLORS, hostView, displayView, phoneView } from '../lib/game.js';
import { startAlone, stepAlone, aloneView } from '../lib/alone.js';
import { endLinkUrl, endLinkText, shortLink } from '../public/js/ui.js';
import { createStore } from '../store.js';

const LINK = { url: 'https://example.com/sign-up', text: 'Sign up for the next quiz' };
const board = (endLink) => ({ v: 1, title: 'Board', categories: [{ name: 'A', questions: [{ value: 100, question: 'q', answer: 'a' }] }], final: { category: 'F', question: 'fq', answer: 'fa' }, ...(endLink !== undefined && { endLink }) });
const quick = (endLink) => ({ v: 1, kind: 'quick', title: 'Quick', sections: [{ name: 'S', questions: [{ question: 'q', options: ['a', 'b'], correct: 0 }] }], ...(endLink !== undefined && { endLink }) });
const codes = (set) => validateSet(set).map((p) => p.code);

const GOOD = ['https://example.com', 'http://example.com/', 'HTTPS://Example.COM/Path', 'https://sub.example.no:8443/a-b/c?x=1&y=2#top', 'https://example.com/blåbær', 'http://localhost:3000/x', 'https://example.com?x=1'];
const BAD = [
  '',
  ' ',
  'example.com',
  'ftp://example.com',
  'javascript:alert(1)',
  'JavaScript://example.com/%0Aalert(1)',
  'data:text/html,<b>x</b>',
  'https://',
  'https:///path',
  'https://user:pass@example.com',
  'https://user@example.com',
  'https://example.com/a b',
  'https://example.com/\n',
  ' https://example.com',
  'https://example.com/<script>',
  'https://example.com/"x"',
  'https://exa mple.com',
  'https://-example.com',
  'https://example.com:port',
  `https://example.com/${'a'.repeat(MAX_LINK_URL)}`,
];

test('link at the end: only an http(s) address with a plain host name is a link', () => {
  for (const url of GOOD) {
    assert.equal(endLinkOk({ url }), true, url);
    assert.deepEqual(codes(board({ url })), [], url);
    assert.deepEqual(cleanEndLink({ url }), { url }, url);
    assert.ok(/^https?:$/.test(new URL(url).protocol), url); // and the browser reads every one as http or https
  }
  for (const url of BAD) {
    assert.equal(endLinkOk({ url }), false, JSON.stringify(url));
    assert.deepEqual(codes(board({ url })), ['bad-end-link'], JSON.stringify(url));
    assert.deepEqual(codes(quick({ url })), ['bad-end-link'], JSON.stringify(url));
  }
  // No link at all is fine; anything that isn't { url, text? } is not.
  for (const none of [undefined, null]) assert.deepEqual(codes(board(none)), []);
  for (const odd of ['https://example.com', 5, true, [], {}, { text: 'only text' }, { url: 5 }, { url: LINK.url, text: 5 }, { url: LINK.url, text: 'x'.repeat(MAX_LINK_TEXT + 1) }]) {
    assert.deepEqual(codes(board(odd)), ['bad-end-link'], JSON.stringify(odd));
  }
  assert.deepEqual(codes(board({ url: LINK.url, text: 'x'.repeat(MAX_LINK_TEXT) })), []);
  assert.deepEqual(codes(board({ url: LINK.url, text: null })), []);
  assert.deepEqual(codes(board({ url: `https://example.com/${'a'.repeat(MAX_LINK_URL - 20)}` })), []);
});

test('link at the end: clean() keeps a proper link, tidies its text and drops anything else', () => {
  assert.deepEqual(clean(board(LINK)).endLink, LINK);
  assert.deepEqual(clean(quick(LINK)).endLink, LINK);
  assert.deepEqual(clean(board({ url: '  https://example.com/x  ', text: '  Two\n lines\tand  spaces  ', extra: 1 })).endLink, { url: 'https://example.com/x', text: 'Two lines and spaces' });
  assert.deepEqual(clean(board({ url: LINK.url, text: '   ' })).endLink, { url: LINK.url });
  assert.equal(clean(board({ url: LINK.url, text: 'x'.repeat(200) })).endLink.text.length, MAX_LINK_TEXT);
  for (const bad of [...BAD.map((url) => ({ url, text: 'T' })), null, 'https://example.com', [], {}, { text: 'T' }]) {
    const url = bad?.url;
    // Spaces around an address are trimmed away, so those two come out as links.
    if (typeof url === 'string' && url !== url.trim() && endLinkOk({ url: url.trim() })) assert.deepEqual(clean(board(bad)).endLink, { url: url.trim(), text: 'T' });
    else assert.equal('endLink' in clean(board(bad)), false, JSON.stringify(bad));
  }
  // A quiz without a link is saved exactly as before, and a cleaned quiz is always valid on this point.
  assert.equal('endLink' in clean(board()), false);
  assert.deepEqual(Object.keys(clean(board(LINK))), ['v', 'title', 'categories', 'final', 'endLink']);
  assert.deepEqual(codes(clean(board({ url: 'javascript:alert(1)' }))), []);
});

test('link at the end: it survives a save, an export and import, and a quiz link', async () => {
  const store = createStore(mkdtempSync(join(tmpdir(), 'proquiz-endlink-')));
  const id = await store.create(board(LINK));
  assert.deepEqual((await store.get(id)).set.endLink, LINK);
  const pkg = await store.exportPackage(id);
  assert.deepEqual(pkg.set.endLink, LINK);
  const other = createStore(mkdtempSync(join(tmpdir(), 'proquiz-endlink-')));
  const back = await other.importPackage(JSON.parse(JSON.stringify(pkg)));
  assert.deepEqual((await other.get(back.ids[0])).set.endLink, LINK);
  // A hand-made file with a bad link imports without it.
  const hand = await other.importPackage({ proquiz: 1, set: board({ url: 'javascript:alert(1)', text: 'x' }) });
  assert.equal('endLink' in (await other.get(hand.ids[0])).set, false);

  for (const set of [board(LINK), quick(LINK)]) {
    assert.deepEqual(textOnly(set).set.endLink, LINK);
    const { fragment } = await encodeShare(set);
    const got = await decodeShare(fragment);
    assert.deepEqual(got.pkg.set.endLink, LINK);
    assert.deepEqual(validateSet(got.pkg.set), []);
  }
  // A link from a stranger with a bad address: the quiz opens, the link is gone.
  const { fragment } = await encodeShare(quick(LINK));
  assert.ok(fragment);
  const evil = Buffer.from(JSON.stringify({ proquiz: 1, set: quick({ url: 'javascript:alert(1)', text: 'Click' }) })).toString('base64url');
  assert.equal('endLink' in (await decodeShare(`j1.${evil}`)).pkg.set, false);
});

const join2 = (set) => [{ type: 'join', teamId: 'r', name: 'Red', color: COLORS[0] }, { type: 'join', teamId: 'b', name: 'Blue', color: COLORS[1] }].reduce(apply, newGame(set));

test('link at the end: the TV and the phones get it only when the game is over; the host all along', () => {
  for (const set of [board(LINK), quick(LINK)]) {
    const lobby = join2(set);
    const playing = apply(lobby, set.kind === 'quick' ? { type: 'start', seed: 1 } : { type: 'start', picker: 'r' });
    assert.notEqual(playing.phase, 'lobby');
    for (const s of [lobby, playing]) {
      assert.equal('endLink' in displayView(s), false, s.phase);
      assert.equal('endLink' in phoneView(s, 'r'), false, s.phase);
      assert.ok(!JSON.stringify(displayView(s)).includes('example.com'), s.phase);
      assert.ok(!JSON.stringify(phoneView(s, 'r')).includes('example.com'), s.phase);
      assert.deepEqual(hostView(s).endLink, LINK, s.phase);
    }
    const over = { ...playing, phase: 'over', q: null, deadline: null };
    assert.deepEqual(displayView(over).endLink, LINK);
    assert.deepEqual(phoneView(over, 'r').endLink, LINK);
    assert.deepEqual(phoneView(over, 'nobody').endLink, LINK); // a phone that never joined sees the same end
    assert.deepEqual(hostView(over).endLink, LINK);
    // The TV still gets no more of the quiz than before: the link is its own field, not the whole `set`.
    assert.equal('endLink' in displayView(over).set, false);
  }
  // A quiz without one, and a saved game whose quiz has a bad one (an old file edited by hand): nobody gets anything.
  for (const endLink of [undefined, { url: 'javascript:alert(1)', text: 'x' }]) {
    const over = { ...join2(board(endLink)), phase: 'over' };
    for (const v of [displayView(over), phoneView(over, 'r'), hostView(over)]) assert.equal('endLink' in v, false);
  }
});

test('link at the end: a real game reaches it (Quick, and played alone)', () => {
  let s = apply(join2(quick(LINK)), { type: 'start', seed: 1 });
  for (let n = 0; n < 12 && s.phase !== 'over'; n++) s = apply(s, s.phase === 'ready' || s.phase === 'open' ? { type: 'timeout', now: 1e9 * (n + 1) } : { type: 'next', now: 1e9 * (n + 1) });
  assert.equal(s.phase, 'over');
  assert.deepEqual(phoneView(s, 'b').endLink, LINK);
  assert.deepEqual(displayView(s).endLink, LINK);

  let g = startAlone(quick(LINK), { now: 0 });
  assert.equal('endLink' in aloneView(g), false);
  for (let n = 0; n < 12 && !aloneView(g).over; n++) {
    const before = g;
    g = stepAlone(g, { type: 'timeout', now: 1e9 * (n + 1) });
    if (g === before) g = stepAlone(g, { type: 'next', now: 1e9 * (n + 1) });
    if (!aloneView(g).over) assert.equal('endLink' in aloneView(g), false);
  }
  assert.equal(aloneView(g).over, true);
  assert.deepEqual(aloneView(g).endLink, LINK);
});

test('link at the end: the pages only make a link of http(s), and show a short address', () => {
  assert.equal(endLinkUrl(LINK), 'https://example.com/sign-up');
  assert.equal(endLinkUrl({ url: 'http://example.com' }), 'http://example.com/');
  for (const url of ['javascript:alert(1)', 'data:text/html,x', 'ftp://example.com', 'example.com', '', null, undefined, 5]) assert.equal(endLinkUrl({ url }), null, String(url));
  assert.equal(endLinkUrl(null), null);
  assert.equal(shortLink('https://www.example.com/sign-up/?utm=1#top'), 'example.com/sign-up');
  assert.equal(shortLink('https://example.com/'), 'example.com');
  assert.equal(shortLink('http://sub.example.no:8080/a/b'), 'sub.example.no:8080/a/b');
  assert.equal(shortLink('https://example.com/bl%C3%A5b%C3%A6r'), 'example.com/blåbær');
  const long = shortLink(`https://example.com/${'a'.repeat(100)}`);
  assert.equal(Array.from(long).length, 44);
  assert.ok(long.endsWith('…'));
  assert.equal(endLinkText(LINK), LINK.text);
  assert.equal(endLinkText({ url: LINK.url }), 'Find out more');
  assert.equal(endLinkText({ url: LINK.url, text: '  ' }), 'Find out more');
});
