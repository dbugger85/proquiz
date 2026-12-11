// The website moved to an address of its own (WEBSITE in lib/sharelink.js; owner, 2026-12-11). Its first address,
// <name>.<account>.workers.dev, still answers, and every page opened there is sent on to the same page at the new
// address with a 302 (from MOVE_AFTER in wrangler.toml, 2026-12-12 12:00 Norwegian time, so home networks have the new DNS first). The browser keeps the part after the # by itself, so a long quiz link (/quiz#d1.…) and a
// challenge arrive whole.
//
// Only pages move. Everything a program fetches keeps working where it is, because a laptop with ProQuiz 2.8 or
// 2.9 still talks to the old address and a redirected POST or a cross-site redirect would break it: /api/…, a
// room's socket, files and search (/r/<code>/ws, /files, /api/…), and a shared quiz's quiz.json, files, scores
// and report. Rooms and shared quizzes are found by their code, so they are the same ones at either address.

import { WEBSITE } from '../lib/sharelink.js';

export const OLD_HOSTS = /\.workers\.dev$/i;

// The new address for this request, or null when it is answered here. `upgrade` is the request's Upgrade header.
export function movedTo(method, url, upgrade = null) {
  if (!OLD_HOSTS.test(url.hostname)) return null;
  if (method !== 'GET' && method !== 'HEAD') return null;
  if (upgrade !== null && upgrade !== '') return null; // a WebSocket
  const path = url.pathname;
  if (path === '/api' || path.startsWith('/api/')) return null;
  // In a room only the phone page and the TV page; of a shared quiz only its two pages.
  if (path.startsWith('/r/') && !/^\/r\/[^/]*(\/|\/display\/?)?$/.test(path)) return null;
  if (/^\/[qp]\//.test(path) && !/^\/[qp]\/[^/]*\/?$/.test(path)) return null;
  return `${WEBSITE}${path}${url.search}`;
}
