// The top list of a short link (docs/dev/leaderboard-plan.md): everyone who plays the quiz alone at /p/<CODE> and
// wrote a name lands on one list, kept with the shared quiz on the website (web/share.js). These are the rules:
// what a sent score must look like, which of two scores is the better, and how the list is cut for a reader.
// Pure: no DOM, no storage and no clock (`at` comes with the score).
//
// A score is what the player's own browser says it got. The website can't know better, so it only checks that the
// score is possible for this quiz (checkScore()): a made-up one that looks real is kept. It is a list for fun.

import { ShareError, tidyChallenge } from './sharelink.js';
import { playable, canPlayAlone } from './alone.js';
import { pointsOf } from './quick.js';

export const TOP_SHOWN = 10; // rows a reader gets (plus their own, when it is further down)
export const MAX_SCORES = 500; // rows kept for one quiz; the lowest go first
export const SCORES_PER_HOUR = 120; // scores one sender (a home, a school) may send to one quiz
export const DEVICE_ID = /^[A-Za-z0-9_-]{16,64}$/; // the random id a browser makes for itself (public/js/play.js)

// A name for the list: one line of plain text without control or direction characters, at most 20 letters (the
// same rules as the name in a challenge). '' for anything else. It is a stranger's text: show it as text only.
export const tidyScoreName = (name) => tidyChallenge({ name, right: 0, of: 1, points: 0 }).name;

// The row a name on a device owns: the same person however they spell their name's capitals.
export const scoreKey = (device, name) => `${device}|${name.normalize('NFKC').toLowerCase()}`;

// What a score on this quiz can be: { of, values }, or null for a quiz that can't be played alone (a board quiz).
// `of` is the questions that are played (the ones in `left` are not), `values` what each of them gives at most.
export function scoreLimits(set, left = []) {
  if (!canPlayAlone(set, left)) return null;
  const { set: quiz, of } = playable(set, left);
  return { of, values: quiz.sections.flatMap((sec) => sec.questions.map(pointsOf)) };
}

// The most and the least points `right` right answers can give: the most is the full value of the questions worth
// the most, the least is half the value (the slowest right answer, lib/quick.js pointsFor()) of those worth the least.
export function pointsRange(limits, right) {
  const up = [...limits.values].sort((a, b) => a - b);
  const sum = (list) => list.reduce((n, v) => n + v, 0);
  return { min: sum(up.slice(0, right).map((v) => Math.floor(v / 2))), max: sum(up.slice(up.length - right)) };
}

// A sent score ({ name, right, of, points, device }) checked against the quiz: { name, right, of, points, device },
// tidy. Throws ShareError: 'score-bad-name' (no name left after tidying), 'score-bad-device', or 'score-bad' (not
// whole numbers, another number of questions than the quiz has, more right answers than questions, or points that
// many right answers can't give).
export function checkScore(body, limits) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !limits) throw new ShareError('score-bad');
  const { right, of, points, device } = body;
  if (typeof device !== 'string' || !DEVICE_ID.test(device)) throw new ShareError('score-bad-device');
  const name = typeof body.name === 'string' && body.name.length <= 400 ? tidyScoreName(body.name) : '';
  if (!name) throw new ShareError('score-bad-name');
  if (!Number.isInteger(of) || of !== limits.of) throw new ShareError('score-bad');
  if (!Number.isInteger(right) || right < 0 || right > of) throw new ShareError('score-bad');
  const { min, max } = pointsRange(limits, right);
  if (!Number.isInteger(points) || points < min || points > max) throw new ShareError('score-bad');
  return { name, right, of, points, device };
}

// Is score `a` better than `b`? Points first, then right answers. (Equal is not better: the first one stays.)
export const betterScore = (a, b) => a.points - b.points > 0 || (a.points === b.points && a.right > b.right);

// The order of the list: points, then right answers, then who got there first.
const inOrder = (a, b) => b.points - a.points || b.right - a.right || a.at - b.at || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
export const rankScores = (rows) => [...rows].sort(inOrder);

// One more score into the list (`rows`: [{ key, name, right, points, at }], not changed): { rows, kept, improved }.
// A key has one row, its best: a better score replaces it (and takes the new spelling of the name), anything else
// leaves it. Over `max` rows the lowest go. `kept` is the key's row afterwards (null when it fell off the end),
// `improved` whether this score is the one on the list now.
export function addScore(rows, score, max = MAX_SCORES) {
  const old = rows.find((r) => r.key === score.key);
  const improved = !old || betterScore(score, old);
  const next = improved ? rankScores([...rows.filter((r) => r !== old), { key: score.key, name: score.name, right: score.right, points: score.points, at: score.at }]).slice(0, max) : rows;
  const kept = next.find((r) => r.key === score.key) ?? null;
  return { rows: next, kept, improved: improved && kept !== null };
}

// The list as a reader gets it: { top, count, me }. `top` is the first `shown` rows as { rank, name, right,
// points } (plus `me: true` on the reader's own row); `count` is how many are on the list; `me` is the row of
// `key` with its rank, or null. Two equal scores share a rank (the next one counts both). Keys never leave here.
export function boardOf(rows, { key = null, shown = TOP_SHOWN } = {}) {
  const sorted = rankScores(rows);
  const same = (a, b) => a.points === b.points && a.right === b.right;
  let rank = 0;
  const out = sorted.map((r, i) => {
    if (i === 0 || !same(r, sorted[i - 1])) rank = i + 1;
    return { rank, name: r.name, right: r.right, points: r.points, ...(key !== null && r.key === key && { me: true }) };
  });
  const at = key === null ? -1 : sorted.findIndex((r) => r.key === key);
  return { top: out.slice(0, shown), count: sorted.length, me: at < 0 ? null : out[at] };
}
