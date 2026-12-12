// The website version against `wrangler dev` (docs/dev/web-plan.md §7): the routes and headers, and rooms over the
// WebSocket as the host page, the TV and phones use them. Not part of `npm test` (wrangler is slow to start):
// `npm run test:web` (test/web.test.mjs, so the `*.test.js` glob leaves it out). Rooms close 3 s after the host leaves here (ROOM_IDLE_MS), so that can be tested too.
// Short quiz links (docs/dev/shortlink-plan.md) are at the end: a shared quiz lives 6 s here (SHARE_TTL_MS), one
// sender may make 3 an hour (SHARE_PER_HOUR; the tests name their sender in `CF-Connecting-IP`, which wrangler dev
// passes on and Cloudflare itself sets on the real website), and the shelf holds 6 MiB (SHARE_BUDGET_BYTES).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { startWebDev } from './web-dev.mjs';
import { startFakeUpstream, FAKE_PORT, TINY_PNG, uuid, OPENVERSE, SONGS } from './fake-upstream.mjs';
import { newKey, codeFor, ROOM_CODE, MAX_ROOM_FILE } from '../lib/room.js';
import { COLORS } from '../lib/game.js';
import { MAX_SET_BYTES } from '../lib/hub.js';
import { MAX_LOGO } from '../lib/brand-core.js';
import { CSP } from '../web/headers.js';
import { WEBSITE } from '../lib/sharelink.js';
import { SHARE_CODE, MAX_SHARE_FILE, shareFileName, renameFiles } from '../lib/shortlink.js';
import { clean } from '../lib/store-core.js';
import { usedFiles, validateSet } from '../lib/validate.js';
import { FORMAT_VERSION } from '../lib/fileformat.js';

const IDLE_MS = 3000;
const MEDIA_CAP = 200 * 1024; // the room's cap for all files together, small here (48 MB in web/room.js)
let dev;
let base;
const SHARE_TTL = 6000;
const SHARE_PER_HOUR = 3;
const SHARE_BUDGET = 6 * 1024 * 1024; // half of it takes only quizzes without files (web/shelf.js)
const SHARE_ADMIN = 'dev-admin-password';
const SCORES_PER_HOUR = 14; // scores one sender may send to one quiz in an hour (120 on the site, web/share.js)
const SCORES_MAX = 5; // rows a top list keeps (500 on the site)
let fake; // the pretend Openverse, Wikimedia and Deezer (test/fake-upstream.mjs) the Worker is pointed at
before(async () => {
  fake = await startFakeUpstream({ port: FAKE_PORT });
  dev = await startWebDev({ vars: { ROOM_IDLE_MS: IDLE_MS, ROOM_MEDIA_BYTES: MEDIA_CAP, UPSTREAM: fake.base, SHARE_TTL_MS: SHARE_TTL, SHARE_PER_HOUR, SHARE_BUDGET_BYTES: SHARE_BUDGET, SHARE_ADMIN, SCORES_PER_HOUR, SCORES_MAX } });
  base = dev.base;
});
after(async () => {
  if (process.env.WEBLOG) console.error(dev.log().split('\n').filter((l) => /rror|✘|at |PUT/.test(l)).slice(-40).join('\n'));
  await dev?.stop();
  await fake?.stop();
});

const quickSample = JSON.parse(readFileSync(new URL('../sets/quick-sample.json', import.meta.url), 'utf8'));

// A fresh room: the key the host's browser would make, and the code everyone else types.
async function newRoom() {
  const key = newKey();
  return { key, code: await codeFor(key) };
}

