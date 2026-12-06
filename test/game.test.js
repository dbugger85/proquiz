import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { apply, newGame, COLORS, MAX_TEAMS, displayView, phoneView, hostView, phoneStatus, clipFor, GameError, unveilProgress, nextTimerAt, BUZZ_WINDOW_MS, MAX_REMOTE_SLACK_MS } from '../lib/game.js';
import { validateSet } from '../lib/validate.js';

const sample = JSON.parse(readFileSync(new URL('../sets/sample.json', import.meta.url)));

// Tiny set: 2 categories × 2 questions, with a final.
const small = {
  v: 1,
  title: 'Small',
  categories: [
    { name: 'A', questions: [{ value: 100, question: 'a1', answer: 'A1' }, { value: 200, question: 'a2', answer: 'A2' }] },
    { name: 'B', questions: [{ value: 100, question: 'b1', answer: 'B1' }, { value: 200, question: 'b2', answer: 'B2' }] },
  ],
  final: { category: 'F', question: 'fq', answer: 'FA' },
};

function run(state, ...actions) {
  return actions.reduce(apply, state);
}

// A game on the board with teams r, b, g; r picks first.
function started(settings = {}, set = small) {
  return run(
    newGame(set, settings),
    { type: 'join', teamId: 'r', name: 'Red', color: COLORS[0] },
    { type: 'join', teamId: 'b', name: 'Blue', color: COLORS[1] },
    { type: 'join', teamId: 'g', name: 'Green', color: COLORS[2] },
    { type: 'start', picker: 'r' },
  );
}

const score = (s, id) => s.teams.find((t) => t.id === id).score;
const armedAt = (s, c = 0, i = 1, now = 1000) => run(s, { type: 'pick', c, i }, { type: 'arm', now });

test('the sample sets are valid', () => {
  assert.deepEqual(validateSet(sample), []);
  assert.deepEqual(validateSet(JSON.parse(readFileSync(new URL('../sets/eksempel.json', import.meta.url)))), []);
  for (const name of ['quick-sample', 'lynquiz']) assert.deepEqual(validateSet(JSON.parse(readFileSync(new URL(`../sets/${name}.json`, import.meta.url)))), [], name);
  assert.deepEqual(validateSet(small), []);
});

test('validateSet reports missing parts', () => {
  const bad = structuredClone(small);
  bad.title = ' ';
  bad.categories[1].questions[0].answer = '';
  bad.categories[0].questions[1].value = -5;
  bad.final.question = '';
  assert.deepEqual(validateSet(bad), [
    { code: 'no-title' },
    { code: 'bad-value', c: 0, i: 1 },
    { code: 'no-answer', c: 1, i: 0 },
    { code: 'no-final-question' },
  ]);
  assert.deepEqual(validateSet({ title: 'x', categories: [] }), [{ code: 'no-categories' }]);
  assert.deepEqual(validateSet(null), [{ code: 'not-a-set' }]);
});

test('joining: names and colours must be unique, max teams', () => {
  let s = newGame(small);
  s = apply(s, { type: 'join', teamId: 'r', name: '  Red   Team ', color: COLORS[0] });
  assert.equal(s.teams[0].name, 'Red Team');
  assert.throws(() => apply(s, { type: 'join', teamId: 'x', name: 'red team', color: COLORS[1] }), { code: 'name-taken' });
  assert.throws(() => apply(s, { type: 'join', teamId: 'x', name: 'Other', color: COLORS[0] }), { code: 'color-taken' });
  assert.throws(() => apply(s, { type: 'join', teamId: 'x', name: '', color: COLORS[1] }), { code: 'bad-name' });
  assert.throws(() => apply(s, { type: 'join', teamId: 'x', name: 'x'.repeat(21), color: COLORS[1] }), { code: 'bad-name' });
  assert.throws(() => apply(s, { type: 'join', teamId: 'x', name: 'Other', color: '#000' }), { code: 'bad-color' });

  // Re-joining with the same id updates the team instead of adding one.
  s = apply(s, { type: 'join', teamId: 'r', name: 'Red', color: COLORS[3] });
  assert.equal(s.teams.length, 1);
  assert.equal(s.teams[0].color, COLORS[3]);

  for (let n = 1; n < MAX_TEAMS; n++) s = apply(s, { type: 'join', teamId: `t${n}`, name: `T${n}`, color: COLORS[(n + 3) % MAX_TEAMS] });
  assert.equal(s.teams.length, MAX_TEAMS);
  assert.throws(() => apply(s, { type: 'join', teamId: 'late', name: 'Late', color: COLORS[0] }), { code: 'full' });
});

test('apply never changes the state it was given', () => {
  const s = started();
  const copy = structuredClone(s);
  apply(s, { type: 'pick', c: 0, i: 0 });
  assert.deepEqual(s, copy);
});

test('start needs at least one team and goes to the board', () => {
  assert.equal(apply(newGame(small), { type: 'start' }).phase, 'lobby');
  const s = started();
  assert.equal(s.phase, 'board');
  assert.equal(s.picker, 'r');
});

test('a correct answer scores the value and makes that team the picker', () => {
  let s = armedAt(started());
  assert.equal(s.phase, 'armed');
  assert.equal(s.deadline, 1000 + 10_000);
  s = apply(s, { type: 'buzz', teamId: 'b', now: 1200 });
  assert.equal(s.phase, 'answering');
  assert.equal(s.q.buzzedTeam, 'b');
  assert.equal(s.deadline, 1200 + 15_000);
  assert.equal(s.event.type, 'buzz');
  s = apply(s, { type: 'correct' });
  assert.equal(score(s, 'b'), 200);
  assert.equal(s.picker, 'b');
  assert.equal(s.phase, 'revealed');
  assert.deepEqual(s.q.result, { type: 'correct', teamId: 'b' });
  s = apply(s, { type: 'next', now: 2000 });
  assert.equal(s.phase, 'board');
  assert.equal(s.used[0][1], true);
});

test('only the first buzz counts; later buzzes are recorded for the host', () => {
  let s = armedAt(started());
  s = apply(s, { type: 'buzz', teamId: 'g', now: 1100 });
  s = apply(s, { type: 'buzz', teamId: 'r', now: 1138 });
  s = apply(s, { type: 'buzz', teamId: 'g', now: 1140 }); // double tap is ignored
  assert.equal(s.q.buzzedTeam, 'g');
  assert.deepEqual(s.q.buzzes, [
    { teamId: 'g', at: 1100 },
    { teamId: 'r', at: 1138 },
  ]);
});

test('buzzes before arming lock that team for a moment', () => {
  let s = run(started(), { type: 'pick', c: 0, i: 0 });
  s = apply(s, { type: 'buzz', teamId: 'r', now: 900 });
  assert.equal(s.phase, 'reading');
  assert.equal(s.event.type, 'early');
  s = apply(s, { type: 'arm', now: 1000 });
  assert.equal(apply(s, { type: 'buzz', teamId: 'r', now: 1300 }).phase, 'armed'); // still locked until 1400
  assert.equal(apply(s, { type: 'buzz', teamId: 'r', now: 1400 }).q.buzzedTeam, 'r');
  // With earlyLockMs 0 early buzzes are simply ignored.
  const off = run(started({ earlyLockMs: 0 }), { type: 'pick', c: 0, i: 0 });
  assert.equal(apply(off, { type: 'buzz', teamId: 'r', now: 900 }), off);
});

