// One shared quiz on the website (docs/dev/shortlink-plan.md): a Durable Object per short-link code, holding the
// quiz, the list of its pictures and clips, and their bytes in 1 MiB pieces, in its own SQLite storage. The Shelf
// (web/shelf.js) makes it (`create`) once the quiz has passed every check; the maker's browser then uploads each
// file (`PUT`, with the key the Shelf handed out), and the quiz is `live` when the last one is in (at once, when
// it has none). Until then it is `pending`: nobody can read it, and it is thrown away after half an hour.
//
// Nothing is written for a code nobody made: the tables are made in `create`, and every other request only looks
// whether they are there. A quiz goes away when its time is up (the alarm; reads check the clock too), when its
// maker stops sharing it (the key) or when the owner removes it (the `SHARE_ADMIN` secret, when one is set), and
// then the object is empty again. Checking a file (its size, its kind by its bytes, its name by its hash) happens
// here, with a Durable Object's CPU budget, not in the Worker.
//
// A live Quick quiz also has a top list (docs/dev/leaderboard-plan.md, lib/leaderboard.js): the scores of those who
// played it alone at /p/<CODE> and wrote a name, one row per name and device (the best), in a `scores` table that
// is made with the first score and goes with everything else when the quiz goes. `GET /q/<CODE>/scores` reads the
// top of it, `POST` adds a score. Reading or adding never moves the quiz's end: opening the quiz does that.
//
// Anyone with the link can report the quiz (docs/dev/safety-plan.md, lib/report.js): `POST /q/<CODE>/report`, one
// per sender, in a `reports` table made with the first one. After REPORTS_TO_HIDE of them the quiz is `hidden`:
// reading it answers 404 `share-checking` to everyone but the owner (the SHARE_ADMIN password), who sees the reports
// (`GET /api/share/<CODE>/reports`) and either keeps the quiz (`DELETE` on the same address: the reports go, it is
// readable again, and later reports are not counted) or removes it. The Shelf is told, for the owner's list.

import { DurableObject } from 'cloudflare:workers';
import { SHARE_DAYS, DAY_MS, SHARE_FILE, shareExpiry, shouldRefresh, fileKindOk, fileHashOk } from '../lib/shortlink.js';
import { senderOf } from '../lib/shortlink.js';
import { MAX_SCORES, SCORES_PER_HOUR, DEVICE_ID, scoreLimits, checkScore, scoreKey, tidyScoreName, addScore, boardOf } from '../lib/leaderboard.js';
import { REPORTS_TO_HIDE, MAX_REPORTS, REPORT_TRIES_PER_HOUR, ADMIN_TRIES_PER_HOUR, tidyReason, shouldHide, reasonCounts, tooMany } from '../lib/report.js';
import { modeOf } from '../lib/validate.js';
import { typeFor } from '../lib/mime.js';
import { drain, readUpTo, serveRange, fileHeaders } from './serve.js';

// A file is stored in pieces of this size (a row may hold 2 MB).
export const PIECE = 1024 * 1024;
// A quiz whose files never all arrived is thrown away after this long.
export const PENDING_MS = 30 * 60 * 1000;
// A shared file never changes (its name is its content), so this browser may keep it for a day.
const FILE_MAX_AGE = 86400;
const HOUR_MS = 60 * 60 * 1000;
const MAX_SCORE_BODY = 2048; // the body of POST /q/<CODE>/scores
const MAX_REPORT_BODY = 512; // the body of POST /q/<CODE>/report
const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', ...headers } });

