// Reporting a shared quiz (lib/report.js): what a report must say, when a quiz is hidden, and counting tries.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REPORT_REASONS, REPORTS_TO_HIDE, tidyReason, shouldHide, reasonCounts, tooMany } from '../lib/report.js';

test('a report: one of the three reasons, nothing else', () => {
  for (const reason of REPORT_REASONS) assert.equal(tidyReason({ reason, more: 'dropped' }), reason);
  for (const junk of [null, undefined, 'explicit', 7, [], [{ reason: 'explicit' }], {}, { reason: 'EXPLICIT' }, { reason: '<b>' }, { reason: 1 }, { reason: ['explicit'] }]) assert.equal(tidyReason(junk), null, JSON.stringify(junk));
});

test('hiding: after enough reports, but never a quiz the owner has kept', () => {
  assert.equal(shouldHide(REPORTS_TO_HIDE - 1), false);
  assert.equal(shouldHide(REPORTS_TO_HIDE), true);
  assert.equal(shouldHide(REPORTS_TO_HIDE + 5), true);
  assert.equal(shouldHide(REPORTS_TO_HIDE + 5, true), false);
});

test('the reasons, counted for the owner', () => {
  assert.deepEqual(reasonCounts([{ reason: 'explicit' }, { reason: 'other' }, { reason: 'explicit' }, { reason: 'nonsense' }, null]), { explicit: 2, illegal: 0, other: 1 });
  assert.deepEqual(reasonCounts(null), { explicit: 0, illegal: 0, other: 0 });
});

test('tries: counted per sender and hour, in a bucket that starts over', () => {
  const bucket = { hour: 0, n: new Map() };
  const HOUR = 3600000;
  assert.deepEqual([1, 2, 3].map(() => tooMany(bucket, 'a', 5 * HOUR, 2)), [false, false, true]);
  assert.equal(tooMany(bucket, 'b', 5 * HOUR + 1, 2), false); // somebody else
  assert.equal(tooMany(bucket, 'a', 6 * HOUR, 2), false); // a new hour
  // Too many senders to remember: everything starts over rather than growing.
  for (let i = 0; i < 5; i++) tooMany(bucket, `s${i}`, 6 * HOUR, 2, 3);
  assert.ok(bucket.n.size <= 4);
});