// ----- fair buzzing (phone clocks corrected) -----

const fairArmed = () => armedAt(started({ fairBuzz: true }));
const press = (teamId, now, at, slack = 100) => ({ type: 'buzz', teamId, now, at, slack });

test('fair buzzing off: the press time sent by the phone is ignored', () => {
  let s = armedAt(started());
  s = apply(s, press('g', 1100, 1100));
  s = apply(s, press('r', 1150, 1020));
  assert.equal(s.q.buzzedTeam, 'g');
  assert.equal(s.phase, 'answering');
  assert.equal(s.q.decideAt, null);
});

test('fair buzzing: an earlier press that arrives later wins after the short wait', () => {
  let s = fairArmed();
  s = apply(s, press('g', 1100, 1095));
  assert.equal(s.phase, 'armed'); // waiting for slower phones
  assert.equal(s.q.decideAt, 1100 + BUZZ_WINDOW_MS);
  assert.equal(nextTimerAt(s), 1100 + BUZZ_WINDOW_MS);
  s = apply(s, press('r', 1180, 1090));
  assert.equal(s.phase, 'armed');
  assert.equal(apply(s, { type: 'timeout', now: 1200 }), s); // too soon
  s = apply(s, { type: 'timeout', now: 1100 + BUZZ_WINDOW_MS });
  assert.equal(s.phase, 'answering');
  assert.equal(s.q.buzzedTeam, 'r');
  assert.equal(s.event.type, 'buzz');
  assert.equal(s.deadline, 1250 + 15_000);
  assert.deepEqual(s.q.buzzes.map((b) => [b.teamId, b.at]), [['r', 1090], ['g', 1095]]);
  assert.equal(nextTimerAt(s), s.deadline);
  // A buzz after the decision is shown as late, never before the winner.
  s = apply(s, press('b', 1260, 1000, 250));
  assert.deepEqual(s.q.buzzes.at(-1), { teamId: 'b', at: 1090 });
});

test('fair buzzing: when every team has buzzed, it decides at once', () => {
  let s = fairArmed();
  s = apply(s, press('g', 1100, 1080));
  s = apply(s, press('r', 1110, 1090));
  s = apply(s, press('b', 1120, 1070));
  assert.equal(s.phase, 'answering');
  assert.equal(s.q.buzzedTeam, 'b');
});

test('fair buzzing: a phone can only claim its own network delay', () => {
  let s = fairArmed();
  // Claims to have pressed an hour ago: counted as at most `slack` before arriving.
  s = apply(s, press('g', 1400, 1400 - 3_600_000, 80));
  assert.equal(s.event.type, 'early'); // that's before the buzzers were on: too early
  s = apply(s, press('r', 1400, 1350, 80));
  s = apply(s, press('b', 1420, 1200, 80)); // 220 ms back, only 80 allowed → 1340
  assert.equal(s.q.buzzes.find((b) => b.teamId === 'b').at, 1340);
  // A press in the future counts as the arrival time, and a huge slack is capped (the server gives a phone on the
  // Wi-Fi at most MAX_SLACK_MS, one over the internet at most MAX_REMOTE_SLACK_MS; the rules check the larger).
  let t = fairArmed();
  t = apply(t, press('g', 1500, 9999, 100));
  assert.equal(t.q.buzzes[0].at, 1500);
  t = apply(t, press('r', 1700, 1050, 10_000));
  assert.equal(t.q.buzzes[1].at, 1700 - MAX_REMOTE_SLACK_MS);
});

test('fair buzzing: with a slow phone (elsewhere) playing, the server can ask for a longer wait', () => {
  let s = fairArmed();
  s = apply(s, { ...press('g', 1100, 1095), wait: 400 });
  assert.equal(s.q.decideAt, 1500);
  // The far-away team pressed earlier; its buzz arrives 300 ms later and still wins.
  s = apply(s, press('r', 1400, 1090, 405));
  s = apply(s, { type: 'timeout', now: 1500 });
  assert.equal(s.q.buzzedTeam, 'r');
  // The wait is never shorter than the usual one, nor longer than the largest slack.
  assert.equal(apply(fairArmed(), { ...press('g', 1100, 1095), wait: 10 }).q.decideAt, 1100 + BUZZ_WINDOW_MS);
  assert.equal(apply(fairArmed(), { ...press('g', 1100, 1095), wait: 99_999 }).q.decideAt, 1100 + MAX_REMOTE_SLACK_MS);
});

test('fair buzzing: just before the buzzers opened counts as the opening moment', () => {
  let s = fairArmed(); // armed at 1000
  s = apply(s, press('r', 1060, 960, 100)); // within the measuring margin
  assert.equal(s.q.buzzes[0].at, 1000);
  assert.notEqual(s.event.type, 'early');
  s = apply(s, press('g', 1070, 850, 100)); // clearly before: too early, locked for 0.5 s from the press
  assert.equal(s.event.type, 'early');
  assert.equal(s.q.buzzes.length, 1);
  assert.equal(s.q.early.g, 970 + 500);
});

test('fair buzzing: a phone without a clock measurement counts by arrival', () => {
  let s = fairArmed();
  s = apply(s, { type: 'buzz', teamId: 'g', now: 1100 });
  s = apply(s, { type: 'buzz', teamId: 'r', now: 1120, at: 900 }); // no slack: not measured
  s = apply(s, { type: 'timeout', now: 1100 + BUZZ_WINDOW_MS });
  assert.equal(s.q.buzzedTeam, 'g');
  assert.deepEqual(s.q.buzzes.map((b) => b.at), [1100, 1120]);
});

test('fair buzzing: the wait wins over a running-out buzz timer, and reveal or leaving clears it', () => {
  let s = run(started({ fairBuzz: true, buzzSeconds: 1 }), { type: 'pick', c: 0, i: 0 }, { type: 'arm', now: 1000 });
  s = apply(s, press('g', 1990, 1985));
  s = apply(s, { type: 'timeout', now: 2000 }); // the buzz time is up, but g pressed in time
  assert.equal(s.phase, 'armed');
  s = apply(s, { type: 'timeout', now: 1990 + BUZZ_WINDOW_MS });
  assert.equal(s.q.buzzedTeam, 'g');
  // Wrong answer: the buzzers open again with a fresh wait.
  s = apply(s, { type: 'wrong', now: 3000 });
  assert.equal(s.phase, 'armed');
  assert.equal(s.q.armedAt, 3000);
  assert.equal(s.q.decideAt, null);
  const waiting = apply(s, press('r', 3100, 3090));
  const revealed = apply(waiting, { type: 'reveal' });
  assert.equal(revealed.phase, 'revealed');
  assert.equal(nextTimerAt(revealed), null);
  const left = apply(waiting, { type: 'removeTeam', teamId: 'r' });
  assert.equal(left.q.decideAt, null);
  assert.equal(left.q.buzzes.length, 0);
});

test('fair buzzing: undo during the wait goes back to before the buzzers opened', () => {
  let s = fairArmed();
  s = apply(s, press('g', 1100, 1095));
  s = apply(s, { type: 'undo' });
  assert.equal(s.phase, 'reading');
  assert.equal(nextTimerAt(s), null);
});

test('wrong answer penalties: half (default), full, none', () => {
  for (const [penalty, expected] of [['half', -100], ['full', -200], ['none', 0]]) {
    const s = run(armedAt(started({ penalty })), { type: 'buzz', teamId: 'r', now: 1100 }, { type: 'wrong', now: 1500 });
    assert.equal(score(s, 'r'), expected, penalty);
  }
});