// A page's end of the socket: remembers every message, answers the room's keep-alive like net.js does, and can
// wait for a message.
async function client(code) {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/r/${code}/ws`);
  const msgs = [];
  const closed = new Promise((r) => (ws.onclose = (e) => r({ code: e.code, reason: e.reason })));
  ws.onmessage = (e) => {
    if (e.data === '{"type":"ping"}') return ws.send('{"type":"pong"}');
    msgs.push(JSON.parse(e.data));
  };
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('could not connect'));
  });
  return {
    ws,
    msgs,
    closed,
    send: (m) => ws.send(JSON.stringify(m)),
    async wait(check, ms = 3000) {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        const found = msgs.find(check);
        if (found) return found;
        await new Promise((r) => setTimeout(r, 20));
      }
      throw new Error(`no such message within ${ms} ms; got ${msgs.map((m) => m.type + (m.code ? `:${m.code}` : '')).join(', ')}`);
    },
    last: (type) => msgs.filter((m) => m.type === type).at(-1),
    close: () => ws.close(),
  };
}

const host = async (room) => {
  const c = await client(room.code);
  c.send({ type: 'hello', role: 'host', key: room.key });
  await c.wait((m) => m.type === 'welcome');
  return c;
};
const phone = async (room, name, n = 0) => {
  const c = await client(room.code);
  c.send({ type: 'hello', role: 'phone' });
  await c.wait((m) => m.type === 'welcome');
  if (name) {
    c.send({ type: 'join', name, color: COLORS[n] });
    await c.wait((m) => m.type === 'joined');
  }
  return c;
};
const tv = async (room) => {
  const c = await client(room.code);
  c.send({ type: 'hello', role: 'display' });
  await c.wait((m) => m.type === 'state');
  return c;
};

const get = (path, init) => fetch(base + path, { redirect: 'manual', ...init });

test('pages: the front page, the host and TV pages, and a room’s phone and TV pages', async () => {
  const home = await get('/');
  assert.equal(home.status, 200);
  assert.match(await home.text(), /js\/home\.js/);
  const hostPage = await (await get('/host')).text();
  assert.match(hostPage, /js\/host\.js/);
  assert.match(hostPage, /<meta name="proquiz" content="hosted">/); // so the page knows it is the website version
  assert.match(await (await get('/display')).text(), /js\/display\.js/);
  // The "You got a quiz" page (a quiz link is /quiz#<the quiz>): a plain static page, with words for a chat preview.
  const quizPage = await get('/quiz');
  assert.equal(quizPage.status, 200);
  const quizHtml = await quizPage.text();
  assert.match(quizHtml, /js\/quiz\.js/);
  assert.match(quizHtml, /<meta property="og:title" content="A quiz for ProQuiz">/);
  // The play-alone page (/play#<the quiz>): static too, stamped as the website version.
  const playHtml = await (await get('/play')).text();
  assert.match(playHtml, /js\/play\.js/);
  assert.match(playHtml, /<meta name="proquiz" content="hosted">/);
  assert.match(playHtml, /<meta property="og:title" content="A quiz challenge on ProQuiz">/);
  assert.equal((await get('/lib/alone.js')).status, 200);
  const join = await get('/r/ABCDEF');
  assert.equal(join.status, 200);
  assert.match(await join.text(), /js\/phone\.js/);
  assert.match(await (await get('/r/ABCDEF/display')).text(), /js\/display\.js/);
  assert.match(await (await get('/r/ABCDEF/display?embedded')).text(), /js\/display\.js/);
  // The pages needn't be reachable under their file names (the Worker's assets drop .html).
  assert.equal((await get('/join.html')).status, 307);
});

test('installing as an app: every page links the manifest, and the manifest, icons, service worker and offline page are there', async () => {
  for (const path of ['/', '/host', '/editor', '/play', '/quiz', '/display']) {
    const html = await (await get(path)).text();
    assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest">/, path);
    assert.match(html, /<script type="module" src="\/js\/install\.js"><\/script>/, path);
  }
  const manifest = await (await get('/manifest.webmanifest')).json();
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.display, 'standalone');
  for (const icon of manifest.icons) {
    const r = await get(icon.src);
    assert.equal(r.status, 200, icon.src);
    assert.equal(r.headers.get('content-type'), 'image/png');
  }
  for (const path of ['/sw.js', '/js/install.js', '/offline', '/icons/apple-touch-icon.png']) assert.equal((await get(path)).status, 200, path);
});

test('addresses: a lower-case code is tidied, a wrong one goes back to the front page, /api/ is not here', async () => {
  const lower = await get('/r/abcdef/display');
  assert.equal(lower.status, 302);
  assert.equal(new URL(lower.headers.get('location')).pathname, '/r/ABCDEF/display');
  const bad = await get('/r/0OI1');
  assert.equal(bad.status, 302);
  assert.equal(new URL(bad.headers.get('location')).search, '?bad=1');
  assert.equal((await get('/r/0OI1/ws')).status, 404);
  assert.equal((await get('/r/ABCDEF/nothing')).status, 404);
  assert.equal((await get('/api/sets')).status, 404);
  assert.equal((await get('/api/brand')).status, 404);
  assert.equal((await get('/api/pictures/search?q=x&source=openverse')).status, 404); // the search lives under the room
  assert.equal((await get('/r/ABCDEF/ws')).status, 426); // not a WebSocket
});

// The website's first address was a workers.dev one. `wrangler dev` decides which address the Worker believes it
// is asked at (test/web-dev.mjs), so a second copy plays the old address, under a made-up name.
const OLD_HOST = 'proquiz.example.workers.dev';
test('the old address: its pages are sent on to the new one, and what a program fetches is answered there as before', { timeout: 120_000 }, async () => {
  const old = await startWebDev({ port: 3492, inspectorPort: 9492, host: OLD_HOST, build: false, vars: { SHARE_ADMIN, MOVE_AFTER: '2000-01-01T00:00:00Z' } });
  const at = (path, init) => fetch(old.base + path, { redirect: 'manual', ...init });
  try {
    for (const path of ['/', '/host', '/editor', '/display', '/quiz', '/play', '/play?x=1', '/admin/reports', '/r/ABCDEF', '/r/abcdef', '/r/ABCDEF/display?embedded', '/q/K7M2XQ4R', '/p/k7m2xq4r']) {
      const r = await at(path);
      assert.equal(r.status, 302, path);
      assert.equal(r.headers.get('location'), `${WEBSITE}${path}`, path);
      assert.equal((await at(path, { method: 'HEAD' })).headers.get('location'), `${WEBSITE}${path}`, `HEAD ${path}`);
    }
    // A laptop with an older ProQuiz still makes, reads and removes its short links at the old address: answered
    // there, with the laptop's CORS headers, never sent on.
    const laptop = { Origin: 'http://localhost:3000', 'CF-Connecting-IP': '203.0.113.77' };
    const pre = await at('/api/share', { method: 'OPTIONS', headers: { ...laptop, 'Access-Control-Request-Method': 'POST' } });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), 'http://localhost:3000');
    const made = await at('/api/share', { method: 'POST', headers: { ...laptop, 'Content-Type': 'application/json' }, body: JSON.stringify({ proquiz: FORMAT_VERSION, set: textQuiz(), media: [] }) });
    assert.equal(made.status, 201, await made.clone().text());
    assert.equal(made.headers.get('access-control-allow-origin'), 'http://localhost:3000');
    const { code, key } = await made.json();
    assert.match(code, SHARE_CODE);
    const read = await at(`/q/${code}/quiz.json`, { headers: laptop });
    assert.equal(read.status, 200);
    assert.equal((await read.json()).set.title, textQuiz().title);
    assert.equal((await at(`/q/${code}/scores`)).status, 200);
    assert.equal((await at(`/q/${code}`)).headers.get('location'), `${WEBSITE}/q/${code}`); // its page is at the new address
    assert.equal((await at(`/api/share/${code}`, { method: 'DELETE', headers: { ...laptop, 'x-proquiz-share': key } })).status, 204);
    assert.equal((await at('/q/K7M2XQ4R/quiz.json')).status, 404);
    assert.equal((await at('/q/K7M2XQ4R/files/0123456789abcdef.png')).status, 404);
    assert.equal((await at('/api/sets')).status, 404);
    assert.equal((await at('/', { method: 'POST' })).headers.get('location'), null);
    // A game works at either address (a room is found by its code): the socket is answered here.
    assert.equal((await at('/r/ABCDEF/ws')).status, 426); // asked without a socket
    const { key: hostKey, code: room } = await newRoom();
    const ws = new WebSocket(`${old.base.replace('http', 'ws')}/r/${room}/ws`);
    const welcome = await new Promise((resolve, reject) => {
      ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', role: 'host', key: hostKey }));
      ws.onmessage = (e) => e.data !== '{"type":"ping"}' && resolve(JSON.parse(e.data));
      ws.onerror = () => reject(new Error('no socket at the old address'));
    });
    ws.close();
    assert.equal(welcome.type, 'welcome');
    // The files a page loads stay (static, and nothing asks for them once the pages have moved).
    assert.equal((await at('/js/host.js')).status, 200);
  } finally {
    await old.stop();
  }
});

test('headers: every page says what it may load, static or served by the Worker', async () => {
  for (const path of ['/', '/host', '/display', '/quiz', '/play', '/js/quiz.js', '/js/play.js', '/lib/sharelink.js', '/r/ABCDEF', '/r/ABCDEF/display', '/style.css', '/js/host.js', '/sets/sample.json']) {
    const r = await get(path);
    assert.equal(r.headers.get('content-security-policy'), CSP, path);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff', path);
  }
  // … and that it is not for search engines: every page, also the ordinary ones.
  for (const path of ['/', '/host', '/play', '/r/ABCDEF', '/admin/reports']) assert.equal((await get(path)).headers.get('x-robots-tag'), 'noindex, nofollow', path);
});

test('files: a built-in quiz’s pictures and clips come from the room’s address; other names don’t', async () => {
  const pic = await get('/r/ABCDEF/files/sample-mercury.svg');
  assert.equal(pic.status, 200);
  assert.match(pic.headers.get('content-type'), /image\/svg\+xml/);
  assert.equal(pic.headers.get('x-content-type-options'), 'nosniff');
  // A clip: served whole or by Range (wrangler's local assets answer a Range request with the whole file; the
  // built-in clips are small. Phase 2 serves the host's own uploads from the room, with Range).
  const clip = await get('/r/ABCDEF/files/sample-twinkle.mp3', { headers: { Range: 'bytes=0-99' } });
  assert.ok([200, 206].includes(clip.status), String(clip.status));
  assert.match(clip.headers.get('content-type'), /audio\/mpeg/);
  assert.equal((await get('/r/ABCDEF/files/nope.exe')).status, 404);
  assert.equal((await get('/r/ABCDEF/files/..%2Fsample.json')).status, 404);
  assert.equal((await get('/r/ABCDEF/files/missing.png')).status, 404);
});

test('a room: the host with its key gets a lobby with the sample quiz; the room’s addresses are in the welcome', async () => {
  const room = await newRoom();
  assert.match(room.code, ROOM_CODE);
  const h = await host(room);
  const w = h.last('welcome');
  assert.equal(w.info.hosted, true);
  assert.equal(w.info.code, room.code);
  assert.equal(w.info.phoneUrl, `${base}/r/${room.code}`);
  assert.equal(w.info.tvUrl, `${base}/r/${room.code}/display`);
  assert.match(w.info.version, /^\d+\.\d+\.\d+$/);
  const st = await h.wait((m) => m.type === 'state');
  assert.equal(st.view.phase, 'lobby');
  assert.equal(st.view.set.title, 'Sample quiz');
  assert.equal(st.remote.status, 'off'); // no tunnel on the website
  h.close();
});

test('the host: only the key the room was made with; the same key again (a refresh) is the same room', async () => {
  const room = await newRoom();
  const h = await host(room);
  // A key for some other code is refused (counted, so keys can't be guessed; hub.test.js covers the limit).
  const stranger = await client(room.code);
  stranger.send({ type: 'hello', role: 'host', key: newKey() });
  assert.equal((await stranger.wait((m) => m.type === 'error')).code, 'bad-host-key');
  assert.equal(stranger.last('welcome'), undefined);
  const noKey = await client(room.code);
  noKey.send({ type: 'hello', role: 'host' });
  assert.equal((await noKey.wait((m) => m.type === 'error')).code, 'bad-host-key');
  // The host page refreshed: hello with the same key, the same lobby.
  h.send({ type: 'cmd', action: { type: 'settings', settings: { buzzSeconds: 7 } } });
  await h.wait((m) => m.type === 'state' && m.view.settings.buzzSeconds === 7);
  const again = await host(room);
  const st = await again.wait((m) => m.type === 'state');
  assert.equal(st.view.settings.buzzSeconds, 7);
  for (const c of [h, stranger, noKey, again]) c.close();
});

test('phones and the TV: joining with the code, the PIN, and the TV never shows the PIN', async () => {
  const room = await newRoom();
  const h = await host(room);
  const screen = await tv(room);
  const p1 = await phone(room, 'Anna', 0);
  const p2 = await phone(room, 'Bo', 1);
  const st = await h.wait((m) => m.type === 'state' && m.view.teams.length === 2);
  assert.deepEqual(st.view.teams.map((t) => t.name), ['Anna', 'Bo']);
  assert.equal(st.connected.length, 2);
  assert.equal(st.displays, 1);
  // Every phone counts as "elsewhere" on the website, so the PIN works as over the tunnel (the host page hides the tag).
  assert.deepEqual(st.remote.remoteTeams.sort(), st.view.teams.map((t) => t.id).sort());
  h.send({ type: 'cmd', action: { type: 'settings', settings: { remotePin: '4321' } } });
  await h.wait((m) => m.type === 'state' && m.view.settings.remotePin === '4321');
  const tvState = await screen.wait((m) => m.type === 'state' && m.view.settings.buzzSeconds !== undefined && m.view.teams.length === 2);
  assert.equal(tvState.view.settings.remotePin, '', 'the TV page never gets the PIN');
  assert.ok(!JSON.stringify(screen.msgs).includes('4321'));
  const late = await phone(room);
  await late.wait((m) => m.type === 'state' && m.needPin === true);
  late.send({ type: 'join', name: 'Cy', color: COLORS[2], pin: '0000' });
  assert.equal((await late.wait((m) => m.type === 'error')).code, 'bad-pin');
  late.send({ type: 'join', name: 'Cy', color: COLORS[2], pin: '4321' });
  await late.wait((m) => m.type === 'joined');
  assert.ok(!JSON.stringify(p1.msgs).includes('4321'), 'phones never get the PIN either');
  for (const c of [h, screen, p1, p2, late]) c.close();
});

test('the quiz comes from the host’s browser: loadSet with a Quick quiz, a quiz with problems, a huge one', async () => {
  const room = await newRoom();
  const h = await host(room);
  h.send({ type: 'cmd', action: { type: 'loadSet', set: quickSample, setId: 'quick-sample' } });
  const st = await h.wait((m) => m.type === 'state' && m.view.mode === 'quick');
  assert.equal(st.view.set.title, quickSample.title);
  h.send({ type: 'cmd', action: { type: 'loadSet', set: { title: 'Broken', categories: [] }, setId: 'x' } });
  assert.equal((await h.wait((m) => m.type === 'error')).code, 'set-has-problems');
  const huge = structuredClone(quickSample);
  huge.pad = 'x'.repeat(MAX_SET_BYTES); // a field the rules don't look at, so only the size is wrong
  h.send({ type: 'cmd', action: { type: 'loadSet', set: huge, setId: 'huge' } });
  assert.equal((await h.wait((m) => m.type === 'error' && m.code !== 'set-has-problems', 5000)).code, 'set-too-big');
  h.close();
});

test('a board question over the room: pick, arm, a phone buzzes, correct', async () => {
  const room = await newRoom();
  const h = await host(room);
  const p1 = await phone(room, 'Anna', 0);
  const p2 = await phone(room, 'Bo', 1);
  await h.wait((m) => m.type === 'state' && m.view.teams.length === 2);
  h.send({ type: 'cmd', action: { type: 'start' } });
  await h.wait((m) => m.type === 'state' && m.view.phase === 'board');
  h.send({ type: 'cmd', action: { type: 'pick', c: 0, i: 1 } });
  await h.wait((m) => m.type === 'state' && m.view.phase === 'reading');
  h.send({ type: 'cmd', action: { type: 'arm' } });
  await p2.wait((m) => m.type === 'state' && m.view.phase === 'armed');
  p2.send({ type: 'buzz', at: performance.now() });
  const answering = await h.wait((m) => m.type === 'state' && m.view.phase === 'answering', 4000);
  assert.equal(answering.view.q.buzzedTeam, answering.view.teams[1].id);
  h.send({ type: 'cmd', action: { type: 'correct' } });
  const revealed = await h.wait((m) => m.type === 'state' && m.view.phase === 'revealed');
  assert.equal(revealed.view.teams[1].score, 200);
  assert.ok(!JSON.stringify(p1.msgs).includes(revealed.view.q.answer), 'phones never get the answer');
  for (const c of [h, p1, p2]) c.close();
});

test('messages: a phone may send 64 KB and no binary, the host a whole quiz', async () => {
  const room = await newRoom();
  const h = await host(room);
  const big = await phone(room);
  big.ws.send('x'.repeat(64 * 1024 + 1));
  assert.equal((await big.closed).code, 1009);
  const bin = await phone(room);
  bin.ws.send(new Uint8Array(4));
  assert.equal((await bin.closed).code, 1003);
  h.ws.send(JSON.stringify({ type: 'nothing', pad: 'x'.repeat(200 * 1024) }));
  h.send({ type: 'cmd', action: { type: 'settings', settings: { buzzSeconds: 9 } } });
  await h.wait((m) => m.type === 'state' && m.view.settings.buzzSeconds === 9);
  assert.equal(h.ws.readyState, WebSocket.OPEN);
  h.close();
});

test('keep-alive: the room asks "ping" as a message (every 30 s) and the page answers "pong"', { timeout: 45_000 }, async () => {
  const room = await newRoom();
  const h = await host(room);
  const pings = [];
  const raw = h.ws;
  const before = raw.onmessage;
  raw.onmessage = (e) => {
    if (e.data === '{"type":"ping"}') pings.push(Date.now());
    before(e);
  };
  const end = Date.now() + 35_000;
  while (!pings.length && Date.now() < end) await new Promise((r) => setTimeout(r, 100));
  assert.equal(pings.length, 1, 'a ping within 35 s (the website pings every 30 s, the laptop every 10 s)');
  assert.equal(raw.readyState, WebSocket.OPEN);
  h.close();
});

// ----- the quiz's pictures and clips in the room (web-plan.md §3) -----
const twinkle = new Uint8Array(readFileSync(new URL('../sets/files/sample-twinkle.mp3', import.meta.url)));
const keyed = (room, init = {}) => ({ ...init, headers: { 'x-proquiz-key': room.key, ...(init.headers ?? {}) } });
const put = (room, name, body, key = room.key) => get(`/r/${room.code}/files/${name}`, { method: 'PUT', headers: { 'x-proquiz-key': key }, body });
const list = async (room) => (await get(`/r/${room.code}/files`, keyed(room))).json();

test('files: the host uploads a quiz’s pictures and clips into the room, lists them, and the TV fetches them, whole or by Range', async () => {
  const room = await newRoom();
  const h = await host(room);
  assert.deepEqual(await list(room), { files: [], bytes: 0, maxFile: MAX_ROOM_FILE, maxTotal: MEDIA_CAP });
  const up = await put(room, 'a1b2c3d4e5f60718.mp3', twinkle);
  assert.equal(up.status, 201);
  assert.deepEqual(await up.json(), { name: 'a1b2c3d4e5f60718.mp3', size: twinkle.length });
  assert.equal((await put(room, 'a1b2c3d4e5f60718.mp3', twinkle)).status, 200); // the same name is the same file
  assert.equal((await put(room, 'pic.png', new Uint8Array([137, 80, 78, 71]))).status, 201);
  const have = await list(room);
  assert.deepEqual(have.files, [{ name: 'a1b2c3d4e5f60718.mp3', size: twinkle.length }, { name: 'pic.png', size: 4 }]);
  assert.equal(have.bytes, twinkle.length + 4);
  // Whole: the type by its extension, never sniffed, no key needed (the TV page has none).
  const whole = await get(`/r/${room.code}/files/a1b2c3d4e5f60718.mp3`);
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get('content-type'), 'audio/mpeg');
  assert.equal(whole.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(whole.headers.get('accept-ranges'), 'bytes');
  assert.equal(whole.headers.get('content-length'), String(twinkle.length));
  assert.deepEqual(new Uint8Array(await whole.arrayBuffer()), twinkle);
  // By Range, as a clip's <audio> asks: a piece, an open end, the last bytes, and a range past the end.
  const piece = await get(`/r/${room.code}/files/a1b2c3d4e5f60718.mp3`, { headers: { Range: 'bytes=10-19' } });
  assert.equal(piece.status, 206);
  assert.equal(piece.headers.get('content-range'), `bytes 10-19/${twinkle.length}`);
  assert.equal(piece.headers.get('content-length'), '10');
  assert.deepEqual(new Uint8Array(await piece.arrayBuffer()), twinkle.subarray(10, 20));
  const tail = await get(`/r/${room.code}/files/a1b2c3d4e5f60718.mp3`, { headers: { Range: 'bytes=1000-' } });
  assert.equal(tail.status, 206);
  assert.equal(tail.headers.get('content-range'), `bytes 1000-${twinkle.length - 1}/${twinkle.length}`);
  assert.equal((await tail.arrayBuffer()).byteLength, twinkle.length - 1000);
  const last = await get(`/r/${room.code}/files/a1b2c3d4e5f60718.mp3`, { headers: { Range: 'bytes=-5' } });
  assert.equal(last.headers.get('content-range'), `bytes ${twinkle.length - 5}-${twinkle.length - 1}/${twinkle.length}`);
  const past = await get(`/r/${room.code}/files/a1b2c3d4e5f60718.mp3`, { headers: { Range: `bytes=${twinkle.length + 10}-` } });
  assert.equal(past.status, 416);
  assert.equal(past.headers.get('content-range'), `bytes */${twinkle.length}`);
  // A name the room doesn't have still comes from the built-in quizzes' files.
  assert.equal((await get(`/r/${room.code}/files/sample-mercury.svg`)).status, 200);
  assert.equal((await get(`/r/${room.code}/files/0000000000000000.png`)).status, 404);
  // Dropped: gone from the list, and the TV gets a 404.
  assert.equal((await get(`/r/${room.code}/files/pic.png`, keyed(room, { method: 'DELETE' }))).status, 204);
  assert.deepEqual((await list(room)).files.map((f) => f.name), ['a1b2c3d4e5f60718.mp3']);
  assert.equal((await list(room)).bytes, twinkle.length);
  assert.equal((await get(`/r/${room.code}/files/pic.png`)).status, 404);
  h.close();
});

test('files: only the host’s key may upload, list or drop; only picture and clip names; the caps', async () => {
  const room = await newRoom();
  const h = await host(room);
  // Another room's key, no key, a malformed one, and none at all: each a 403 (four misses, under the limit of
  // five a minute that the limiter test below reaches).
  assert.equal((await put(room, 'pic.png', new Uint8Array(4), newKey())).status, 403);
  assert.equal((await get(`/r/${room.code}/files`, { headers: { 'x-proquiz-key': '' } })).status, 403);
  assert.equal((await get(`/r/${room.code}/files/pic.png`, { method: 'DELETE', headers: { 'x-proquiz-key': 'not-a-key' } })).status, 403);
  assert.equal((await get(`/r/${room.code}/files`)).status, 403); // no key at all
  assert.deepEqual(await list(room), { files: [], bytes: 0, maxFile: MAX_ROOM_FILE, maxTotal: MEDIA_CAP });
  for (const name of ['quiz.json', 'evil.html', 'a.exe', '..%2Fx.png', 'a%20b.png', 'x'.repeat(81) + '.png']) assert.equal((await put(room, name, new Uint8Array(4))).status, 404, name);
  assert.equal((await get(`/r/${room.code}/files/pic.png`, keyed(room, { method: 'POST', body: 'x' }))).status, 404);
  // One file over 8 MB is refused before the room's total is looked at.
  const big = await put(room, 'big.png', new Uint8Array(MAX_ROOM_FILE + 1));
  assert.equal(big.status, 413);
  assert.deepEqual(await big.json(), { error: 'media-too-big', max: MAX_ROOM_FILE });
  // All files together at most the room's cap (small in this test).
  assert.equal((await put(room, 'one.png', new Uint8Array(150 * 1024))).status, 201);
  const full = await put(room, 'two.png', new Uint8Array(60 * 1024));
  assert.equal(full.status, 413);
  assert.deepEqual(await full.json(), { error: 'media-full', max: MEDIA_CAP });
  assert.equal((await put(room, 'three.png', new Uint8Array(40 * 1024))).status, 201);
  assert.deepEqual((await list(room)).files.map((f) => f.name), ['one.png', 'three.png']);
  // A key for this room works for uploads before any hello, too (the host page refreshed, say).
  const fresh = await newRoom();
  assert.equal((await put(fresh, 'pic.png', new Uint8Array(4))).status, 201);
  const h2 = await host(fresh);
  assert.deepEqual((await list(fresh)).files.map((f) => f.name), ['pic.png']);
  for (const c of [h, h2]) c.close();
});

// ----- the host's branding (web-plan.md Phase 6): the logo through the file store, the rest as a `brand` message -----
const LOGO = Buffer.from('<?xml version="1.0"?>\n<!-- logo -->\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><script>alert(1)</script><rect width="10" height="10"/></svg>');
const LOGO_NAME = `logo-${createHash('sha256').update(LOGO).digest('hex').slice(0, 16)}.svg`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('branding: the host’s logo goes into the room under its name with the laptop’s rules, and `brand` reaches every screen', async () => {
  const room = await newRoom();
  const h = await host(room);
  const screen = await tv(room);
  const p1 = await phone(room, 'Anna', 0);
  assert.equal((await h.wait((m) => m.type === 'state')).brand, null);
  // The logo: named after its content like on the laptop; served with its real type, nosniff and a policy that
  // blocks an SVG's scripts, to anyone (the TV and phone pages have no key).
  assert.equal((await put(room, LOGO_NAME, LOGO)).status, 201);
  const served = await get(`/r/${room.code}/files/${LOGO_NAME}`);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'image/svg+xml');
  assert.equal(served.headers.get('x-content-type-options'), 'nosniff');
  assert.match(served.headers.get('content-security-policy'), /default-src 'none'.*sandbox/);
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), LOGO);
  // The laptop's rules: at most 2 MB (`logo-too-big`, refused by Content-Length before the body is read, and by
  // the bytes), and the bytes must be the kind of picture the name says (`logo-bad-type`).
  const big = await put(room, 'logo-0123456789abcdef.png', new Uint8Array(MAX_LOGO + 1));
  assert.equal(big.status, 413);
  assert.deepEqual(await big.json(), { error: 'logo-too-big', max: MAX_LOGO });
  const wrongKind = await put(room, 'logo-0123456789abcdef.png', LOGO);
  assert.equal(wrongKind.status, 400);
  assert.deepEqual(await wrongKind.json(), { error: 'logo-bad-type' });
  const notAPicture = await put(room, 'logo-0123456789abcdef.svg', Buffer.from('these are my quiz notes'));
  assert.equal(notAPicture.status, 400);
  assert.equal((await put(room, 'logo-0123456789abcdef.png', PNG)).status, 201); // a real PNG under a PNG name
  assert.equal((await get(`/r/${room.code}/files/logo-0123456789abcdef.png`)).headers.get('content-type'), 'image/png');
  assert.equal((await put(room, LOGO_NAME, LOGO, newKey())).status, 403, 'only the host');
  // The rest of the branding as a message: every screen gets it in its next state, the logo's address in the room.
  h.send({ type: 'brand', name: 'Nordlys Christmas Quiz', accent: '#0F9F95', plate: true, logo: LOGO_NAME });
  const want = { name: 'Nordlys Christmas Quiz', accent: '#0f9f95', plate: true, logo: `/r/${room.code}/files/${LOGO_NAME}` };
  assert.deepEqual((await h.wait((m) => m.type === 'state' && m.brand?.logo)).brand, want);
  assert.deepEqual((await screen.wait((m) => m.type === 'state' && m.brand?.logo)).brand, want);
  assert.deepEqual((await p1.wait((m) => m.type === 'state' && m.brand?.logo)).brand, want);
  // A phone that arrives later gets it at once; a phone saying `brand` changes nothing.
  const late = await phone(room);
  assert.deepEqual((await late.wait((m) => m.type === 'state')).brand, want);
  late.send({ type: 'brand', name: 'Hacked', accent: null, plate: false, logo: null });
  h.send({ type: 'cmd', action: { type: 'settings', settings: { buzzSeconds: 8 } } });
  assert.deepEqual((await screen.wait((m) => m.type === 'state' && m.view.settings.buzzSeconds === 8)).brand, want);
  // No logo any more, and the name only.
  h.send({ type: 'brand', name: 'Nordlys Christmas Quiz', accent: null, plate: false, logo: null });
  assert.deepEqual((await p1.wait((m) => m.type === 'state' && m.brand?.name && !m.brand.logo)).brand, { name: 'Nordlys Christmas Quiz', accent: null, plate: false, logo: null });
  for (const c of [h, screen, p1, late]) c.close();
});

test('a forgotten room closes after the host has been gone a while, and the key opens a fresh lobby later', { timeout: 20_000 }, async () => {
  const room = await newRoom();
  const h = await host(room);
  const screen = await tv(room);
  const p1 = await phone(room, 'Anna', 0);
  await h.wait((m) => m.type === 'state' && m.view.teams.length === 1);
  assert.equal((await put(room, 'pic.png', new Uint8Array(4))).status, 201);
  h.close();
  const bye = await p1.wait((m) => m.type === 'bye', IDLE_MS + 4000);
  assert.equal(bye.reason, 'closed'); // the pages say "This room has closed" (the laptop's `bye` has no reason)
  assert.equal(screen.last('bye').reason, 'closed');
  assert.equal((await p1.closed).code, 1000);
  assert.equal((await screen.closed).code, 1000);
  // The host comes back: the same key, a new lobby (the game is gone; the host page brings it back from its autosave,
  // see the restart test below).
  const again = await host(room);
  const st = await again.wait((m) => m.type === 'state');
  assert.equal(st.view.phase, 'lobby');
  assert.equal(st.view.teams.length, 0);
  assert.deepEqual((await list(room)).files, [], 'the files went with the room');
  again.close();
});

test('no host yet: a phone in a room nobody hosts is told so, and told again when the host arrives', async () => {
  const room = await newRoom();
  const p = await phone(room);
  const none = await p.wait((m) => m.type === 'hostHere');
  assert.equal(none.here, false);
  const screen = await tv(room);
  assert.equal((await screen.wait((m) => m.type === 'hostHere')).here, false);
  const h = await host(room);
  assert.equal((await p.wait((m) => m.type === 'hostHere' && m.here === true)).here, true);
  assert.equal((await screen.wait((m) => m.type === 'hostHere' && m.here === true)).here, true);
  assert.equal(h.msgs.filter((m) => m.type === 'hostHere').length, 0, 'the host is never told');
  // A phone that arrives while the host is here isn't told at all.
  const late = await phone(room);
  await late.wait((m) => m.type === 'state');
  assert.equal(late.msgs.filter((m) => m.type === 'hostHere').length, 0);
  for (const c of [p, screen, h, late]) c.close();
});

// ----- the autosave and a restart in the middle of a game (web-plan.md §5) -----

test('autosave: the host gets the game as `save` messages after changes, one per burst, never the phones or the TV', async () => {
  const room = await newRoom();
  const h = await host(room);
  const screen = await tv(room);
  const p1 = await phone(room, 'Anna', 0);
  const saved = await h.wait((m) => m.type === 'save' && m.saved.state.teams.length === 1);
  assert.equal(saved.saved.v, 1);
  assert.ok(Math.abs(saved.saved.savedAt - Date.now()) < 5000);
  assert.equal(saved.saved.state.phase, 'lobby');
  assert.equal(saved.saved.state.set.title, 'Sample quiz');
  assert.deepEqual(saved.saved.state.history, []);
  // Three quick changes: one save with the last of them.
  const before = h.msgs.filter((m) => m.type === 'save').length;
  for (const n of [3, 4, 5]) h.send({ type: 'cmd', action: { type: 'settings', settings: { buzzSeconds: n } } });
  await h.wait((m) => m.type === 'save' && m.saved.state.settings.buzzSeconds === 5);
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(h.msgs.filter((m) => m.type === 'save').length, before + 1);
  assert.equal(screen.msgs.filter((m) => m.type === 'save').length, 0);
  assert.equal(p1.msgs.filter((m) => m.type === 'save').length, 0);
  for (const c of [h, screen, p1]) c.close();
});

test('a restart in the middle of a game: the host sends the autosave back, Continue puts the phones back in their teams with their scores', { timeout: 120_000 }, async () => {
  const room = await newRoom();
  let h = await host(room);
  let p1 = await phone(room, 'Anna', 0);
  let p2 = await phone(room, 'Bo', 1);
  const ids = [p1.last('joined').teamId, p2.last('joined').teamId];
  await h.wait((m) => m.type === 'state' && m.view.teams.length === 2);
  h.send({ type: 'cmd', action: { type: 'start' } });
  await h.wait((m) => m.type === 'state' && m.view.phase === 'board');
  h.send({ type: 'cmd', action: { type: 'pick', c: 0, i: 1 } });
  await h.wait((m) => m.type === 'state' && m.view.phase === 'reading');
  h.send({ type: 'cmd', action: { type: 'arm' } });
  await p2.wait((m) => m.type === 'state' && m.view.phase === 'armed');
  p2.send({ type: 'buzz', at: performance.now() });
  await h.wait((m) => m.type === 'state' && m.view.phase === 'answering', 4000);
  h.send({ type: 'cmd', action: { type: 'correct' } });
  await h.wait((m) => m.type === 'state' && m.view.phase === 'revealed');
  // The last autosave the host's browser would hold: the question revealed, Bo on 200.
  const { saved } = await h.wait((m) => m.type === 'save' && m.saved.state.phase === 'revealed');
  assert.equal(saved.state.teams[1].score, 200);
  // The host's branding too (its logo in the room's file store): the host page re-sends it after a restart.
  assert.equal((await put(room, LOGO_NAME, LOGO)).status, 201);
  h.send({ type: 'brand', name: 'Nordlys', accent: '#0f9f95', plate: false, logo: LOGO_NAME });
  await p1.wait((m) => m.type === 'state' && m.brand?.name === 'Nordlys');
  // The whole website restarts (a deploy does this): every room and socket is gone.
  await dev.stop();
  await Promise.all([h.closed, p1.closed, p2.closed]);
  dev = await startWebDev({ vars: { ROOM_IDLE_MS: IDLE_MS, ROOM_MEDIA_BYTES: MEDIA_CAP, UPSTREAM: fake.base, SHARE_TTL_MS: SHARE_TTL, SHARE_PER_HOUR, SHARE_BUDGET_BYTES: SHARE_BUDGET, SHARE_ADMIN, SCORES_PER_HOUR, SCORES_MAX } });
  base = dev.base;
  // The phones reconnect first (as they may): a fresh lobby, no host yet, their teams unknown.
  p1 = await client(room.code);
  p1.send({ type: 'hello', role: 'phone', teamId: ids[0] });
  assert.equal((await p1.wait((m) => m.type === 'welcome')).teamId, null);
  assert.equal((await p1.wait((m) => m.type === 'hostHere')).here, false);
  // The host page reconnects: a fresh lobby, nothing to continue, so it sends the autosave back.
  h = await host(room);
  const fresh = await h.wait((m) => m.type === 'state');
  assert.equal(fresh.view.phase, 'lobby');
  assert.deepEqual(fresh.view.teams, []);
  assert.equal(fresh.resume, undefined);
  assert.equal(fresh.brand, null, 'the branding went with the room');
  assert.equal((await get(`/r/${room.code}/files/${LOGO_NAME}`)).status, 404, 'the logo went with the room');
  // The host page puts the logo back and sends the branding again (sendBrand() in host.js), then the game.
  assert.equal((await put(room, LOGO_NAME, LOGO)).status, 201);
  h.send({ type: 'brand', name: 'Nordlys', accent: '#0f9f95', plate: false, logo: LOGO_NAME });
  assert.equal((await p1.wait((m) => m.type === 'state' && m.brand?.name === 'Nordlys')).brand.logo, `/r/${room.code}/files/${LOGO_NAME}`);
  h.send({ type: 'restore', saved });
  const offer = await h.wait((m) => m.type === 'state' && m.resume);
  assert.deepEqual(offer.resume.teams.map((t) => [t.name, t.score]), [['Anna', 0], ['Bo', 200]]);
  assert.equal(offer.resume.played, 1);
  assert.equal(offer.view.set.title, 'Sample quiz');
  assert.equal((await p1.wait((m) => m.type === 'hostHere' && m.here === true)).here, true);
  p2 = await client(room.code);
  p2.send({ type: 'hello', role: 'phone', teamId: ids[1] });
  await p2.wait((m) => m.type === 'welcome');
  // Continue: the game is where it was, and both phones are back in their teams.
  h.send({ type: 'resume' });
  const back = await h.wait((m) => m.type === 'state' && !m.resume && m.view.phase === 'revealed');
  assert.deepEqual(back.view.teams.map((t) => [t.id, t.score]), [[ids[0], 0], [ids[1], 200]]);
  assert.equal((await p1.wait((m) => m.type === 'welcome' && m.teamId === ids[0])).teamId, ids[0]);
  assert.equal((await p2.wait((m) => m.type === 'welcome' && m.teamId === ids[1])).teamId, ids[1]);
  const mine = await p2.wait((m) => m.type === 'state' && m.view.you?.id === ids[1]);
  assert.equal(mine.view.you.score, 200);
  assert.deepEqual(back.connected.sort(), [...ids].sort());
  // And the room saves again from here on.
  h.send({ type: 'cmd', action: { type: 'next' } });
  await h.wait((m) => m.type === 'save' && m.saved.state.phase === 'board');
  // A restore now (in a game) is refused, as on the laptop.
  h.send({ type: 'restore', saved });
  assert.equal((await h.wait((m) => m.type === 'error')).code, 'restore-in-game');
  for (const c of [h, p1, p2]) c.close();
});

// ----- wrong keys and wrong PINs are limited per room (web-plan.md §6) -----

test('wrong host keys: after five in a minute other keys are refused unread for a minute, on the routes and on hellos alike; the right key still works', async () => {
  const room = await newRoom();
  const h = await host(room);
  for (let n = 0; n < 5; n++) {
    const r = await get(`/r/${room.code}/files`, { headers: { 'x-proquiz-key': newKey() } });
    assert.equal(r.status, 403);
    assert.equal((await r.json()).error, 'bad-host-key');
  }
  const stranger = { headers: { 'x-proquiz-key': newKey() } };
  const wait = await get(`/r/${room.code}/files`, stranger);
  assert.equal(wait.status, 429);
  assert.deepEqual(await wait.json(), { error: 'key-wait' });
  assert.equal(wait.headers.get('retry-after'), '60');
  assert.equal((await put({ ...room, key: newKey() }, 'pic.png', new Uint8Array(4))).status, 429);
  assert.equal((await search({ ...room, key: newKey() }, 'songs/search', { q: 'abba' })).status, 429);
  const again = await client(room.code);
  again.send({ type: 'hello', role: 'host', key: newKey() });
  assert.equal((await again.wait((m) => m.type === 'error')).code, 'bad-host-key');
  assert.equal(again.last('welcome'), undefined);
  // The right key is never locked out (a player with the code can't keep the host out): routes and a hello alike.
  assert.equal((await get(`/r/${room.code}/files`, keyed(room))).status, 200);
  assert.equal((await put(room, 'pic.png', new Uint8Array(4))).status, 201);
  const back = await client(room.code);
  back.send({ type: 'hello', role: 'host', key: room.key });
  assert.ok(await back.wait((m) => m.type === 'welcome'));
  // The host that was already in stays in; phones and the TV are untouched.
  h.send({ type: 'cmd', action: { type: 'settings', settings: { buzzSeconds: 6 } } });
  await h.wait((m) => m.type === 'state' && m.view.settings.buzzSeconds === 6);
  const p = await phone(room, 'Anna', 0);
  // Another room is not affected.
  const other = await newRoom();
  assert.equal((await get(`/r/${other.code}/files`, keyed(other))).status, 200);
  for (const c of [h, again, back, p]) c.close();
});

test('wrong PINs: ten in a minute, then even the right one must wait; a search body must be small', async () => {
  const room = await newRoom();
  const h = await host(room);
  h.send({ type: 'cmd', action: { type: 'settings', settings: { remotePin: '2468' } } });
  await h.wait((m) => m.type === 'state' && m.view.settings.remotePin === '2468');
  const p = await phone(room);
  await p.wait((m) => m.type === 'state' && m.needPin === true);
  for (let n = 0; n < 10; n++) {
    p.send({ type: 'join', name: 'Cy', color: COLORS[2], pin: String(1000 + n) });
    await p.wait((m) => m.type === 'error' && m.code === 'bad-pin' && p.msgs.filter((x) => x.code === 'bad-pin').length === n + 1);
  }
  p.send({ type: 'join', name: 'Cy', color: COLORS[2], pin: '2468' });
  assert.equal((await p.wait((m) => m.type === 'error' && m.code === 'pin-wait')).code, 'pin-wait');
  assert.equal(p.last('joined'), undefined);
  assert.equal((await h.wait((m) => m.type === 'state')).view.teams.length, 0);
  // A fetch body is a few fields; a big one is refused unread.
  const big = await fetchOne(room, 'pictures/fetch', { source: 'openverse', id: uuid(1), pad: 'x'.repeat(8192) });
  assert.equal(big.status, 413);
  assert.equal((await big.json()).error, 'too-big');
  for (const c of [h, p]) c.close();
});

// ----- the editor's picture and song search, through the room (web-plan.md §4) -----

const search = (room, path, params, init = {}) => get(`/r/${room.code}/api/${path}?${new URLSearchParams(params)}`, { ...init, headers: { 'x-proquiz-key': room.key, ...init.headers } });
const fetchOne = (room, path, body, init = {}) => get(`/r/${room.code}/api/${path}`, { method: 'POST', body: JSON.stringify(body), ...init, headers: { 'x-proquiz-key': room.key, 'content-type': 'application/json', ...init.headers } });
const credit = (r) => JSON.parse(decodeURIComponent(r.headers.get('x-proquiz-credit')));

test('search: pictures from Openverse and Wikimedia and songs from Deezer, with the host’s key, through the pretend internet', async () => {
  const room = await newRoom();
  fake.calls.length = 0;
  const ov = await search(room, 'pictures/search', { q: 'eiffel tower', source: 'openverse', page: '1', license: 'any', lang: 'en' });
  assert.equal(ov.status, 200);
  const page1 = await ov.json();
  assert.equal(page1.results.length, 12);
  assert.equal(page1.more, true);
  assert.deepEqual(Object.keys(page1.results[0]).sort(), ['author', 'fallback', 'height', 'id', 'license', 'licenseUrl', 'nc', 'provider', 'source', 'sourceUrl', 'thumb', 'title', 'width']);
  assert.equal(page1.results[0].title, 'Eiffel Tower at dusk');
  assert.equal(page1.results[0].license, 'CC BY 2.0');
  assert.match(fake.calls[0], /^https:\/\/api\.openverse\.org\/v1\/images\/\?q=eiffel\+tower&page=1&page_size=20&license=cc0%2Cpdm%2Cby%2Cby-sa&mature=false$/);
  // The same search again is answered from the room's cache (10 minutes), like on the laptop.
  await search(room, 'pictures/search', { q: 'eiffel tower', source: 'openverse', page: '1', license: 'any', lang: 'en' });
  assert.equal(fake.searches().length, 1);
  const wm = await (await search(room, 'pictures/search', { q: 'flag', source: 'wikimedia', page: '1', lang: 'no' })).json();
  assert.deepEqual(wm.results.map((r) => r.title), ['Flag of Norway', 'Flag of Sweden', 'Flag of Denmark']);
  assert.equal(wm.results[0].author, 'Flagmaker');
  assert.match(fake.calls.at(-1), /iiextmetadatalanguage=nb/);
  const dz = await (await search(room, 'songs/search', { q: 'dancing queen', page: '1' })).json();
  assert.equal(dz.results.length, 10);
  assert.equal(dz.more, true);
  assert.equal(dz.results[0].artist, 'ABBA');
  assert.match(dz.results[0].preview, /^https:\/\/cdnt-preview\.dzcdn\.net\//);
  assert.equal((await search(room, 'pictures/search', { q: '', source: 'openverse' })).status, 400);
  assert.equal((await search(room, 'pictures/search', { q: 'x', source: 'nope' })).status, 400);
});

test('search: a chosen picture or song clip comes back as its bytes, with the name to store it under and its credit', async () => {
  const room = await newRoom();
  const pic = await fetchOne(room, 'pictures/fetch', { source: 'openverse', id: uuid(1) });
  assert.equal(pic.status, 201);
  assert.equal(pic.headers.get('content-type'), 'image/png');
  assert.equal(pic.headers.get('x-proquiz-name'), 'picture.png');
  assert.equal(pic.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(credit(pic), { title: 'Eiffel Tower at dusk', author: 'Ann Lee', license: 'CC BY 2.0', licenseUrl: 'https://creativecommons.org/licenses/by/2.0/', source: 'openverse', sourceUrl: 'https://www.flickr.com/photos/test/1' });
  assert.deepEqual(Buffer.from(await pic.arrayBuffer()), TINY_PNG);
  // Wikimedia: the 1920 px render, the credit in the language asked for (Norwegian here: the fake only notes it).
  const flag = await fetchOne(room, 'pictures/fetch', { source: 'wikimedia', id: 'Flag of Norway.svg', lang: 'no' });
  assert.equal(flag.status, 201);
  assert.equal(flag.headers.get('x-proquiz-name'), 'picture.png');
  assert.equal(credit(flag).source, 'wikimedia');
  assert.equal(credit(flag).license, 'Public domain');
  assert.match(fake.calls.find((c) => c.includes('titles=File')), /iiurlwidth=1920/);
  assert.match(fake.calls.find((c) => c.includes('titles=File')), /iiextmetadatalanguage=nb/);
  const song = await fetchOne(room, 'songs/fetch', { id: SONGS[0].id });
  assert.equal(song.status, 201);
  assert.equal(song.headers.get('content-type'), 'audio/mpeg');
  assert.equal(song.headers.get('x-proquiz-name'), 'song.mp3');
  assert.deepEqual(credit(song), { title: 'Dancing Queen', author: 'ABBA', source: 'deezer', sourceUrl: `https://www.deezer.com/track/${SONGS[0].id}` });
  const mp3 = Buffer.from(await song.arrayBuffer());
  assert.equal(mp3.subarray(0, 3).toString(), 'ID3');
  assert.equal(mp3.length, 2010);
});

