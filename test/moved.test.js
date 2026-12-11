// The website's move to its own address (web/moved.js): which requests to the first address (any *.workers.dev
// host; a made-up one here) are sent on, and which are answered where they are. `npm run test:web` checks the
// same through the real Worker.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { movedTo, OLD_HOSTS } from '../web/moved.js';
import { WEBSITE } from '../lib/sharelink.js';

const OLD = 'https://proquiz.example.workers.dev';
const at = (path, method = 'GET', upgrade = null, origin = OLD) => movedTo(method, new URL(path, origin), upgrade);

test('the new address is not a workers.dev one, and has no slash at the end', () => {
  assert.equal(OLD_HOSTS.test(new URL(WEBSITE).hostname), false);
  assert.match(WEBSITE, /^https:\/\/[a-z0-9.-]+$/);
});

test('pages at the old address go to the same page at the new one, with what came after the ?', () => {
  for (const path of ['/', '/host', '/editor', '/display', '/quiz', '/play', '/join', '/admin/reports', '/?bad=1', '/r/ABC234', '/r/abc234', '/r/ABC234/', '/r/ABC234/display', '/r/ABC234/display?embedded', '/q/K7M2XQ4R', '/q/k7m2xq4r/', '/p/K7M2XQ4R', '/p/K7M2XQ4R?x=1', '/nothing-here']) {
    assert.equal(at(path), `${WEBSITE}${path}`, path);
    assert.equal(at(path, 'HEAD'), `${WEBSITE}${path}`, `HEAD ${path}`);
  }
  assert.equal(movedTo('GET', new URL('https://PROQUIZ.Example.Workers.DEV/quiz')), `${WEBSITE}/quiz`);
  assert.equal(movedTo('GET', new URL(`${OLD}//evil.example/x`)), `${WEBSITE}//evil.example/x`); // never to another site
});

test('what a program fetches is answered at the old address: the API, sockets, files, a shared quiz’s data', () => {
  for (const path of ['/api/share', '/api/share/K7M2XQ4R', '/api/share/reports', '/api/sets', '/api', '/r/ABC234/ws', '/r/ABC234/files', '/r/ABC234/files/a.png', '/r/ABC234/api/pictures/search', '/q/K7M2XQ4R/quiz.json', '/q/K7M2XQ4R/files/0123456789abcdef.png', '/q/K7M2XQ4R/scores', '/q/K7M2XQ4R/scores?device=x', '/q/K7M2XQ4R/report', '/p/K7M2XQ4R/files/x']) {
    assert.equal(at(path), null, path);
  }
  assert.equal(at('/r/ABC234', 'GET', 'websocket'), null);
  for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH']) for (const path of ['/', '/host', '/q/K7M2XQ4R', '/api/share']) assert.equal(at(path, method), null, `${method} ${path}`);
});

test('nothing moves at the new address, on localhost or anywhere else', () => {
  for (const origin of [WEBSITE, 'http://localhost:8787', 'http://127.0.0.1:3499', 'https://workers.dev', 'https://workers.dev.example', 'https://notworkers.developer']) {
    for (const path of ['/', '/host', '/quiz', '/r/ABC234', '/q/K7M2XQ4R']) assert.equal(at(path, 'GET', null, origin), null, origin + path);
  }
});

// The pages are static files; the Worker only sees the ones wrangler.toml lists in `run_worker_first`.
test('wrangler.toml: every page of the website runs the Worker first, so it can be sent on', () => {
  const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  const first = JSON.parse(/^run_worker_first = (\[.*\])$/m.exec(toml)[1]);
  // scripts/web-build.mjs: home.html is the front page, index.html is join.html, web/pages/ go under /admin/.
  const pages = readdirSync(new URL('../public/', import.meta.url)).filter((f) => f.endsWith('.html')).map((f) => (f === 'home.html' ? '/' : f === 'index.html' ? '/join' : `/${f.slice(0, -5)}`));
  assert.ok(pages.length >= 6);
  for (const page of pages) assert.ok(first.includes(page), `${page} is missing in run_worker_first`);
  assert.ok(first.includes('/admin/*'));
  assert.match(toml, /^routes = \[\{ pattern = "([^"]+)", custom_domain = true \}\]$/m);
  assert.equal(/^routes = \[\{ pattern = "([^"]+)"/m.exec(toml)[1], new URL(WEBSITE).hostname);
  assert.match(toml, /^workers_dev = true$/m);
});