test('scores can be kept from going negative', () => {
  const s = run(armedAt(started({ allowNegative: false })), { type: 'buzz', teamId: 'r', now: 1100 }, { type: 'wrong', now: 1500 });
  assert.equal(score(s, 'r'), 0);
});

test('after a wrong answer the others can buzz, the wrong team cannot', () => {
  let s = run(armedAt(started()), { type: 'buzz', teamId: 'r', now: 1100 }, { type: 'wrong', now: 1500 });
  assert.equal(s.phase, 'armed');
  assert.deepEqual(s.q.lockedOut, ['r']);
  assert.equal(s.deadline, 1500 + 10_000); // a fresh buzz window
  assert.equal(s.event.type, 'wrong');
  assert.equal(s.event.reopened, true);
  assert.equal(apply(s, { type: 'buzz', teamId: 'r', now: 1600 }), s);
  s = run(s, { type: 'buzz', teamId: 'b', now: 1600 }, { type: 'correct' });
  assert.equal(score(s, 'b'), 200);
  assert.equal(score(s, 'r'), -100);
});

test('when every team has answered wrong the answer is revealed and the next team picks', () => {
  let s = armedAt(started());
  for (const id of ['r', 'b', 'g']) s = run(s, { type: 'buzz', teamId: id, now: 1100 }, { type: 'wrong', now: 1200 });
  assert.equal(s.phase, 'revealed');
  assert.deepEqual(s.q.result, { type: 'nobody' });
  assert.equal(s.deadline, null);
  assert.equal(s.picker, 'b');
});

test('nobody gets it: the turn to pick passes on, round and round, and undo brings it back', () => {
  let s = armedAt(started());
  assert.equal(s.picker, 'r');
  s = apply(s, { type: 'timeout', now: 11_000 }); // nobody buzzed
  assert.equal(s.picker, 'b');
  assert.equal(apply(s, { type: 'undo' }).picker, 'r');
  s = run(s, { type: 'next' }, { type: 'pick', c: 1, i: 0 }, { type: 'reveal' }); // the host shows the answer
  assert.equal(s.picker, 'g');
  s = run(s, { type: 'next' }, { type: 'pick', c: 1, i: 1 }, { type: 'reveal' });
  assert.equal(s.picker, 'r'); // back to the first team
  // A right answer still gives the pick to the team that got it.
  s = run(s, { type: 'next' }, { type: 'pick', c: 0, i: 0 }, { type: 'arm', now: 1000 }, { type: 'buzz', teamId: 'g', now: 1100 }, { type: 'correct' });
  assert.equal(s.picker, 'g');
});

test('timers: nobody buzzes, and running out of answer time counts as wrong', () => {
  let s = armedAt(started());
  assert.equal(apply(s, { type: 'timeout', now: 10_999 }), s); // not yet
  const t = apply(s, { type: 'timeout', now: 11_000 });
  assert.equal(t.phase, 'revealed');
  assert.deepEqual(t.q.result, { type: 'timeout' });

  s = apply(s, { type: 'buzz', teamId: 'b', now: 2000 });
  s = apply(s, { type: 'timeout', now: 17_000 });
  assert.equal(score(s, 'b'), -100);
  assert.equal(s.phase, 'armed');
  assert.equal(s.event.type, 'timeup');
});

test('timers can be switched off', () => {
  let s = armedAt(started({ buzzSeconds: 0, answerSeconds: 0 }));
  assert.equal(s.deadline, null);
  s = apply(s, { type: 'buzz', teamId: 'b', now: 2000 });
  assert.equal(s.deadline, null);
  assert.equal(apply(s, { type: 'timeout', now: 999_999 }), s);
});

test('cancel puts the tile back; reveal gives up on it', () => {
  let s = run(started(), { type: 'pick', c: 1, i: 0 });
  s = apply(s, { type: 'cancel' });
  assert.equal(s.phase, 'board');
  assert.equal(s.used[1][0], false);
  s = run(s, { type: 'pick', c: 1, i: 0 }, { type: 'reveal' });
  assert.equal(s.phase, 'revealed');
  assert.deepEqual(s.q.result, { type: 'nobody' });
  // No cancelling once someone has answered wrong.
  const w = run(armedAt(started()), { type: 'buzz', teamId: 'r', now: 1100 }, { type: 'wrong', now: 1200 });
  assert.equal(apply(w, { type: 'cancel' }), w);
});

test('the picking team can pick the next question on its phone', () => {
  let s = started();
  assert.equal(s.settings.phonePick, true); // on by default
  assert.equal(apply(s, { type: 'pick', c: 0, i: 1, teamId: 'b' }), s); // not their turn
  for (const [c, i] of [['0', 1], [0, '1'], [0, 1.5], ['__proto__', 0], [5, 0]]) assert.equal(apply(s, { type: 'pick', c, i, teamId: 'r' }), s);
  assert.equal(apply(started({ phonePick: false }), { type: 'pick', c: 0, i: 1, teamId: 'r' }).phase, 'board'); // switched off

  s = apply(s, { type: 'pick', c: 0, i: 1, teamId: 'r' });
  assert.equal(s.phase, 'reading');
  assert.deepEqual([s.q.c, s.q.i, s.used[0][1], s.event.type], [0, 1, true, 'pick']);
  assert.equal(apply(s, { type: 'pick', c: 1, i: 0, teamId: 'r' }), s); // a second tap does nothing
  assert.equal(apply(s, { type: 'undo' }).phase, 'board'); // the host can put it back

  // The host can always pick, also when the setting is off.
  assert.equal(apply(started({ phonePick: false }), { type: 'pick', c: 0, i: 1 }).phase, 'reading');
  // A used tile can't be picked from the phone either.
  s = run(s, { type: 'reveal' }, { type: 'next', now: 0 });
  assert.equal(apply(s, { type: 'pick', c: 0, i: 1, teamId: 'r' }), s);
});

test('only the picking team gets the board on its phone: names, points and used tiles, nothing else', () => {
  const set = structuredClone(small);
  set.categories[0].questions[0].image = 'flag.svg';
  set.categories[0].questions[0].unveil = 5;
  set.categories[1].questions[1].audio = 'song.mp3';
  let s = started({}, set);
  const r = phoneView(s, 'r');
  assert.equal(r.canPick, true);
  assert.equal(r.settings.phonePick, true);
  assert.deepEqual(r.board, [
    { name: 'A', values: [100, 200], used: [false, false] },
    { name: 'B', values: [100, 200], used: [false, false] },
  ]);
  const text = JSON.stringify(r);
  for (const secret of ['a1', 'a2', 'A1', 'A2', 'b1', 'B2', 'fq', 'FA', 'flag.svg', 'song.mp3', 'unveil', 'image', 'audio']) assert.ok(!text.includes(`"${secret}`), secret);
  assert.equal(phoneView(s, 'b').canPick, false);
  assert.equal(phoneView(s, 'b').board, undefined);
  assert.equal(phoneView(s, 'nobody').canPick, false);
  assert.equal(phoneView(started({ phonePick: false }), 'r').canPick, false);

  s = apply(s, { type: 'pick', c: 1, i: 0 });
  assert.equal(phoneView(s, 'r').board, undefined); // gone once a question is open
  s = run(s, { type: 'reveal' }, { type: 'next', now: 0 });
  assert.deepEqual(phoneView(s, 'b').board[1].used, [true, false]); // nobody got it, so Blue picks now
});

