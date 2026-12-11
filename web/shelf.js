// The bookkeeping for shared quizzes (docs/dev/shortlink-plan.md): one Durable Object for the whole website
// (`idFromName('shelf')`) that decides whether a new short link may be made, and keeps count. `POST /api/share`
// ends here: the quiz is checked (checkShare() in lib/shortlink.js: a real, finished quiz, with exactly the files
// it names), the sender's and the website's limits are counted, a free code is drawn, and the quiz's own object
// (web/share.js) is made. What is kept: a row per shared quiz (code, bytes, when it ends), counters per sender and
// per day, and each day's secret. A sender is `sha256(IP address + that day's secret)`, forgotten after two days;
// the IP address itself is never stored (an IPv6 address counts as its network, senderOf() in lib/shortlink.js).
//
// The limits (decision 9): one sender 20 links an hour, 60 a day and 200 MB a day; everybody 1 GB a day; all
// shared quizzes together SHARE_BUDGET (4 GB of Cloudflare's free 5), where the last 200 MB take only quizzes
// without pictures and clips, so a short link can still be made when the pictures no longer fit.
//
// Tries are counted too, refused ones included, but only in memory (nothing is written for a refused request):
// after TRIES_PER_LINK times its links an hour a sender is answered `share-busy` unread until the hour is over,
// so nobody can keep this one object busy checking big quizzes that will never be kept.

import { DurableObject } from 'cloudflare:workers';
import { newKey } from '../lib/room.js';
import { FORMAT_VERSION } from '../lib/fileformat.js';
import { SHARE_DAYS, DAY_MS, SHARE_BUDGET, checkShare, newShareCode, shareExpiry, senderOf } from '../lib/shortlink.js';
import { readUpTo } from './serve.js';

export const MAX_SHARE_BODY = 700 * 1024; // the body of POST /api/share: the quiz (600 KB at most) and its file list
export const SHARE_PER_HOUR = 20; // links one sender may make
export const SHARE_PER_DAY = 60;
export const TRIES_PER_LINK = 10; // tries an hour, refused ones included: this many for each link the sender may make (200)
const MAX_TRIERS = 5000; // senders whose tries are remembered at a time
export const SENDER_BYTES_PER_DAY = 200 * 1024 * 1024;
export const ALL_BYTES_PER_DAY = 1024 * 1024 * 1024; // everybody together
export const TEXT_RESERVE = 200 * 1024 * 1024; // the end of the budget, for quizzes without files
const HOUR_MS = 60 * 60 * 1000;

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', ...headers } });
const STATUS = { 'share-too-big': 413 }; // checkShare()'s other refusals are 400
const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');

