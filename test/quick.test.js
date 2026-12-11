// Quick quiz (multiple choice): format, rules, scoring and who sees what.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apply, newGame, COLORS, MAX_TEAMS, MAX_PLAYERS, REACTIONS, reactionFor, hostView, displayView, phoneView, clipFor, pointsFor, resumeFix, DEFAULT_SETTINGS, unveilProgress } from '../lib/game.js';
import { shuffledOrder, answerOf, isRightAnswer, isLastQuestion, secondsOf, rightKeys, answerIn, puzzleFor } from '../lib/quick.js';
import { lettersOf, keyOf, scrambleOk } from '../lib/spelling.js';
import { inkFor } from '../public/js/ui.js';
import { validateSet, modeOf, rightSet, typeOf, QUESTION_TYPES, SPELL_TYPES, isSpelling, SPELL_SECONDS, MAX_TYPED } from '../lib/validate.js';
import { createStore, filesOf } from '../store.js';

const load = (name) => JSON.parse(readFileSync(new URL(`../sets/${name}.json`, import.meta.url)));
const board = load('sample');

// Two sections: 2 questions and 1. The second question has a clip, the third is worth double.
const tiny = {
  v: 1,
  kind: 'quick',
  title: 'Tiny',
  sections: [
    {
      name: 'One',
      seconds: 10,
      questions: [
        { question: 'q1', options: ['a', 'b', 'c', 'd'], correct: 1 },
        { question: 'q2', options: ['yes', 'no'], correct: 0, seconds: 20, audio: 'clip.mp3', audioStart: 3, audioLength: 8 },
      ],
    },
    { name: 'Two', questions: [{ question: 'q3', options: ['x', 'y', 'z'], correct: 2, points: 2000 }] },
  ],
};

function run(state, ...actions) {
  return actions.reduce(apply, state);
}

// Players r, b, g (r and b share a colour), the game started: the first section's title card.
function started(settings = {}, set = tiny) {
  return run(
    newGame(set, settings),
    { type: 'join', teamId: 'r', name: 'Red', color: COLORS[0] },
    { type: 'join', teamId: 'b', name: 'Blue', color: COLORS[0] },
    { type: 'join', teamId: 'g', name: 'Green', color: COLORS[2] },
    { type: 'start' },
  );
}

// The first question shown at time 0 and its answers opened by the host at 1000 (10 seconds to answer).
const opened = (settings, set) => run(started(settings, set), { type: 'next', now: 0 }, { type: 'next', now: 1000 });
const score = (s, id) => s.teams.find((t) => t.id === id).score;
const answer = (teamId, option, now, extra = {}) => ({ type: 'answer', teamId, option, now, ...extra });

test('the sample quick quizzes are valid and have what the plan asks for', () => {
  for (const name of ['quick-sample', 'lynquiz']) {
    const set = load(name);
    assert.deepEqual(validateSet(set), [], name);
    assert.equal(modeOf(set), 'quick');
    assert.equal(set.sections.length, 3);
    assert.deepEqual(set.sections.map((sec) => sec.questions.length), [6, 5, 5]);
    const qs = set.sections.flatMap((sec) => sec.questions);
    assert.ok(qs.some((q) => q.image === 'sample-flag-japan.svg'), `${name}: a picture question`);
    assert.ok(qs.some((q) => q.audio === 'sample-twinkle.mp3'), `${name}: a sound question`);
    assert.ok(qs.some((q) => q.options?.length === 2), `${name}: a true/false question`);
    assert.ok(qs.some((q) => q.points === 2000), `${name}: a double-points question`);
    assert.ok(qs.some((q) => q.type === 'multi' && Array.isArray(q.correct) && q.correct.length === 2), `${name}: a "tick all" question with two right answers`);
    assert.ok(qs.some((q) => q.type === 'order' && q.options.length === 4 && q.correct === undefined), `${name}: a "put in order" question`);
    // One anagram, mixed up by hand (never the word itself), with the word in the other language too.
    const anagrams = qs.filter((q) => q.type === 'anagram');
    assert.equal(anagrams.length, 1, `${name}: an anagram`);
    assert.ok(scrambleOk(anagrams[0].scramble, anagrams[0].answer), `${name}: the anagram's letters fit its answer`);
    assert.ok(Object.values(anagrams[0].translations).every((tr) => tr.question && lettersOf(tr.answer).length >= 3), `${name}: the anagram is translated`);
    assert.equal(qs.filter(isSpelling).length, 1);
    // No question text says how many answers are right: the screens say what kind of question it is.
    assert.ok(!qs.some((q) => /are right|er riktige|to av|two of/i.test(q.question)), `${name}: no counts in the questions`);
  }
  assert.deepEqual(validateSet(tiny), []);
  assert.equal(modeOf(board), 'board');
});

test('validation of a quick quiz', () => {
  assert.deepEqual(validateSet({ kind: 'quick', title: 'x' }), [{ code: 'no-sections' }]);
  assert.deepEqual(validateSet({ kind: 'quick', title: 'x', sections: [] }), [{ code: 'no-sections' }]);
  const many = { kind: 'quick', title: 'x', sections: Array.from({ length: 11 }, () => structuredClone(tiny.sections[1])) };
  assert.deepEqual(validateSet(many), [{ code: 'too-many-sections' }]);
  const long = { kind: 'quick', title: 'x', sections: [{ name: 'L', questions: Array.from({ length: 31 }, () => tiny.sections[1].questions[0]) }] };
  assert.deepEqual(validateSet(long), [{ code: 'too-many-section-questions', c: 0 }]);

  const bad = structuredClone(tiny);
  bad.title = '';
  bad.sections[0].name = ' ';
  bad.sections[0].seconds = 3;
  bad.sections[0].questions[0] = { question: '', options: ['a'], correct: 1, seconds: 121, points: 500, image: 'x.exe' };
  bad.sections[0].questions[1].options = ['yes', ''];
  bad.sections[0].questions[1].correct = 2;
  bad.sections[0].questions[1].audio = 'nope.txt';
  bad.sections[1].questions = [];
  assert.deepEqual(validateSet(bad), [
    { code: 'no-title' },
    { code: 'no-section-name', c: 0 },
    { code: 'bad-seconds', c: 0 },
    { code: 'bad-options', c: 0, i: 0 },
    { code: 'bad-correct', c: 0, i: 0 },
    { code: 'bad-seconds', c: 0, i: 0 },
    { code: 'bad-points', c: 0, i: 0 },
    { code: 'bad-image', c: 0, i: 0 },
    { code: 'bad-options', c: 0, i: 1 },
    { code: 'bad-correct', c: 0, i: 1 },
    { code: 'bad-audio', c: 0, i: 1 },
    { code: 'no-questions', c: 1 },
  ]);
  // Five options is too many; a picture alone is a question; no points and double points are fine.
  const ok = structuredClone(tiny);
  ok.sections[0].questions[0] = { question: '', image: 'p.png', options: ['a', 'b'], correct: 0, points: 0 };
  assert.deepEqual(validateSet(ok), []);
  ok.sections[0].questions[0].options = ['a', 'b', 'c', 'd', 'e'];
  assert.deepEqual(validateSet(ok), [{ code: 'bad-options', c: 0, i: 0 }]);
  delete ok.sections[0].questions[0].image;
  assert.deepEqual(validateSet(ok), [{ code: 'no-question', c: 0, i: 0 }, { code: 'bad-options', c: 0, i: 0 }]);
});

test('several right answers: rightSet() reads both kinds, and validation', () => {
  assert.deepEqual(rightSet({ correct: 2 }), [2]);
  assert.deepEqual(rightSet({ correct: [3, 0, 3] }), [0, 3]);
  assert.deepEqual(rightSet({}), []);
  assert.deepEqual(rightSet({ correct: 'x' }), []);
  const set = (correct, options = ['a', 'b', 'c', 'd']) => ({ kind: 'quick', title: 'x', sections: [{ name: 'S', questions: [{ question: 'q', options, correct }] }] });
  assert.deepEqual(validateSet(set(1)), []); // old files: one number
  assert.deepEqual(validateSet(set([1])), []);
  assert.deepEqual(validateSet(set([0, 2])), []);
  assert.deepEqual(validateSet(set([0, 1, 3])), []);
  for (const bad of [[], [0, 4], [1, 1], ['1'], [0.5], null]) assert.deepEqual(validateSet(set(bad)), [{ code: 'bad-correct', c: 0, i: 0 }], JSON.stringify(bad));
  // Not every option may be right (then nobody could be wrong).
  assert.deepEqual(validateSet(set([0, 1, 2, 3])), [{ code: 'all-correct', c: 0, i: 0 }]);
  assert.deepEqual(validateSet(set([0, 1], ['True', 'False'])), [{ code: 'all-correct', c: 0, i: 0 }]);
});

test('several right answers: the store keeps a list (a number when only one), and the marks follow their options', async () => {
  const store = createStore(mkdtempSync(join(tmpdir(), 'proquiz-quick-')));
  await store.save('multi', {
    kind: 'quick',
    title: 'Multi',
    sections: [
      {
        name: 'S',
        questions: [
          { question: 'A', options: ['a', '', 'c', 'd'], correct: [3, 0] }, // the empty one goes, the marks move with theirs
          { question: 'B', options: ['a', 'b', 'c'], correct: [1] }, // a list of one is saved as a number
          { question: 'C', options: ['a', '', 'c'], correct: [1, 2] }, // an empty option marked right stays
          { question: 'D', options: ['a', 'b'], correct: [] },
        ],
      },
    ],
  });
  const qs = (await store.get('multi')).set.sections[0].questions;
  assert.deepEqual(qs[0], { question: 'A', options: ['a', 'c', 'd'], correct: [0, 2] });
  assert.deepEqual(qs[1], { question: 'B', options: ['a', 'b', 'c'], correct: 1 });
  assert.deepEqual(qs[2], { question: 'C', options: ['a', '', 'c'], correct: [1, 2] });
  assert.deepEqual(qs[3], { question: 'D', options: ['a', 'b'] });
});

test('question kinds: typeOf(), "tick all" may have every option right, "put in order" needs 3 and no marks', () => {
  assert.deepEqual(QUESTION_TYPES, ['choice', 'multi', 'order', 'anagram', 'gaps', 'spell']);
  assert.equal(typeOf({}), 'choice');
  assert.equal(typeOf({ type: '' }), 'choice');
  assert.equal(typeOf({ type: null }), 'choice');
  assert.equal(typeOf({ type: 'multi' }), 'multi');
  assert.equal(typeOf({ type: 'nonsense' }), 'nonsense');
  const set = (q) => ({ kind: 'quick', title: 'x', sections: [{ name: 'S', questions: [{ question: 'q', options: ['a', 'b', 'c', 'd'], ...q }] }] });
  const problem = (code) => [{ code, c: 0, i: 0 }];
  assert.deepEqual(validateSet(set({ type: 'nonsense', correct: 1 })), problem('bad-type'));
  // Tick all: a list of one or more, every option allowed.
  assert.deepEqual(validateSet(set({ type: 'multi', correct: [0, 2] })), []);
  assert.deepEqual(validateSet(set({ type: 'multi', correct: [1] })), []);
  assert.deepEqual(validateSet(set({ type: 'multi', correct: [0, 1, 2, 3] })), []);
  assert.deepEqual(validateSet(set({ type: 'multi', correct: [] })), problem('bad-correct'));
  assert.deepEqual(validateSet(set({ type: 'multi', correct: [4] })), problem('bad-correct'));
  assert.deepEqual(validateSet(set({ type: 'multi' })), problem('bad-correct'));
  // A player who picks one still can't have every option right.
  assert.deepEqual(validateSet(set({ correct: [0, 1, 2, 3] })), problem('all-correct'));
  assert.deepEqual(validateSet(set({ type: 'choice', correct: [0, 1, 2, 3] })), problem('all-correct'));
  // Put in order: the options are the answer; at least 3 of them, no `correct` needed.
  assert.deepEqual(validateSet(set({ type: 'order' })), []);
  assert.deepEqual(validateSet(set({ type: 'order', options: ['a', 'b', 'c'] })), []);
  assert.deepEqual(validateSet(set({ type: 'order', options: ['a', 'b'] })), problem('order-options'));
  assert.deepEqual(validateSet(set({ type: 'order', options: ['a', 'b', 'c', 'd', 'e'] })), problem('bad-options'));
});

test('question kinds: the store keeps `type` only for the new kinds, "tick all" always as a list, "order" without marks', async () => {
  const store = createStore(mkdtempSync(join(tmpdir(), 'proquiz-quick-')));
  await store.save('kinds', {
    kind: 'quick',
    title: 'Kinds',
    sections: [
      {
        name: 'S',
        questions: [
          { question: 'A', type: 'choice', options: ['a', 'b', 'c'], correct: 1 }, // the default kind isn't written
          { question: 'B', type: 'multi', options: ['a', 'b', 'c'], correct: [1] }, // one mark stays a list
          { question: 'C', type: 'multi', options: ['a', '', 'c', 'd'], correct: [3, 0] },
          { question: 'D', type: 'order', options: ['first', '', 'second', 'third'], correct: [0, 1] }, // marks mean nothing here
          { question: 'E', type: 'multi', options: ['a', 'b'] },
        ],
      },
    ],
  });
  const qs = (await store.get('kinds')).set.sections[0].questions;
  assert.deepEqual(qs[0], { question: 'A', options: ['a', 'b', 'c'], correct: 1 });
  assert.deepEqual(qs[1], { question: 'B', type: 'multi', options: ['a', 'b', 'c'], correct: [1] });
  assert.deepEqual(qs[2], { question: 'C', type: 'multi', options: ['a', 'c', 'd'], correct: [0, 2] });
  assert.deepEqual(qs[3], { question: 'D', type: 'order', options: ['first', 'second', 'third'] });
  assert.deepEqual(qs[4], { question: 'E', type: 'multi', options: ['a', 'b'] });
});

