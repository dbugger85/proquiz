// The website version's Worker (docs/dev/web-plan.md §1.5): the pages are static assets (dist/web, built by
// scripts/web-build.mjs), and everything under /r/<code> belongs to a room: the phone page, the TV page, the
// WebSocket (handed to the room's Durable Object) and the room's pictures and clips. Wrangler bundles this file
// with lib/hub.js and the rest (the one place ProQuiz uses a bundler).
//
// Short quiz links (docs/dev/shortlink-plan.md): `/q/<CODE>` and `/p/<CODE>` are the "You got a quiz" and the
// play-alone page for a quiz kept on the website, `/q/<CODE>/quiz.json` and `/q/<CODE>/files/<name>` are the quiz
// and its pictures and clips, `/q/<CODE>/scores` is its top list (docs/dev/leaderboard-plan.md), and `/api/share…`
// makes and removes one. Anyone can report a shared quiz (`POST /q/<CODE>/report`, docs/dev/safety-plan.md), and the
// owner reads the reports with a password: `/api/share/reports` (the list), `/api/share/<CODE>/reports` (one quiz's). The Worker only finds the way: the checks
// and the hashing happen in the Durable Objects (web/shelf.js, web/share.js), which have the CPU time for it.

import { Room } from './room.js';
import { Share } from './share.js';
import { Shelf } from './shelf.js';
import { drain } from './serve.js';
import { normalizeCode } from '../lib/room.js';
import { FILE_NAME } from '../lib/validate.js';
import { normalizeShareCode, SHARE_FILE } from '../lib/shortlink.js';
import { SECURITY_HEADERS, NOINDEX } from './headers.js';
import { movedTo } from './moved.js';

export { Room, Share, Shelf };

const notFound = (what = 'not found') => new Response(what, { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS } });

// A page from the assets (join.html = the phone page, display.html = the TV), with the security headers.
async function servePage(env, req, path) {
  const url = new URL(req.url);
  const res = await env.ASSETS.fetch(new Request(new URL(path, url.origin), { method: 'GET', headers: req.headers }));
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  return out;
}

// ----- short quiz links -----