export class Shelf extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    // Tests pass small ones (never set on the real website: they are not in wrangler.toml).
    this.ttl = Number(env.SHARE_TTL_MS) || SHARE_DAYS * DAY_MS;
    this.perHour = Number(env.SHARE_PER_HOUR) || SHARE_PER_HOUR;
    this.budget = Number(env.SHARE_BUDGET_BYTES) || SHARE_BUDGET;
    this.reserve = Math.min(TEXT_RESERVE, Math.floor(this.budget / 2));
    this.tries = { hour: 0, n: new Map() }; // this hour's tries per sender, in memory only
    this.kept = null; // { day, secret }: the day's secret, read once
    this.sql.exec('CREATE TABLE IF NOT EXISTS shares (code TEXT PRIMARY KEY, bytes INTEGER NOT NULL, expires INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS senders (who TEXT NOT NULL, hour INTEGER NOT NULL, day INTEGER NOT NULL, n INTEGER NOT NULL, bytes INTEGER NOT NULL, PRIMARY KEY (who, hour))');
    this.sql.exec('CREATE TABLE IF NOT EXISTS days (day INTEGER PRIMARY KEY, bytes INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
  }

  one(query, ...args) {
    return this.sql.exec(query, ...args).toArray()[0];
  }

  // The day's secret, made the first time it is needed; older days' secrets go, and with them any way of telling
  // which address a counter belonged to.
  secret(day) {
    if (this.kept?.day === day) return this.kept.secret;
    const k = `secret:${day}`;
    let v = this.one('SELECT v FROM meta WHERE k = ?', k)?.v;
    if (!v) {
      v = hex(globalThis.crypto.getRandomValues(new Uint8Array(16)));
      this.sql.exec("DELETE FROM meta WHERE k LIKE 'secret:%'");
      this.sql.exec('INSERT INTO meta (k, v) VALUES (?, ?)', k, v);
    }
    this.kept = { day, secret: v };
    return v;
  }

  // One more try by this sender this hour: true when it is one too many (then the request is not even read).
  tooMany(who, now) {
    const hour = Math.floor(now / HOUR_MS);
    if (this.tries.hour !== hour || this.tries.n.size > MAX_TRIERS) this.tries = { hour, n: new Map() };
    const n = (this.tries.n.get(who) ?? 0) + 1;
    this.tries.n.set(who, n);
    return n > this.perHour * TRIES_PER_LINK;
  }

  // `POST /api/share` (the only request that comes here; the Worker put the sender's address in `x-proquiz-ip`).
  async fetch(req) {
    const now = Date.now();
    const day = Math.floor(now / DAY_MS);
    const sender = senderOf(req.headers.get('x-proquiz-ip'));
    const who = hex(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${sender}|${this.secret(day)}`))).slice(0, 32);
    if (this.tooMany(who, now)) {
      await readUpTo(req, 0);
      return json({ error: 'share-busy' }, 429, { 'Retry-After': String(Math.max(1, Math.ceil(((Math.floor(now / HOUR_MS) + 1) * HOUR_MS - now) / 1000))) });
    }
    if (Number(req.headers.get('Content-Length')) > MAX_SHARE_BODY) {
      await readUpTo(req, 0);
      return json({ error: 'share-too-big' }, 413);
    }
    const bytes = await readUpTo(req, MAX_SHARE_BODY);
    if (!bytes) return json({ error: 'share-too-big' }, 413);
    let share;
    try {
      share = checkShare(JSON.parse(new TextDecoder().decode(bytes)));
    } catch (err) {
      const code = typeof err?.code === 'string' ? err.code : 'not-a-quiz'; // not JSON at all: not a quiz
      return json({ error: code }, STATUS[code] ?? 400);
    }
    // From here to the row being in, nothing waits: two requests at once can't both take the last place.
    const taken = this.take(share, who, Date.now());
    if (taken.refused) return taken.refused;
    const { code, key, expires, size } = taken;
    let made = false;
    try {
      made = await this.env.SHARES.get(this.env.SHARES.idFromName(code)).create({ code, key, set: share.set, left: share.left, media: share.media, proquiz: FORMAT_VERSION, expires, bytes: size });
    } catch (err) {
      console.error(err);
    }
    if (!made) {
      this.sql.exec('DELETE FROM shares WHERE code = ?', code);
      return json({ error: 'share-busy' }, 503, { 'Retry-After': '5' });
    }
    return json({ code, key, expires, need: share.media.map((f) => f.name) }, 201);
  }

  // Count, and take a code: { code, key, expires, size }, or { refused: <the answer> }. 429 `share-busy` with
  // `Retry-After` when the sender (or everybody) has made enough for now, 507 `share-full` when the shelf is full.
  take(share, who, now) {
    const hour = Math.floor(now / HOUR_MS);
    const day = Math.floor(now / DAY_MS);
    const size = share.setBytes + share.mediaBytes;
    // Tidy first: quizzes whose time is up (each also removes itself), and counters older than yesterday.
    this.sql.exec('DELETE FROM shares WHERE expires < ?', now);
    this.sql.exec('DELETE FROM senders WHERE day < ?', day - 1);
    this.sql.exec('DELETE FROM days WHERE day < ?', day - 1);
    const busy = (until) => ({ refused: json({ error: 'share-busy' }, 429, { 'Retry-After': String(Math.max(1, Math.ceil((until - now) / 1000))) }) });
    const thisHour = this.one('SELECT n FROM senders WHERE who = ? AND hour = ?', who, hour)?.n ?? 0;
    if (thisHour >= this.perHour) return busy((hour + 1) * HOUR_MS);
    const today = this.one('SELECT coalesce(sum(n), 0) AS n, coalesce(sum(bytes), 0) AS bytes FROM senders WHERE who = ? AND day = ?', who, day);
    if (today.n >= SHARE_PER_DAY || today.bytes + size > SENDER_BYTES_PER_DAY) return busy((day + 1) * DAY_MS);
    const all = this.one('SELECT bytes FROM days WHERE day = ?', day)?.bytes ?? 0;
    if (all + size > ALL_BYTES_PER_DAY) return busy((day + 1) * DAY_MS);
    const stored = this.one('SELECT coalesce(sum(bytes), 0) AS bytes FROM shares').bytes;
    if (stored + size > this.budget - (share.media.length ? this.reserve : 0)) return { refused: json({ error: 'share-full' }, 507) };
    let code = newShareCode();
    while (this.one('SELECT code FROM shares WHERE code = ?', code)) code = newShareCode();
    const expires = shareExpiry(now, this.ttl);
    this.sql.exec('INSERT INTO shares (code, bytes, expires) VALUES (?, ?, ?)', code, size, expires);
    this.sql.exec('INSERT INTO senders (who, hour, day, n, bytes) VALUES (?, ?, ?, 1, ?) ON CONFLICT (who, hour) DO UPDATE SET n = n + 1, bytes = bytes + excluded.bytes', who, hour, day, size);
    this.sql.exec('INSERT INTO days (day, bytes) VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET bytes = bytes + excluded.bytes', day, size);
    return { code, key: newKey(), expires, size };
  }

  // From a shared quiz's own object (RPC): its end moved out because someone opened it …
  extend(code, expires, bytes) {
    this.sql.exec('INSERT INTO shares (code, bytes, expires) VALUES (?, ?, ?) ON CONFLICT (code) DO UPDATE SET expires = excluded.expires', code, Number(bytes) || 0, expires);
  }

  // … or it is gone (its time was up, or it was removed), and its bytes are free again.
  drop(code) {
    this.sql.exec('DELETE FROM shares WHERE code = ?', code);
  }
}