test('used tiles cannot be picked again', () => {
  const s = run(started(), { type: 'pick', c: 0, i: 0 }, { type: 'reveal' }, { type: 'next', now: 0 });
  assert.equal(apply(s, { type: 'pick', c: 0, i: 0 }), s);
  assert.equal(apply(s, { type: 'pick', c: 9, i: 0 }), s);
});

test('undo takes back the last judgement', () => {
  let s = armedAt(started());
  s = run(s, { type: 'buzz', teamId: 'r', now: 1100 }, { type: 'correct' });
  s = apply(s, { type: 'undo' });
  assert.equal(score(s, 'r'), 0);
  assert.equal(s.phase, 'answering');
  assert.equal(s.q.buzzedTeam, 'r');
  assert.equal(s.deadline, null); // no timer after an undo
  s = apply(s, { type: 'wrong', now: 1200 });
  assert.equal(score(s, 'r'), -100);
  assert.equal(s.phase, 'armed');
  assert.equal(hostView(s).canUndo, true);
  s = apply(s, { type: 'undo' }); // back to Red answering
  assert.equal(s.phase, 'answering');
  s = run(s, { type: 'undo' }, { type: 'undo' }); // before the buzzers went on, before the tile was picked
  assert.equal(s.phase, 'board');
  assert.equal(hostView(s).canUndo, false);
  assert.equal(apply(s, { type: 'undo' }), s);
});

test('undo goes back one step, also over questions nobody answered', () => {
  // Question 1: Red gets it. Question 2: nobody, the host shows the answer. Back on the board.
  let s = run(armedAt(started()), { type: 'buzz', teamId: 'r', now: 1100 }, { type: 'correct' }, { type: 'next', now: 0 });
  s = run(s, { type: 'pick', c: 1, i: 0 }, { type: 'reveal' }, { type: 'next', now: 0 });
  assert.equal(s.phase, 'board');
  s = apply(s, { type: 'undo' }); // back to question 2's answer, not to question 1
  assert.equal(s.phase, 'revealed');
  assert.deepEqual([s.q.c, s.q.i], [1, 0]);
  s = apply(s, { type: 'undo' });
  assert.equal(s.phase, 'reading');
  assert.deepEqual([s.q.c, s.q.i], [1, 0]);
  s = apply(s, { type: 'undo' }); // the tile is back on the board
  assert.equal(s.phase, 'board');
  assert.equal(s.used[1][0], false);
  assert.equal(score(s, 'r'), 200); // question 1 still counts
  // A timeout can be undone too.
  let t = run(armedAt(started()), { type: 'timeout', now: 11_000 });
  assert.equal(t.phase, 'revealed');
  t = apply(t, { type: 'undo' });
  assert.equal(t.phase, 'armed');
});

test('undo keeps teams that joined in the meantime', () => {
  let s = run(armedAt(started()), { type: 'buzz', teamId: 'r', now: 1100 }, { type: 'correct' });
  s = apply(s, { type: 'join', teamId: 'y', name: 'Yellow', color: COLORS[3] });
  s = apply(s, { type: 'undo' });
  assert.deepEqual(s.teams.map((t) => t.id), ['r', 'b', 'g', 'y']);
});

test('the host can adjust scores by hand', () => {
  let s = apply(started(), { type: 'adjust', teamId: 'g', delta: 50 });
  assert.equal(score(s, 'g'), 50);
  s = apply(s, { type: 'undo' });
  assert.equal(score(s, 'g'), 0);
});

test('removing the team that buzzed re-opens the buzzers', () => {
  let s = run(armedAt(started()), { type: 'buzz', teamId: 'r', now: 1100 });
  s = apply(s, { type: 'removeTeam', teamId: 'r' });
  assert.equal(s.phase, 'armed');
  assert.equal(s.picker, 'b');
  assert.equal(s.teams.length, 2);
});

function playBoard(s) {
  for (let c = 0; c < s.used.length; c++)
    for (let i = 0; i < s.used[c].length; i++) {
      s = run(s, { type: 'pick', c, i }, { type: 'arm', now: 0 }, { type: 'buzz', teamId: 'r', now: 1 }, { type: 'correct' }, { type: 'next', now: 2 });
    }
  return s;
}

test('finishing the board goes to the final round', () => {
  let s = playBoard(started());
  assert.equal(score(s, 'r'), 600);
  assert.equal(s.phase, 'finalWager');
  assert.deepEqual(s.final.base, { r: 600, b: 0, g: 0 });
});

test('without a final question (or with it switched off) the game ends', () => {
  const noFinal = { ...small, final: undefined };
  assert.equal(playBoard(started({}, noFinal)).phase, 'over');
  assert.equal(playBoard(started({ finalRound: false })).phase, 'over');
  assert.equal(apply(started({ finalRound: false }), { type: 'end' }).phase, 'over');
});

test('final round: wager, answer, judge', () => {
  let s = run(started(), { type: 'adjust', teamId: 'r', delta: 500 }, { type: 'adjust', teamId: 'b', delta: 300 }, { type: 'end' });
  assert.equal(s.phase, 'finalWager');
  assert.throws(() => apply(s, { type: 'wager', teamId: 'r', amount: 501 }), { code: 'bad-wager' });
  assert.throws(() => apply(s, { type: 'wager', teamId: 'r', amount: 1.5 }), { code: 'bad-wager' });
  assert.throws(() => apply(s, { type: 'wager', teamId: 'g', amount: 1 }), { code: 'bad-wager' }); // 0 points, can only bet 0
  s = run(s, { type: 'wager', teamId: 'r', amount: 400 }, { type: 'wager', teamId: 'b', amount: '300' }, { type: 'wager', teamId: 'g', amount: 0 });
  assert.equal(phoneView(s, 'r').final.maxWager, 500);

  s = apply(s, { type: 'next', now: 5000 });
  assert.equal(s.phase, 'finalQuestion');
  assert.equal(s.deadline, 5000 + 30_000);
  s = run(s, { type: 'finalAnswer', teamId: 'r', text: ' sogne ' }, { type: 'finalAnswer', teamId: 'r', text: 'Sognefjorden' });
  s = apply(s, { type: 'finalAnswer', teamId: 'b', text: 'x'.repeat(500) });
  assert.equal(s.final.answers.r, 'Sognefjorden');
  assert.equal(s.final.answers.b.length, 100);

  s = apply(s, { type: 'timeout', now: 35_000 });
  assert.equal(s.phase, 'finalJudge');
  assert.equal(apply(s, { type: 'finalAnswer', teamId: 'g', text: 'late' }), s);

  s = run(s, { type: 'judgeFinal', teamId: 'r', correct: true }, { type: 'judgeFinal', teamId: 'b', correct: false });
  assert.equal(score(s, 'r'), 900);
  assert.equal(score(s, 'b'), 0);
  s = apply(s, { type: 'judgeFinal', teamId: 'b', correct: true }); // host changes their mind
  assert.equal(score(s, 'b'), 600);
  s = apply(s, { type: 'judgeFinal', teamId: 'b', correct: null });
  assert.equal(score(s, 'b'), 300);
  s = apply(s, { type: 'next', now: 0 });
  assert.equal(s.phase, 'over');
});