const say = (error, status) => new Response(JSON.stringify({ error }), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' } });
// The laptop version's editor page (http://localhost:<port> and the like) may make, read and remove short links
// here: the only other origin that gets an answer it can read.
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/;
const CORS_ASKED = { 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'content-type, x-proquiz-share', 'Access-Control-Max-Age': '86400' };

// Everything under /api/share, /q/ and /p/; null for another /api/ address. Every answer says `Vary: Origin`,
// a laptop's editor gets its CORS headers, and /q/ and /p/ are kept out of search engines.
async function shared(req, env, url) {
  const path = url.pathname;
  const api = path === '/api/share' || path.startsWith('/api/share/');
  if (!api && !/^\/[qp]\//.test(path)) return null;
  const origin = req.headers.get('Origin');
  const local = origin !== null && LOCAL_ORIGIN.test(origin);
  const res = await sharedAnswer(req, env, url, { api, origin, local });
  const out = res.status >= 300 && res.status < 400 ? new Response(null, res) : new Response(res.body, res);
  out.headers.append('Vary', 'Origin');
  if (local) out.headers.set('Access-Control-Allow-Origin', origin);
  if (!api) for (const [k, v] of Object.entries(NOINDEX)) out.headers.set(k, v);
  return out;
}

async function sharedAnswer(req, env, url, { api, origin, local }) {
  const refuse = async (error, status) => {
    await drain(req); // or workerd drops the connection with the body unread
    return say(error, status);
  };
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: local ? CORS_ASKED : {} });
  // Making, filling and removing: from this site's own pages, a laptop's editor, or no page at all (no Origin).
  if (req.method !== 'GET' && origin !== null && origin !== url.origin && !local) return refuse('forbidden', 403);
  const parts = url.pathname.split('/').slice(api ? 3 : 2); // after /api/share or /q: [<code>, …]
  if (parts.at(-1) === '' && parts.length > 1) parts.pop(); // /q/<CODE>/
  const kind = api ? 'api' : url.pathname[1];
  if (api && parts.length === 0) {
    if (req.method !== 'POST') return refuse('not-allowed', 405);
    // The Shelf counts per sender; it gets the address as Cloudflare saw it (a page can't set this header there).
    const headers = new Headers(req.headers);
    headers.set('x-proquiz-ip', req.headers.get('CF-Connecting-IP') ?? '');
    return env.SHELF.get(env.SHELF.idFromName('shelf')).fetch(new Request(req, { headers }));
  }
  // The owner's list of reported quizzes ("reports" can't be a code: a code has eight characters).
  if (api && parts.length === 1 && parts[0] === 'reports') {
    if (req.method !== 'GET') return refuse('not-allowed', 405);
    const headers = new Headers(req.headers);
    headers.set('x-proquiz-ip', req.headers.get('CF-Connecting-IP') ?? '');
    return env.SHELF.get(env.SHELF.idFromName('shelf')).fetch(new Request(req, { headers }));
  }
  let code = null;
  let name = null;
  try {
    code = normalizeShareCode(decodeURIComponent(parts[0] ?? ''));
    if (parts[1] === 'files' && parts.length === 3) name = decodeURIComponent(parts[2]);
  } catch {
    code = null;
  }
  const page = parts.length === 1 && kind !== 'api';
  const quiz = kind === 'q' && parts.length === 2 && parts[1] === 'quiz.json';
  const file = kind !== 'p' && name !== null;
  const remove = kind === 'api' && parts.length === 1;
  const scores = kind === 'q' && parts.length === 2 && parts[1] === 'scores'; // the top list: read it, or add a score
  const report = kind === 'q' && parts.length === 2 && parts[1] === 'report'; // "Report this quiz"
  const reports = kind === 'api' && parts.length === 2 && parts[1] === 'reports'; // the owner: read them, or clear them (Keep)
  if (!page && !quiz && !file && !remove && !scores && !report && !reports) return refuse('not-found', 404);
  const methods = scores ? ['GET', 'POST'] : report ? ['POST'] : reports ? ['GET', 'DELETE'] : [page || quiz ? 'GET' : remove ? 'DELETE' : kind === 'api' ? 'PUT' : 'GET'];
  if (!methods.includes(req.method)) return refuse('not-allowed', 405);
  if (page) {
    if (parts[0] === '') return Response.redirect(`${url.origin}/`, 302);
    // The code in upper case, as it is read aloud; the pages read it from the address.
    if (code && parts[0] !== code) return Response.redirect(`${url.origin}/${kind}/${code}${url.search}`, 302);
    // Something that can't be a code gets the same page (it says the link doesn't work), as "not found".
    const res = await servePage(env, req, kind === 'q' ? '/quiz' : '/play');
    return code ? res : new Response(res.body, { status: 404, headers: res.headers });
  }
  // A code or a file name that can't be one: no need to ask anybody.
  if (!code) return refuse('share-gone', 404);
  if (file && !SHARE_FILE.test(name)) return refuse('share-bad-file', 404);
  const tail = quiz ? '/quiz.json' : file ? `/files/${name}` : scores ? `/scores${url.search}` : report ? '/report' : reports ? '/reports' : '';
  // The quiz's object counts scores per sender: it gets the address as Cloudflare saw it (a page can't set this
  // header there, and whatever a request brought under that name is written over).
  const headers = new Headers(req.headers);
  headers.set('x-proquiz-ip', req.headers.get('CF-Connecting-IP') ?? '');
  return env.SHARES.get(env.SHARES.idFromName(code)).fetch(new Request(new URL(`${kind === 'api' ? '/api/share' : '/q'}/${code}${tail}`, url.origin), new Request(req, { headers })));
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    // A page opened at the website's first address goes to the same page at the new one (web/moved.js).
    // Not before MOVE_AFTER (wrangler.toml): until then not every home network can find the new address yet. A 302,
    // so a browser never remembers the jump for good.
    const moved = Date.now() >= (env.MOVE_AFTER ? Date.parse(env.MOVE_AFTER) : 0) && movedTo(req.method, url, req.headers.get('Upgrade'));
    if (moved) return new Response(null, { status: 302, headers: { Location: moved, ...NOINDEX } });
    const short = await shared(req, env, url);
    if (short) return short;
    const m = /^\/r\/([^/]*)(\/.*)?$/.exec(url.pathname);
    if (m) {
      let code = null;
      try {
        code = normalizeCode(decodeURIComponent(m[1]));
      } catch {
        code = null;
      }
      const rest = m[2] ?? '';
      // A typo in the address bar: back to the front page, which says what a code looks like.
      if (!code) return rest === '/ws' ? notFound('no such room') : Response.redirect(`${url.origin}/?bad=1`, 302);
      // The code as the host made it (upper case), so the pages read the same room from the address.
      if (m[1] !== code) return Response.redirect(`${url.origin}/r/${code}${rest}${url.search}`, 302);
      if (rest === '' || rest === '/') return servePage(env, req, '/join');
      if (rest === '/display') return servePage(env, req, '/display');
      const room = () => env.ROOMS.get(env.ROOMS.idFromName(code));
      // The room's Durable Object gets the request as it came, plus the code it serves.
      const toRoom = () => {
        const headers = new Headers(req.headers);
        headers.set('x-proquiz-room', code);
        return room().fetch(new Request(req, { headers }));
      };
      if (rest === '/ws') return toRoom();
      // The editor's picture and song search run in the room (key checked there), so a download has the Durable
      // Object's CPU budget rather than this Worker's 10 ms.
      if (/^\/api\/(pictures|songs)\/(search|fetch)$/.test(rest)) return toRoom();
      // The quiz's pictures and clips (web-plan.md §3): the host's browser puts them into the room (`PUT`, key
      // checked there), lists them (`GET /files`) and drops one (`DELETE`); the TV and host pages fetch them, with
      // Range. A name the room doesn't have falls back to the built-in quizzes' files in the assets.
      if (rest === '/files') return req.method === 'GET' ? toRoom() : notFound();
      const f = /^\/files\/([^/]+)$/.exec(rest);
      if (f) {
        let name = '';
        try {
          name = decodeURIComponent(f[1]);
        } catch {
          name = '';
        }
        if (!FILE_NAME.test(name)) {
          await drain(req); // or workerd drops the connection with the body unread
          return notFound();
        }
        if (req.method === 'PUT' || req.method === 'DELETE') return toRoom();
        if (req.method !== 'GET') return notFound();
        const own = await toRoom();
        if (own.status !== 404) return own;
        const res = await env.ASSETS.fetch(new Request(new URL(`/sets/files/${encodeURIComponent(name)}`, url.origin), { method: 'GET', headers: req.headers }));
        const out = new Response(res.body, res);
        out.headers.set('X-Content-Type-Options', 'nosniff');
        return out;
      }
      return notFound();
    }
    // The laptop's /api/ (the editor's quizzes on disk) doesn't exist here: the website keeps quizzes in the browser,
    // and the picture and song search live under the room (/r/<code>/api/…).
    if (url.pathname.startsWith('/api/')) {
      await drain(req);
      return new Response('{"error":"not-here"}', { status: 404, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
    }
    return env.ASSETS.fetch(req);
  },
};
