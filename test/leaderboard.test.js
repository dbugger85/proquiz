// The top list of a short link (lib/leaderboard.js): what a sent score must look like, which score is the better,
// and how the list is cut for a reader.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TOP_SHOWN, MAX_SCORES, DEVICE_ID, tidyScoreName, scoreKey, scoreLimits, pointsRange, checkScore, betterScore, rankScores, addScore, boardOf } from '../lib/leaderboard.js';
import { ShareError } from '../lib/sharelink.js';

const quick = JSON.parse(readFileSync(new URL('../sets/quick-sample.json', import.meta.url), 'utf8'));
const board = JSON.parse(readFileSync(new URL('../sets/sample.json', import.meta.url), 'utf8'));
const DEVICE = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const codeOf = (fn) => {
  try {
    fn();
  } catch (err) {
    assert.ok(err instanceof ShareError, String(err));
    return err.code;
  }
  return null;
};

test('names: one short line of plain text, like a challenge’s name', () => {
  assert.equal(tidyScoreName('  Kari   Nordmann '), 'Kari Nordmann');
  assert.equal(tidyScoreName('Ka‮ri\n\u0000'), 'Kari');
  assert.equal(tidyScoreName('<b>Kari</b>'), '<b>Kari</b>'); // text stays text: the page never makes HTML of it
  assert.equal(Array.from(tidyScoreName('😀'.repeat(30))).length, 20);
  assert.equal(tidyScoreName(' \t '), '');
  for (const junk of [null, undefined, 7, {}, ['Kari']]) assert.equal(tidyScoreName(junk), '');
});

test('keys: one row per name and device, whatever the capitals', () => {
  assert.equal(scoreKey(DEVICE, 'Kari'), scoreKey(DEVICE, 'KARI'));
  assert.notEqual(scoreKey(DEVICE, 'Kari'), scoreKey(DEVICE, 'Ola'));
  assert.notEqual(scoreKey(DEVICE, 'Kari'), scoreKey(`${DEVICE}0`, 'Kari'));
  assert.ok(DEVICE_ID.test(DEVICE));
  for (const bad of ['', 'short', 'a|b'.repeat(8), 'x'.repeat(65), 'has space in it 1234']) assert.equal(DEVICE_ID.test(bad), false, bad);
});

test('limits: the questions that are played and what each gives; none for a quiz that can’t be played alone', () => {
  const all = scoreLimits(quick);
  assert.equal(all.of, 16);
  assert.equal(all.values.length, 16);
  assert.deepEqual(pointsRange(all, 0), { min: 0, max: 0 });
  assert.deepEqual(pointsRange(all, 2), { min: 1000, max: 3000 }); // one question is worth 2000
  assert.deepEqual(pointsRange(all, 16), { min: 8500, max: 17000 });
  const fewer = scoreLimits(quick, [{ s: 0, i: 0 }, { s: 0, i: 1 }]);
  assert.equal(fewer.of, 14);
  assert.equal(scoreLimits(board), null);
  assert.equal(scoreLimits(null), null);
  assert.equal(scoreLimits({ ...quick, sections: [] }), null);
});

test('a sent score: tidy when it is possible for this quiz, refused when it isn’t', () => {
  const limits = scoreLimits(quick);
  const ok = { name: '  Kari ', right: 2, of: 16, points: 1500, device: DEVICE };
  assert.deepEqual(checkScore({ ...ok, extra: 'dropped' }, limits), { name: 'Kari', right: 2, of: 16, points: 1500, device: DEVICE });
  assert.deepEqual(checkScore({ ...ok, right: 0, points: 0 }, limits).points, 0);
  assert.equal(checkScore({ ...ok, right: 16, points: 17000 }, limits).points, 17000);
  const bad = (change) => codeOf(() => checkScore({ ...ok, ...change }, limits));
  assert.equal(bad({ name: '' }), 'score-bad-name');
  assert.equal(bad({ name: '‮ \n' }), 'score-bad-name');
  assert.equal(bad({ name: 7 }), 'score-bad-name');
  assert.equal(bad({ name: 'K'.repeat(401) }), 'score-bad-name');
  assert.equal(bad({ device: 'me' }), 'score-bad-device');
  assert.equal(bad({ device: undefined }), 'score-bad-device');
  assert.equal(bad({ of: 15 }), 'score-bad'); // not this quiz's number of questions
  assert.equal(bad({ of: '16' }), 'score-bad');
  assert.equal(bad({ right: 17 }), 'score-bad');
  assert.equal(bad({ right: -1 }), 'score-bad');
  assert.equal(bad({ right: 1.5 }), 'score-bad');
  assert.equal(bad({ points: 3001 }), 'score-bad'); // two right answers can't give that much
  assert.equal(bad({ points: 999 }), 'score-bad'); // … or that little
  assert.equal(bad({ right: 0, points: 1 }), 'score-bad');
  assert.equal(bad({ points: 1e9 }), 'score-bad');
  assert.equal(bad({ points: 1500.5 }), 'score-bad');
  for (const junk of [null, 'score', 7, [ok]]) assert.equal(codeOf(() => checkScore(junk, limits)), 'score-bad');
  assert.equal(codeOf(() => checkScore(ok, null)), 'score-bad'); // a quiz without a list
});