test('search: only the editor with the host’s key, and the download rules hold (an SVG, a huge file, a hop to an IP, gone, busy)', async () => {
  const room = await newRoom();
  const other = await newRoom();
  const noKey = await get(`/r/${room.code}/api/songs/search?q=abba`);
  assert.equal(noKey.status, 403);
  assert.equal((await noKey.json()).error, 'bad-host-key');
  assert.equal((await search(room, 'songs/search', { q: 'abba' }, { headers: { 'x-proquiz-key': other.key } })).status, 403); // another room's key
  // Another website in the same browser can't start a search (it would spend the site's share of the limits).
  const crossSite = await search(room, 'songs/search', { q: 'abba' }, { headers: { 'sec-fetch-site': 'cross-site' } });
  assert.equal(crossSite.status, 403);
  assert.equal((await crossSite.json()).error, 'forbidden');
  assert.equal((await fetchOne(room, 'pictures/fetch', { source: 'openverse', id: uuid(1) }, { headers: { 'sec-fetch-site': 'same-site' } })).status, 403);
  assert.equal((await search(room, 'songs/search', { q: 'abba' }, { headers: { 'sec-fetch-site': 'same-origin' } })).status, 200);
  // A fetch must be a POST, a search a GET.
  assert.equal((await search(room, 'songs/fetch', { id: '1' })).status, 405);
  // The rules from pictures.js/songs.js, as on the laptop.
  const refused = async (path, body) => {
    const r = await fetchOne(room, path, body);
    return [r.status, (await r.json()).error];
  };
  assert.deepEqual(await refused('pictures/fetch', { source: 'openverse', id: 'not-a-uuid' }), [400, 'bad-id']);
  assert.deepEqual(await refused('pictures/fetch', { source: 'openverse', id: uuid(77) }), [404, 'picture-missing']);
  assert.deepEqual(await refused('pictures/fetch', { source: 'openverse', id: uuid(90) }), [415, 'picture-bad-type']); // an SVG
  assert.deepEqual(await refused('pictures/fetch', { source: 'openverse', id: uuid(91) }), [413, 'picture-too-big']); // says 20 MB
  assert.deepEqual(await refused('pictures/fetch', { source: 'openverse', id: uuid(92) }), [502, 'picture-failed']); // sent to an IP address
  assert.deepEqual(await refused('pictures/fetch', { source: 'wikimedia', id: 'Flag of Mars.svg' }), [404, 'picture-missing']);
  assert.deepEqual(await refused('songs/fetch', { id: 1 }), [404, 'song-missing']);
  assert.deepEqual(await refused('songs/fetch', { id: 'x' }), [400, 'bad-id']);
  fake.mode = 'busy';
  try {
    const busy = await search(room, 'pictures/search', { q: 'busy tower', source: 'openverse' });
    assert.equal(busy.status, 429);
    assert.deepEqual(await busy.json(), { error: 'rate-limited', retryAfter: 60 });
    const quota = await search(room, 'songs/search', { q: 'busy song' });
    assert.equal(quota.status, 429);
    assert.equal((await quota.json()).error, 'rate-limited');
  } finally {
    fake.mode = 'ok';
  }
  // A room that only ever searched is no game: the host's key still opens a plain lobby.
  const h = await host(room);
  assert.equal(h.last('state').view.phase, 'lobby');
  h.close();
});