test('the TV never sees an answer before it is revealed', () => {
  let s = run(started(), { type: 'pick', c: 0, i: 1 });
  const json = (v) => JSON.stringify(v);
  assert.ok(!json(displayView(s)).includes('A1'));
  assert.ok(!json(displayView(s)).includes('A2'));
  assert.equal(displayView(s).q.question, 'a2');
  s = apply(s, { type: 'reveal' });
  assert.equal(displayView(s).q.answer, 'A2');
  assert.ok(!json(displayView(s)).includes('A1'));

  s = run(apply(s, { type: 'next', now: 0 }), { type: 'end' });
  assert.ok(!json(displayView(s)).includes('fq'));
  s = run(s, { type: 'next', now: 0 }, { type: 'finalAnswer', teamId: 'r', text: 'secret guess' });
  assert.equal(displayView(s).final.question, 'fq');
  assert.ok(!json(displayView(s)).includes('secret guess'));
  assert.ok(!json(displayView(s)).includes('FA'));
  s = run(s, { type: 'next', now: 0 }, { type: 'judgeFinal', teamId: 'r', correct: false });
  assert.equal(displayView(s).final.reveal.r.answer, 'secret guess');
  s = apply(s, { type: 'next', now: 0 });
  assert.equal(displayView(s).final.answer, 'FA');
});

test('phones never see questions or answers', () => {
  let s = run(armedAt(started()), { type: 'buzz', teamId: 'b', now: 1100 });
  const v = phoneView(s, 'r');
  const json = JSON.stringify(v);
  for (const secret of ['a1', 'a2', 'A2', 'fq', 'FA']) assert.ok(!json.includes(secret), secret);
  assert.equal(v.status, 'other');
  assert.equal(phoneView(s, 'b').status, 'first');
  s = apply(s, { type: 'wrong', now: 1200 });
  assert.equal(phoneView(s, 'b').status, 'locked');
  assert.equal(phoneView(s, 'r').status, 'armed');
  assert.equal(phoneView(s, 'nobody').status, 'unknown');
});

test('bad settings are refused', () => {
  const s = started();
  assert.throws(() => apply(s, { type: 'settings', settings: { penalty: 'double' } }), { code: 'bad-settings' });
  assert.throws(() => apply(s, { type: 'settings', settings: { buzzSeconds: -1 } }), { code: 'bad-settings' });
  assert.equal(apply(s, { type: 'settings', settings: { penalty: 'full', lang: 'no' } }).settings.penalty, 'full');
});

test('the glass look is a setting: on by default, plain on/off, and the phones and the TV hear about it', () => {
  let s = started();
  assert.equal(s.settings.glass, true);
  assert.equal(phoneView(s, 'r').settings.glass, true);
  assert.equal(displayView(s).settings.glass, true);
  s = apply(s, { type: 'settings', settings: { glass: false } }); // also mid-game, like the sound and music switches
  assert.equal(s.settings.glass, false);
  assert.equal(phoneView(s, 'r').settings.glass, false);
  assert.equal(displayView(s).settings.glass, false);
  assert.equal(apply(s, { type: 'settings', settings: { glass: 'yes' } }).settings.glass, true); // anything else is just true/false
  assert.equal(newGame(small, { glass: 0 }).settings.glass, false);
});

test('restart keeps the teams, clears scores and the board', () => {
  let s = run(armedAt(started()), { type: 'buzz', teamId: 'r', now: 1100 }, { type: 'correct' });
  s = apply(s, { type: 'restart' });
  assert.equal(s.phase, 'lobby');
  assert.equal(s.teams.length, 3);
  assert.equal(score(s, 'r'), 0);
  assert.ok(s.used.flat().every((u) => !u));
  assert.equal(hostView(s).canUndo, false);
});

test('pictures: the TV gets the question picture, the answer picture only when revealed, phones neither', () => {
  const set = structuredClone(small);
  set.categories[0].questions[0].image = 'flag.svg';
  set.categories[0].questions[0].answerImage = 'secret.png';
  set.final.image = 'final-q.jpg';
  set.final.answerImage = 'final-a.jpg';
  assert.deepEqual(validateSet(set), []);

  let s = run(started({}, set), { type: 'pick', c: 0, i: 0 });
  const tv = () => JSON.stringify(displayView(s));
  assert.equal(displayView(s).q.image, 'flag.svg');
  assert.equal(displayView(s).set.categories[0].questions[0].image, 'flag.svg'); // for loading early
  assert.ok(!tv().includes('secret.png'));
  assert.ok(!JSON.stringify(phoneView(s, 'r')).includes('flag.svg'));
  s = apply(s, { type: 'reveal' });
  assert.equal(displayView(s).q.answerImage, 'secret.png');

  s = run(s, { type: 'next', now: 0 }, { type: 'end' });
  assert.ok(!tv().includes('final-q.jpg'));
  s = apply(s, { type: 'next', now: 0 });
  assert.equal(displayView(s).final.image, 'final-q.jpg');
  assert.ok(!tv().includes('final-a.jpg'));
});

test('the final answer shows on the TV once every team is judged', () => {
  let s = run(started(), { type: 'end' }, { type: 'next', now: 0 }, { type: 'next', now: 0 });
  assert.equal(s.phase, 'finalJudge');
  s = run(s, { type: 'judgeFinal', teamId: 'r', correct: true }, { type: 'judgeFinal', teamId: 'b', correct: false });
  assert.equal(displayView(s).final.answer, undefined);
  s = apply(s, { type: 'judgeFinal', teamId: 'g', correct: false });
  assert.equal(displayView(s).final.answer, 'FA');
});

test('pictures must be plain file names; a picture can stand in for the question text', () => {
  const set = structuredClone(small);
  set.categories[1].questions[0] = { value: 100, question: '', image: 'who-is-this.jpg', answer: 'x' };
  assert.deepEqual(validateSet(set), []);
  set.categories[1].questions[1].image = '../../etc/passwd';
  assert.deepEqual(validateSet(set), [{ code: 'bad-image', c: 1, i: 1 }]);
});