export class Share extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.ttl = Number(env.SHARE_TTL_MS) || SHARE_DAYS * DAY_MS; // tests pass a short one
    this.pendingMs = Math.min(PENDING_MS, this.ttl);
    // { code, key, state, created, expires, bytes, proquiz, left }, and once it has been reported: `reports` (how
    // many), `hidden` (enough of them: only the owner reads it) and `kept` (the owner looked and kept it); null = nothing here
    this.info = undefined;
    this.reportTries = { hour: 0, n: new Map() }; // this hour's reports per sender, in memory only
    this.wrongKeys = { hour: 0, n: new Map() }; // … and wrong owner's passwords
    // The top list. Tests pass small limits (never set on the real website: they are not in wrangler.toml).
    this.scoresPerHour = Number(env.SCORES_PER_HOUR) || SCORES_PER_HOUR;
    this.maxScores = Number(env.SCORES_MAX) || MAX_SCORES;
    this.limits = undefined; // what a score on this quiz can be (scoreLimits()), worked out once; null = no list
    this.rows = undefined; // the list, read once: [{ key, name, right, points, at }]
    this.sent = { hour: 0, n: new Map() }; // this hour's scores per sender, in memory only
  }

  // What this object holds, read once: only a look, so a code nobody made leaves nothing behind.
  load() {
    if (this.info !== undefined) return this.info;
    const made = this.sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'meta'").toArray().length > 0;
    const row = made ? this.sql.exec("SELECT v FROM meta WHERE k = 'share'").toArray()[0] : null;
    this.info = row ? JSON.parse(row.v) : null;
    return this.info;
  }

  keep() {
    this.sql.exec("INSERT OR REPLACE INTO meta (k, v) VALUES ('share', ?)", JSON.stringify(this.info));
  }

  shelf() {
    return this.env.SHELF.get(this.env.SHELF.idFromName('shelf'));
  }

  // When this quiz is thrown away as things stand: a pending one soon, a live one when its time is up.
  due(info = this.info) {
    return info.state === 'pending' ? info.created + this.pendingMs : info.expires;
  }

  // The quiz as it is now, or null when there is none (never made, removed, or its time is up: then it goes now).
  async current() {
    const info = this.load();
    if (!info) return null;
    if (Date.now() >= this.due(info)) {
      await this.wipe();
      return null;
    }
    return info;
  }

  // Called by the Shelf (RPC), which has checked the quiz (checkShare() in lib/shortlink.js) and counted it:
  // { code, key, set, left, playOnly, media: [{ name, size }], proquiz, expires, bytes }. False when the code is
  // taken. `playOnly` ("Only for playing") is kept only when true: a share without it is as it always was.
  async create({ code, key, set, left, playOnly, media, proquiz, expires, bytes }) {
    if (await this.current()) return false;
    const now = Date.now();
    const info = { code, key, state: media.length ? 'pending' : 'live', created: now, expires, bytes, proquiz, left: left ?? null, ...(playOnly === true && { playOnly: true }) };
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
      this.sql.exec('CREATE TABLE IF NOT EXISTS files (name TEXT PRIMARY KEY, size INTEGER NOT NULL, have INTEGER NOT NULL DEFAULT 0)');
      this.sql.exec('CREATE TABLE IF NOT EXISTS chunks (name TEXT NOT NULL, n INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY (name, n))');
      this.sql.exec("INSERT OR REPLACE INTO meta (k, v) VALUES ('set', ?)", JSON.stringify(set));
      for (const f of media) this.sql.exec('INSERT OR REPLACE INTO files (name, size, have) VALUES (?, ?, 0)', f.name, f.size);
      this.info = info;
      this.keep();
    });
    this.limits = undefined;
    this.rows = undefined;
    await this.ctx.storage.setAlarm(this.due());
    return true;
  }

  // Everything goes, here and in the Shelf's list; the object is as if the code had never been made.
  async wipe() {
    const code = this.info?.code;
    try {
      if (code) await this.shelf().drop(code);
    } catch (err) {
      console.error(err); // the Shelf forgets a quiz by itself when its time is up
    }
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.info = null;
    this.limits = undefined;
    this.rows = undefined;
  }

  async alarm() {
    const info = this.load();
    if (!info) return;
    if (Date.now() >= this.due(info)) return this.wipe();
    await this.ctx.storage.setAlarm(this.due(info));
  }

  // The files still to come, by name.
  missing() {
    return this.sql.exec('SELECT name FROM files WHERE have = 0 ORDER BY name').toArray().map((r) => r.name);
  }

  async fetch(req) {
    const path = new URL(req.url).pathname;
    const info = await this.current();
    if (!info) {
      await drain(req);
      return json({ error: 'share-gone' }, 404);
    }
    const file = /\/files\/([^/]+)$/.exec(path);
    const name = file ? decodeURIComponent(file[1]) : null;
    if (name !== null && !SHARE_FILE.test(name)) {
      await drain(req);
      return json({ error: 'share-bad-file' }, 404);
    }
    const owner = this.isOwner(req);
    // A reported quiz is hidden from everyone but the owner until it has been looked at.
    const checking = async () => {
      await drain(req);
      return json({ error: 'share-checking' }, 404);
    };
    if (path.endsWith('/reports') && path.startsWith('/api/share/')) {
      await drain(req);
      if (!owner) return json({ error: 'share-bad-key' }, 403);
      if (req.method === 'GET') return this.readReports(info);
      if (req.method === 'DELETE') return this.keepQuiz(info);
      return json({ error: 'not-allowed' }, 405);
    }
    if (path.startsWith('/api/share/')) {
      if (name !== null && req.method === 'PUT') return this.putFile(info, name, req);
      if (name === null && req.method === 'DELETE') return this.remove(info, req);
    } else if (path.endsWith('/report')) {
      if (info.state === 'live' && req.method === 'POST') return this.takeReport(info, req);
      await drain(req);
      return info.state === 'live' ? json({ error: 'not-allowed' }, 405) : json({ error: 'share-gone' }, 404);
    } else if (path.endsWith('/scores')) {
      if (info.state === 'live' && info.hidden && !owner) return checking();
      if (info.state === 'live' && req.method === 'GET') return this.readScores(req);
      if (info.state === 'live' && req.method === 'POST') return this.takeScore(req);
      await drain(req);
      return info.state === 'live' ? json({ error: 'not-allowed' }, 405) : json({ error: 'share-gone' }, 404);
    } else if (req.method === 'GET') {
      // Only a finished quiz can be read; a pending one doesn't exist yet for anyone but its maker's uploads.
      if (info.state !== 'live') return json({ error: 'share-gone' }, 404);
      if (info.hidden && !owner) return checking();
      if (name !== null) return this.serveFile(name, req.headers.get('Range'));
      if (path.endsWith('/quiz.json')) return this.quiz(info);
    }
    await drain(req);
    return json({ error: 'not-allowed' }, 405);
  }

  // The maker's browser (the key from when the link was made) or the owner (the SHARE_ADMIN secret, when set).
  allowed(info, req) {
    return req.headers.get('x-proquiz-share') === info.key || this.isOwner(req);
  }

  // Does the request carry the owner's password (the SHARE_ADMIN secret)? Never when none is set. Wrong ones are
  // counted per sender (in memory): after ADMIN_TRIES_PER_HOUR of them, that sender's right one is refused too.
  isOwner(req) {
    const admin = String(this.env.SHARE_ADMIN ?? '');
    const given = req.headers.get('Authorization');
    if (admin === '' || given === null) return false;
    const sender = senderOf(req.headers.get('x-proquiz-ip'));
    const right = given === `Bearer ${admin}`;
    if (right) return (this.wrongKeys.n.get(sender) ?? 0) < ADMIN_TRIES_PER_HOUR || this.wrongKeys.hour !== Math.floor(Date.now() / HOUR_MS);
    tooMany(this.wrongKeys, sender, Date.now(), ADMIN_TRIES_PER_HOUR);
    return false;
  }

  // The quiz for whoever has the link. Opening it keeps it alive: the end moves out again, but only when it has
  // come close enough (shouldRefresh()), so a popular quiz costs a write a month, not one per open.
  async quiz(info) {
    const now = Date.now();
    if (shouldRefresh(info.expires, now, this.ttl)) {
      info.expires = shareExpiry(now, this.ttl);
      this.keep();
      await this.ctx.storage.setAlarm(info.expires);
      try {
        await this.shelf().extend(info.code, info.expires, info.bytes);
      } catch (err) {
        console.error(err);
      }
    }
    const set = JSON.parse(this.sql.exec("SELECT v FROM meta WHERE k = 'set'").toArray()[0].v);
    const media = this.sql.exec('SELECT name, size FROM files ORDER BY name').toArray().map((r) => ({ name: r.name, size: r.size }));
    return json({ proquiz: info.proquiz, set, ...(info.left?.length && { left: info.left }), ...(info.playOnly === true && { playOnly: true }), media, expires: info.expires });
  }

  // One of the quiz's files from the maker: 201 when kept, 200 when it was here already. 403 `share-bad-key`,
  // 404 `share-bad-file` (the quiz has no file of that name), 413 `share-too-big` (more bytes than the quiz said),
  // 400 `share-bad-file` (another size than it said, not the kind its name says, or not the content its name is
  // made from). The answer says what is still missing (`need`) and whether the link works now (`live`).
  async putFile(info, name, req) {
    const refuse = async (error, status) => {
      await drain(req);
      return json({ error }, status);
    };
    if (!this.allowed(info, req)) return refuse('share-bad-key', 403);
    const row = this.sql.exec('SELECT size, have FROM files WHERE name = ?', name).toArray()[0];
    if (!row) return refuse('share-bad-file', 404);
    const done = (status) => json({ name, size: row.size, need: this.missing(), live: this.info?.state === 'live' }, status);
    if (row.have) {
      await drain(req);
      return done(200);
    }
    if (Number(req.headers.get('Content-Length')) > row.size) return refuse('share-too-big', 413);
    const bytes = await readUpTo(req, row.size);
    if (!bytes) return json({ error: 'share-too-big' }, 413);
    if (bytes.length !== row.size || !fileKindOk(name, bytes) || !(await fileHashOk(name, bytes))) return json({ error: 'share-bad-file' }, 400);
    // The hash took a moment: the quiz may have gone meanwhile, or the same file come in from another request.
    if (!this.info) return json({ error: 'share-gone' }, 404);
    if (this.sql.exec('SELECT have FROM files WHERE name = ?', name).toArray()[0]?.have) return done(200);
    this.ctx.storage.transactionSync(() => {
      for (let n = 0; n * PIECE < bytes.length; n++) {
        const piece = bytes.slice(n * PIECE, (n + 1) * PIECE); // a copy with a buffer of its own
        this.sql.exec('INSERT OR REPLACE INTO chunks (name, n, bytes) VALUES (?, ?, ?)', name, n, piece.buffer);
      }
      this.sql.exec('UPDATE files SET have = 1 WHERE name = ?', name);
      if (this.info.state === 'pending' && this.missing().length === 0) {
        this.info.state = 'live';
        this.keep();
      }
    });
    if (this.info.state === 'live') await this.ctx.storage.setAlarm(this.info.expires);
    return done(201);
  }

  // ----- the top list -----

  // What a score on this quiz can be, or null when it has no list (a board quiz can't be played alone).
  scoreLimits() {
    if (this.limits === undefined) {
      const set = JSON.parse(this.sql.exec("SELECT v FROM meta WHERE k = 'set'").toArray()[0].v);
      this.limits = scoreLimits(set, this.info.left ?? []);
    }
    return this.limits;
  }

  // The list as it is kept. A quiz nobody has sent a score to has no table yet.
  scoreRows() {
    if (this.rows === undefined) {
      const made = this.sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'scores'").toArray().length > 0;
      this.rows = made ? this.sql.exec('SELECT k, name, ok, points, at FROM scores').toArray().map((r) => ({ key: r.k, name: r.name, right: r.ok, points: r.points, at: r.at })) : [];
    }
    return this.rows;
  }

  // `GET /q/<CODE>/scores`: { top, count, me, of }. With `?device=…&name=…` the reader's own row is marked and
  // `me` is its place; without, `me` is null. 404 `score-none` for a quiz without a list.
  readScores(req) {
    const limits = this.scoreLimits();
    if (!limits) return json({ error: 'score-none' }, 404);
    const ask = new URL(req.url).searchParams;
    const device = ask.get('device') ?? '';
    const name = tidyScoreName((ask.get('name') ?? '').slice(0, 400));
    const key = DEVICE_ID.test(device) && name ? scoreKey(device, name) : null;
    return json({ ...boardOf(this.scoreRows(), { key }), of: limits.of });
  }

  // One more score from this sender this hour: true when it is one too many (then the request is not even read).
  tooManyScores(who, now) {
    return tooMany(this.sent, who, now, this.scoresPerHour);
  }

  // `POST /q/<CODE>/scores` with { name, right, of, points, device }, once per finished game: the list back as
  // from GET, with `me` (the row of this name on this device: its best) and `improved` (is this score the one on
  // the list now?). The score is the browser's own word; checkScore() only refuses what can't be true for this
  // quiz. 400 `score-bad`, `score-bad-name` or `score-bad-device`, 404 `score-none`, 413 `score-bad` for a long
  // body, 429 `score-busy` with `Retry-After` when this sender has sent enough for this hour (the Worker put the
  // sender's address in `x-proquiz-ip`; it is counted in memory and never stored).
  async takeScore(req) {
    const now = Date.now();
    if (this.tooManyScores(senderOf(req.headers.get('x-proquiz-ip')), now)) {
      await drain(req);
      return json({ error: 'score-busy' }, 429, { 'Retry-After': String(Math.max(1, Math.ceil(((Math.floor(now / HOUR_MS) + 1) * HOUR_MS - now) / 1000))) });
    }
    const limits = this.scoreLimits();
    if (!limits) {
      await drain(req);
      return json({ error: 'score-none' }, 404);
    }
    if (Number(req.headers.get('Content-Length')) > MAX_SCORE_BODY) {
      await drain(req);
      return json({ error: 'score-bad' }, 413);
    }
    const bytes = await readUpTo(req, MAX_SCORE_BODY);
    if (!bytes) return json({ error: 'score-bad' }, 413);
    let score;
    try {
      score = checkScore(JSON.parse(new TextDecoder().decode(bytes)), limits);
    } catch (err) {
      return json({ error: typeof err?.code === 'string' ? err.code : 'score-bad' }, 400); // not JSON at all: not a score
    }
    if (!this.info) return json({ error: 'share-gone' }, 404); // the quiz went while the body was read
    const key = scoreKey(score.device, score.name);
    const before = this.scoreRows();
    const { rows, kept, improved } = addScore(before, { key, name: score.name, right: score.right, points: score.points, at: now }, this.maxScores);
    if (rows !== before) {
      const left = new Set(rows.map((r) => r.key));
      this.ctx.storage.transactionSync(() => {
        this.sql.exec('CREATE TABLE IF NOT EXISTS scores (k TEXT PRIMARY KEY, name TEXT NOT NULL, ok INTEGER NOT NULL, points INTEGER NOT NULL, at INTEGER NOT NULL)');
        for (const r of before) if (!left.has(r.key)) this.sql.exec('DELETE FROM scores WHERE k = ?', r.key); // pushed off the end
        if (kept && improved) this.sql.exec('INSERT OR REPLACE INTO scores (k, name, ok, points, at) VALUES (?, ?, ?, ?, ?)', kept.key, kept.name, kept.right, kept.points, kept.at);
      });
      this.rows = rows;
    }
    return json({ ...boardOf(rows, { key }), of: limits.of, improved });
  }

  // ----- reports -----

  reportRows() {
    const made = this.sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'reports'").toArray().length > 0;
    return made ? this.sql.exec('SELECT who, reason, at FROM reports ORDER BY at').toArray() : [];
  }

  // `POST /q/<CODE>/report` with { reason: 'explicit' | 'illegal' | 'other' }: 200 { ok: true }, whether it was
  // counted or not (a sender's second report, a quiz the owner has kept, and a full list are not). 400 `report-bad`,
  // 429 `report-busy`. Who sent it is kept as a scrambled mark (a hash of the sender's network and this quiz's
  // secret key), enough to count each sender once; the address itself is never stored.
  async takeReport(info, req) {
    const now = Date.now();
    const sender = senderOf(req.headers.get('x-proquiz-ip'));
    if (tooMany(this.reportTries, sender, now, REPORT_TRIES_PER_HOUR)) {
      await drain(req);
      return json({ error: 'report-busy' }, 429, { 'Retry-After': String(Math.max(1, Math.ceil(((Math.floor(now / HOUR_MS) + 1) * HOUR_MS - now) / 1000))) });
    }
    const bytes = await readUpTo(req, MAX_REPORT_BODY);
    let reason = null;
    try {
      reason = bytes ? tidyReason(JSON.parse(new TextDecoder().decode(bytes))) : null;
    } catch {
      reason = null;
    }
    if (!reason) return json({ error: 'report-bad' }, 400);
    const who = hex(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${sender}|${info.key}`))).slice(0, 32);
    if (!this.info) return json({ error: 'share-gone' }, 404); // the quiz went while the mark was made
    const rows = this.reportRows();
    if (info.kept || rows.length >= MAX_REPORTS || rows.some((r) => r.who === who)) return json({ ok: true });
    info.reports = rows.length + 1;
    if (shouldHide(info.reports, info.kept)) info.hidden = true;
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('CREATE TABLE IF NOT EXISTS reports (who TEXT PRIMARY KEY, reason TEXT NOT NULL, at INTEGER NOT NULL)');
      this.sql.exec('INSERT OR IGNORE INTO reports (who, reason, at) VALUES (?, ?, ?)', who, reason, now);
      this.keep();
    });
    try {
      await this.shelf().reported(info.code, info.reports, Boolean(info.hidden), now);
    } catch (err) {
      console.error(err);
    }
    return json({ ok: true });
  }

  // For the owner: { code, hidden, count, reasons: { explicit, illegal, other }, reports: [{ reason, at }], title,
  // kind, cover, expires }. `cover` is the cover's file name (read it with the password), or null.
  readReports(info) {
    const rows = this.reportRows();
    const set = JSON.parse(this.sql.exec("SELECT v FROM meta WHERE k = 'set'").toArray()[0].v);
    const cover = typeof set.cover === 'string' && this.sql.exec('SELECT name FROM files WHERE name = ? AND have = 1', set.cover).toArray().length ? set.cover : null;
    return json({ code: info.code, hidden: Boolean(info.hidden), count: rows.length, reasons: reasonCounts(rows), reports: rows.map((r) => ({ reason: r.reason, at: r.at })), title: String(set.title ?? ''), kind: modeOf(set), cover, expires: info.expires });
  }

  // "Keep": the owner has looked and found nothing wrong. The reports go, the quiz can be read again, and reports
  // that come later are not counted (or three people could hide it again and again).
  async keepQuiz(info) {
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('DROP TABLE IF EXISTS reports');
      info.hidden = false;
      info.reports = 0;
      info.kept = true;
      this.keep();
    });
    try {
      await this.shelf().unreport(info.code);
    } catch (err) {
      console.error(err);
    }
    return new Response(null, { status: 204 });
  }

  // A picture or clip, whole or by Range; only the pieces the range touches are read.
  serveFile(name, range) {
    const row = this.sql.exec('SELECT size FROM files WHERE name = ? AND have = 1', name).toArray()[0];
    if (!row) return json({ error: 'share-bad-file' }, 404);
    const read = (start, end) => {
      const first = Math.floor(start / PIECE);
      const out = new Uint8Array(end - start + 1);
      for (const piece of this.sql.exec('SELECT n, bytes FROM chunks WHERE name = ? AND n BETWEEN ? AND ? ORDER BY n', name, first, Math.floor(end / PIECE))) {
        const at = piece.n * PIECE; // where this piece starts in the file
        const from = Math.max(start, at);
        const part = new Uint8Array(piece.bytes).subarray(from - at, end + 1 - at);
        out.set(part, from - start);
      }
      return out;
    };
    return serveRange({ size: row.size, range, headers: (length) => fileHeaders(typeFor(name), length, FILE_MAX_AGE), read });
  }

  // "Stop sharing this link": gone at once.
  async remove(info, req) {
    if (!this.allowed(info, req)) return json({ error: 'share-bad-key' }, 403);
    await this.wipe();
    return new Response(null, { status: 204 });
  }
}