// ----- short quiz links (web/shelf.js, web/share.js) -----

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const builtIn = (name) => new Uint8Array(readFileSync(new URL(`../sets/files/${name}`, import.meta.url)));
const MEDIA_FIELDS = ['image', 'answerImage', 'audio', 'audioStart', 'audioLength', 'unveil', 'unveilStyle'];
// The Quick sample without its pictures and clip: the smallest finished quiz there is.
function textQuiz() {
  const set = structuredClone(quickSample);
  delete set.cover;
  delete set.credits;
  for (const sec of set.sections) for (const q of sec.questions) for (const k of MEDIA_FIELDS) delete q[k];
  return set;
}
// The Quick sample as the browser would send it: its files named by their content. → { set, files: Map<name, bytes>, media }
async function pictureQuiz() {
  const files = new Map();
  const map = {};
  for (const old of usedFiles(quickSample)) {
    const bytes = builtIn(old);
    map[old] = await shareFileName(bytes, old.slice(old.lastIndexOf('.') + 1));
    files.set(map[old], bytes);
  }
  const set = renameFiles(quickSample, map);
  return { set, files, media: [...files].map(([name, bytes]) => ({ name, size: bytes.length })) };
}
// A picture of any size: a PNG's first bytes, then a pattern (so a Range can be checked byte by byte).
function bigPng(size) {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i++) bytes[i] = (i * 7) % 251;
  bytes.set(TINY_PNG.subarray(0, 24));
  return bytes;
}
// The text quiz with one picture as its cover. → { set, name, bytes, media }
async function coverQuiz(bytes) {
  const name = await shareFileName(bytes, 'png');
  return { set: { ...textQuiz(), cover: name }, name, bytes, media: [{ name, size: bytes.length }] };
}