test('sound clips: play when the question opens, pause on a buzz, play on after a wrong answer and at the reveal', () => {
  const set = structuredClone(small);
  set.categories[0].questions[1].audio = 'song.mp3';
  set.categories[0].questions[1].audioStart = 42.5;
  set.categories[0].questions[1].audioLength = 10; // the trimmed part: 42.5 to 52.5
  set.final.audio = 'final.ogg';
  assert.deepEqual(validateSet(set), []);

  let s = run(started({}, set), { type: 'pick', c: 0, i: 1 });
  assert.deepEqual(s.media, { playing: true, seq: 0 });
  assert.deepEqual(displayView(s).clip, { file: 'song.mp3', start: 42.5, length: 10 });
  assert.deepEqual(hostView(s).clip, { file: 'song.mp3', start: 42.5, length: 10 });
  assert.ok(!JSON.stringify(phoneView(s, 'r')).includes('song.mp3'));
  s = apply(s, { type: 'arm', now: 0 });
  assert.equal(s.media.playing, true);
  s = apply(s, { type: 'buzz', teamId: 'r', now: 1 });
  assert.equal(s.media.playing, false);
  s = apply(s, { type: 'wrong', now: 2 });
  assert.equal(s.media.playing, true); // the others listen on
  s = apply(s, { type: 'mediaToggle' });
  assert.equal(s.media.playing, false);
  s = apply(s, { type: 'mediaRestart' });
  assert.deepEqual(s.media, { playing: true, seq: 1 });
  s = run(s, { type: 'buzz', teamId: 'b', now: 3 }, { type: 'correct' });
  assert.equal(s.phase, 'revealed');
  assert.equal(s.media.playing, true); // the song plays on at the reveal
  s = apply(s, { type: 'next', now: 4 });
  assert.equal(s.media, null);

  // Questions without a clip have no media, and the buttons do nothing.
  s = apply(s, { type: 'pick', c: 1, i: 0 });
  assert.equal(s.media, null);
  assert.equal(apply(s, { type: 'mediaToggle' }), s);

  // The final question's clip plays while teams type, and stops for the judging.
  s = run(s, { type: 'cancel' }, { type: 'end' }, { type: 'next', now: 5 });
  assert.deepEqual(s.media, { playing: true, seq: 0 });
  assert.deepEqual(displayView(s).clip, { file: 'final.ogg', start: 0 }, 'no length when the clip plays to its end');
  s = apply(s, { type: 'next', now: 6 });
  assert.equal(s.media.playing, false);

  set.categories[1].questions[0].audio = '../x.mp3';
  assert.deepEqual(validateSet(set), [{ code: 'bad-audio', c: 1, i: 0 }]);
  // A trimmed part must be between half a second and ten minutes long.
  for (const bad of [0, 0.2, 601, -1, '10', NaN]) {
    const trimmed = structuredClone(small);
    trimmed.categories[0].questions[0].audio = 'song.mp3';
    trimmed.categories[0].questions[0].audioLength = bad;
    assert.deepEqual(validateSet(trimmed), [{ code: 'bad-audio', c: 0, i: 0 }], String(bad));
    trimmed.final.audio = 'song.mp3';
    trimmed.final.audioLength = bad;
    assert.deepEqual(validateSet(trimmed), [{ code: 'bad-audio', c: 0, i: 0 }, { code: 'bad-audio' }], String(bad));
  }
  const fine = structuredClone(small);
  fine.categories[0].questions[0].audio = 'song.mp3';
  fine.categories[0].questions[0].audioLength = 0.5;
  fine.final.audio = 'song.mp3';
  fine.final.audioLength = 600;
  assert.deepEqual(validateSet(fine), []);
});

test('a slowly appearing picture: runs while buzzers are on, freezes on a buzz, clear at the reveal', () => {
  const set = structuredClone(small);
  set.categories[0].questions[1].image = 'photo.jpg';
  set.categories[0].questions[1].unveil = 10;
  set.categories[1].questions[0].unveil = 10; // no picture: ignored
  assert.deepEqual(validateSet(set), []);

  let s = run(started({}, set), { type: 'pick', c: 0, i: 1, now: 0 });
  assert.deepEqual(s.q.unveil, { ms: 10_000, done: 0, since: null, style: 'pixels' }); // blocks while the host reads
  assert.deepEqual(displayView(s).q.unveil, s.q.unveil);
  assert.ok(!JSON.stringify(phoneView(s, 'r')).includes('unveil'));

  s = apply(s, { type: 'arm', now: 1000 });
  assert.equal(s.q.unveil.since, 1000);
  assert.equal(s.deadline, 1000 + 10_000 + 10_000); // the buzz time starts once the picture is clear
  assert.equal(unveilProgress(s.q.unveil, 5000), 0.4);

  s = apply(s, { type: 'buzz', teamId: 'b', now: 5000 }); // freezes at 4 s
  assert.deepEqual(s.q.unveil, { ms: 10_000, done: 4000, since: null, style: 'pixels' });
  assert.equal(unveilProgress(s.q.unveil, 99_999), 0.4);

  s = apply(s, { type: 'wrong', now: 7000 }); // the others may buzz: it carries on
  assert.equal(s.q.unveil.since, 7000);
  assert.equal(s.deadline, 7000 + 6000 + 10_000);
  assert.equal(unveilProgress(s.q.unveil, 9000), 0.6);

  s = run(s, { type: 'buzz', teamId: 'g', now: 9000 }, { type: 'correct', now: 9500 });
  assert.equal(unveilProgress(s.q.unveil, 9500), 1); // the answer shows the whole picture
  s = apply(s, { type: 'undo', now: 12_000 });
  assert.deepEqual(s.q.unveil, { ms: 10_000, done: 6000, since: null, style: 'pixels' }); // back to what Green saw

  // A question without a picture, or without the setting, has no unveil.
  const plain = run(started({}, set), { type: 'pick', c: 1, i: 0, now: 0 });
  assert.equal(plain.q.unveil, null);

  // Bad values are reported.
  set.categories[0].questions[1].unveil = 999;
  assert.deepEqual(validateSet(set), [{ code: 'bad-unveil', c: 0, i: 1 }]);
  set.categories[0].questions[1].unveil = 'x';
  assert.deepEqual(validateSet(set), [{ code: 'bad-unveil', c: 0, i: 1 }]);
});

test('a slowly appearing picture can be a blur instead of blocks (unveilStyle), and the TV is told which', () => {
  const set = structuredClone(small);
  set.categories[0].questions[1].image = 'photo.jpg';
  set.categories[0].questions[1].unveil = 8;
  set.categories[0].questions[1].unveilStyle = 'blur';
  assert.deepEqual(validateSet(set), []);
  let s = run(started({}, set), { type: 'pick', c: 0, i: 1, now: 0 });
  assert.deepEqual(s.q.unveil, { ms: 8000, done: 0, since: null, style: 'blur' });
  assert.equal(displayView(s).q.unveil.style, 'blur');
  assert.ok(!JSON.stringify(phoneView(s, 'r')).includes('blur'));
  s = apply(s, { type: 'arm', now: 1000 });
  assert.equal(unveilProgress(s.q.unveil, 5000), 0.5); // the timing is the same whatever the style
  // 'pixels' may be written out; anything else is a problem; a style without a picture is ignored.
  set.categories[0].questions[1].unveilStyle = 'pixels';
  assert.deepEqual(validateSet(set), []);
  assert.equal(run(started({}, set), { type: 'pick', c: 0, i: 1, now: 0 }).q.unveil.style, 'pixels');
  set.categories[0].questions[1].unveilStyle = 'sparkle';
  assert.deepEqual(validateSet(set), [{ code: 'bad-unveil-style', c: 0, i: 1 }]);
  set.categories[1].questions[0].unveilStyle = 'sparkle'; // no picture
  assert.deepEqual(validateSet(set), [{ code: 'bad-unveil-style', c: 0, i: 1 }]);
});

test('a slowly appearing picture keeps running while a team answers alone (Kaosmodus)', () => {
  const set = structuredClone(small);
  set.categories[0].questions[1].image = 'photo.jpg';
  set.categories[0].questions[1].unveil = 10;
  let s = run(
    newGame(set, { crazy: 'some' }),
    { type: 'join', teamId: 'r', name: 'Red', color: COLORS[0] },
    { type: 'join', teamId: 'b', name: 'Blue', color: COLORS[1] },
    { type: 'start', picker: 'r', specials: { '0-1': 'hotseat' } },
    { type: 'pick', c: 0, i: 1, now: 0 },
    { type: 'next', now: 0 },
    { type: 'arm', now: 1000 },
  );
  assert.equal(s.phase, 'answering');
  assert.equal(s.q.unveil.since, 1000);
  s = apply(s, { type: 'wrong', now: 3000 });
  assert.equal(unveilProgress(s.q.unveil, 3000), 1);
});

