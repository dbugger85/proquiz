// Reporting a shared quiz (docs/dev/safety-plan.md): anyone who opens a short link can say that the quiz breaks the
// rules. The website (web/share.js) counts one report per sender, and when enough different senders have reported
// a quiz it is hidden until the owner has looked at it (the page /admin/reports). These are the rules both ends
// share. Pure: no DOM, no storage, no clock.

export const REPORT_REASONS = ['explicit', 'illegal', 'other']; // offensive or explicit; illegal or copied; something else
export const REPORTS_TO_HIDE = 3; // reports from different senders that hide a quiz
export const MAX_REPORTS = 50; // reports kept for one quiz
export const REPORT_TRIES_PER_HOUR = 5; // reports one sender may send to one quiz (only the first is kept)
export const ADMIN_TRIES_PER_HOUR = 10; // wrong passwords from one sender before every try is refused

// The reason in a sent report ({ reason }), or null when it isn't one of the three.
export function tidyReason(body) {
  const reason = body && typeof body === 'object' && !Array.isArray(body) ? body.reason : null;
  return typeof reason === 'string' && REPORT_REASONS.includes(reason) ? reason : null;
}

// Is a quiz with `count` reports hidden? Never one the owner has looked at and kept.
export const shouldHide = (count, kept = false) => !kept && count >= REPORTS_TO_HIDE;

// How many reports gave each reason: { explicit, illegal, other } (`rows`: [{ reason }]).
export function reasonCounts(rows) {
  const out = Object.fromEntries(REPORT_REASONS.map((r) => [r, 0]));
  for (const r of Array.isArray(rows) ? rows : []) if (r && REPORT_REASONS.includes(r.reason)) out[r.reason]++;
  return out;
}

// One more try by `who` this hour, counted in `bucket` ({ hour, n: Map }, changed in place; in memory only):
// true when it is more than `max`. The bucket starts over every hour, and when it holds `most` senders.
export function tooMany(bucket, who, now, max, most = 2000) {
  const hour = Math.floor(now / 3600000);
  if (bucket.hour !== hour || bucket.n.size > most) {
    bucket.hour = hour;
    bucket.n = new Map();
  }
  const n = (bucket.n.get(who) ?? 0) + 1;
  bucket.n.set(who, n);
  return n > max;
}
