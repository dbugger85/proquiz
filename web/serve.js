// Small helpers the website's Durable Objects share (the room's files in memory, web/room.js, and a shared quiz's
// files in storage, web/share.js): answering a file whole or by Range, and throwing away a body nobody will read.

// A request refused before its body was read: read the body and throw it away first (cancelling isn't enough), or
// workerd drops the connection ("can't read from request stream after response has been sent") and the page's
// next request on it fails. Chunk by chunk, so a big body costs no memory.
export async function drain(req) {
  try {
    const reader = req.body?.getReader();
    if (!reader) return;
    while (!(await reader.read()).done);
  } catch {
    // nothing to drain
  }
}

// What a `Range` header asks of a file of `size` bytes: null (no range, or one this doesn't read: the whole file),
// { start, end } (both included), or 'past' (nothing of the file is in it: 416).
export function rangeOf(range, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(range ?? '');
  if (!m || (!m[1] && !m[2])) return null;
  let start = m[1] ? Number(m[1]) : size - Number(m[2]);
  let end = m[1] && m[2] ? Number(m[2]) : size - 1;
  start = Math.max(0, start);
  end = Math.min(end, size - 1);
  return start > end ? 'past' : { start, end };
}

// A file as a response, whole (200) or the part a Range asks for (206; 416 when it is past the end: a clip's
// `<audio>` asks for pieces). `size` is the whole file's size, `headers(length)` the headers for a body of that
// length, and `read(start, end)` gives the bytes from `start` to `end`, both included.
export function serveRange({ size, range, headers, read }) {
  const part = rangeOf(range, size);
  if (part === 'past') return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  if (part) return new Response(read(part.start, part.end), { status: 206, headers: { ...headers(part.end - part.start + 1), 'Content-Range': `bytes ${part.start}-${part.end}/${size}` } });
  return new Response(read(0, size - 1), { status: 200, headers: headers(size) });
}

// The headers for a picture or clip: the type by its name, never sniffed, and (should one be opened as a page)
// nothing it may run or load, like the laptop's logo (lib/mime.js). `maxAge` in seconds, for this browser only.
export const fileHeaders = (type, size, maxAge) => ({
  'Content-Type': type,
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
  'Cache-Control': `private, max-age=${maxAge}`,
  'Accept-Ranges': 'bytes',
  'Content-Length': String(size),
});

// A request's body as bytes, but never more than `max` of them: null when it is longer (the rest is read and
// thrown away), so a body that lies about its length (or says none) can't fill the memory.
export async function readUpTo(req, max) {
  const reader = req.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const parts = [];
  let length = 0;
  let over = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > max) over = true;
    if (!over) parts.push(value);
  }
  if (over) return null;
  const out = new Uint8Array(length);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