let senders = 0;
const newSender = () => `10.9.${Math.floor(++senders / 250)}.${senders % 250}`; // each test is somebody else
const postShare = (body, { ip = newSender(), headers = {} } = {}) =>
  get('/api/share', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip, ...headers }, body: typeof body === 'string' ? body : JSON.stringify({ proquiz: FORMAT_VERSION, ...body }) });
async function makeShare(body, opts) {
  const r = await postShare(body, opts);
  assert.equal(r.status, 201, `making a link: ${r.status}`);
  return r.json();
}
const putShared = (share, name, bytes, headers = { 'x-proquiz-share': share.key }) => get(`/api/share/${share.code}/files/${name}`, { method: 'PUT', headers, body: bytes });
const dropShare = (share, headers = { 'x-proquiz-share': share.key }) => get(`/api/share/${share.code}`, { method: 'DELETE', headers });
const errorOf = async (r) => [r.status, (await r.json()).error];

test('short links: the pages at /q/<CODE> and /p/<CODE>, tidied addresses, and a code nobody made', async () => {
  const q = await get('/q/K7M2XQ4R');
  assert.equal(q.status, 200);
  assert.match(await q.text(), /js\/quiz\.js/);
  const p = await get('/p/K7M2XQ4R?x=1');
  assert.equal(p.status, 200);
  assert.match(await p.text(), /js\/play\.js/);
  for (const r of [q, p]) {
    assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.equal(r.headers.get('content-security-policy'), CSP);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.match(r.headers.get('content-type'), /text\/html/);
  }
  assert.equal((await get('/q/K7M2XQ4R/')).status, 200);
  // Lower case becomes upper case, as the code is read aloud.
  const lower = await get('/q/k7m2xq4r');
  assert.equal(lower.status, 302);
  assert.equal(lower.headers.get('location'), `${base}/q/K7M2XQ4R`);
  assert.equal((await get('/p/k7m2-xq4r?a=b')).headers.get('location'), `${base}/p/K7M2XQ4R?a=b`);
  assert.equal((await get('/q/k7m2xq4r/quiz.json')).status, 404); // only the pages are sent on
  // What can't be a code (an O, too short): the same page, as "not found"; the page says the link doesn't work.
  for (const path of ['/q/K7M2XQ4O', '/p/ABC', '/q/K7M2XQ4R9']) {
    const bad = await get(path);
    assert.equal(bad.status, 404, path);
    assert.match(await bad.text(), /js\/(quiz|play)\.js/, path);
    assert.equal(bad.headers.get('x-robots-tag'), 'noindex, nofollow', path);
  }
  assert.equal((await get('/q/')).headers.get('location'), `${base}/`);
  // A code nobody made: gone, for the quiz and for its files, and nothing else lives under these addresses.
  const gone = await get('/q/K7M2XQ4R/quiz.json');
  assert.deepEqual(await errorOf(gone), [404, 'share-gone']);
  assert.equal(gone.headers.get('cache-control'), 'no-store');
  assert.equal(gone.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.deepEqual(await errorOf(await get(`/q/K7M2XQ4R/files/${'a'.repeat(16)}.png`)), [404, 'share-gone']);
  assert.deepEqual(await errorOf(await get('/q/K7M2XQ4R/files/fox.png')), [404, 'share-bad-file']);
  assert.deepEqual(await errorOf(await get('/q/K7M2XQ4O/quiz.json')), [404, 'share-gone']);
  assert.deepEqual(await errorOf(await get('/q/K7M2XQ4R/other')), [404, 'not-found']);
  assert.deepEqual(await errorOf(await get('/p/K7M2XQ4R/quiz.json')), [404, 'not-found']);
  assert.deepEqual(await errorOf(await get('/q/K7M2XQ4R', { method: 'POST', body: 'x' })), [405, 'not-allowed']);
  assert.deepEqual(await errorOf(await dropShare({ code: 'K7M2XQ4R', key: 'x' })), [404, 'share-gone']);
  assert.deepEqual(await errorOf(await putShared({ code: 'K7M2XQ4R', key: 'x' }, `${'a'.repeat(16)}.png`, TINY_PNG)), [404, 'share-gone']);
});

test('short links: a quiz with a picture and a clip is uploaded file by file, live when the last one is in, then read, and removed with its key', async () => {
  const { set, files, media } = await pictureQuiz();
  const [svg, mp3] = [...files.keys()].sort((a, b) => (a.endsWith('.svg') ? -1 : 1) - (b.endsWith('.svg') ? -1 : 1));
  const before = Date.now();
  const share = await makeShare({ set, media });
  assert.match(share.code, SHARE_CODE);
  assert.match(share.key, /^[A-Za-z0-9_-]{22}$/);
  assert.ok(share.expires >= before + SHARE_TTL && share.expires <= Date.now() + SHARE_TTL);
  assert.deepEqual(share.need, [...files.keys()].sort());
  // Until every file is in, there is nothing to read.
  assert.deepEqual(await errorOf(await get(`/q/${share.code}/quiz.json`)), [404, 'share-gone']);
  assert.deepEqual(await errorOf(await get(`/q/${share.code}/files/${svg}`)), [404, 'share-gone']);
  // Only with the key, only the quiz's own files, and only the bytes the name and the list promised.
  assert.deepEqual(await errorOf(await putShared(share, svg, files.get(svg), {})), [403, 'share-bad-key']);
  assert.deepEqual(await errorOf(await putShared(share, svg, files.get(svg), { 'x-proquiz-share': newKey() })), [403, 'share-bad-key']);
  assert.deepEqual(await errorOf(await putShared(share, svg, files.get(svg), { Authorization: 'Bearer wrong' })), [403, 'share-bad-key']);
  assert.deepEqual(await errorOf(await putShared(share, `${'a'.repeat(16)}.png`, TINY_PNG)), [404, 'share-bad-file']); // not in the quiz
  assert.deepEqual(await errorOf(await putShared(share, 'fox.png', TINY_PNG)), [404, 'share-bad-file']);
  assert.deepEqual(await errorOf(await putShared(share, svg, new Uint8Array(files.get(svg).length + 1))), [413, 'share-too-big']);
  assert.deepEqual(await errorOf(await putShared(share, svg, files.get(svg).subarray(1))), [400, 'share-bad-file']); // another size
  const html = new TextEncoder().encode('<!DOCTYPE html><script>alert(1)</script>'.padEnd(files.get(svg).length, ' '));
  assert.deepEqual(await errorOf(await putShared(share, svg, html)), [400, 'share-bad-file']); // not a picture
  const other = files.get(svg).slice();
  other[other.length - 2] ^= 1; // still an SVG by its start, but not the content the name is made from
  assert.deepEqual(await errorOf(await putShared(share, svg, other)), [400, 'share-bad-file']);
  assert.deepEqual(await errorOf(await get(`/api/share/${share.code}/files/${svg}`)), [405, 'not-allowed']);
  // The first file: kept, one to go.
  const first = await putShared(share, svg, files.get(svg));
  assert.equal(first.status, 201);
  assert.deepEqual(await first.json(), { name: svg, size: files.get(svg).length, need: [mp3], live: false });
  assert.equal((await putShared(share, svg, files.get(svg))).status, 200); // again: it is here already
  assert.deepEqual(await errorOf(await get(`/q/${share.code}/quiz.json`)), [404, 'share-gone']);
  const last = await putShared(share, mp3, files.get(mp3));
  assert.equal(last.status, 201);
  assert.deepEqual(await last.json(), { name: mp3, size: files.get(mp3).length, need: [], live: true });

  // Now anyone with the code reads the quiz …
  const r = await get(`/q/${share.code}/quiz.json`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  const got = await r.json();
  assert.deepEqual(Object.keys(got).sort(), ['expires', 'media', 'proquiz', 'set']); // no key, and no `left` when nothing was left out
  assert.equal(got.proquiz, FORMAT_VERSION);
  assert.deepEqual(got.set, clean(set));
  assert.deepEqual(got.media, [...media].sort((a, b) => (a.name < b.name ? -1 : 1)));
  assert.equal(got.expires, share.expires);
  // … and its files, whole or in pieces, as files and nothing else.
  const pic = await get(`/q/${share.code}/files/${svg}`);
  assert.equal(pic.status, 200);
  assert.equal(pic.headers.get('content-type'), 'image/svg+xml');
  assert.equal(pic.headers.get('x-content-type-options'), 'nosniff');
  assert.match(pic.headers.get('content-security-policy'), /default-src 'none'.*sandbox/);
  assert.equal(pic.headers.get('cache-control'), 'private, max-age=86400');
  assert.equal(pic.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal(pic.headers.get('accept-ranges'), 'bytes');
  assert.deepEqual(new Uint8Array(await pic.arrayBuffer()), files.get(svg));
  const clip = await get(`/q/${share.code}/files/${mp3}`, { headers: { Range: 'bytes=100-299' } });
  assert.equal(clip.status, 206);
  assert.equal(clip.headers.get('content-type'), 'audio/mpeg');
  assert.equal(clip.headers.get('content-range'), `bytes 100-299/${files.get(mp3).length}`);
  assert.deepEqual(new Uint8Array(await clip.arrayBuffer()), files.get(mp3).subarray(100, 300));
  const past = await get(`/q/${share.code}/files/${mp3}`, { headers: { Range: `bytes=${files.get(mp3).length}-` } });
  assert.equal(past.status, 416);
  assert.equal(past.headers.get('content-range'), `bytes */${files.get(mp3).length}`);
  assert.deepEqual(await errorOf(await get(`/q/${share.code}/files/${'a'.repeat(16)}.png`)), [404, 'share-bad-file']);
  assert.equal((await putShared(share, mp3, files.get(mp3))).status, 200); // a late repeat changes nothing

  // "Stop sharing this link": only with the key (or the owner's password), and then it is gone at once.
  assert.deepEqual(await errorOf(await dropShare(share, {})), [403, 'share-bad-key']);
  assert.deepEqual(await errorOf(await dropShare(share, { 'x-proquiz-share': newKey() })), [403, 'share-bad-key']);
  assert.deepEqual(await errorOf(await dropShare(share, { Authorization: 'Bearer not-the-password' })), [403, 'share-bad-key']);
  assert.deepEqual(await errorOf(await dropShare(share, { Authorization: 'Bearer ' })), [403, 'share-bad-key']);
  assert.equal((await get(`/q/${share.code}/quiz.json`)).status, 200);
  assert.equal((await dropShare(share)).status, 204);
  assert.deepEqual(await errorOf(await get(`/q/${share.code}/quiz.json`)), [404, 'share-gone']);
  assert.deepEqual(await errorOf(await get(`/q/${share.code}/files/${svg}`)), [404, 'share-gone']);
  assert.deepEqual(await errorOf(await putShared(share, svg, files.get(svg))), [404, 'share-gone']);
  assert.deepEqual(await errorOf(await dropShare(share)), [404, 'share-gone']);
});

test('short links: a big picture is kept in pieces and comes back whole or by any Range; the owner’s password removes a link', async () => {
  const big = await coverQuiz(bigPng(2.5 * 1024 * 1024 + 123));
  const share = await makeShare({ set: big.set, media: big.media });
  const put = await putShared(share, big.name, big.bytes);
  assert.equal(put.status, 201);
  assert.equal((await put.json()).live, true);
  const whole = await get(`/q/${share.code}/files/${big.name}`);
  assert.equal(whole.headers.get('content-type'), 'image/png');
  assert.ok(Buffer.from(await whole.arrayBuffer()).equals(Buffer.from(big.bytes)));
  const size = big.bytes.length;
  const MIB = 1024 * 1024;
  for (const [range, start, end] of [
    ['bytes=0-9', 0, 9],
    [`bytes=${MIB - 5}-${MIB + 5}`, MIB - 5, MIB + 5], // over the first seam
    [`bytes=${MIB}-${2 * MIB - 1}`, MIB, 2 * MIB - 1], // exactly the second piece
    [`bytes=${MIB + 7}-`, MIB + 7, size - 1],
    ['bytes=-10', size - 10, size - 1],
    [`bytes=${2 * MIB - 1}-${size + 500}`, 2 * MIB - 1, size - 1],
  ]) {
    const r = await get(`/q/${share.code}/files/${big.name}`, { headers: { Range: range } });
    assert.equal(r.status, 206, range);
    assert.equal(r.headers.get('content-range'), `bytes ${start}-${end}/${size}`, range);
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(Buffer.from(big.bytes.subarray(start, end + 1))), range);
  }
  assert.equal((await (await get(`/q/${share.code}/quiz.json`)).json()).set.cover, big.name);
  // The owner removes any link with the password (SHARE_ADMIN), without the maker's key.
  assert.equal((await dropShare(share, { Authorization: `Bearer ${SHARE_ADMIN}` })).status, 204);
  assert.deepEqual(await errorOf(await get(`/q/${share.code}/quiz.json`)), [404, 'share-gone']);
});

test('short links: a quiz without files is live at once and carries the list of questions that lost a picture', async () => {
  const share = await makeShare({ set: { ...textQuiz(), junk: 'dropped' }, left: [{ s: 0, i: 1 }, { s: 99999, i: 0 }, 'x'], media: [] });
  assert.deepEqual(share.need, []);
  const got = await (await get(`/q/${share.code}/quiz.json`)).json();
  assert.deepEqual(got.set, clean(textQuiz()));
  assert.deepEqual(got.left, [{ s: 0, i: 1 }]);
  assert.deepEqual(got.media, []);
  assert.equal((await dropShare(share)).status, 204);
});

test('short links: "Only for playing" is stored and comes back with the quiz; anything else is a share as always', async () => {
  const only = await makeShare({ set: textQuiz(), media: [], playOnly: true });
  assert.equal(only.playOnly, true);
  const got = await (await get(`/q/${only.code}/quiz.json`)).json();
  assert.equal(got.playOnly, true);
  assert.deepEqual(got.set, clean(textQuiz())); // the play page needs the quiz: it is still served
  assert.equal(got.key, undefined);
  // Both pages are served as they are (the "You got a quiz" page sends the visitor on to the play page itself).
  for (const kind of ['q', 'p']) {
    const page = await get(`/${kind}/${only.code}`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), kind === 'q' ? /js\/quiz\.js/ : /js\/play\.js/);
  }
  // With files it is the same, also while they are on their way.
  const pic = await coverQuiz(bigPng(2000));
  const withFile = await makeShare({ set: pic.set, media: pic.media, playOnly: true });
  assert.equal(withFile.playOnly, true);
  assert.equal((await putShared(withFile, pic.name, pic.bytes)).status, 201);
  assert.equal((await (await get(`/q/${withFile.code}/quiz.json`)).json()).playOnly, true);
  // Not asked for, or asked for oddly: no flag at all, as every share made before this.
  for (const body of [{}, { playOnly: false }, { playOnly: 'true' }, { playOnly: 1 }]) {
    const share = await makeShare({ set: textQuiz(), media: [], ...body });
    assert.equal('playOnly' in share, false);
    assert.equal('playOnly' in (await (await get(`/q/${share.code}/quiz.json`)).json()), false);
    assert.equal((await dropShare(share)).status, 204);
  }
  // A board quiz can't be played alone, so it can't be play-only either.
  const board = JSON.parse(readFileSync(new URL('../sets/sample.json', import.meta.url), 'utf8'));
  delete board.cover;
  delete board.credits;
  for (const q of [...board.categories.flatMap((c) => c.questions), ...(board.round2?.categories ?? []).flatMap((c) => c.questions), board.final].filter(Boolean)) for (const k of MEDIA_FIELDS) delete q[k];
  const boardShare = await makeShare({ set: board, media: [], playOnly: true });
  assert.equal('playOnly' in boardShare, false);
  for (const share of [only, withFile, boardShare]) assert.equal((await dropShare(share)).status, 204);
});

test('short links: what the website refuses to keep', async () => {
  const ip = newSender(); // nothing here counts against the sender: every one is refused before the counting
  const refused = async (body, opts) => errorOf(await postShare(body, { ip, ...opts }));
  assert.deepEqual(await refused('this is not JSON'), [400, 'not-a-quiz']);
  assert.deepEqual(await refused({}), [400, 'not-a-quiz']);
  assert.deepEqual(await refused({ set: { title: 'x' } }), [400, 'not-a-quiz']);
  assert.deepEqual(await refused({ proquiz: FORMAT_VERSION + 1, set: textQuiz() }), [400, 'share-too-new']);
  const unfinished = textQuiz();
  unfinished.title = '';
  assert.ok(validateSet(clean(unfinished)).length > 0);
  assert.deepEqual(await refused({ set: unfinished }), [400, 'share-has-problems']);
  const { set, media } = await pictureQuiz();
  assert.deepEqual(await refused({ set }), [400, 'share-bad-media']); // the quiz names files, the list doesn't
  assert.deepEqual(await refused({ set, media: media.slice(1) }), [400, 'share-bad-media']);
  assert.deepEqual(await refused({ set: quickSample, media: usedFiles(quickSample).map((name) => ({ name, size: 10 })) }), [400, 'share-bad-media']); // the editor's own file names
  assert.deepEqual(await refused({ set: textQuiz(), media: [{ name: `${'a'.repeat(16)}.png`, size: 10 }] }), [400, 'share-bad-media']);
  assert.deepEqual(await refused({ set, media: media.map((m, i) => (i ? m : { ...m, size: MAX_SHARE_FILE + 1 })) }), [413, 'share-too-big']);
  // A body over 700 KB is refused by its size, said or not.
  const fat = JSON.stringify({ set: textQuiz(), pad: 'x'.repeat(720 * 1024) });
  assert.deepEqual(await refused(fat), [413, 'share-too-big']);
  const unsaid = await get('/api/share', { method: 'POST', headers: { 'CF-Connecting-IP': ip }, body: new Blob([fat]).stream(), duplex: 'half' });
  assert.deepEqual(await errorOf(unsaid), [413, 'share-too-big']);
  assert.deepEqual(await errorOf(await get('/api/share')), [405, 'not-allowed']);
  assert.deepEqual(await errorOf(await get('/api/share/K7M2XQ4R')), [405, 'not-allowed']);
  assert.deepEqual(await errorOf(await get('/api/share/K7M2XQ4R/files')), [404, 'not-found']);
  assert.deepEqual(await errorOf(await get('/api/shares')), [404, 'not-here']); // the rest of /api/ is still not here
  // None of it counted: the sender can still make its three links.
  for (let i = 0; i < SHARE_PER_HOUR; i++) assert.equal((await dropShare(await makeShare({ set: textQuiz() }, { ip }))).status, 204);
});

test('short links: only this site’s pages and a laptop’s editor may write; the editor gets CORS answers, other sites none', async () => {
  const LAPTOP = 'http://localhost:3000';
  const share = await makeShare({ set: textQuiz() }, { headers: { Origin: LAPTOP } });
  // The laptop's editor: asked first (preflight), then answered so the page may read it.
  for (const path of ['/api/share', `/api/share/${share.code}`, `/api/share/${share.code}/files/${'a'.repeat(16)}.png`, `/q/${share.code}/quiz.json`]) {
    const pre = await get(path, { method: 'OPTIONS', headers: { Origin: LAPTOP, 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'x-proquiz-share' } });
    assert.equal(pre.status, 204, path);
    assert.equal(pre.headers.get('access-control-allow-origin'), LAPTOP, path);
    assert.match(pre.headers.get('access-control-allow-methods'), /POST.*PUT.*DELETE/, path);
    assert.match(pre.headers.get('access-control-allow-headers'), /content-type.*x-proquiz-share/, path);
    assert.match(pre.headers.get('vary'), /Origin/, path);
  }
  for (const origin of [LAPTOP, 'http://127.0.0.1:3456', 'http://[::1]:3000', 'http://localhost']) {
    const r = await get(`/q/${share.code}/quiz.json`, { headers: { Origin: origin } });
    assert.equal(r.status, 200, origin);
    assert.equal(r.headers.get('access-control-allow-origin'), origin, origin);
    assert.match(r.headers.get('vary'), /Origin/, origin);
  }
  const made = await postShare({ set: textQuiz() }, { headers: { Origin: 'http://127.0.0.1:3000' } });
  assert.equal(made.status, 201);
  assert.equal(made.headers.get('access-control-allow-origin'), 'http://127.0.0.1:3000');
  assert.equal((await dropShare(await made.json(), undefined)).status, 204);
  // A refusal can be read by the editor too (it shows why).
  const refusedHere = await postShare({}, { headers: { Origin: LAPTOP } });
  assert.equal(refusedHere.status, 400);
  assert.equal(refusedHere.headers.get('access-control-allow-origin'), LAPTOP);
  // Another website: it may not write, and it can't read the answers from a page (no CORS header). Reading with
  // the link is open to anyone, as the link itself is.
  for (const origin of ['https://evil.example', 'https://localhost:3000', 'http://localhost.evil.example', 'http://localhost:3000.evil.example', 'null']) {
    const h = { Origin: origin };
    const pre = await get('/api/share', { method: 'OPTIONS', headers: h });
    assert.equal(pre.headers.get('access-control-allow-origin'), null, origin);
    assert.equal(pre.headers.get('access-control-allow-methods'), null, origin);
    const post = await postShare({ set: textQuiz() }, { headers: h });
    assert.deepEqual(await errorOf(post), [403, 'forbidden'], origin);
    assert.equal(post.headers.get('access-control-allow-origin'), null, origin);
    assert.match(post.headers.get('vary'), /Origin/, origin);
    assert.deepEqual(await errorOf(await putShared(share, `${'a'.repeat(16)}.png`, TINY_PNG, { ...h, 'x-proquiz-share': share.key })), [403, 'forbidden'], origin);
    assert.deepEqual(await errorOf(await dropShare(share, { ...h, 'x-proquiz-share': share.key })), [403, 'forbidden'], origin);
    const read = await get(`/q/${share.code}/quiz.json`, { headers: h });
    assert.equal(read.status, 200, origin);
    assert.equal(read.headers.get('access-control-allow-origin'), null, origin);
  }
  // The site's own pages send their own origin on a POST; no Origin at all (a script, the owner's command) is fine too.
  assert.equal((await dropShare(share, { Origin: base, 'x-proquiz-share': share.key })).status, 204);
  // A room's addresses and the pages never get CORS headers.
  assert.equal((await get('/r/ABCDEF', { headers: { Origin: LAPTOP } })).headers.get('access-control-allow-origin'), null);
});

test('short links: one sender makes only so many an hour (`share-busy`), others are not held up', async () => {
  const ip = newSender();
  const made = [];
  for (let i = 0; i < SHARE_PER_HOUR; i++) made.push(await makeShare({ set: textQuiz() }, { ip }));
  assert.equal(new Set(made.map((s) => s.code)).size, SHARE_PER_HOUR);
  const busy = await postShare({ set: textQuiz() }, { ip });
  assert.deepEqual(await errorOf(busy), [429, 'share-busy']);
  const wait = Number(busy.headers.get('retry-after'));
  assert.ok(wait >= 1 && wait <= 3600, `Retry-After ${wait}`);
  // Removing a link gives nothing back: it is the making that is counted.
  assert.equal((await dropShare(made[0])).status, 204);
  assert.equal((await postShare({ set: textQuiz() }, { ip })).status, 429);
  made.push(await makeShare({ set: textQuiz() })); // somebody else
  for (const s of made.slice(1)) assert.equal((await dropShare(s)).status, 204);
});

test('short links: tries are counted too: after ten times its links an hour a sender is refused unread, and an IPv6 home network is one sender', async () => {
  const ip = newSender();
  // Refused tries cost the sender no link (the test above), but there is an end to them.
  for (let i = 0; i < SHARE_PER_HOUR * 10; i++) assert.deepEqual(await errorOf(await postShare({}, { ip })), [400, 'not-a-quiz'], `try ${i + 1}`);
  const busy = await postShare({ set: textQuiz() }, { ip });
  assert.deepEqual(await errorOf(busy), [429, 'share-busy'], 'a good quiz is not read either');
  const wait = Number(busy.headers.get('retry-after'));
  assert.ok(wait >= 1 && wait <= 3600, `Retry-After ${wait}`);
  // A body that is too big is thrown away unread as well, and the connection survives it.
  assert.deepEqual(await errorOf(await postShare(JSON.stringify({ pad: 'x'.repeat(720 * 1024) }), { ip })), [429, 'share-busy']);
  const other = await makeShare({ set: textQuiz() }); // somebody else is not held up
  assert.equal((await dropShare(other)).status, 204);
  // Every address of one IPv6 network (its first 64 bits) is the same sender.
  const net = `2001:db8:77:${(++senders).toString(16)}`;
  const made = [];
  for (let i = 0; i < SHARE_PER_HOUR; i++) made.push(await makeShare({ set: textQuiz() }, { ip: `${net}:${i + 1}::${i + 9}` }));
  assert.deepEqual(await errorOf(await postShare({ set: textQuiz() }, { ip: `${net}:aaaa:bbbb:cccc:dddd` })), [429, 'share-busy']);
  made.push(await makeShare({ set: textQuiz() }, { ip: `2001:db8:78:${senders.toString(16)}::1` })); // the network next door
  for (const s of made) assert.equal((await dropShare(s)).status, 204);
});

test('short links: a full shelf takes no more pictures (`share-full`), but a quiz without files still gets a link', async () => {
  // 6 MiB here, the last half for quizzes without files: two quizzes that each say 2 MiB of pictures don't both fit.
  const a = await coverQuiz(bigPng(2 * 1024 * 1024));
  const b = await coverQuiz(bigPng(2 * 1024 * 1024 + 1));
  const first = await makeShare({ set: a.set, media: a.media }); // counted from the start, before its file is here
  assert.deepEqual(await errorOf(await postShare({ set: b.set, media: b.media })), [507, 'share-full']);
  const text = await makeShare({ set: textQuiz() });
  assert.equal((await get(`/q/${text.code}/quiz.json`)).status, 200);
  // Room again once the first one is gone.
  assert.equal((await dropShare(first)).status, 204);
  const second = await makeShare({ set: b.set, media: b.media });
  assert.equal((await dropShare(second)).status, 204);
  assert.equal((await dropShare(text)).status, 204);
});

// ----- the top list of a short link (docs/dev/leaderboard-plan.md) -----

const boardSample = JSON.parse(readFileSync(new URL('../sets/sample.json', import.meta.url), 'utf8'));
const device = (n) => `device-${String(n).padStart(4, '0')}-abcdefghijkl`;
const postScore = (share, score, { ip = '10.8.0.1', headers = {}, raw = null } = {}) =>
  get(`/q/${share.code}/scores`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip, ...headers }, body: raw ?? JSON.stringify(score) });