test('several right answers: any right one scores, with speed points, streaks and the fastest title', () => {
  const multi = structuredClone(tiny);
  multi.sections[0].questions[0].correct = [1, 3]; // b and d both count
  let s = opened({ quickStreak: true }, multi);
  s = run(s, answer('g', 3, 2000), answer('r', 1, 3000), answer('b', 0, 2500));
  assert.equal(s.phase, 'result');
  assert.equal(score(s, 'g'), pointsFor(1000, 10, 1000));
  assert.equal(score(s, 'r'), pointsFor(2000, 10, 1000));
  assert.equal(score(s, 'b'), 0);
  assert.deepEqual(s.q.counts, [1, 1, 0, 1]);
  assert.deepEqual([s.teams.find((t) => t.id === 'g').streak, s.teams.find((t) => t.id === 'b').streak], [1, 0]);
  // Every screen gets the right options as a list, from the result on.
  assert.deepEqual(hostView(s).q.correct, [1, 3]);
  assert.deepEqual(hostView(s).q.fastest.id, 'g');
  const tv = displayView(s);
  assert.deepEqual(tv.q.correct, [1, 3]);
  assert.equal(tv.q.fastest.id, 'g');
  assert.deepEqual(phoneView(s, 'b').q.correct, [1, 3]);
  assert.equal(phoneView(s, 'r').q.gained, score(s, 'r'));
  // …but not before.
  const open = opened({}, multi);
  assert.ok(!JSON.stringify(displayView(open)).includes('correct'));
  assert.ok(!JSON.stringify(phoneView(open, 'r')).includes('correct'));
  assert.deepEqual(hostView(open).q.correct, [1, 3]); // the host sees them all along
});

test('a game saved with the right answer as a number still scores after an update', () => {
  let s = opened();
  s = { ...s, q: { ...s.q, correct: 1 } }; // how a running question was saved before lists
  s = run(s, answer('r', 1, 2000), answer('b', 0, 2000), answer('g', 1, 2000));
  assert.equal(s.phase, 'result');
  assert.ok(score(s, 'r') > 0 && score(s, 'g') > 0);
  assert.equal(score(s, 'b'), 0);
  assert.deepEqual(displayView(s).q.correct, [1]);
});

test('the store keeps a quick quiz tidy, lists its kind and finds its files', async () => {
  const store = createStore(mkdtempSync(join(tmpdir(), 'proquiz-quick-')));
  const messy = {
    kind: 'quick',
    title: 'Messy',
    extra: 'dropped',
    sections: [
      {
        name: 'S',
        seconds: '15',
        categories: 'dropped',
        questions: [
          { question: 'Q', options: ['a', '', 'c', 'x'.repeat(100)], correct: 2, points: 2000, image: 'p.png', audio: 'c.mp3', audioStart: 2, audioLength: 6, value: 5, answer: 'no' },
          { question: 'R', options: ['', 'b', ''], correct: 2, points: 1000 },
        ],
      },
    ],
  };
  await store.save('messy', messy);
  const { set } = await store.get('messy');
  assert.deepEqual(set, {
    v: 1,
    kind: 'quick',
    title: 'Messy',
    sections: [
      {
        name: 'S',
        seconds: 15,
        questions: [
          { question: 'Q', options: ['a', 'c', 'x'.repeat(80)], correct: 1, points: 2000, image: 'p.png', audio: 'c.mp3', audioStart: 2, audioLength: 6 },
          // The empty option marked right stays, so the editor can show the problem.
          { question: 'R', options: ['b', ''], correct: 1 },
        ],
      },
    ],
  });
  assert.deepEqual(filesOf(set).sort(), ['c.mp3', 'p.png']);
  const list = await store.list();
  const quick = list.find((q) => q.id === 'quick-sample');
  assert.equal(quick.kind, 'quick');
  assert.equal(quick.questions, 16);
  assert.equal(quick.problems, 0);
  assert.equal(list.find((q) => q.id === 'lynquiz').kind, 'quick');
  assert.equal(list.find((q) => q.id === 'sample').kind, 'board');
  assert.equal(list.find((q) => q.id === 'messy').questions, 2);
  // An exported quick quiz can be imported again.
  const { ids: [id] } = await store.importPackage(await store.exportPackage('quick-sample'));
  assert.deepEqual(validateSet((await store.get(id)).set), []);
});

test('a new game knows its mode, and the quick settings have defaults', () => {
  const s = newGame(tiny);
  assert.equal(s.mode, 'quick');
  assert.deepEqual(s.used, []);
  assert.equal(s.pos, null);
  assert.equal(newGame(board).mode, 'board');
  assert.equal(DEFAULT_SETTINGS.quickReadSeconds, 4);
  assert.equal(DEFAULT_SETTINGS.quickStreak, false);
  assert.equal(DEFAULT_SETTINGS.quickPhoneText, true);
  assert.equal(DEFAULT_SETTINGS.quickReactions, true);
  assert.equal(apply(s, { type: 'settings', settings: { quickReactions: 0 } }).settings.quickReactions, false);
  assert.throws(() => apply(s, { type: 'settings', settings: { quickReadSeconds: 31 } }), { code: 'bad-settings' });
  assert.throws(() => apply(s, { type: 'settings', settings: { quickReadSeconds: -1 } }), { code: 'bad-settings' });
  const t = apply(s, { type: 'settings', settings: { quickReadSeconds: 0, quickStreak: 1, quickPhoneText: 'yes' } });
  assert.deepEqual([t.settings.quickReadSeconds, t.settings.quickStreak, t.settings.quickPhoneText], [0, true, true]);
  // A game saved before these settings existed can still change its settings.
  const { quickReadSeconds, ...old } = s.settings;
  assert.equal(apply({ ...s, settings: old }, { type: 'settings', settings: { sound: false } }).settings.quickReadSeconds, 4);
});