test('sound and music settings: on by default at 80%, own files only as sound file names for known moments', () => {
  let s = newGame(small);
  assert.equal(s.settings.music, true);
  assert.equal(s.settings.musicVolume, 80);
  assert.equal(s.settings.sound, true);
  assert.equal(s.settings.soundVolume, 80);
  assert.deepEqual(s.settings.musicFiles, {});
  s = apply(s, { type: 'settings', settings: { soundVolume: 55 } });
  assert.equal(s.settings.soundVolume, 55);
  for (const bad of [{ soundVolume: 101 }, { soundVolume: -5 }, { soundVolume: 'loud' }]) {
    assert.throws(() => apply(s, { type: 'settings', settings: bad }), { code: 'bad-settings' }, JSON.stringify(bad));
  }
  s = apply(s, { type: 'settings', settings: { musicVolume: 60, musicFiles: { lobby: 'abc123.mp3', thinking: 'x.ogg' } } });
  assert.equal(s.settings.musicVolume, 60);
  assert.deepEqual(s.settings.musicFiles, { lobby: 'abc123.mp3', thinking: 'x.ogg' });
  s = apply(s, { type: 'settings', settings: { musicFiles: { calm: 'x.mp3' } } }); // after the answer, and the standings
  assert.deepEqual(s.settings.musicFiles, { calm: 'x.mp3' });
  for (const bad of [{ musicVolume: 101 }, { musicVolume: -1 }, { musicFiles: { lobby: 'virus.exe' } }, { musicFiles: { dance: 'a.mp3' } }, { musicFiles: 'a.mp3' }]) {
    assert.throws(() => apply(s, { type: 'settings', settings: bad }), { code: 'bad-settings' }, JSON.stringify(bad));
  }
});

// ----- round 2 -----

// The small set plus a round 2 board: 2 categories × 2 questions, worth double.
const withRound2 = {
  ...small,
  round2: {
    categories: [
      { name: 'C', questions: [{ value: 200, question: 'c1', answer: 'C1' }, { value: 400, question: 'c2', answer: 'C2', audio: 'c2.mp3' }] },
      { name: 'D', questions: [{ value: 200, question: 'd1', answer: 'D1' }, { value: 400, question: 'd2', answer: 'D2', image: 'd2.png' }] },
    ],
  },
};

test('a round 2 board is checked like the main one, and its problems say so', () => {
  assert.deepEqual(validateSet(withRound2), []);
  const bad = structuredClone(withRound2);
  bad.round2.categories[1].questions[0].answer = '';
  bad.round2.categories[0].name = ' ';
  assert.deepEqual(validateSet(bad), [
    { code: 'no-category-name', c: 0, r: 2 },
    { code: 'no-answer', c: 1, i: 0, r: 2 },
  ]);
  assert.deepEqual(validateSet({ ...small, round2: { categories: [] } }), [{ code: 'no-categories', r: 2 }]);
});

test('round 2: after the first board comes an intro, the last team picks first, and the points are new', () => {
  let s = run(started({}, withRound2), { type: 'adjust', teamId: 'b', delta: 50 });
  s = playBoard(s); // Red answers everything: r 600, b 50, g 0
  assert.equal(s.phase, 'round2');
  assert.equal(s.round, 2);
  assert.equal(s.picker, 'g');
  assert.deepEqual(s.event, { seq: s.seq, type: 'round2', teamId: 'g' });
  assert.deepEqual(s.used, [[false, false], [false, false]]);
  assert.equal(phoneStatus(s, 'r'), 'round2');
  // Every screen now sees round 2's board.
  assert.deepEqual(hostView(s).set.categories.map((c) => c.name), ['C', 'D']);
  assert.ok(hostView(s).set.round2);
  assert.deepEqual(displayView(s).set.categories.map((c) => c.name), ['C', 'D']);
  assert.equal(displayView(s).set.round2, undefined);
  assert.equal(JSON.stringify(displayView(s)).includes('C1'), false); // no round 2 answers on the TV
  // Undo goes back to the end of round 1; Space starts round 2.
  assert.equal(apply(s, { type: 'undo' }).round, 1);
  s = apply(s, { type: 'next', now: 0 });
  assert.equal(s.phase, 'board');
  const phone = phoneView(s, 'g');
  assert.deepEqual(phone.board.map((c) => c.values), [[200, 400], [200, 400]]);
  assert.equal(JSON.stringify(phone).includes('c1'), false);
  s = run(s, { type: 'pick', c: 0, i: 1 });
  assert.equal(s.q.value, 400);
  assert.deepEqual(clipFor(s), { file: 'c2.mp3', start: 0 });
  assert.equal(displayView(s).q.question, 'c2');
  s = run(s, { type: 'arm', now: 0 }, { type: 'buzz', teamId: 'g', now: 1 }, { type: 'correct' });
  assert.equal(score(s, 'g'), 400);
  assert.equal(s.picker, 'g');
  // Ending round 2 goes to the final.
  s = run(s, { type: 'next', now: 2 }, { type: 'end' });
  assert.equal(s.phase, 'finalWager');
  // A new game starts in round 1 again.
  s = apply(s, { type: 'restart' });
  assert.equal(s.round, 1);
  assert.deepEqual(hostView(s).set.categories.map((c) => c.name), ['A', 'B']);
});

test('round 2 is skipped when the setting is off or the quiz has none', () => {
  assert.equal(playBoard(started({ round2: false }, withRound2)).phase, 'finalWager');
  assert.equal(playBoard(started({}, small)).phase, 'finalWager');
  assert.equal(apply(started({}, withRound2), { type: 'end' }).phase, 'round2'); // E ends round 1 early
  assert.equal(apply(started({ round2: false, finalRound: false }, withRound2), { type: 'end' }).phase, 'over');
});

test('round 2 gets its own specials, and the jackpot pot carries over', () => {
  const set = structuredClone(withRound2);
  set.round2.categories[1].questions[0].special = 'double';
  let s = started({ crazy: 'lots' }, set);
  s = { ...s, pot: 300 };
  s = apply(s, { type: 'end' });
  assert.equal(s.specials['1-0'], 'double'); // placed by hand on round 2's board
  for (const key of Object.keys(s.specials)) {
    const [c, i] = key.split('-').map(Number);
    assert.ok(c < 2 && i < 2, key);
  }
  assert.equal(s.pot, 300);
  // The Daily Double's top bet uses round 2's values.
  s = run(s, { type: 'next', now: 0 }, { type: 'pick', c: 1, i: 0 });
  assert.equal(s.phase, 'special');
  assert.equal(phoneView(s, s.picker).betting.max, 400);
});

test('a team with a colour from before version 1.7 gets its new version', () => {
  const s = apply(newGame(sample), { type: 'join', teamId: 'r', name: 'Old Red', color: '#e53935' });
  assert.equal(s.teams[0].color, COLORS[0]);
  assert.throws(() => apply(newGame(sample), { type: 'join', teamId: 'x', name: 'X', color: '#123456' }), GameError);
});

// ----- extra languages in a quiz (lib/languages.js) -----

import { wantsText, languageChoice } from '../lib/game.js';

// The small set with Norwegian and Thai translations on the first tile and the final.
function translated() {
  const set = structuredClone(small);
  Object.assign(set, { lang: 'en', languages: ['no', 'th'] });
  set.categories[0].translations = { no: { name: 'A-no' } };
  set.categories[0].questions[0].translations = { no: { question: 'a1-no', answer: 'A1-no' }, th: { question: 'a1-th' } };
  set.final.translations = { no: { category: 'F-no', question: 'fq-no', answer: 'FA-no' } };
  return set;
}
const joinNo = { type: 'join', teamId: 'n', name: 'Norsk lag', color: COLORS[3], lang: 'no' };