const readBoard = async (share, query = '') => (await get(`/q/${share.code}/scores${query}`)).json();

test('the top list: empty at first, a score with a name lands on it, and only the best per name and device counts', async () => {
  const share = await makeShare({ set: textQuiz() });
  const empty = await get(`/q/${share.code}/scores`);
  assert.equal(empty.status, 200);
  assert.equal(empty.headers.get('cache-control'), 'no-store');
  assert.match(empty.headers.get('x-robots-tag') ?? '', /noindex/);
  assert.deepEqual(await empty.json(), { top: [], count: 0, me: null, of: 16 });

  const kari = { name: '  Kari ', right: 10, of: 16, points: 8000, device: device(1) };
  const first = await postScore(share, kari);
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { top: [{ rank: 1, name: 'Kari', right: 10, points: 8000, me: true }], count: 1, me: { rank: 1, name: 'Kari', right: 10, points: 8000, me: true }, of: 16, improved: true });
  // Somebody else, better: Kari is number 2. The same name on another device is another row.
  const ola = await (await postScore(share, { name: 'Ola', right: 12, of: 16, points: 9500, device: device(2) })).json();
  assert.deepEqual([ola.me.rank, ola.count, ola.improved], [1, 2, true]);
  const other = await (await postScore(share, { name: 'Kari', right: 5, of: 16, points: 4000, device: device(3) })).json();
  assert.deepEqual([other.me.rank, other.count], [3, 3]);
  // Kari again, worse: the list stays, and she is told her best still stands.
  const worse = await (await postScore(share, { ...kari, right: 9, points: 7000 })).json();
  assert.deepEqual([worse.improved, worse.count, worse.me.points, worse.me.rank], [false, 3, 8000, 2]);
  // … and better, written in capitals: the same row, the new score and spelling, now on top.
  const better = await (await postScore(share, { ...kari, name: 'KARI', right: 13, points: 11000 })).json();
  assert.deepEqual([better.improved, better.count, better.me], [true, 3, { rank: 1, name: 'KARI', right: 13, points: 11000, me: true }]);
  assert.deepEqual(better.top.map((r) => [r.rank, r.name, r.points, r.me ?? false]), [[1, 'KARI', 11000, true], [2, 'Ola', 9500, false], [3, 'Kari', 4000, false]]);
  // Anybody reads the list; nothing in it says which device a row came from. With a name and device: that row's place.
  const read = await readBoard(share);
  assert.deepEqual([read.count, read.me, read.top.some((r) => r.me)], [3, null, false]);
  assert.ok(!JSON.stringify(read).includes('device-'), 'the device ids stay on the website');
  const mine = await readBoard(share, `?device=${device(2)}&name=ola`);
  assert.deepEqual(mine.me, { rank: 2, name: 'Ola', right: 12, points: 9500, me: true });
  assert.equal((await readBoard(share, '?device=nope&name=Ola')).me, null);
  // A name is a stranger's text: kept as the text it is, one tidy line, never longer than 20 letters.
  const hostile = await (await postScore(share, { name: '<b>Kari</b>\n‮' + 'x'.repeat(40), right: 1, of: 16, points: 600, device: device(4) })).json();
  assert.equal(hostile.me.name, '<b>Kari</b> xxxxxxxx');
  // The list goes with the quiz ("Stop sharing this link").
  assert.equal((await dropShare(share)).status, 204);
  assert.deepEqual(await errorOf(await get(`/q/${share.code}/scores`)), [404, 'share-gone']);
  assert.deepEqual(await errorOf(await postScore(share, kari)), [404, 'share-gone']);
});