const row = (key, points, right, at, name = key) => ({ key, name, right, points, at });

test('the order: points, then right answers, then who was first', () => {
  assert.equal(betterScore({ points: 2, right: 1 }, { points: 1, right: 9 }), true);
  assert.equal(betterScore({ points: 2, right: 2 }, { points: 2, right: 1 }), true);
  assert.equal(betterScore({ points: 2, right: 1 }, { points: 2, right: 1 }), false);
  assert.equal(betterScore({ points: 1, right: 9 }, { points: 2, right: 1 }), false);
  const rows = [row('late', 500, 1, 30), row('top', 900, 1, 20), row('early', 500, 1, 10), row('more', 500, 2, 40)];
  assert.deepEqual(rankScores(rows).map((r) => r.key), ['top', 'more', 'early', 'late']);
  assert.equal(rows[0].key, 'late'); // the list passed in is not changed
});

test('adding: a key keeps only its best score, and a full list drops the lowest', () => {
  let rows = [];
  let out = addScore(rows, row('a', 500, 1, 1, 'Kari'));
  assert.deepEqual([out.improved, out.kept.points, out.rows.length], [true, 500, 1]);
  rows = out.rows;
  out = addScore(rows, row('a', 400, 1, 2, 'Kari')); // worse: nothing changes
  assert.equal(out.rows, rows);
  assert.deepEqual([out.improved, out.kept.points, out.kept.at], [false, 500, 1]);
  out = addScore(rows, row('a', 500, 1, 3, 'Kari')); // the same: the first one stays
  assert.deepEqual([out.improved, out.kept.at], [false, 1]);
  out = addScore(rows, row('a', 800, 2, 4, 'KARI')); // better: replaces it, with the new spelling
  assert.deepEqual([out.improved, out.rows.length, out.kept.points, out.kept.name, out.kept.at], [true, 1, 800, 'KARI', 4]);
  rows = out.rows;
  rows = addScore(rows, row('b', 900, 2, 5)).rows;
  rows = addScore(rows, row('c', 100, 1, 6)).rows;
  assert.deepEqual(rows.map((r) => r.key), ['b', 'a', 'c']);
  // Full (three rows here): a better one pushes the lowest off, a lower one doesn't get on.
  out = addScore(rows, row('d', 850, 2, 7), 3);
  assert.deepEqual(out.rows.map((r) => r.key), ['b', 'd', 'a']);
  out = addScore(out.rows, row('e', 50, 1, 8), 3);
  assert.deepEqual([out.rows.map((r) => r.key), out.kept, out.improved], [['b', 'd', 'a'], null, false]);
  assert.ok(MAX_SCORES >= 100);
});

test('the list for a reader: the top rows with ranks, how many there are, and the reader’s own place', () => {
  const rows = Array.from({ length: 25 }, (_, i) => row(`k${i}`, 1000 * (25 - i), 1, i, `Player ${i}`));
  const anon = boardOf(rows);
  assert.equal(anon.top.length, TOP_SHOWN);
  assert.deepEqual([anon.count, anon.me], [25, null]);
  assert.deepEqual(anon.top[0], { rank: 1, name: 'Player 0', right: 1, points: 25000 });
  assert.ok(!JSON.stringify(anon).includes('k0'), 'keys stay on the website');
  const high = boardOf(rows, { key: 'k3' });
  assert.deepEqual(high.me, { rank: 4, name: 'Player 3', right: 1, points: 22000, me: true });
  assert.deepEqual(high.top.filter((r) => r.me).map((r) => r.rank), [4]);
  const low = boardOf(rows, { key: 'k20' }); // further down than the list goes
  assert.equal(low.me.rank, 21);
  assert.equal(low.top.some((r) => r.me), false);
  assert.equal(boardOf(rows, { key: 'nobody' }).me, null);
  assert.deepEqual(boardOf([]), { top: [], count: 0, me: null });
  // Equal scores share a place, and the next one counts them both.
  const tied = boardOf([row('a', 500, 1, 1), row('b', 500, 1, 2), row('c', 300, 1, 3)], { key: 'b', shown: 2 });
  assert.deepEqual(tied.top.map((r) => r.rank), [1, 1]);
  assert.equal(tied.me.rank, 1);
  assert.equal(boardOf([row('a', 500, 1, 1), row('b', 500, 1, 2), row('c', 300, 1, 3)], { key: 'c' }).me.rank, 3);
});
