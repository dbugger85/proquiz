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

import { DurableObject } from 'cloudflare:workers';
import { SHARE_DAYS, DAY_MS, SHARE_FILE, shareExpiry, shouldRefresh, fileKindOk, fileHashOk } from '../lib/shortlink.js';
import { typeFor } from '../lib/mime.js';
import { drain, readUpTo, serveRange, fileHeaders } from './serve.js';

// A file is stored in pieces of this size (a row may hold 2 MB).
export const PIECE = 1024 * 1024;
// A quiz whose files never all arrived is thrown away after this long.
export const PENDING_MS = 30 * 60 * 1000;
// A shared file never changes (its name is its content), so this browser may keep it for a day.
const FILE_MAX_AGE = 86400;

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', ...headers } });

export class Share extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.ttl = Number(env.SHARE_TTL_MS) || SHARE_DAYS * DAY_MS; // tests pass a short one
    this.pendingMs = Math.min(PENDING_MS, this.ttl);
    this.info = undefined; // { code, key, state, created, expires, bytes, proquiz, left }; null = nothing here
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
  // { code, key, set, left, media: [{ name, size }], proquiz, expires, bytes }. False when the code is taken.
  async create({ code, key, set, left, media, proquiz, expires, bytes }) {
    if (await this.current()) return false;
    const now = Date.now();
    const info = { code, key, state: media.length ? 'pending' : 'live', created: now, expires, bytes, proquiz, left: left ?? null };
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
      this.sql.exec('CREATE TABLE IF NOT EXISTS files (name TEXT PRIMARY KEY, size INTEGER NOT NULL, have INTEGER NOT NULL DEFAULT 0)');
      this.sql.exec('CREATE TABLE IF NOT EXISTS chunks (name TEXT NOT NULL, n INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY (name, n))');
      this.sql.exec("INSERT OR REPLACE INTO meta (k, v) VALUES ('set', ?)", JSON.stringify(set));
      for (const f of media) this.sql.exec('INSERT OR REPLACE INTO files (name, size, have) VALUES (?, ?, 0)', f.name, f.size);
      this.info = info;
      this.keep();
    });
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
    if (path.startsWith('/api/share/')) {
      if (name !== null && req.method === 'PUT') return this.putFile(info, name, req);
      if (name === null && req.method === 'DELETE') return this.remove(info, req);
    } else if (req.method === 'GET') {
      // Only a finished quiz can be read; a pending one doesn't exist yet for anyone but its maker's uploads.
      if (info.state !== 'live') return json({ error: 'share-gone' }, 404);
      if (name !== null) return this.serveFile(name, req.headers.get('Range'));
      if (path.endsWith('/quiz.json')) return this.quiz(info);
    }
    await drain(req);
    return json({ error: 'not-allowed' }, 405);
  }

  // The maker's browser (the key from when the link was made) or the owner (the SHARE_ADMIN secret, when set).
  allowed(info, req) {
    if (req.headers.get('x-proquiz-share') === info.key) return true;
    const admin = String(this.env.SHARE_ADMIN ?? '');
    return admin !== '' && req.headers.get('Authorization') === `Bearer ${admin}`;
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
    return json({ proquiz: info.proquiz, set, ...(info.left?.length && { left: info.left }), media, expires: info.expires });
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