test('the top list: equal scores share a place, a full list drops the lowest, and it counts only the playable questions', async () => {
  const share = await makeShare({ set: textQuiz(), left: [{ s: 0, i: 0 }] }); // one question was left out: 15 are played
  assert.equal((await readBoard(share)).of, 15);
  assert.deepEqual(await errorOf(await postScore(share, { name: 'A', right: 1, of: 16, points: 600, device: device(1) })), [400, 'score-bad']);
  for (let n = 1; n <= SCORES_MAX; n++) assert.equal((await postScore(share, { name: `P${n}`, right: 2, of: 15, points: 1000 + n * 100, device: device(n) }, { ip: `10.8.1.${n}` })).status, 200);
  // The same score as P3 (1300), later: the same place, listed after.
  const tie = await (await postScore(share, { name: 'Tie', right: 2, of: 15, points: 1300, device: device(20) }, { ip: '10.8.1.20' })).json();
  assert.equal(tie.count, SCORES_MAX);
  assert.deepEqual(tie.top.map((r) => [r.rank, r.name]), [[1, 'P5'], [2, 'P4'], [3, 'P3'], [3, 'Tie'], [5, 'P2']]); // P1 fell off
  assert.equal(tie.me.rank, 3);
  // A score lower than everything on a full list doesn't get on.
  const low = await (await postScore(share, { name: 'Low', right: 2, of: 15, points: 1000, device: device(21) }, { ip: '10.8.1.21' })).json();
  assert.deepEqual([low.count, low.me, low.improved], [SCORES_MAX, null, false]);
  assert.equal((await readBoard(share)).count, SCORES_MAX);
  assert.equal((await dropShare(share)).status, 204);
});

test('the top list: what the website refuses', async () => {
  const share = await makeShare({ set: textQuiz() });
  const ok = { name: 'Kari', right: 2, of: 16, points: 1500, device: device(1) };
  const refused = async (change, opts) => errorOf(await postScore(share, { ...ok, ...change }, opts));
  assert.deepEqual(await refused({ name: '' }), [400, 'score-bad-name']);
  assert.deepEqual(await refused({ name: ' ‮\n ' }), [400, 'score-bad-name']);
  assert.deepEqual(await refused({ name: 7 }), [400, 'score-bad-name']);
  assert.deepEqual(await refused({ device: 'x' }), [400, 'score-bad-device']);
  assert.deepEqual(await refused({ of: 4 }), [400, 'score-bad']);
  assert.deepEqual(await refused({ right: 17 }), [400, 'score-bad']);
  assert.deepEqual(await refused({ points: 3001 }), [400, 'score-bad']); // more than two right answers can give
  assert.deepEqual(await refused({ points: 999 }), [400, 'score-bad']); // … and less
  assert.deepEqual(await refused({ points: 1e7 }), [400, 'score-bad']);
  assert.deepEqual(await refused({}, { raw: 'not json' }), [400, 'score-bad']);
  assert.deepEqual(await refused({}, { raw: JSON.stringify({ ...ok, junk: 'x'.repeat(3000) }) }), [413, 'score-bad']);
  // Another website's page may not write (as for the quiz itself); this site's own pages may.
  assert.deepEqual(await refused({}, { headers: { Origin: 'https://evil.example' } }), [403, 'forbidden']);
  assert.equal((await postScore(share, ok, { headers: { Origin: base } })).status, 200);
  assert.deepEqual(await errorOf(await get(`/q/${share.code}/scores`, { method: 'DELETE' })), [405, 'not-allowed']);
  assert.deepEqual(await errorOf(await get(`/p/${share.code}/scores`)), [404, 'not-found']);
  assert.equal((await readBoard(share)).count, 1, 'nothing that was refused is on the list');
  // A code nobody made, and a board quiz (it can't be played alone, so it has no list).
  assert.deepEqual(await errorOf(await get('/q/K7M2XQ4R/scores')), [404, 'share-gone']);
  assert.deepEqual(await errorOf(await get('/q/K7M2XQ4O/scores')), [404, 'share-gone']);
  const board = structuredClone(boardSample);
  delete board.cover;
  delete board.credits;
  for (const q of [...board.categories.flatMap((c) => c.questions), ...(board.round2?.categories ?? []).flatMap((c) => c.questions), board.final].filter(Boolean)) for (const k of MEDIA_FIELDS) delete q[k];
  const noList = await makeShare({ set: board });
  assert.deepEqual(await errorOf(await get(`/q/${noList.code}/scores`)), [404, 'score-none']);
  assert.deepEqual(await errorOf(await postScore(noList, ok)), [404, 'score-none']);
  assert.equal((await dropShare(share)).status, 204);
  assert.equal((await dropShare(noList)).status, 204);
});

test('the top list: one sender sends only so many scores an hour to one quiz (`score-busy`), refused ones counted; others are not held up', async () => {
  const [share, other] = [await makeShare({ set: textQuiz() }), await makeShare({ set: textQuiz() })];
  const ok = { name: 'Kari', right: 2, of: 16, points: 1500, device: device(1) };
  const ip = '2001:db8:1:2:aaaa::1';
  for (let n = 0; n < SCORES_PER_HOUR; n++) assert.equal((await postScore(share, n % 2 ? ok : { ...ok, of: 3 }, { ip })).status, n % 2 ? 200 : 400);
  // One more, from another address in the same home network, with a header a page might make up: refused unread.
  const r = await postScore(share, ok, { ip: '2001:db8:1:2:bbbb::9', headers: { 'x-proquiz-ip': '10.1.2.3' } });
  assert.equal(r.status, 429);
  assert.ok(Number(r.headers.get('retry-after')) >= 1);
  assert.equal((await r.json()).error, 'score-busy');
  // Somebody else is let in, the same sender on another quiz too, and reading is never counted.
  assert.equal((await postScore(share, { ...ok, device: device(2) }, { ip: '2001:db8:1:3::1' })).status, 200);
  assert.equal((await postScore(other, ok, { ip })).status, 200);
  assert.equal((await readBoard(share)).count, 2);
  assert.equal((await dropShare(share)).status, 204);
  assert.equal((await dropShare(other)).status, 204);
});