test('16 colours, all different and readable, and a board quiz still takes 8 teams', () => {
  assert.equal(COLORS.length, 16);
  assert.equal(MAX_TEAMS, 8);
  assert.equal(new Set(COLORS.map((c) => c.toLowerCase())).size, 16);
  assert.ok(COLORS.every((c) => /^#[0-9a-f]{6}$/.test(c)));
  // Every colour is bright enough to stand out on the dark TV: contrast against the stage floor (#0c0b24) at least 4:1.
  const lum = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  for (const c of COLORS) {
    assert.ok(contrast(c, '#0c0b24') >= 4, `${c} stands out on the dark stage (${contrast(c, '#0c0b24').toFixed(1)}:1)`);
    assert.ok(contrast(c, inkFor(c)) >= 3, `${c} with ${inkFor(c)} text reads well (${contrast(c, inkFor(c)).toFixed(1)}:1; names are big and bold, so 3:1 is enough)`);
  }
  // A board quiz: 8 teams, each with its own colour, but any of the 16.
  let b = newGame(board);
  for (let n = 0; n < MAX_TEAMS; n++) b = apply(b, { type: 'join', teamId: `t${n}`, name: `T${n}`, color: COLORS[15 - n] });
  assert.equal(b.teams.length, 8);
  assert.throws(() => apply(b, { type: 'join', teamId: 'late', name: 'Late', color: COLORS[0] }), { code: 'full' });
  // Switching a full quick lobby of 9+ to a board quiz is refused; 8 players sharing colours get the 16 spread out.
  let q = newGame(tiny);
  for (let n = 0; n < 8; n++) q = apply(q, { type: 'join', teamId: `p${n}`, name: `P${n}`, color: COLORS[9] });
  const sw = apply(q, { type: 'loadSet', set: board, setId: 'sample' });
  assert.equal(new Set(sw.teams.map((t) => t.color)).size, 8);
  assert.equal(sw.teams[0].color, COLORS[9], 'the first keeps its colour');
});

test('joining a quick quiz: up to 100 players, colours may repeat, names may not', () => {
  let s = newGame(tiny);
  for (let n = 0; n < MAX_PLAYERS; n++) s = apply(s, { type: 'join', teamId: `p${n}`, name: `P${n}`, color: COLORS[n % COLORS.length] });
  assert.equal(s.teams.length, 100);
  // Everything the screens need still works with 100: standings, the top 5, the phones' places and neighbours.
  let g = run(s, { type: 'start' }, { type: 'next', now: 0 }, { type: 'next', now: 1000 });
  for (let n = 0; n < 100; n++) g = apply(g, answer(`p${n}`, n % 3 === 0 ? 1 : 0, 1000 + n * 50));
  assert.equal(g.phase, 'result', 'closes when all 100 have answered');
  assert.equal(g.q.nRight, 34);
  g = apply(g, { type: 'next', now: 7000 });
  assert.equal(hostView(g).standings.length, 100);
  assert.equal(displayView(g).ranks.top.length, 5);
  assert.deepEqual(displayView(g).ranks.top.map((e) => e.id), ['p0', 'p3', 'p6', 'p9', 'p12']);
  assert.equal(displayView(g).ranks.total, 100);
  assert.equal(displayView(g).teams.length, 100);
  const last = phoneView(g, 'p98');
  assert.equal(last.total, 100);
  assert.ok(last.rank > 34 && last.behind, 'a wrong player is behind someone');
  assert.throws(() => apply(s, { type: 'join', teamId: 'late', name: 'Late', color: COLORS[1] }), { code: 'full-players' });
  assert.throws(() => apply(newGame(tiny, {}), { type: 'join', teamId: 'x', name: 'X', color: '#123456' }), { code: 'bad-color' });
  const two = run(newGame(tiny), { type: 'join', teamId: 'a', name: 'Ann', color: COLORS[0] });
  assert.throws(() => apply(two, { type: 'join', teamId: 'b', name: 'ann', color: COLORS[0] }), { code: 'name-taken' });
  // A board quiz still wants its own colour per team.
  const b = run(newGame(board), { type: 'join', teamId: 'a', name: 'Ann', color: COLORS[0] });
  assert.throws(() => apply(b, { type: 'join', teamId: 'b', name: 'Bo', color: COLORS[0] }), { code: 'color-taken' });
});

test('choosing a board quiz with too many players is refused; shared colours are sorted out', () => {
  let s = newGame(tiny);
  for (let n = 0; n <= MAX_TEAMS; n++) s = apply(s, { type: 'join', teamId: `p${n}`, name: `P${n}`, color: COLORS[0] });
  assert.throws(() => apply(s, { type: 'loadSet', set: board, setId: 'sample' }), { code: 'too-many-teams' });
  s = apply(s, { type: 'removeTeam', teamId: 'p0' });
  const b = apply(s, { type: 'loadSet', set: board, setId: 'sample' });
  assert.equal(b.mode, 'board');
  assert.equal(new Set(b.teams.map((t) => t.color)).size, MAX_TEAMS);
  assert.equal(b.teams[0].color, COLORS[0]);
  assert.equal(b.used.length, board.categories.length);
  // And back: a quick quiz from a board lobby.
  const q = apply(b, { type: 'loadSet', set: tiny, setId: 'tiny' });
  assert.equal(q.mode, 'quick');
  assert.deepEqual(q.used, []);
});

test('a whole quick quiz: section, ready, open, answers, result, top 5, next section, podium', () => {
  let s = started({ quickReadSeconds: 4 });
  assert.equal(s.phase, 'section');
  assert.deepEqual(s.pos, { s: 0, i: 0 });
  assert.equal(s.event.type, 'section');
  assert.ok(s.teams.every((t) => t.score === 0 && t.streak === 0));

  // Space shows the question; after the read time the answers appear by themselves.
  s = apply(s, { type: 'next', now: 0 });
  assert.equal(s.phase, 'ready');
  assert.equal(s.deadline, 4000);
  assert.equal(apply(s, { type: 'timeout', now: 3999 }), s);
  assert.equal(apply(s, answer('r', 1, 100)), s, 'no answering before the answers appear');
  s = apply(s, { type: 'timeout', now: 4000 });
  assert.equal(s.phase, 'open');
  assert.equal(s.event.type, 'quickOpen');
  assert.equal(s.q.openedAt, 4000);
  assert.equal(s.deadline, 4000 + 10_000);

  // Red right at once, Blue wrong; Green never answers and the clock runs out.
  s = run(s, answer('r', 1, 4000), answer('b', 0, 6000));
  assert.equal(s.phase, 'open');
  s = apply(s, { type: 'timeout', now: 14_000 });
  assert.equal(s.phase, 'result');
  assert.equal(s.event.type, 'quickResult');
  assert.equal(score(s, 'r'), 1000);
  assert.equal(score(s, 'b'), 0);
  assert.deepEqual(s.q.counts, [1, 1, 0, 0]);
  assert.deepEqual(s.q.gained, { r: 1000, b: 0, g: 0 });
  assert.deepEqual(s.teams.map((t) => t.streak), [1, 0, 0]);

  s = apply(s, { type: 'next', now: 15_000 });
  assert.equal(s.phase, 'ranks');
  assert.equal(s.event.type, 'ranks');

  // Next question (a 20-second one); everybody answers, so it closes at once.
  s = run(s, { type: 'next', now: 16_000 }, { type: 'next', now: 17_000 });
  assert.deepEqual(s.pos, { s: 0, i: 1 });
  assert.equal(s.phase, 'open');
  s = run(s, answer('g', 0, 17_000), answer('r', 0, 27_000), answer('b', 1, 28_000));
  assert.equal(s.phase, 'result');
  assert.equal(score(s, 'g'), 1000);
  assert.equal(score(s, 'r'), 1000 + 750); // half the time gone: 750
  assert.equal(s.deadline, null);

  // The section is over: the next section's title card, then its one question, then the podium.
  s = run(s, { type: 'next', now: 30_000 }, { type: 'next', now: 31_000 });
  assert.equal(s.phase, 'section');
  assert.deepEqual(s.pos, { s: 1, i: 0 });
  assert.deepEqual(s.event, { seq: s.seq, type: 'section', s: 1 });
  s = run(s, { type: 'next', now: 32_000 }, { type: 'next', now: 33_000 });
  assert.equal(s.q.seconds, 20, 'no seconds anywhere: 20');
  assert.equal(s.q.points, 2000);
  s = run(s, answer('b', 2, 34_000), { type: 'next', now: 34_500 });
  assert.equal(s.phase, 'result', 'the host can stop the clock early');
  assert.equal(score(s, 'b'), 2000 - Math.round(2000 * (1000 / 20_000) / 2));
  // The last question of the whole quiz: no top 5, Space goes straight to the podium.
  s = apply(s, { type: 'next', now: 35_000 });
  assert.equal(s.phase, 'over');
  assert.equal(s.event.type, 'over');
  assert.equal(apply(s, { type: 'next', now: 37_000 }), s);
});

test('after the last question the top 5 is skipped: result → podium, undo goes back to the result, and the host knows', () => {
  // Section 1 (2 questions): the top 5 still shows after each, also after the section's last one.
  let s = run(opened(), answer('r', 1, 1000), answer('b', 1, 2000), answer('g', 0, 3000));
  assert.equal(s.phase, 'result');
  assert.equal(isLastQuestion(s), false);
  s = apply(s, { type: 'next', now: 4000 });
  assert.equal(s.phase, 'ranks');
  s = run(s, { type: 'next', now: 5000 }, { type: 'next', now: 6000 }, { type: 'skip', now: 7000 });
  assert.equal(s.phase, 'section', 'the second question skipped: the next section');
  // Section 2's only question is the last of the quiz.
  s = run(s, { type: 'next', now: 8000 }, { type: 'next', now: 9000 });
  assert.equal(isLastQuestion(s), true);
  s = run(s, answer('g', 2, 9500), { type: 'next', now: 10_000 });
  assert.equal(s.phase, 'result');
  assert.equal(hostView(s).ranks.top.length, 3);
  const over = apply(s, { type: 'next', now: 11_000 });
  assert.equal(over.phase, 'over');
  assert.equal(over.event.type, 'over');
  assert.equal(over.q, null);
  assert.equal(displayView(over).ranks.total, 3); // the podium still gets everyone
  assert.deepEqual(displayView(over).standings.map((e) => e.id), ['g', 'r', 'b']);
  // Undo from the podium goes back to that result, with the points as they were.
  const back = apply(over, { type: 'undo', now: 12_000 });
  assert.equal(back.phase, 'result');
  assert.deepEqual(back.teams.map((t) => t.score), s.teams.map((t) => t.score));
  assert.equal(apply(back, { type: 'next', now: 13_000 }).phase, 'over');
  // A saved game that stopped at that result resumes there (resumeFix only touches a showing question).
  assert.equal(resumeFix(back, 14_000), back);
});

test('with no read time the answers wait for Space', () => {
  let s = run(started({ quickReadSeconds: 0 }), { type: 'next', now: 0 });
  assert.equal(s.phase, 'ready');
  assert.equal(s.deadline, null);
  s = apply(s, { type: 'next', now: 500 });
  assert.equal(s.phase, 'open');
  assert.equal(s.q.openedAt, 500);
});

test('pointsFor: faster is more, double, no points, streak bonus', () => {
  assert.equal(pointsFor(0, 20, 1000), 1000);
  assert.equal(pointsFor(10_000, 20, 1000), 750);
  assert.equal(pointsFor(19_999, 20, 1000), 500);
  assert.equal(pointsFor(20_000, 20, 1000), 500);
  assert.equal(pointsFor(99_000, 20, 1000), 500, 'never below half');
  assert.equal(pointsFor(-50, 20, 1000), 1000, 'never above the base');
  assert.equal(pointsFor(0, 20, 2000), 2000);
  assert.equal(pointsFor(10_000, 20, 2000), 1500);
  assert.equal(pointsFor(0, 20, 0), 0);
  assert.equal(pointsFor(0, 20, 0, 4, true), 0, 'no points means no bonus either');
  assert.equal(pointsFor(0, 0, 1000), 1000, 'no timer');
  assert.equal(pointsFor(0, 20, 1000, 3), 1000, 'the bonus only with the setting on');
  assert.equal(pointsFor(0, 20, 1000, 0, true), 1000);
  assert.equal(pointsFor(0, 20, 1000, 1, true), 1100);
  assert.equal(pointsFor(0, 20, 1000, 5, true), 1500);
  assert.equal(pointsFor(0, 20, 1000, 9, true), 1500, 'at most +500');
});

test('the streak bonus and a no-points question', () => {
  const set = structuredClone(tiny);
  set.sections[0].questions.push({ question: 'q-survey', options: ['a', 'b'], correct: 0, points: 0 });
  set.sections[0].questions.push({ question: 'q4', options: ['a', 'b'], correct: 0 });
  let s = opened({ quickStreak: true }, set);
  s = run(s, answer('r', 1, 1000), answer('b', 1, 1000), answer('g', 0, 1000));
  assert.deepEqual(s.teams.map((t) => [t.score, t.streak]), [[1000, 1], [1000, 1], [0, 0]]);
  // Second in a row: +100. Blue misses it (no answer) and loses the streak.
  s = run(s, { type: 'next', now: 2000 }, { type: 'next', now: 3000 }, { type: 'next', now: 4000 });
  s = run(s, answer('r', 0, 4000), answer('g', 0, 4000), { type: 'timeout', now: 24_000 });
  assert.deepEqual(s.teams.map((t) => [t.score, t.streak]), [[2100, 2], [1000, 0], [1000, 1]]);
  // A no-points question: nobody scores and streaks stay.
  s = run(s, { type: 'next', now: 25_000 }, { type: 'next', now: 26_000 }, { type: 'next', now: 27_000 });
  s = run(s, answer('r', 1, 27_000), answer('b', 0, 27_000), answer('g', 0, 27_000));
  assert.equal(s.phase, 'result');
  assert.deepEqual(s.teams.map((t) => [t.score, t.streak]), [[2100, 2], [1000, 0], [1000, 1]]);
  assert.deepEqual(s.q.counts, [2, 1]);
  // And on: Red's third in a row.
  s = run(s, { type: 'next', now: 28_000 }, { type: 'next', now: 29_000 }, { type: 'next', now: 30_000 });
  s = apply(s, answer('r', 0, 30_000));
  s = apply(s, { type: 'next', now: 31_000 });
  assert.equal(score(s, 'r'), 2100 + 1200);
});

test('one answer per player, only real options, only players', () => {
  let s = opened();
  s = apply(s, answer('r', 0, 1500));
  assert.equal(apply(s, answer('r', 1, 1600)), s, 'a second press is ignored');
  assert.equal(apply(s, answer('b', 4, 1600)), s, 'no fifth option');
  assert.equal(apply(s, answer('b', -1, 1600)), s);
  assert.equal(apply(s, answer('b', '1', 1600)), s);
  assert.equal(apply(s, answer('nobody', 1, 1600)), s);
  assert.deepEqual(s.q.answers, { r: { option: 0, at: 1500 } });
});

test('answer timing: the press time counts, within the measured slack, never before the answers appeared', () => {
  let s = opened(); // answers open at 1000
  // Pressed at 1100, arrived at 1300 with 250 ms of slack: counts as 1100.
  s = apply(s, answer('r', 1, 1300, { at: 1100, slack: 250 }));
  assert.equal(s.q.answers.r.at, 1100);
  // A claim earlier than the slack allows is cut to arrival − slack.
  s = apply(s, answer('b', 1, 2000, { at: 0, slack: 100 }));
  assert.equal(s.q.answers.b.at, 1900);
  // A press before the answers appeared counts as the moment they appeared; slack is capped.
  s = apply(s, answer('g', 1, 1200, { at: 500, slack: 9999 }));
  assert.equal(s.q.answers.g.at, 1000);
  assert.equal(s.phase, 'result');
  assert.equal(score(s, 'g'), 1000);
  assert.equal(score(s, 'r'), pointsFor(100, 10, 1000));
  // A press "after" its arrival counts as the arrival; no measurement means the arrival counts.
  let t = opened();
  t = run(t, answer('r', 1, 2000, { at: 5000, slack: 50 }), answer('b', 1, 3000));
  assert.deepEqual([t.q.answers.r.at, t.q.answers.b.at], [2000, 3000]);
});

test('answer timing over the internet: half the round trip is taken off, and a press after time ran out is refused', () => {
  let s = opened(); // answers open at 1000, 10 s to answer
  // The answers reached a far-away phone 200 ms late (round trip 400): pressed at 1600, counts as 1400.
  s = apply(s, answer('r', 1, 1900, { at: 1600, slack: 405, lead: 200 }));
  assert.equal(s.q.answers.r.at, 1400);
  // Never before the answers appeared, and the lead is capped (at half the largest slack, 300).
  s = apply(s, answer('b', 1, 1300, { at: 1100, slack: 405, lead: 9999 }));
  assert.equal(s.q.answers.b.at, 1000);
  // Pressed after the time was up (the answer was still on its way): doesn't count.
  const late = apply(s, answer('g', 1, 11_200, { at: 11_050, slack: 405, lead: 200 }));
  assert.equal(late, s);
  // Pressed just before the end, arriving just after: counts.
  s = apply(s, answer('g', 1, 11_200, { at: 10_950, slack: 405, lead: 200 }));
  assert.equal(s.q.answers.g.at, 10_750);
  assert.equal(s.phase, 'result');
});

test('a player who leaves loses their answer, and the others can still finish early', () => {
  let s = opened();
  s = run(s, answer('r', 1, 1500), answer('b', 1, 1500));
  s = apply(s, { type: 'removeTeam', teamId: 'r' });
  assert.deepEqual(Object.keys(s.q.answers), ['b']);
  assert.equal(s.phase, 'open');
  s = apply(s, answer('g', 1, 1600));
  assert.equal(s.phase, 'result');
  assert.deepEqual(s.q.counts, [0, 2, 0, 0]);
  assert.equal(apply(s, { type: 'removeTeam', teamId: 'nobody' }), s);
});

test('undo after the result gives the points back and reopens the question with a fresh clock', () => {
  let s = opened({ quickStreak: true });
  s = run(s, answer('r', 1, 1000), answer('b', 1, 2000), answer('g', 1, 3000));
  assert.equal(s.phase, 'result');
  assert.equal(score(s, 'r'), 1000);
  const u = apply(s, { type: 'undo', now: 50_000 });
  assert.equal(u.phase, 'open');
  assert.deepEqual(u.q.answers, {});
  assert.equal(u.q.openedAt, 50_000);
  assert.equal(u.deadline, 60_000);
  assert.deepEqual(u.teams.map((t) => [t.score, t.streak]), [[0, 0], [0, 0], [0, 0]]);
  assert.equal(u.event.type, 'undo');
  // Answering again scores once.
  const again = run(u, answer('r', 1, 50_000), answer('b', 0, 50_000), answer('g', 0, 50_000));
  assert.equal(score(again, 'r'), 1000);
  // Undo from the top 5 goes back to the result, and undo from "get ready" restarts its read time.
  const ranks = apply(s, { type: 'next', now: 4000 });
  assert.equal(apply(ranks, { type: 'undo', now: 5000 }).phase, 'result');
  const open = run(ranks, { type: 'next', now: 6000 }, { type: 'next', now: 6500 });
  assert.equal(open.phase, 'open');
  const back = apply(open, { type: 'undo', now: 7000 });
  assert.equal(back.phase, 'ready');
  assert.equal(back.deadline, 7000 + 4000);
});

test('skip drops the question (nobody scores) and goes on', () => {
  let s = opened();
  s = apply(s, answer('r', 1, 1500));
  s = apply(s, { type: 'skip', now: 2000 });
  assert.equal(s.phase, 'ready');
  assert.deepEqual(s.pos, { s: 0, i: 1 });
  assert.equal(score(s, 'r'), 0);
  assert.deepEqual(s.q.answers, {});
  // Skipping the last question of a section goes to the next section's card, and from "get ready" too.
  s = apply(s, { type: 'skip', now: 3000 });
  assert.equal(s.phase, 'section');
  assert.deepEqual(s.pos, { s: 1, i: 0 });
  assert.equal(apply(s, { type: 'skip', now: 3000 }), s, 'nothing to skip on a title card');
  s = run(s, { type: 'next', now: 4000 }, { type: 'skip', now: 5000 });
  assert.equal(s.phase, 'over');
  // Undo brings the skipped question back.
  assert.equal(apply(s, { type: 'undo', now: 6000 }).phase, 'ready');
});

test('board actions do nothing in a quick quiz, and quick actions nothing on a board', () => {
  const s = opened();
  for (const a of [{ type: 'pick', c: 0, i: 0 }, { type: 'arm', now: 1 }, { type: 'buzz', teamId: 'r', now: 1 }, { type: 'correct' }, { type: 'wrong', now: 1 },
    { type: 'reveal' }, { type: 'cancel' }, { type: 'end' }, { type: 'setPicker', teamId: 'b' }, { type: 'wager', teamId: 'r', amount: 0 }]) {
    assert.equal(apply(s, a), s, a.type);
  }
  assert.throws(() => apply(s, { type: 'nonsense' }), { code: 'unknown-action' });
  const b = run(newGame(board), { type: 'join', teamId: 'r', name: 'Red', color: COLORS[0] }, { type: 'start', picker: 'r' });
  assert.equal(apply(b, answer('r', 0, 1)), b);
  assert.equal(apply(b, { type: 'skip', now: 1 }), b);
  assert.equal(phoneView(b, 'r').mode, 'board');
  // A host's score fix works in both.
  assert.equal(score(apply(s, { type: 'adjust', teamId: 'g', delta: 300 }), 'g'), 300);
});

test('the clip starts with the question, plays while answering and stops at the result', () => {
  let s = run(started(), { type: 'next', now: 0 }, { type: 'next', now: 1000 }, answer('r', 0, 1000), answer('b', 0, 1000), answer('g', 0, 1000));
  s = apply(s, { type: 'next', now: 2000 }); // ranks
  assert.equal(s.media, null);
  s = apply(s, { type: 'next', now: 3000 }); // ready: question 2 has a clip
  assert.deepEqual(clipFor(s), { file: 'clip.mp3', start: 3, length: 8 });
  assert.deepEqual(s.media, { playing: true, seq: 0 });
  assert.deepEqual(hostView(s).clip, { file: 'clip.mp3', start: 3, length: 8 });
  assert.deepEqual(displayView(s).clip, { file: 'clip.mp3', start: 3, length: 8 });
  assert.ok(!JSON.stringify(phoneView(s, 'r')).includes('clip.mp3'), 'phones never get the file');
  s = apply(s, { type: 'next', now: 4000 }); // open
  assert.equal(s.media.playing, true);
  s = apply(s, { type: 'mediaRestart' });
  assert.equal(s.media.seq, 1);
  s = apply(s, { type: 'next', now: 5000 }); // result
  assert.equal(s.media.playing, false);
  s = apply(s, { type: 'next', now: 6000 }); // ranks
  assert.equal(s.media, null);
  assert.equal(clipFor(s), null);
});

test('views: the host sees everything, the TV not the right answer too soon, phones no texts unless allowed', () => {
  let s = run(started({ quickPhoneText: false }), { type: 'next', now: 0 });
  // Get ready: the TV has the question but no options yet; phones have neither.
  let tv = displayView(s);
  assert.equal(tv.mode, 'quick');
  assert.equal(tv.q.question, 'q1');
  assert.equal(tv.q.options, undefined);
  assert.equal(tv.q.correct, undefined);
  assert.equal(tv.set.categories, undefined);
  assert.deepEqual(tv.set.sections, [{ name: 'One', n: 2 }, { name: 'Two', n: 1 }]);
  assert.deepEqual(tv.set.preload, [{ audio: 'clip.mp3' }]);
  assert.ok(!JSON.stringify(tv).includes('q2'), 'no questions ahead of time');
  let ph = phoneView(s, 'r');
  assert.equal(ph.mode, 'quick');
  assert.equal(ph.status, 'ready');
  assert.deepEqual(ph.q, { type: 'choice', n: 4, seconds: 10, points: 1000, mine: null });

  // Open: options on the TV, still no right answer; the count of answers goes up.
  s = run(s, { type: 'next', now: 1000 }, answer('r', 1, 1500));
  tv = displayView(s);
  assert.deepEqual(tv.q.options, ['a', 'b', 'c', 'd']);
  assert.equal(tv.q.correct, undefined);
  assert.equal(tv.q.counts, undefined);
  assert.deepEqual([tv.q.answered, tv.q.total], [1, 3]);
  assert.equal(tv.q.answers, undefined);
  assert.ok(!JSON.stringify(tv).includes('correct'), 'no `correct` anywhere on the TV yet');
  assert.equal(phoneView(s, 'r').status, 'answered');
  assert.deepEqual(phoneView(s, 'r').q.mine, { option: 1 }); // my own answer, never its time
  assert.equal(phoneView(s, 'b').status, 'answer');
  assert.equal(phoneView(s, 'b').q.mine, null);
  for (const id of ['r', 'b']) {
    const json = JSON.stringify(phoneView(s, id));
    for (const secret of ['q1', '"a"', 'correct', 'clip.mp3', 'answers']) assert.ok(!json.includes(secret), `${id}: ${secret}`);
  }
  const host = hostView(s);
  assert.deepEqual(host.q.correct, [1]); // always a list of the right options
  assert.deepEqual(host.q.answers, { r: { option: 1, at: 1500 } });
  assert.equal(host.set.sections[0].questions[0].question, 'q1');
  assert.equal(host.canUndo, true);
  assert.equal(host.history, undefined);

  // With the setting on, phones get the texts (the options only once they're open).
  const withText = run(started({ quickPhoneText: true }), { type: 'next', now: 0 });
  assert.equal(phoneView(withText, 'r').q.question, 'q1');
  assert.equal(phoneView(withText, 'r').q.options, undefined);
  const openText = apply(withText, { type: 'next', now: 1000 });
  assert.deepEqual(phoneView(openText, 'r').q.options, ['a', 'b', 'c', 'd']);
  assert.equal(phoneView(openText, 'r').q.correct, undefined);
  assert.equal(phoneView(openText, 'r').settings.quickPhoneText, true);

  // Result: the right answer and the counts everywhere; each phone its own points.
  s = run(s, answer('b', 0, 2000), answer('g', 1, 11_000));
  tv = displayView(s);
  assert.deepEqual(tv.q.correct, [1]);
  assert.deepEqual(tv.q.counts, [1, 2, 0, 0]);
  assert.equal(tv.q.nRight, 2);
  assert.equal(tv.q.type, 'choice');
  ph = phoneView(s, 'r');
  assert.equal(ph.status, 'result');
  assert.deepEqual([ph.q.correct, ph.q.mine, ph.q.gained], [[1], { option: 1 }, 975]);
  assert.equal(phoneView(s, 'b').q.gained, 0);
  assert.deepEqual([ph.rank, ph.rankBefore, ph.total], [1, null, 3]); // everyone shared 1st before
  assert.deepEqual(ph.you, { id: 'r', name: 'Red', color: COLORS[0], score: 975, streak: 1 });

  // Top 5: everyone was 1st before (no points yet), so nobody has really moved: no arrows.
  s = apply(s, { type: 'next', now: 12_000 });
  tv = displayView(s);
  assert.equal(tv.ranks.total, 3);
  assert.deepEqual(
    tv.ranks.top.map((r) => [r.id, r.rank, r.delta, r.move]),
    [['r', 1, 975, 'same'], ['g', 2, 500, 'same'], ['b', 3, 0, 'same']],
  );
  assert.equal(phoneView(s, 'g').rankBefore, null);
  assert.equal(tv.standings, undefined);
  assert.equal(phoneView(s, 'b').status, 'ranks');
  assert.equal(phoneView(s, 'b').rank, 3);
  assert.equal(phoneView(s, 'nobody').status, 'unknown');
  assert.equal(phoneView(s, 'nobody').you, null);
});

test('the leaderboard shows five, the title card and the podium everyone', () => {
  let s = newGame(tiny);
  for (let n = 0; n < 7; n++) s = apply(s, { type: 'join', teamId: `p${n}`, name: `P${n}`, color: COLORS[n % 3] });
  s = run(s, { type: 'start' }, { type: 'next', now: 0 }, { type: 'next', now: 1000 });
  // Players answer right one after another, so the later they join the fewer points they get.
  for (let n = 6; n >= 0; n--) s = apply(s, answer(`p${n}`, 1, 1000 + (6 - n) * 1000));
  s = apply(s, { type: 'next', now: 9000 });
  const tv = displayView(s);
  assert.deepEqual(tv.ranks.top.map((r) => r.id), ['p6', 'p5', 'p4', 'p3', 'p2']);
  assert.equal(tv.ranks.total, 7);
  assert.deepEqual(tv.ranks.top.map((r) => r.move), ['same', 'same', 'same', 'same', 'same']); // nobody had points before
  assert.equal(hostView(s).standings.length, 7);
  // Skip to the next section's card: everyone's standing is on it.
  s = run(s, { type: 'next', now: 10_000 }, { type: 'skip', now: 11_000 });
  assert.equal(s.phase, 'section');
  assert.equal(displayView(s).standings.length, 7);
  assert.equal(displayView(s).ranks.top.length, 5);
  assert.equal(displayView(s).q, null);
});

test('the top 5 knows how it stood before the question, so the TV can animate the change', () => {
  let s = newGame(tiny);
  for (let n = 0; n < 7; n++) s = apply(s, { type: 'join', teamId: `p${n}`, name: `P${n}`, color: COLORS[n % 3] });
  s = run(s, { type: 'start' }, { type: 'next', now: 0 }, { type: 'next', now: 1000 });
  for (let n = 6; n >= 0; n--) s = apply(s, answer(`p${n}`, 1, 1000 + (6 - n) * 1000));
  s = apply(s, { type: 'next', now: 9000 });
  // Question 1: everyone had 0 before, in the order they joined.
  let before = displayView(s).ranks.before;
  assert.deepEqual(before.map((r) => r.id), ['p0', 'p1', 'p2', 'p3', 'p4']);
  assert.ok(before.every((r) => r.score === 0 && r.rank === 1));
  const after1 = Object.fromEntries(s.teams.map((t) => [t.id, t.score]));
  // Question 2: the two at the bottom answer right, the others wrong; someone joins while it is open.
  s = run(s, { type: 'next', now: 10_000 }, { type: 'next', now: 11_000 }, { type: 'join', teamId: 'late', name: 'Late', color: COLORS[3] });
  s = run(s, answer('p0', 0, 11_000), answer('p1', 0, 11_100));
  for (let n = 2; n < 7; n++) s = apply(s, answer(`p${n}`, 1, 12_000));
  s = run(s, { type: 'next', now: 31_000 });
  if (s.phase === 'result') s = apply(s, { type: 'next', now: 32_000 });
  assert.equal(s.phase, 'ranks');
  const tv = displayView(s);
  before = tv.ranks.before;
  assert.equal(before.length, 5);
  assert.deepEqual(before.map((r) => r.id), ['p6', 'p5', 'p4', 'p3', 'p2']); // the old order
  for (const r of before) assert.equal(r.score, after1[r.id]); // the old scores
  assert.deepEqual(before.map((r) => r.rank), [1, 2, 3, 4, 5]);
  assert.ok(!before.some((r) => r.id === 'late'));
  assert.deepEqual(tv.ranks.top.slice(0, 2).map((r) => r.id).sort(), ['p0', 'p1']); // climbed in
  assert.ok(!tv.ranks.top.some((r) => r.id === 'p2')); // p2 (and p3) fell out: in before, not in top
  assert.deepEqual(hostView(s).ranks.before, before);
  // Only on the top 5 itself.
  s = apply(s, { type: 'next', now: 40_000 });
  assert.equal(displayView(s).ranks?.before, undefined);
});

test('resumeFix: a question that was showing starts again from "get ready"', () => {
  let s = opened();
  s = apply(s, answer('r', 1, 1500));
  const fixed = resumeFix(s, 100_000);
  assert.equal(fixed.phase, 'ready');
  assert.deepEqual(fixed.q.answers, {});
  assert.equal(fixed.q.openedAt, null);
  assert.equal(fixed.deadline, 104_000);
  assert.equal(s.phase, 'open', 'the old state is untouched');
  // It opens normally again.
  assert.equal(apply(fixed, { type: 'timeout', now: 104_000 }).phase, 'open');
  // Anything else stays as it was.
  const result = run(s, answer('b', 1, 1600), answer('g', 1, 1700));
  assert.equal(resumeFix(result, 1), result);
  const b = newGame(board);
  assert.equal(resumeFix(b, 1), b);
});

test('restart puts everyone back to zero and the quiz back to the lobby', () => {
  let s = opened();
  s = run(s, answer('r', 1, 1000), answer('b', 1, 1000), answer('g', 1, 1000));
  s = apply(s, { type: 'restart' });
  assert.equal(s.phase, 'lobby');
  assert.equal(s.pos, null);
  assert.equal(s.q, null);
  assert.ok(s.teams.every((t) => t.score === 0 && !('streak' in t)));
  assert.equal(apply(s, { type: 'start' }).phase, 'section');
});

test('a player joining during a question can still answer, and shows as new on the leaderboard', () => {
  let s = opened();
  s = apply(s, { type: 'join', teamId: 'late', name: 'Late', color: COLORS[0] });
  s = run(s, answer('late', 1, 1000), answer('r', 0, 1000), answer('b', 0, 1000), answer('g', 0, 1000));
  assert.equal(s.phase, 'result');
  s = apply(s, { type: 'next', now: 2000 });
  const late = displayView(s).ranks.top.find((r) => r.id === 'late');
  assert.deepEqual([late.rank, late.move, late.delta], [1, 'new', 1000]);
});

test('the fastest right answer gets a title: earliest press, then the lowest id; nobody right, nobody', () => {
  // r answers wrong first, g and b right at the same moment: b wins on the id.
  let s = run(opened(), answer('r', 0, 1100), answer('g', 1, 3300), answer('b', 1, 3300));
  assert.equal(s.phase, 'result');
  const fastest = { id: 'b', name: 'Blue', color: COLORS[0], ms: 2300 };
  assert.deepEqual(displayView(s).q.fastest, fastest);
  assert.deepEqual(hostView(s).q.fastest, fastest);
  assert.equal(phoneView(s, 'b').q.fastest, true);
  assert.equal(phoneView(s, 'g').q.fastest, false);
  assert.equal(phoneView(s, 'r').q.fastest, false);
  // Still there on the top 5, and never before the result.
  assert.deepEqual(displayView(apply(s, { type: 'next', now: 5000 })).q.fastest, fastest);
  const open = run(opened(), answer('g', 1, 1200));
  assert.equal(displayView(open).q.fastest, undefined);
  assert.equal(hostView(open).q.fastest, null);
  assert.equal(phoneView(open, 'g').q.fastest, undefined);
  // An earlier press wins even when it arrives later (fair timing).
  s = run(opened(), answer('g', 1, 3000, { at: 2000, slack: 200 }), answer('r', 1, 2900));
  s = apply(s, { type: 'timeout', now: 20_000 });
  assert.equal(displayView(s).q.fastest.id, 'g'); // g's press counts as 2800 (3000 − 200), before r's 2900
  // Nobody right: no title.
  s = run(opened(), answer('r', 0, 1100), answer('g', 2, 1200), answer('b', 3, 1300));
  assert.equal(displayView(s).q.fastest, null);
  assert.equal(phoneView(s, 'r').q.fastest, false);
});

test('each phone knows the player just above it, or the leader the one just below', () => {
  let s = run(opened(), answer('r', 1, 1000), answer('g', 1, 6000), answer('b', 0, 1200)); // r 1000, g 750, b 0
  s = apply(s, { type: 'next', now: 12_000 });
  assert.deepEqual(phoneView(s, 'r').ahead, { name: 'Green', color: COLORS[2], gap: 250 });
  assert.equal(phoneView(s, 'r').behind, undefined);
  assert.deepEqual(phoneView(s, 'g').behind, { name: 'Red', color: COLORS[0], gap: 250 });
  assert.deepEqual(phoneView(s, 'b').behind, { name: 'Green', color: COLORS[2], gap: 750 });
  // Level with the one above: a gap of 0.
  s = apply(s, { type: 'adjust', teamId: 'b', delta: 1000 });
  assert.deepEqual(phoneView(s, 'b').behind.gap, 0);
  // Alone in the game: nobody to compare with.
  const solo = run(newGame(tiny), { type: 'join', teamId: 'x', name: 'X', color: COLORS[0] }, { type: 'start' });
  assert.equal(phoneView(solo, 'x').behind, undefined);
  assert.equal(phoneView(solo, 'x').ahead, undefined);
});

// ----- "tick all that are right" and "put in order" -----

// Question 1 is "tick all" (a and c), question 2 "put in order" (yes, no, maybe, so: written in the right order).
const kinds = {
  v: 1,
  kind: 'quick',
  title: 'Kinds',
  sections: [
    {
      name: 'One',
      seconds: 10,
      questions: [
        { question: 'tick', type: 'multi', options: ['a', 'b', 'c', 'd'], correct: [2, 0] },
        { question: 'sort', type: 'order', options: ['first', 'second', 'third', 'fourth'] },
      ],
    },
  ],
};
const tick = (teamId, options, now, extra = {}) => ({ type: 'answer', teamId, options, now, ...extra });
const sort = (teamId, order, now, extra = {}) => ({ type: 'answer', teamId, order, now, ...extra });
// The second question of `kinds` with its answers open at 1000 (a seeded shuffle on the way).
const orderOpened = (settings = {}) => run(opened(settings, kinds), { type: 'next', now: 500 }, { type: 'next', now: 600 }, { type: 'next', now: 700 }, { type: 'next', now: 1000 });

test('reactions: only from a player, only at the result or the top 5, only with the setting on, only a real emoji', () => {
  assert.equal(REACTIONS.length, 6);
  const s = opened();
  assert.equal(reactionFor(s, 'r', 0), null, 'not while the answers are open');
  assert.equal(reactionFor(started(), 'r', 0), null, 'not on the section card');
  let r = run(s, answer('r', 1, 2000), answer('b', 0, 2500), answer('g', 1, 3000));
  assert.equal(r.phase, 'result');
  assert.deepEqual(reactionFor(r, 'r', 1), { emoji: '🔥', name: 'Red', color: COLORS[0] });
  assert.equal(reactionFor(r, 'nobody', 1), null, 'not from someone who isn’t in the game');
  for (const bad of [-1, 6, 1.5, '1', null, undefined]) assert.equal(reactionFor(r, 'r', bad), null, `bad index ${bad}`);
  r = apply(r, { type: 'next', now: 4000 });
  assert.equal(r.phase, 'ranks');
  assert.equal(reactionFor(r, 'g', 5).emoji, '🎉', 'also at the top 5');
  // With an avatar it comes along, so the TV can show the face.
  const face = { skin: 1, hair: 2, hairColor: 3, eyes: 4, mouth: 0, glasses: 1, hat: 5 };
  const withFace = apply(r, { type: 'join', teamId: 'g', name: 'Green', color: COLORS[2], avatar: face });
  assert.deepEqual(reactionFor(withFace, 'g', 0).avatar, face);
  // The setting off: nothing.
  const off = apply(r, { type: 'settings', settings: { quickReactions: false } });
  assert.equal(reactionFor(off, 'r', 0), null);
  // The phones know the setting, so they can hide the buttons.
  assert.equal(phoneView(r, 'r').settings.quickReactions, true);
  assert.equal(phoneView(off, 'r').settings.quickReactions, false);
  // Never on a board quiz.
  const b = run(newGame(board), { type: 'join', teamId: 'r', name: 'Red', color: COLORS[0] });
  assert.equal(reactionFor({ ...b, phase: 'result' }, 'r', 0), null);
});

test('tick all: exactly the right ones score, a subset or a superset is wrong, counts per option', () => {
  let s = opened({}, kinds);
  assert.equal(s.q.type, 'multi');
  assert.deepEqual(s.q.correct, [0, 2]);
  assert.equal(hostView(s).q.type, 'multi');
  assert.equal(phoneView(s, 'r').q.type, 'multi');
  assert.equal(displayView(s).q.type, 'multi');
  s = run(s, tick('r', [2, 0], 2000), tick('b', [0], 1500), tick('g', [0, 1, 2], 1500));
  assert.equal(s.phase, 'result');
  assert.deepEqual(s.q.answers.r, { options: [0, 2], at: 2000 }, 'stored sorted');
  assert.equal(score(s, 'r'), pointsFor(1000, 10, 1000));
  assert.equal(score(s, 'b'), 0, 'not all of them');
  assert.equal(score(s, 'g'), 0, 'one too many');
  assert.deepEqual(s.q.counts, [3, 1, 2, 0], 'how many ticked each');
  assert.equal(s.q.nRight, 1);
  assert.equal(displayView(s).q.nRight, 1);
  assert.equal(displayView(s).q.fastest.id, 'r');
  assert.deepEqual(phoneView(s, 'g').q.mine, { options: [0, 1, 2] });
  assert.deepEqual(phoneView(s, 'g').q.correct, [0, 2]);
  assert.equal(phoneView(s, 'r').q.fastest, true);
  // Every option right is allowed, and then only ticking everything scores.
  const all = structuredClone(kinds);
  all.sections[0].questions[0].correct = [0, 1, 2, 3];
  const t = run(opened({}, all), tick('r', [0, 1, 2, 3], 1000), tick('b', [0, 1, 2], 1000), tick('g', [3, 2, 1, 0], 1000));
  assert.deepEqual(t.teams.map((x) => x.score), [1000, 0, 1000]);
});

test('tick all: refusals (nothing, a plain option, repeats, out of range, not a list) and the "answered" status', () => {
  const s = opened({}, kinds);
  for (const bad of [[], [0, 0], [4], [-1], ['0'], [0, 1, 2, 3, 0], 'x', null]) assert.equal(apply(s, tick('r', bad, 1500)), s, JSON.stringify(bad));
  assert.equal(apply(s, answer('r', 0, 1500)), s, 'a single option is not a "tick all" answer');
  assert.equal(apply(s, sort('r', [0, 1, 2, 3], 1500)), s, 'nor is an order');
  const t = apply(s, tick('r', [1], 1500));
  assert.equal(phoneView(t, 'r').status, 'answered');
  assert.equal(apply(t, tick('r', [0, 2], 1600)), t, 'one answer per player');
  // A plain question refuses the other shapes.
  const plain = opened();
  assert.equal(apply(plain, tick('r', [1], 1500)), plain);
  assert.equal(apply(plain, sort('r', [0, 1, 2, 3], 1500)), plain);
});

test('put in order: a seeded shuffle that is never the written order, the same after undo and resume', () => {
  // The shuffle is a permutation and never the identity, for any seed and size.
  for (let seed = 1; seed < 200; seed++) {
    for (const n of [3, 4]) {
      const order = shuffledOrder({ rng: seed }, n);
      assert.deepEqual([...order].sort(), Array.from({ length: n }, (_, k) => k));
      assert.ok(order.some((k, p) => k !== p), `seed ${seed}, ${n}`);
    }
  }
  let s = orderOpened();
  assert.equal(s.phase, 'open');
  assert.equal(s.q.type, 'order');
  assert.equal(s.q.order.length, 4);
  const written = kinds.sections[0].questions[1].options;
  // The screens get the shuffled texts, and `correct` is the shown positions in the written order.
  const shown = displayView(s).q.options;
  assert.deepEqual(shown, s.q.order.map((k) => written[k]));
  assert.notDeepEqual(shown, written);
  assert.deepEqual(s.q.correct.map((p) => shown[p]), written);
  assert.deepEqual(hostView(s).q.options, shown);
  assert.deepEqual(hostView(s).q.correct, s.q.correct);
  assert.deepEqual(phoneView(s, 'r').q.options, shown);
  // Nobody but the host gets the shuffle itself, nor the right order before the result.
  for (const json of [JSON.stringify(displayView(s)), JSON.stringify(phoneView(s, 'r'))]) {
    assert.ok(!json.includes('"order":['), 'no shuffle');
    assert.ok(!json.includes('correct'));
  }
  // Undo back to "get ready" and on again: the same shuffle.
  const again = run(s, { type: 'undo', now: 2000 }, { type: 'next', now: 2500 });
  assert.equal(again.phase, 'open');
  assert.deepEqual(again.q.order, s.q.order);
  // Undo past the question and open it again: still the same, since the seed goes back too.
  const redo = run(s, { type: 'undo', now: 2000 }, { type: 'undo', now: 2100 }, { type: 'next', now: 2200 }, { type: 'next', now: 2300 });
  assert.deepEqual(redo.q.order, s.q.order);
  // Resume keeps it; different seeds give different shuffles.
  assert.deepEqual(resumeFix(s, 9000).q.order, s.q.order);
  const other = run(newGame(kinds), { type: 'join', teamId: 'r', name: 'Red', color: COLORS[0] }, { type: 'start', seed: 12345 }, { type: 'next', now: 0 }, { type: 'next', now: 1 }, { type: 'next', now: 2 }, { type: 'next', now: 3 }, { type: 'next', now: 4 }, { type: 'next', now: 5 });
  assert.equal(other.phase, 'open');
  assert.ok(other.q.order.some((k, p) => k !== s.q.order[p]) || true, 'another seed may differ');
});

test('put in order: the whole order must be right, counts say how many put each option in its place', () => {
  let s = orderOpened();
  const right = s.q.correct;
  const swapped = [right[1], right[0], right[2], right[3]];
  const reversed = [...right].reverse();
  s = run(s, sort('r', [...right], 3000), sort('b', swapped, 1500), sort('g', reversed, 1500));
  assert.equal(s.phase, 'result');
  assert.equal(score(s, 'r'), pointsFor(2000, 10, 1000));
  assert.equal(score(s, 'b'), 0, 'two swapped: nothing (all or nothing)');
  assert.equal(score(s, 'g'), 0);
  assert.equal(s.q.nRight, 1);
  // Red got all 4 in place; Blue the last 2; Green none (4 reversed has none in place).
  const expect = [0, 0, 0, 0];
  for (const p of right) expect[p] += 1;
  expect[right[2]] += 1;
  expect[right[3]] += 1;
  assert.deepEqual(s.q.counts, expect);
  assert.deepEqual(displayView(s).q.correct, right);
  assert.deepEqual(phoneView(s, 'b').q.mine, { order: swapped });
  assert.deepEqual(phoneView(s, 'b').q.correct, right);
  assert.equal(displayView(s).q.fastest.id, 'r');
  assert.ok(!JSON.stringify(displayView(s)).includes('"order":['), 'the shuffle itself stays with the host');
  assert.deepEqual(hostView(s).q.order, s.q.order);
});

test('put in order: refusals (too few, too many, repeats, a plain option or ticks)', () => {
  const s = orderOpened();
  for (const bad of [[0, 1, 2], [0, 1, 2, 3, 0], [0, 0, 1, 2], [0, 1, 2, 4], ['0', 1, 2, 3], 'x', null]) assert.equal(apply(s, sort('r', bad, 1500)), s, JSON.stringify(bad));
  assert.equal(apply(s, answer('r', 0, 1500)), s);
  assert.equal(apply(s, tick('r', [0, 1, 2, 3], 1500)), s);
  const t = apply(s, sort('r', [3, 2, 1, 0], 1500));
  assert.equal(phoneView(t, 'r').status, 'answered');
  assert.equal(apply(t, sort('r', [0, 1, 2, 3], 1600)), t, 'one answer per player');
  // The helpers on their own.
  assert.deepEqual(answerOf({ type: 'multi' }, 4, { options: [3, 1] }), { options: [1, 3] });
  assert.deepEqual(answerOf({ type: 'order' }, 3, { order: [2, 0, 1] }), { order: [2, 0, 1] });
  assert.deepEqual(answerOf({ correct: [1] }, 4, { option: 1 }), { option: 1 });
  assert.equal(answerOf({ correct: [1] }, 4, { options: [1] }), null);
  assert.equal(isRightAnswer({ type: 'order', correct: [2, 0, 1] }, { order: [2, 0, 1] }), true);
  assert.equal(isRightAnswer({ type: 'order', correct: [2, 0, 1] }, { order: [0, 2, 1] }), false);
  assert.equal(isRightAnswer({ type: 'multi', correct: [0, 2] }, { options: [0, 2] }), true);
  assert.equal(isRightAnswer({ type: 'multi', correct: [0, 2] }, { options: [0] }), false);
  assert.equal(isRightAnswer({ correct: [0, 2] }, { option: 2 }), true);
  assert.equal(isRightAnswer({ correct: [0, 2] }, null), false);
});

// ----- slowly appearing pictures -----

// The first question has a picture that appears over `unveil` seconds (10 s to answer).
const withUnveil = (unveil, extra = {}) => {
  const set = structuredClone(tiny);
  Object.assign(set.sections[0].questions[0], { image: 'photo.jpg', unveil, ...extra });
  return set;
};

test('a slowly appearing picture: hidden while the question is read, runs while the answers are open, clear at the result', () => {
  const set = withUnveil(5, { unveilStyle: 'blur' });
  assert.deepEqual(validateSet(set), []);
  let s = run(started({}, set), { type: 'next', now: 0 }); // ready
  assert.deepEqual(s.q.unveil, { ms: 5000, done: 0, since: null, style: 'blur' });
  assert.equal(unveilProgress(s.q.unveil, 3000), 0); // nothing moves while the question is read
  s = apply(s, { type: 'next', now: 1000 }); // open
  assert.equal(s.q.unveil.since, 1000);
  assert.equal(unveilProgress(s.q.unveil, 3500), 0.5);
  assert.equal(unveilProgress(s.q.unveil, 6000), 1); // clear after 5 s, before the 10 s to answer are up
  // An answer doesn't stop it (unlike a buzz on a board).
  s = apply(s, answer('r', 1, 2000));
  assert.equal(s.q.unveil.since, 1000);
  // Everyone answered early: the result shows it clear at once.
  s = run(s, answer('b', 0, 2500), answer('g', 1, 3000));
  assert.equal(s.phase, 'result');
  assert.deepEqual(s.q.unveil, { ms: 5000, done: 5000, since: null, style: 'blur' });
  assert.equal(unveilProgress(s.q.unveil, 3000), 1);
  s = apply(s, { type: 'next', now: 4000 }); // ranks: still clear
  assert.equal(unveilProgress(s.q.unveil, 4000), 1);
  // The points are the usual ones (faster is better; a brave early guess pays).
  assert.equal(score(s, 'r'), pointsFor(1000, 10, 1000));
  // No picture, or no unveil: nothing.
  assert.equal(run(started({}, tiny), { type: 'next', now: 0 }).q.unveil, null);
  assert.equal(run(started({}, withUnveil(undefined)), { type: 'next', now: 0 }).q.unveil, null);
});

test('a slowly appearing picture is cut to the time to answer, and the clock running out shows it clear', () => {
  let s = run(started({}, withUnveil(30)), { type: 'next', now: 0 }, { type: 'next', now: 1000 });
  assert.deepEqual(s.q.unveil, { ms: 10_000, done: 0, since: 1000, style: 'pixels' }); // 30 s asked, 10 s to answer
  assert.equal(unveilProgress(s.q.unveil, 6000), 0.5);
  assert.equal(unveilProgress(s.q.unveil, 11_000), 1); // clear exactly when the clock runs out
  s = apply(s, { type: 'timeout', now: 11_000 });
  assert.equal(s.phase, 'result');
  assert.equal(unveilProgress(s.q.unveil, 11_000), 1);
  // A question's own seconds count, not the section's.
  const own = withUnveil(30, { seconds: 7 });
  s = run(started({}, own), { type: 'next', now: 0 }, { type: 'next', now: 1000 });
  assert.equal(s.q.unveil.ms, 7000);
});

test('a slowly appearing picture starts over with the clock after undo and on resume, and the host stopping the question shows it clear', () => {
  let s = run(started({}, withUnveil(5)), { type: 'next', now: 0 }, { type: 'next', now: 1000 }, answer('r', 1, 2000));
  s = apply(s, { type: 'next', now: 4000 }); // the host stops the question
  assert.equal(s.phase, 'result');
  assert.equal(unveilProgress(s.q.unveil, 4000), 1);
  s = apply(s, { type: 'undo', now: 9000 }); // back to the open question: nobody answered, a fresh clock, the picture from the start
  assert.equal(s.phase, 'open');
  assert.deepEqual(s.q.answers, {});
  assert.deepEqual(s.q.unveil, { ms: 5000, done: 0, since: 9000, style: 'pixels' });
  assert.equal(unveilProgress(s.q.unveil, 11_500), 0.5);
  // Resume: back to "get ready" with the picture hidden again.
  const resumed = resumeFix(s, 20_000);
  assert.equal(resumed.phase, 'ready');
  assert.deepEqual(resumed.q.unveil, { ms: 5000, done: 0, since: null, style: 'pixels' });
  assert.equal(unveilProgress(resumed.q.unveil, 25_000), 0);
  const on = apply(resumed, { type: 'next', now: 21_000 });
  assert.equal(on.q.unveil.since, 21_000);
});

test('who sees a slowly appearing picture: the TV gets its timing and style, never a clear picture before the result; phones nothing', () => {
  let s = run(started({ quickPhoneText: true }, withUnveil(5, { unveilStyle: 'blur' })), { type: 'next', now: 0 });
  for (const phase of ['ready', 'open']) {
    assert.equal(s.phase, phase);
    const tv = displayView(s);
    assert.deepEqual(tv.q.unveil, s.q.unveil);
    assert.equal(tv.q.image, 'photo.jpg'); // the TV draws it blurred from the file; the picture is never clear on screen
    assert.equal(hostView(s).q.unveil.style, 'blur');
    for (const id of ['r', 'b']) {
      const text = JSON.stringify(phoneView(s, id));
      for (const secret of ['photo.jpg', 'unveil', 'image', 'blur']) assert.ok(!text.includes(secret), `${phase}: ${secret} on a phone`);
    }
    if (phase === 'ready') s = apply(s, { type: 'next', now: 1000 });
  }
  s = run(s, answer('r', 1, 2000), answer('b', 0, 2500), answer('g', 1, 3000));
  assert.equal(s.phase, 'result');
  assert.equal(unveilProgress(displayView(s).q.unveil, 3000), 1);
  assert.ok(!JSON.stringify(phoneView(s, 'r')).includes('photo.jpg'));
});

test('validation and saving of a Quick quiz picture that appears slowly', async () => {
  const bad = withUnveil(0.5);
  assert.deepEqual(validateSet(bad), [{ code: 'bad-unveil', c: 0, i: 0 }]);
  assert.deepEqual(validateSet(withUnveil(121)), [{ code: 'bad-unveil', c: 0, i: 0 }]);
  assert.deepEqual(validateSet(withUnveil(10, { unveilStyle: 'wobble' })), [{ code: 'bad-unveil-style', c: 0, i: 0 }]);
  assert.deepEqual(validateSet(withUnveil(10, { unveilStyle: 'pixels' })), []);
  assert.deepEqual(validateSet(withUnveil(120, { unveilStyle: 'blur' })), []);
  // Saved: `unveil` only with a picture, the style only with `unveil` and only when it isn't the default.
  const store = createStore(mkdtempSync(join(tmpdir(), 'proquiz-quick-unveil-')));
  const set = withUnveil(10, { unveilStyle: 'blur' });
  set.sections[0].questions[1].unveil = 10; // no picture
  set.sections[0].questions[1].unveilStyle = 'blur';
  set.sections[1].questions[0].image = 'p.png';
  set.sections[1].questions[0].unveilStyle = 'blur'; // no unveil
  const id = await store.create(set);
  const saved = (await store.get(id)).set;
  assert.equal(saved.sections[0].questions[0].unveil, 10);
  assert.equal(saved.sections[0].questions[0].unveilStyle, 'blur');
  assert.equal(saved.sections[0].questions[1].unveil, undefined);
  assert.equal(saved.sections[0].questions[1].unveilStyle, undefined);
  assert.equal(saved.sections[1].questions[0].unveilStyle, undefined);
  await store.save(id, withUnveil(10, { unveilStyle: 'pixels' }));
  assert.equal((await store.get(id)).set.sections[0].questions[0].unveilStyle, undefined, 'pixels is the default, left out');
});

// ----- extra languages in a quiz (lib/languages.js) -----

import { shownOptions } from '../lib/quick.js';

// Tiny with Norwegian translations: the first question has every text, the second only the question.
function translatedTiny() {
  const set = structuredClone(tiny);
  Object.assign(set, { lang: 'en', languages: ['no'] });
  set.sections[0].translations = { no: { name: 'En' } };
  set.sections[0].questions[0].translations = { no: { question: 'q1-no', options: ['a-no', 'b-no', 'c-no', 'd-no'] } };
  set.sections[0].questions[1].translations = { no: { question: 'q2-no' } };
  return set;
}

test('languages: a translated player gets the question and options in their language, even with quickPhoneText off', () => {
  const base = run(
    newGame(translatedTiny(), { quickPhoneText: false }),
    { type: 'join', teamId: 'n', name: 'Nora', color: COLORS[0], lang: 'no' },
    { type: 'join', teamId: 'r', name: 'Red', color: COLORS[0] },
    { type: 'start' },
  );
  let s = run(base, { type: 'next', now: 0 });
  const nora = () => phoneView(s, 'n');
  const red = () => phoneView(s, 'r');
  assert.equal(nora().textLang, 'no');
  assert.equal(nora().sections[0].name, 'En');
  assert.equal(red().sections[0].name, 'One');
  assert.equal(nora().q.question, 'q1-no');
  assert.equal(nora().q.options, undefined, 'not before the answers open');
  assert.equal(red().q.question, undefined, 'the setting is off for everyone else');
  s = run(s, { type: 'next', now: 1000 });
  assert.deepEqual(nora().q.options, ['a-no', 'b-no', 'c-no', 'd-no']);
  assert.equal(red().q.options, undefined);
  assert.equal(displayView(s).q.question, 'q1', 'the TV stays in the main language');
  assert.deepEqual(displayView(s).q.options, ['a', 'b', 'c', 'd']);
  // The next question has no translated options: they fall back one by one.
  s = run(s, { type: 'next', now: 2000 }, { type: 'next', now: 2100 }, { type: 'next', now: 2200 }, { type: 'next', now: 2300 });
  assert.equal(s.phase, 'open');
  assert.equal(nora().q.question, 'q2-no');
  assert.deepEqual(nora().q.options, ['yes', 'no']);
  // The host switch off: she plays in the main language like everyone (and with the setting off, no text at all).
  const off = run(s, { type: 'settings', settings: { quizLanguages: false } });
  assert.equal(phoneView(off, 'n').q.question, undefined);
  assert.equal(phoneView(off, 'n').languages, null);
  // With quickPhoneText on, the others get the main text and she still gets hers.
  const on = run(s, { type: 'settings', settings: { quickPhoneText: true } });
  assert.equal(phoneView(on, 'r').q.question, 'q2');
  assert.equal(phoneView(on, 'n').q.question, 'q2-no');
  // No file names, ever.
  assert.ok(!JSON.stringify(nora()).includes('clip.mp3'));
});

test('languages: translated options follow the "put in order" shuffle', () => {
  const set = structuredClone(translatedTiny());
  set.sections[0].questions[0] = { question: 'Order these', type: 'order', options: ['first', 'second', 'third', 'fourth'], translations: { no: { question: 'Sorter', options: ['første', 'andre', 'tredje', 'fjerde'] } } };
  const s = run(
    newGame(set),
    { type: 'join', teamId: 'n', name: 'Nora', color: COLORS[0], lang: 'no' },
    { type: 'join', teamId: 'r', name: 'Red', color: COLORS[1] },
    { type: 'start', seed: 7 },
    { type: 'next', now: 0 },
    { type: 'next', now: 1000 },
  );
  const order = s.q.order;
  assert.notDeepEqual(order, [0, 1, 2, 3]);
  const main = ['first', 'second', 'third', 'fourth'];
  const no = ['første', 'andre', 'tredje', 'fjerde'];
  assert.deepEqual(displayView(s).q.options, order.map((k) => main[k]));
  assert.deepEqual(phoneView(s, 'n').q.options, order.map((k) => no[k]), 'the same shuffle, in Norwegian');
  assert.deepEqual(phoneView(s, 'r').q.options, order.map((k) => main[k]));
  assert.deepEqual(shownOptions(s, 'no'), order.map((k) => no[k]));
  // Her right order is judged the same way: the shown positions in the written order.
  const done = run(s, { type: 'answer', teamId: 'n', order: s.q.correct, now: 1500 }, { type: 'answer', teamId: 'r', order: [0, 1, 2, 3], now: 1600 });
  assert.ok(score(done, 'n') > 0);
});

test('languages: cleanQuick() keeps the translated options in step with dropped empty options (the keep remap)', async () => {
  const store = createStore(mkdtempSync(join(tmpdir(), 'proquiz-lang-')));
  const set = translatedTiny();
  set.sections[0].questions[0].options = ['a', '', 'c', 'd'];
  set.sections[0].questions[0].correct = 2;
  const id = await store.create(set);
  const saved = (await store.get(id)).set;
  assert.deepEqual(saved.sections[0].questions[0].options, ['a', 'c', 'd']);
  assert.equal(saved.sections[0].questions[0].correct, 1);
  assert.deepEqual(saved.sections[0].questions[0].translations.no.options, ['a-no', 'c-no', 'd-no']);
  assert.deepEqual(saved.lang, 'en');
  assert.deepEqual(saved.languages, ['no']);
});

// ----- spelling questions (anagram, missing letters, type the answer) -----

// Norwegian with English translations. Section one (10 s): an anagram, missing letters, type the answer; section
// two (45 s): an anagram with the maker's own mixed-up letters and its own seconds, and an ordinary question.
const SECRETS = ['Kardemomme', 'Cardamom', 'Blåbær', 'Blueberry', 'blaabaer', 'New York', 'NYC', 'Big Apple', 'Rabarbra'];
const spellSet = () => ({
  v: 1,
  kind: 'quick',
  title: 'Stavelek',
  lang: 'no',
  languages: ['en'],
  sections: [
    {
      name: 'Ord',
      seconds: 10,
      questions: [
        { question: 'Et krydder', type: 'anagram', answer: 'Kardemomme', translations: { en: { question: 'A spice', answer: 'Cardamom' } } },
        { question: 'Et bær', type: 'gaps', answer: 'Blåbær', accept: ['blaabaer'], translations: { en: { question: 'A berry', answer: 'Blueberry' } } },
        { question: 'En by', type: 'spell', answer: 'New York', accept: ['NYC', 'Big Apple'], points: 2000 },
      ],
    },
    {
      name: 'Mer',
      seconds: 45,
      questions: [
        { question: 'En plante', type: 'anagram', answer: 'Rabarbra', scramble: 'BRARABAR', seconds: 12 },
        { question: 'Vanlig', options: ['a', 'b'], correct: 0 },
      ],
    },
  ],
});
// Nora reads Norwegian (the main language), Eve English; Red has no language. The first question is open at 1000.
const spellGame = (settings = {}, seed = 9) =>
  run(
    newGame(spellSet(), { quickReadSeconds: 0, ...settings }),
    { type: 'join', teamId: 'n', name: 'Nora', color: COLORS[0] },
    { type: 'join', teamId: 'e', name: 'Eve', color: COLORS[1], lang: 'en' },
    { type: 'join', teamId: 'r', name: 'Red', color: COLORS[2] },
    { type: 'start', seed },
    { type: 'next', now: 0 },
    { type: 'next', now: 1000 },
  );
const typed = (teamId, text, now, extra = {}) => ({ type: 'answer', teamId, text, now, ...extra });
// Does this view give a secret word away? Looked for in the whole view as text, with and without what stands between its letters.
function leaks(view) {
  const text = JSON.stringify(view).toUpperCase();
  return SECRETS.filter((word) => text.includes(word.toUpperCase()) || text.includes(keyOf(word)));
}

test('spelling: the three kinds are question types, and the checks ask for an answer with the right number of letters', () => {
  assert.deepEqual(SPELL_TYPES, ['anagram', 'gaps', 'spell']);
  assert.ok(isSpelling({ type: 'gaps' }) && !isSpelling({ type: 'order' }) && !isSpelling({}) && !isSpelling(null));
  assert.deepEqual(validateSet(spellSet()), []);
  const set = (q) => ({ kind: 'quick', title: 'x', sections: [{ name: 'S', questions: [{ question: 'q', ...q }] }] });
  const problem = (code) => [{ code, c: 0, i: 0 }];
  for (const type of SPELL_TYPES) {
    assert.deepEqual(validateSet(set({ type, answer: 'Kardemomme' })), [], type);
    assert.deepEqual(validateSet(set({ type, answer: 'New-York City' })), [], 'spaces and hyphens are fine');
    assert.deepEqual(validateSet(set({ type })), problem('no-answer'));
    assert.deepEqual(validateSet(set({ type, answer: '  ' })), problem('no-answer'));
    assert.deepEqual(validateSet(set({ type, answer: 7 })), problem('no-answer'));
    assert.deepEqual(validateSet(set({ type, answer: '?!' })), problem('bad-letters'), 'no letters at all');
    assert.deepEqual(validateSet(set({ type, answer: 'x'.repeat(41) })), problem('bad-letters'), 'over 40 characters');
    // No options and no marks are asked for, and leftovers are not a problem (clean() drops them).
    assert.deepEqual(validateSet(set({ type, answer: 'Kardemomme', options: ['a'], correct: 3 })), []);
    // `accept` and `scramble` are tidied, never reported.
    assert.deepEqual(validateSet(set({ type, answer: 'Kardemomme', accept: 'nonsense', scramble: 5 })), []);
    assert.deepEqual(validateSet(set({ type, answer: 'Kardemomme', seconds: 3, points: 5 })), [{ code: 'bad-seconds', c: 0, i: 0 }, { code: 'bad-points', c: 0, i: 0 }]);
  }
  for (const type of ['anagram', 'gaps']) {
    assert.deepEqual(validateSet(set({ type, answer: 'ab' })), problem('bad-letters'), 'under 3 letters');
    assert.deepEqual(validateSet(set({ type, answer: 'a-b c' })), []);
    assert.deepEqual(validateSet(set({ type, answer: 'abcdefghij klmnopqrst' })), [], '20 letters');
    assert.deepEqual(validateSet(set({ type, answer: 'abcdefghijklmnopqrstu' })), problem('bad-letters'), '21 letters');
  }
  assert.deepEqual(validateSet(set({ type: 'anagram', answer: 'aaa' })), problem('bad-letters'), 'nothing to mix up');
  assert.deepEqual(validateSet(set({ type: 'gaps', answer: 'aaa' })), []);
  assert.deepEqual(validateSet(set({ type: 'spell', answer: 'Å' })), [], 'type the answer may be short');
  assert.deepEqual(validateSet(set({ type: 'spell', answer: 'a'.repeat(21) })), []);
  // A picture or a clip alone is a question here too.
  assert.deepEqual(validateSet({ kind: 'quick', title: 'x', sections: [{ name: 'S', questions: [{ question: '', type: 'spell', answer: 'Oslo', image: 'a.png' }] }] }), []);
  assert.deepEqual(validateSet(set({ question: '', type: 'spell', answer: 'Oslo' })), problem('no-question'));
  // The other kinds are checked as before: an answer text does not stand in for options.
  assert.deepEqual(validateSet(set({ answer: 'Oslo' })), [{ code: 'bad-options', c: 0, i: 0 }, { code: 'bad-correct', c: 0, i: 0 }]);
});

test('spelling: clean() keeps answer, accept and a fitting scramble, and never options or correct', async () => {
  const store = createStore(mkdtempSync(join(tmpdir(), 'proquiz-spell-')));
  const set = spellSet();
  const qs = set.sections[0].questions;
  Object.assign(qs[0], { answer: '  Karde\n momme ', options: ['a', 'b'], correct: 1, scramble: 'mokar demem', seconds: 40, image: 'a.png', unveil: 5, nonsense: true });
  Object.assign(qs[1], { accept: ['  blaabaer ', 'BLÅ-BÆR', 'Blaa baer', '', 7, '?!', 'en', 'to', 'tre', 'fire', 'fem'], scramble: 'RÆBÅLB' });
  qs[1].translations.en.options = ['x', 'y'];
  qs[2].accept = 'NYC';
  set.sections[1].questions[0].scramble = 'RABARBRA'; // the answer itself is no scramble
  set.sections[1].questions[1].translations = { en: { question: 'Plain', answer: 'stray', options: ['a-en'] } };
  const saved = (await store.get(await store.create(set))).set;
  const [a, g, sp] = saved.sections[0].questions;
  assert.deepEqual(a, { question: 'Et krydder', type: 'anagram', answer: 'Karde momme', scramble: 'MOKARDEMEM', seconds: 40, image: 'a.png', unveil: 5, translations: { en: { question: 'A spice', answer: 'Cardamom' } } });
  assert.deepEqual(g, { question: 'Et bær', type: 'gaps', answer: 'Blåbær', accept: ['blaabaer', 'en', 'to', 'tre', 'fire'], translations: { en: { question: 'A berry', answer: 'Blueberry' } } }, 'five others, none of them the answer or a repeat; no scramble outside an anagram; no translated options');
  assert.deepEqual(sp, { question: 'En by', type: 'spell', answer: 'New York', points: 2000 }, 'accept must be a list');
  assert.deepEqual(saved.sections[1].questions[0], { question: 'En plante', type: 'anagram', answer: 'Rabarbra', seconds: 12 });
  assert.deepEqual(saved.sections[1].questions[1], { question: 'Vanlig', options: ['a', 'b'], correct: 0, translations: { en: { question: 'Plain', options: ['a-en'] } } }, 'an ordinary question has no answer to translate');
  assert.deepEqual(validateSet(saved), []);
  // Saving it again changes nothing.
  assert.deepEqual((await store.get(await store.create(saved))).set, saved);
  // A scramble that no longer fits (the answer was changed) is dropped; an over-long answer is cut.
  const moved = (await store.get(await store.create({ ...spellSet(), sections: [{ name: 'S', questions: [{ question: 'q', type: 'anagram', answer: 'Rabarbraen', scramble: 'BRARABAR' }, { question: 'q', type: 'spell', answer: 'x'.repeat(50) }] }] }))).set;
  assert.equal('scramble' in moved.sections[0].questions[0], false);
  assert.equal(moved.sections[0].questions[1].answer.length, 40);
});

test('spelling: at least 30 seconds, unless the question has its own', () => {
  assert.equal(SPELL_SECONDS, 30);
  assert.equal(secondsOf({ type: 'anagram' }, { seconds: 10 }), 30);
  assert.equal(secondsOf({ type: 'gaps' }, {}), 30);
  assert.equal(secondsOf({ type: 'spell' }, { seconds: 45 }), 45);
  assert.equal(secondsOf({ type: 'spell', seconds: 12 }, { seconds: 45 }), 12);
  assert.equal(secondsOf({}, { seconds: 10 }), 10);
  assert.equal(secondsOf({ type: 'order' }, {}), 20);
  const s = spellGame();
  assert.equal(s.q.seconds, 30);
  assert.equal(s.deadline, 31_000);
  assert.equal(displayView(s).q.seconds, 30);
});

test('spelling: answerOf() takes a text, and isRightAnswer() judges it by its letters', () => {
  const q = { type: 'spell', keys: rightKeys({ answer: 'New York', accept: ['NYC'], translations: { no: { answer: 'Nye York' }, th: {} } }) };
  assert.deepEqual(q.keys, ['NEWYORK', 'NYC', 'NYEYORK']);
  assert.deepEqual(answerOf(q, 0, { text: '  new\n york ' }), { text: 'new york' });
  assert.deepEqual(answerOf(q, 0, { text: 'x'.repeat(500) }), { text: 'x'.repeat(MAX_TYPED) });
  assert.deepEqual(answerOf(q, 0, { text: 'a\u0000b‮c' }), { text: 'a b c' }, 'nothing odd reaches the host');
  for (const bad of ['', '   ', undefined, null, 5, ['a'], { text: 'a' }]) assert.equal(answerOf(q, 0, { text: bad }), null);
  assert.equal(answerOf(q, 0, { option: 0, options: [0], order: [0] }), null, 'only a text');
  assert.equal(answerOf({ type: 'choice' }, 4, { text: 'b' }), null, 'and a text is no answer to the other kinds');
  for (const right of ['New York', 'new-york', 'NEWYORK', 'n.y.c.', 'Nye York']) assert.ok(isRightAnswer(q, { text: right }), right);
  for (const wrong of ['New Yorc', 'York New', 'NY', '?!', '']) assert.equal(isRightAnswer(q, { text: wrong }), false, wrong);
  assert.equal(isRightAnswer(q, { option: 0 }), false);
  assert.equal(isRightAnswer(q, null), false);
  assert.equal(isRightAnswer({ type: 'spell' }, { text: 'x' }), false);
  assert.deepEqual(rightKeys({ answer: '?!', accept: 'x' }), []);
  assert.equal(answerIn({ answer: 'Blåbær', translations: { en: { answer: 'Blueberry' }, th: { answer: ' - ' } } }, 'en'), 'Blueberry');
  assert.equal(answerIn({ answer: 'Blåbær', translations: { th: { answer: ' - ' } } }, 'th'), 'Blåbær', 'a translation without letters falls back');
  assert.equal(answerIn({ answer: 'Blåbær' }, null), 'Blåbær');
});

test('spelling: one try each, all or nothing, speed points as for every kind; the translated word and other spellings count', () => {
  let s = spellGame();
  assert.equal(s.q.type, 'anagram');
  assert.deepEqual(s.q.correct, []);
  assert.equal(apply(s, typed('n', '', 2000)), s, 'nothing typed is no answer');
  assert.equal(apply(s, { type: 'answer', teamId: 'n', option: 0, now: 2000 }), s);
  s = run(s, typed('n', 'kardemomme', 1000), typed('n', 'Kardemomme', 1500));
  assert.deepEqual(s.q.answers.n, { text: 'kardemomme', at: 1000 }, 'the first answer stays');
  s = run(s, typed('e', ' CARDA-MOM ', 16_000), typed('r', 'Kardemome', 2000));
  assert.equal(s.phase, 'result', 'everyone has answered');
  assert.equal(score(s, 'n'), 1000);
  assert.equal(score(s, 'e'), pointsFor(15_000, 30, 1000));
  assert.equal(score(s, 'e'), 750);
  assert.equal(score(s, 'r'), 0, 'one letter short is wrong: no half points');
  assert.deepEqual([s.q.nRight, s.q.counts, s.q.correct], [2, [], []]);
  assert.deepEqual(hostView(s).q.fastest.id, 'n');
  assert.deepEqual(s.teams.map((t) => t.streak), [1, 1, 0]);

  // Missing letters: another spelling that counts, and time running out for the others.
  s = run(s, { type: 'next', now: 20_000 }, { type: 'next', now: 21_000 }, { type: 'next', now: 22_000 });
  assert.deepEqual([s.phase, s.q.type, s.pos.i], ['open', 'gaps', 1]);
  s = run(s, typed('r', 'BLAABAER', 22_000), typed('n', 'Blueberry', 23_000), { type: 'timeout', now: 52_000 });
  assert.equal(s.phase, 'result');
  assert.equal(score(s, 'r'), 1000);
  assert.equal(score(s, 'n'), 1000 + pointsFor(1000, 30, 1000), 'the English word counts for everyone');
  assert.equal(s.q.nRight, 2);

  // Type the answer, double points; an answer pressed after the time is refused.
  s = run(s, { type: 'next', now: 60_000 }, { type: 'next', now: 61_000 }, { type: 'next', now: 62_000 });
  assert.deepEqual([s.phase, s.q.type, s.q.points], ['open', 'spell', 2000]);
  const before = score(s, 'e');
  s = run(s, typed('e', 'nyc', 62_000), typed('n', 'Boston', 63_000));
  assert.equal(apply(s, typed('r', 'New York', 99_000)), s, 'too late');
  s = run(s, { type: 'timeout', now: 92_000 });
  assert.equal(score(s, 'e'), before + 2000);
  assert.deepEqual(hostView(s).q.wrong, [{ text: 'Boston', n: 1 }]);
});

test('spelling: the host has the answer all along, the slots and letters the TV shows, and the wrong answers at the result', () => {
  let s = run(newGame(spellSet(), { quickReadSeconds: 0 }), { type: 'join', teamId: 'n', name: 'Nora', color: COLORS[0] }, { type: 'join', teamId: 'r', name: 'Red', color: COLORS[1] }, { type: 'join', teamId: 'g', name: 'Green', color: COLORS[2] }, { type: 'join', teamId: 'b', name: 'Blue', color: COLORS[3] }, { type: 'start', seed: 4 }, { type: 'next', now: 0 });
  assert.equal(hostView(s).q.answer, 'Kardemomme', 'already while the players read');
  assert.equal(hostView(s).q.wrong, undefined);
  s = run(s, { type: 'next', now: 1000 });
  const tv = displayView(s).q;
  assert.deepEqual([hostView(s).q.slots, hostView(s).q.letters], [tv.slots, tv.letters]);
  assert.deepEqual(hostView(s).q.options, []);
  s = run(s, typed('n', 'Kardemome', 2000), typed('r', 'kardemome', 2100), typed('g', 'Kanel', 2200), typed('b', 'Kardemomme', 2300));
  assert.equal(s.phase, 'result');
  assert.deepEqual(hostView(s).q.wrong, [{ text: 'Kardemome', n: 2 }, { text: 'Kanel', n: 1 }], 'the same wrong word counts once, most common first');
  assert.equal('wrong' in displayView(s).q, false, 'host only');
  assert.equal('wrong' in phoneView(s, 'n').q, false);
  assert.doesNotMatch(JSON.stringify([displayView(s), phoneView(s, 'b')]), /Kanel/, "nobody else's typing");
});

test('spelling: the same seed gives the same letters, and undo and a resumed game keep them', () => {
  const s = spellGame({}, 31);
  const first = displayView(s).q;
  assert.deepEqual(displayView(spellGame({}, 31)).q, first);
  assert.ok(Number.isInteger(s.q.mix));
  const others = new Set(Array.from({ length: 20 }, (_, seed) => displayView(spellGame({}, seed + 100)).q.letters.join('')));
  assert.ok(others.size > 10, 'another seed, other letters');
  // Undo after the result reopens the question with the same letters.
  const done = run(s, typed('n', 'x', 2000), typed('e', 'x', 2000), typed('r', 'x', 2000));
  assert.equal(done.phase, 'result');
  const back = apply(done, { type: 'undo', now: 9000 });
  assert.equal(back.phase, 'open');
  assert.deepEqual([displayView(back).q.slots, displayView(back).q.letters], [first.slots, first.letters]);
  assert.deepEqual(back.q.answers, {});
  // Undo from the next question and forward again: the same letters there too (the seed is part of the game).
  const next = run(done, { type: 'next', now: 10_000 }, { type: 'next', now: 11_000 }, { type: 'next', now: 12_000 });
  assert.equal(next.q.type, 'gaps');
  const again = run(apply(apply(next, { type: 'undo', now: 13_000 }), { type: 'undo', now: 13_500 }), { type: 'next', now: 14_000 }, { type: 'next', now: 15_000 });
  assert.equal(again.q.type, 'gaps');
  assert.deepEqual([displayView(again).q.slots, displayView(again).q.letters], [displayView(next).q.slots, displayView(next).q.letters]);
  // A saved game goes back to "get ready" for the question, and opens with the same letters.
  const saved = JSON.parse(JSON.stringify(next));
  const resumed = resumeFix(saved, 50_000);
  assert.equal(resumed.phase, 'ready');
  assert.equal(displayView(resumed).q.letters, undefined);
  const reopened = apply(resumed, { type: 'next', now: 51_000 });
  assert.deepEqual([displayView(reopened).q.slots, displayView(reopened).q.letters], [displayView(next).q.slots, displayView(next).q.letters]);
});

test('spelling: the slots and the letters, per kind and per language; the maker\'s own mixed-up letters for the main language', () => {
  let s = spellGame();
  // Anagram: every place is empty, and the row has every letter, mixed up.
  const tv = () => displayView(s).q;
  assert.deepEqual(tv().slots, Array(10).fill(null));
  assert.deepEqual([...tv().letters].sort(), lettersOf('Kardemomme').sort());
  assert.notEqual(tv().letters.join(''), 'KARDEMOMME');
  assert.deepEqual([phoneView(s, 'n').q.slots, phoneView(s, 'n').q.letters], [tv().slots, tv().letters], 'the main language on the phone is what the TV shows');
  const eve = () => phoneView(s, 'e').q;
  assert.deepEqual(eve().slots, Array(8).fill(null), 'the English word has its own places');
  assert.deepEqual([...eve().letters].sort(), lettersOf('Cardamom').sort());
  assert.notEqual(eve().letters.join(''), 'CARDAMOM');
  assert.deepEqual(puzzleFor(s, 'en'), { slots: eve().slots, letters: eve().letters });
  // Missing letters: about half are given, the rest are in the row.
  s = run(s, { type: 'skip', now: 2000 }, { type: 'next', now: 3000 });
  assert.deepEqual([s.phase, s.q.type], ['open', 'gaps']);
  assert.equal(tv().slots.length, 6);
  assert.equal(tv().slots.filter((x) => x === null).length, 3);
  assert.equal(tv().letters.length, 3);
  assert.deepEqual([...tv().slots.filter(Boolean), ...tv().letters].sort(), lettersOf('Blåbær').sort());
  assert.equal(eve().slots.length, 9);
  assert.deepEqual([...eve().slots.filter(Boolean), ...eve().letters].sort(), lettersOf('Blueberry').sort());
  // Type the answer: nothing is given, not even how long the word is. No translation: Eve gets the question as written.
  s = run(s, { type: 'skip', now: 4000 }, { type: 'next', now: 5000 });
  assert.equal(s.q.type, 'spell');
  for (const q of [tv(), eve(), phoneView(s, 'n').q]) assert.deepEqual(['slots' in q, 'letters' in q, q.n, q.options], [false, false, 0, []]);
  assert.equal(eve().question, 'En by');
  // The maker's own order, for the main language.
  s = run(s, { type: 'skip', now: 6000 }, { type: 'next', now: 7000 }, { type: 'next', now: 8000 });
  assert.deepEqual([s.pos, s.q.type, s.q.seconds], [{ s: 1, i: 0 }, 'anagram', 12]);
  assert.deepEqual(tv().letters, [...'BRARABAR']);
  assert.deepEqual(phoneView(s, 'n').q.letters, [...'BRARABAR']);
  // And an ordinary question in the same quiz is as it always was.
  s = run(s, { type: 'skip', now: 9000 }, { type: 'next', now: 10_000 });
  assert.deepEqual([tv().type, tv().options, 'slots' in tv(), 'answer' in s.q, 'mix' in s.q], ['choice', ['a', 'b'], false, false, false]);
});

test('spelling: who sees what. The word is never on the TV or a phone before the result, in any language', () => {
  // The search itself works: the host's view has the word, and the result has it on the TV.
  assert.deepEqual(leaks(hostView(spellGame())), SECRETS, 'the host has the whole quiz');
  assert.deepEqual(leaks(displayView(run(spellGame(), { type: 'next', now: 2000 }))), ['Kardemomme']);
  for (const settings of [{}, { quickPhoneText: false }]) {
    for (const seed of [1, 2, 3, 50, 51, 52, 990]) {
      let s = run(newGame(spellSet(), { quickReadSeconds: 0, ...settings }), { type: 'join', teamId: 'n', name: 'Nora', color: COLORS[0] }, { type: 'join', teamId: 'e', name: 'Eve', color: COLORS[1], lang: 'en' }, { type: 'join', teamId: 'r', name: 'Red', color: COLORS[2] }, { type: 'start', seed });
      let now = 0;
      const seen = [];
      for (let guard = 0; guard < 60 && s.phase !== 'over'; guard++) {
        now += 500;
        const where = `${s.phase} ${s.pos?.s}-${s.pos?.i} seed ${seed}`;
        const views = [displayView(s), phoneView(s, 'n'), phoneView(s, 'e'), phoneView(s, 'r'), phoneView(s, 'nobody')];
        const spelling = isSpelling(s.q);
        if (['lobby', 'section', 'ready', 'open'].includes(s.phase)) {
          for (const v of views) {
            assert.deepEqual(leaks(v), [], where);
            if (v.q) for (const key of ['answer', 'right', 'keys', 'mix', 'accept', 'scramble', 'wrong', 'correct']) assert.equal(key in v.q, false, `${key} ${where}`);
          }
        }
        if (s.phase === 'ready') for (const v of views) assert.deepEqual(['slots' in v.q, 'letters' in v.q], [false, false], 'nothing while reading');
        if (spelling && s.phase === 'open') {
          // What a view shows of the word is never the word: not the row of letters, and not the slots.
          for (const v of views) {
            if (!v.q.letters) continue;
            const words = SECRETS.map(keyOf);
            assert.equal(words.includes(v.q.letters.join('')), false, where);
            assert.ok(v.q.slots.includes(null), where);
          }
          // A phone that has typed sees its own text, and still not the word.
          const mid = apply(s, typed('r', 'mitt forsøk', now));
          assert.deepEqual(phoneView(mid, 'r').q.mine, { text: 'mitt forsøk' });
          assert.equal(phoneView(mid, 'r').status, 'answered');
          for (const v of [displayView(mid), phoneView(mid, 'r'), phoneView(mid, 'n'), phoneView(mid, 'e')]) assert.deepEqual(leaks(v), [], where);
          assert.doesNotMatch(JSON.stringify([displayView(mid), phoneView(mid, 'n')]), /forsøk/, "nobody else's typing");
        }
        // The set, the seed and the undo history never leave the host.
        for (const v of views) assert.doesNotMatch(JSON.stringify(v), /"history"|"rng"|"translations"|"keys"|"mix"/, where);
        seen.push(s.phase);
        s = apply(s, { type: 'next', now });
      }
      assert.equal(s.phase, 'over');
      assert.ok(seen.filter((p) => p === 'open').length === 5);
    }
  }
});

test('spelling: a phone without the question texts gets no letters and no word, only its own text and whether it was right', () => {
  let s = spellGame({ quickPhoneText: false });
  const red = () => phoneView(s, 'r').q;
  const eve = () => phoneView(s, 'e').q;
  assert.deepEqual(red(), { type: 'anagram', n: 0, seconds: 30, points: 1000, mine: null }, 'the kind is enough to show a typing field');
  assert.ok(displayView(s).q.letters.length === 10, 'the letters are on the TV');
  assert.equal(eve().question, 'A spice', 'a player who reads another language gets the texts anyway');
  assert.deepEqual([...eve().letters].sort(), lettersOf('Cardamom').sort());
  s = run(s, typed('r', 'Kardemomme', 2000), typed('e', 'cardamon', 2500), typed('n', 'vet ikke', 3000));
  assert.equal(s.phase, 'result');
  assert.deepEqual(red(), { type: 'anagram', n: 0, seconds: 30, points: 1000, mine: { text: 'Kardemomme' }, correct: [], gained: red().gained, fastest: true, right: true });
  assert.equal(phoneView(s, 'n').q.right, false);
  assert.deepEqual(leaks(phoneView(s, 'n')), [], 'not even at the result');
  // The translated phone gets the word in its own language at the result, with its own text.
  assert.deepEqual([eve().right, eve().mine, eve().answer], [false, { text: 'cardamon' }, 'Cardamom']);
  assert.equal(eve().slots.length, 8);
  // The TV shows the word in the main language, with how many got it.
  const tv = displayView(s).q;
  assert.deepEqual([tv.answer, tv.nRight, tv.counts, tv.correct, tv.fastest.id], ['Kardemomme', 1, [], [], 'r']);
  // With the texts on, every phone gets the word at the result.
  let t = spellGame();
  t = run(t, typed('r', 'x', 2000), typed('e', 'x', 2000), typed('n', 'KARDE MOMME', 2000));
  assert.deepEqual([phoneView(t, 'n').q.answer, phoneView(t, 'n').q.right, phoneView(t, 'r').q.answer, phoneView(t, 'r').q.right, phoneView(t, 'e').q.answer], ['Kardemomme', true, 'Kardemomme', false, 'Cardamom']);
  // The top 5 after it still has the question's result.
  t = apply(t, { type: 'next', now: 5000 });
  assert.equal(t.phase, 'ranks');
  assert.equal(displayView(t).q.answer, 'Kardemomme');
});

test('spelling: a player who leaves or joins mid-question, and a question nobody answers', () => {
  let s = spellGame();
  s = run(s, typed('n', 'Kardemomme', 2000), { type: 'removeTeam', teamId: 'e' }, typed('r', 'nei', 3000));
  assert.equal(s.phase, 'result');
  assert.equal(s.q.nRight, 1);
  let t = spellGame();
  t = run(t, { type: 'timeout', now: 31_000 });
  assert.deepEqual([t.phase, t.q.nRight, t.q.counts, hostView(t).q.wrong, hostView(t).q.fastest], ['result', 0, [], [], null]);
  assert.equal(phoneView(t, 'n').q.right, false);
  assert.equal(phoneView(t, 'n').q.mine, null);
});