test('languages: joining with a language keeps it on the team; a bad one is ignored; `language` changes it without undo', () => {
  let s = run(newGame(translated()), joinNo, { type: 'join', teamId: 'x', name: 'X', color: COLORS[4], lang: 'xx' });
  assert.equal(s.teams.find((t) => t.id === 'n').lang, 'no');
  assert.equal('lang' in s.teams.find((t) => t.id === 'x'), false);
  // Joining again without a language keeps the choice; with one, changes it.
  s = run(s, { type: 'join', teamId: 'n', name: 'Norsk lag', color: COLORS[3] });
  assert.equal(s.teams.find((t) => t.id === 'n').lang, 'no');
  s = run(s, { type: 'join', teamId: 'n', name: 'Norsk lag', color: COLORS[3], lang: 'th' });
  assert.equal(s.teams.find((t) => t.id === 'n').lang, 'th');
  const before = run(s, { type: 'start', picker: 'n' });
  const changed = run(before, { type: 'language', teamId: 'n', lang: 'no' });
  assert.equal(changed.teams.find((t) => t.id === 'n').lang, 'no');
  assert.equal(changed.history.length, before.history.length, 'not a step to undo');
  assert.equal(run(changed, { type: 'language', teamId: 'n', lang: 'no' }), changed, 'the same language changes nothing');
  assert.equal(run(changed, { type: 'language', teamId: 'nobody', lang: 'no' }), changed);
  const dropped = run(changed, { type: 'language', teamId: 'n', lang: 'en' });
  assert.equal(dropped.teams.find((t) => t.id === 'n').lang, 'en');
  assert.equal(run(changed, { type: 'language', teamId: 'n', lang: 'xx' }), changed, 'nonsense is ignored');
});

test('languages: wantsText is the one rule — the switch on, a chosen language, not the main one, and the quiz has it', () => {
  const s = run(newGame(translated()), joinNo);
  const team = s.teams[0];
  assert.equal(wantsText(s, team), 'no');
  assert.equal(wantsText(s, { ...team, lang: 'en' }), null, 'the main language');
  assert.equal(wantsText(s, { ...team, lang: 'de' }), null, 'a language the quiz does not have');
  assert.equal(wantsText(s, { ...team, lang: undefined }), null);
  assert.equal(wantsText(s, null), null);
  assert.equal(wantsText(run(s, { type: 'settings', settings: { quizLanguages: false } }), team), null, 'the host switch off');
  assert.equal(wantsText({ ...s, set: small }, team), null, 'a quiz without languages');
  assert.deepEqual(languageChoice(s), { main: 'en', extra: ['no', 'th'] });
  assert.equal(languageChoice(run(s, { type: 'settings', settings: { quizLanguages: false } })), null);
  assert.equal(languageChoice({ ...s, set: small }), null);
  assert.equal(newGame(small).settings.quizLanguages, true, 'on by default');
});

test('languages: a phone in another language gets the question from reading and the answer at revealed; others stay pure buzzers', () => {
  let s = run(newGame(translated()), joinNo, { type: 'join', teamId: 'r', name: 'Red', color: COLORS[0] }, { type: 'start', picker: 'r' });
  const no = () => phoneView(s, 'n');
  const red = () => phoneView(s, 'r');
  assert.deepEqual(no().languages, { main: 'en', extra: ['no', 'th'] });
  assert.equal(no().textLang, 'no');
  assert.equal(red().textLang, null);
  assert.equal(no().text, undefined, 'nothing on the board');
  // The picking phone's board has the category names in its language.
  s = run(s, { type: 'setPicker', teamId: 'n' });
  assert.equal(no().board[0].name, 'A-no');
  assert.equal(no().board[1].name, 'B', 'falls back to the main name');
  s = run(s, { type: 'pick', c: 0, i: 0 });
  assert.deepEqual(no().text, { question: 'a1-no' });
  assert.equal(red().text, undefined);
  assert.ok(!JSON.stringify(red()).includes('a1'), 'the main-language phone never sees the question');
  s = run(s, { type: 'arm', now: 1000 });
  assert.deepEqual(no().text, { question: 'a1-no' });
  s = run(s, { type: 'buzz', teamId: 'r', now: 1100 });
  assert.deepEqual(no().text, { question: 'a1-no' }, 'no answer while a team answers');
  s = run(s, { type: 'correct' });
  assert.deepEqual(no().text, { question: 'a1-no', answer: 'A1-no' });
  assert.equal(red().text, undefined);
  // Thai: the question is translated, the answer falls back to English.
  s = run(s, { type: 'language', teamId: 'n', lang: 'th' });
  assert.deepEqual(no().text, { question: 'a1-th', answer: 'A1' });
  // The host switch off: everyone plays in the main language, and the choice goes from the join form.
  const off = run(s, { type: 'settings', settings: { quizLanguages: false } });
  assert.equal(phoneView(off, 'n').text, undefined);
  assert.equal(phoneView(off, 'n').textLang, null);
  assert.equal(phoneView(off, 'n').languages, null);
  // Back on the board: no text. An untranslated tile falls back to the main text.
  s = run(s, { type: 'language', teamId: 'n', lang: 'no' }, { type: 'next' });
  assert.equal(no().text, undefined);
  s = run(s, { type: 'pick', c: 1, i: 0 });
  assert.deepEqual(no().text, { question: 'b1' });
  // The TV and the host are untouched by any of this.
  assert.equal(displayView(s).q.question, 'b1');
  assert.ok(!JSON.stringify(displayView(s).q).includes('text'));
});

test('languages: the final in another language — category, the question once shown, the right answer once the TV shows it', () => {
  let s = run(newGame(translated()), joinNo, { type: 'join', teamId: 'r', name: 'Red', color: COLORS[0] }, { type: 'start', picker: 'r' }, { type: 'end' });
  const no = () => phoneView(s, 'n').final;
  assert.equal(s.phase, 'finalWager');
  assert.equal(no().category, 'F-no');
  assert.equal(no().question, undefined, 'not before the TV shows it');
  assert.equal(phoneView(s, 'r').final.category, 'F');
  s = run(s, { type: 'wager', teamId: 'n', amount: 0 }, { type: 'wager', teamId: 'r', amount: 0 }, { type: 'next', now: 0 });
  assert.equal(no().question, 'fq-no');
  assert.equal(no().rightAnswer, undefined);
  assert.equal(phoneView(s, 'r').final.question, undefined);
  s = run(s, { type: 'finalAnswer', teamId: 'n', text: 'mitt svar' }, { type: 'next', now: 0 });
  assert.equal(no().rightAnswer, undefined, 'not until every team is judged');
  assert.equal(no().answer, 'mitt svar', 'the team’s own answer is still `answer`');
  s = run(s, { type: 'judgeFinal', teamId: 'n', correct: true }, { type: 'judgeFinal', teamId: 'r', correct: false });
  assert.equal(no().rightAnswer, 'FA-no');
  assert.equal(phoneView(s, 'r').final.rightAnswer, undefined);
  s = run(s, { type: 'next' });
  assert.equal(s.phase, 'over');
  assert.equal(no().rightAnswer, 'FA-no');
});