// ----- reporting a shared quiz, and the owner's list (docs/dev/safety-plan.md) -----

const report = (share, reason, { ip = '10.7.0.1', headers = {}, raw = null } = {}) =>
  get(`/q/${share.code}/report`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip, ...headers }, body: raw ?? JSON.stringify({ reason }) });
const asOwner = (ip = '10.7.9.9') => ({ Authorization: `Bearer ${SHARE_ADMIN}`, 'CF-Connecting-IP': ip });
const reportedList = async () => (await (await get('/api/share/reports', { headers: asOwner() })).json()).reports;
const reportsOf = async (share) => (await get(`/api/share/${share.code}/reports`, { headers: asOwner() })).json();

test('reports: one per sender, three hide the quiz from everyone but the owner, who keeps it or removes it', async () => {
  const cover = await coverQuiz(bigPng(3000));
  const share = await makeShare({ set: { ...cover.set, title: 'Reported one' }, media: cover.media });
  assert.equal((await putShared(share, cover.name, cover.bytes)).status, 201);
  const fileAt = `/q/${share.code}/files/${cover.name}`;
  // The page for it exists (nothing links to it), and only the owner's password opens the list.
  const page = await get('/admin/reports');
  assert.equal(page.status, 200);
  assert.match(await page.text(), /js\/admin\.js/);
  assert.deepEqual(await errorOf(await get('/api/share/reports')), [401, 'admin-wrong']);
  assert.deepEqual(await errorOf(await get('/api/share/reports', { headers: { Authorization: 'Bearer guess', 'CF-Connecting-IP': '10.7.9.1' } })), [401, 'admin-wrong']);
  assert.deepEqual(await errorOf(await get('/api/share/reports', { method: 'POST', headers: asOwner() })), [405, 'not-allowed']);
  assert.deepEqual((await reportedList()).filter((r) => r.code === share.code), []);
  assert.deepEqual(await errorOf(await get(`/api/share/${share.code}/reports`)), [403, 'share-bad-key']);
  assert.deepEqual(await errorOf(await get(`/api/share/${share.code}/reports`, { headers: { 'x-proquiz-share': share.key } })), [403, 'share-bad-key']); // not even its maker
  assert.deepEqual(await errorOf(await get(`/api/share/${share.code}/reports`, { method: 'DELETE' })), [403, 'share-bad-key']);

  // The first report, and the same sender again: counted once. What isn't a report is refused.
  const first = await report(share, 'explicit');
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { ok: true });
  assert.equal((await report(share, 'other')).status, 200);
  assert.deepEqual(await errorOf(await report(share, 'because')), [400, 'report-bad']);
  assert.deepEqual(await errorOf(await report(share, null, { raw: 'not json' })), [400, 'report-bad']);
  assert.deepEqual(await errorOf(await report(share, 'explicit', { ip: '10.7.0.50', headers: { Origin: 'https://evil.example' } })), [403, 'forbidden']);
  assert.deepEqual(await errorOf(await get(`/q/${share.code}/report`)), [405, 'not-allowed']);
  let seen = await reportsOf(share);
  assert.deepEqual([seen.code, seen.hidden, seen.count, seen.reasons, seen.title, seen.kind, seen.cover], [share.code, false, 1, { explicit: 1, illegal: 0, other: 0 }, 'Reported one', 'quick', cover.name]);
  assert.deepEqual(seen.reports.map((r) => r.reason), ['explicit']);
  assert.ok(!JSON.stringify(seen).includes('10.7.0.1'), 'no address is kept');
  assert.deepEqual((await reportedList()).filter((r) => r.code === share.code).map((r) => [r.n, r.hidden]), [[1, false]]);
  // A second sender (two addresses in one home network are one): still open for everyone.
  assert.equal((await report(share, 'illegal', { ip: '2001:db8:7:1:aaaa::1' })).status, 200);
  assert.equal((await report(share, 'illegal', { ip: '2001:db8:7:1:bbbb::2' })).status, 200);
  assert.equal((await reportsOf(share)).count, 2);
  assert.equal((await get(`/q/${share.code}/quiz.json`)).status, 200);
  // The third: hidden. The quiz, its files and its top list answer "being checked"; the pages are still served.
  assert.equal((await report(share, 'other', { ip: '10.7.0.3' })).status, 200);
  assert.deepEqual(await errorOf(await get(`/q/${share.code}/quiz.json`)), [404, 'share-checking']);
  assert.deepEqual(await errorOf(await get(fileAt)), [404, 'share-checking']);
  assert.deepEqual(await errorOf(await get(`/q/${share.code}/scores`)), [404, 'share-checking']);
  assert.deepEqual(await errorOf(await get(`/q/${share.code}/quiz.json`, { headers: { Authorization: 'Bearer guess', 'CF-Connecting-IP': '10.7.9.2' } })), [404, 'share-checking']);
  assert.deepEqual(await errorOf(await get(`/q/${share.code}/quiz.json`, { headers: { 'x-proquiz-share': share.key } })), [404, 'share-checking']);
  assert.equal((await get(`/q/${share.code}`)).status, 200);
  assert.equal((await get(`/p/${share.code}`)).status, 200);
  // The owner still reads all of it, and sees why.
  const asOwnerQuiz = await get(`/q/${share.code}/quiz.json`, { headers: asOwner() });
  assert.equal(asOwnerQuiz.status, 200);
  assert.equal((await asOwnerQuiz.json()).set.title, 'Reported one');
  const asOwnerFile = await get(fileAt, { headers: asOwner() });
  assert.equal(asOwnerFile.status, 200);
  assert.equal((await asOwnerFile.arrayBuffer()).byteLength, cover.bytes.length);
  seen = await reportsOf(share);
  assert.deepEqual([seen.hidden, seen.count, seen.reasons], [true, 3, { explicit: 1, illegal: 1, other: 1 }]);
  assert.deepEqual((await reportedList()).filter((r) => r.code === share.code).map((r) => [r.n, r.hidden]), [[3, true]]);
  // Keep: the reports go, everyone reads it again, and it can't be hidden a second time.
  assert.equal((await get(`/api/share/${share.code}/reports`, { method: 'DELETE', headers: asOwner() })).status, 204);
  assert.equal((await get(`/q/${share.code}/quiz.json`)).status, 200);
  assert.equal((await get(fileAt)).status, 200);
  assert.deepEqual((await reportedList()).filter((r) => r.code === share.code), []);
  for (const n of [11, 12, 13, 14]) assert.equal((await report(share, 'explicit', { ip: `10.7.0.${n}` })).status, 200);
  assert.equal((await get(`/q/${share.code}/quiz.json`)).status, 200);
  assert.deepEqual([(await reportsOf(share)).count, (await reportedList()).filter((r) => r.code === share.code)], [0, []]);
  assert.equal((await dropShare(share)).status, 204);

  // Another one, hidden and then removed by the owner: gone for good, and off the list. Its maker could also
  // have stopped sharing it while it was hidden.
  const bad = await makeShare({ set: textQuiz() });
  for (const n of [1, 2, 3]) assert.equal((await report(bad, 'explicit', { ip: `10.7.1.${n}` })).status, 200);
  assert.deepEqual((await reportedList()).filter((r) => r.code === bad.code).map((r) => [r.n, r.hidden]), [[3, true]]);
  assert.equal((await get(`/api/share/${bad.code}`, { method: 'DELETE', headers: asOwner() })).status, 204);
  assert.deepEqual(await errorOf(await get(`/q/${bad.code}/quiz.json`)), [404, 'share-gone']);
  assert.deepEqual(await errorOf(await report(bad, 'explicit', { ip: '10.7.1.9' })), [404, 'share-gone']);
  assert.deepEqual(await errorOf(await get(`/api/share/${bad.code}/reports`, { headers: asOwner() })), [404, 'share-gone']);
  assert.deepEqual((await reportedList()).filter((r) => r.code === bad.code), []);
  const own = await makeShare({ set: textQuiz() });
  for (const n of [1, 2, 3]) assert.equal((await report(own, 'other', { ip: `10.7.2.${n}` })).status, 200);
  assert.equal((await dropShare(own)).status, 204);
  assert.deepEqual((await reportedList()).filter((r) => r.code === own.code), []);
});

test('reports: one sender sends only a few an hour to one quiz, and wrong passwords lock that sender out for the hour', async () => {
  const share = await makeShare({ set: textQuiz() });
  for (let n = 0; n < 5; n++) assert.equal((await report(share, 'explicit', { ip: '10.7.3.1' })).status, 200);
  const busy = await report(share, 'explicit', { ip: '10.7.3.1' });
  assert.equal(busy.status, 429);
  assert.ok(Number(busy.headers.get('retry-after')) >= 1);
  assert.equal((await busy.json()).error, 'report-busy');
  assert.equal((await report(share, 'explicit', { ip: '10.7.3.2' })).status, 200);
  assert.equal((await reportsOf(share)).count, 2);
  // Ten wrong passwords from one sender: then the right one is refused there too, but not for anybody else.
  const guess = (ip, word) => get('/api/share/reports', { headers: { Authorization: `Bearer ${word}`, 'CF-Connecting-IP': ip } });
  for (let n = 0; n < 10; n++) assert.deepEqual(await errorOf(await guess('10.7.4.1', `guess-${n}`)), [401, 'admin-wrong']);
  assert.deepEqual(await errorOf(await guess('10.7.4.1', SHARE_ADMIN)), [429, 'share-busy']);
  assert.equal((await guess('10.7.4.2', SHARE_ADMIN)).status, 200);
  // The same on a quiz's own address: after ten wrong ones the right password no longer opens a hidden quiz from there.
  assert.equal((await report(share, 'explicit', { ip: '10.7.3.3' })).status, 200);
  const read = (ip, word) => get(`/q/${share.code}/quiz.json`, { headers: { Authorization: `Bearer ${word}`, 'CF-Connecting-IP': ip } });
  assert.equal((await read('10.7.5.1', SHARE_ADMIN)).status, 200);
  for (let n = 0; n < 10; n++) assert.deepEqual(await errorOf(await read('10.7.5.1', `guess-${n}`)), [404, 'share-checking']);
  assert.deepEqual(await errorOf(await read('10.7.5.1', SHARE_ADMIN)), [404, 'share-checking']);
  assert.equal((await read('10.7.5.2', SHARE_ADMIN)).status, 200);
  assert.equal((await get(`/api/share/${share.code}`, { method: 'DELETE', headers: asOwner() })).status, 204);
});

test('short links: a quiz is gone when its time is up, opening it late enough keeps it alive, and files that never came are forgotten', { timeout: 40_000 }, async () => {
  const big = await coverQuiz(bigPng(5000));
  const [opened, unread, pending] = [await makeShare({ set: textQuiz() }), await makeShare({ set: textQuiz() }), await makeShare({ set: big.set, media: big.media })];
  const start = Date.now();
  const expiresNow = async () => (await (await get(`/q/${opened.code}/quiz.json`)).json()).expires;
  // Opened right away: more than two thirds of its time is left, so nothing is written.
  assert.equal(await expiresNow(), opened.expires);
  // A score on the top list of the one nobody opens: the list never keeps a quiz alive, and goes with it.
  const score = { name: 'Kari', right: 2, of: 16, points: 1500, device: device(1) };
  assert.equal((await postScore(unread, score)).status, 200);
  // Opened when less is left: the clock starts again from now.
  await sleep(SHARE_TTL / 3 + 600);
  const moved = await expiresNow();
  assert.ok(moved > opened.expires && moved <= Date.now() + SHARE_TTL, `${moved} after ${opened.expires}`);
  // Past the first end: the one nobody opened is gone, and so is the one whose file never came; the opened one lives.
  await sleep(SHARE_TTL / 3);
  assert.equal((await postScore(unread, { ...score, points: 1600 })).status, 200); // late enough to have moved the end, if scores did that
  assert.equal((await readBoard(unread)).count, 1);
  await sleep(Math.max(0, start + SHARE_TTL + 700 - Date.now()));
  assert.deepEqual(await errorOf(await get(`/q/${unread.code}/scores`)), [404, 'share-gone']);
  assert.deepEqual(await errorOf(await postScore(unread, score)), [404, 'share-gone']);
  assert.deepEqual(await errorOf(await get(`/q/${unread.code}/quiz.json`)), [404, 'share-gone']);
  assert.deepEqual(await errorOf(await dropShare(unread)), [404, 'share-gone']);
  assert.deepEqual(await errorOf(await putShared(pending, big.name, big.bytes)), [404, 'share-gone']);
  const r = await get(`/q/${opened.code}/quiz.json`);
  assert.equal(r.status, 200);
  const last = (await r.json()).expires;
  // Left alone, it goes too.
  await sleep(Math.max(0, last + 700 - Date.now()));
  assert.deepEqual(await errorOf(await get(`/q/${opened.code}/quiz.json`)), [404, 'share-gone']);
});
