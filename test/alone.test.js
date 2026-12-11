// Playing a Quick quiz alone (lib/alone.js): one player through the ordinary Quick rules, the running score,
// what is left out, the section cards, reading in another language, and who won a challenge.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ME, playable, canPlayAlone, startAlone, stepAlone, aloneView, resultOf, resultOn, aloneMedia, compare, challengeFits } from '../lib/alone.js';
import { pointsFor } from '../lib/game.js';
import { textOnly } from '../lib/sharelink.js';
import { validateSet } from '../lib/validate.js';

const load = (name) => JSON.parse(readFileSync(new URL(`../sets/${name}.json`, import.meta.url)));

// One section with every kind of question: pick one (10 s), tick all (20 s), put in order (20 s), a double-points
// and a no-points question.
const kinds = () => ({
  v: 1,
  kind: 'quick',
  title: 'Kinds',
  sections: [
    {
      name: 'All',
      questions: [
        { question: 'pick', options: ['a', 'b', 'c', 'd'], correct: 1, seconds: 10 },
        { question: 'tick', type: 'multi', options: ['a', 'b', 'c', 'd'], correct: [0, 2] },
        { question: 'order', type: 'order', options: ['first', 'second', 'third', 'fourth'] },
        { question: 'double', options: ['yes', 'no'], correct: 0, points: 2000, seconds: 10 },
        { question: 'free', options: ['yes', 'no'], correct: 1, points: 0, seconds: 10 },
      ],
    },
  ],
});
// Three sections (2, 1 and 1 questions); Norwegian with English translations.
const parts = () => ({
  v: 1,
  kind: 'quick',
  title: 'Deler',
  lang: 'no',
  languages: ['en'],
  sections: [
    {
      name: 'En',
      translations: { en: { name: 'One' } },
      questions: [
        { question: 'Hva?', options: ['ja', 'nei'], correct: 0, translations: { en: { question: 'What?', options: ['yes', 'no'] } } },
        { question: 'Hvem?', options: ['hun', 'han'], correct: 1 },
      ],
    },
    { name: 'To', questions: [{ question: 'Rekkefølge', type: 'order', options: ['en', 'to', 'tre'], translations: { en: { question: 'Order', options: ['one', 'two', 'three'] } } }] },
    { name: 'Tre', questions: [{ question: 'Sist', options: ['a', 'b'], correct: 0 }] },
  ],
});

const steps = (state, ...actions) => actions.reduce(stepAlone, state);
// From "get ready" (shown at `at`) to the answers being open: the 4 seconds of reading have passed.
const open = (state, at) => stepAlone(state, { type: 'timeout', now: at + 4000 });
// The answer that is right for the question showing (read from the game, as the host would see it).
function rightAnswer(state) {
  const q = state.game.q;
  if (q.type === 'multi') return { options: q.correct };
  if (q.type === 'order') return { order: q.correct };
  if (['anagram', 'gaps', 'spell'].includes(q.type)) return { text: state.game.set.sections[state.game.pos.s].questions[state.game.pos.i].answer }; // a word to spell
  return { option: q.correct[0] };
}

test('the fixtures are valid quizzes', () => {
  assert.deepEqual(validateSet(kinds()), []);
  assert.deepEqual(validateSet(parts()), []);
});

test('a whole quiz with all three kinds of question: points as in a real game, and the count of right answers', () => {
  let s = startAlone(kinds(), { now: 1000, seed: 7 });
  assert.deepEqual({ right: s.right, of: s.of, played: s.played }, { right: 0, of: 5, played: 0 });
  assert.equal(s.game.teams.length, 1);
  assert.equal(s.game.settings.quickStreak, false);
  assert.equal(s.game.settings.quickReactions, false);
  assert.equal(s.game.settings.quickPhoneText, true);

  // One section: straight to "get ready" for the first question, which opens by itself after 4 seconds.
  let v = aloneView(s);
  assert.equal(v.status, 'ready');
  assert.equal(v.q.question, 'pick');
  assert.equal(v.q.options, undefined);
  assert.equal(v.deadline, 5000);
  assert.equal(stepAlone(s, { type: 'timeout', now: 4999 }), s, 'not yet');
  assert.equal(stepAlone(s, { type: 'next', now: 2000 }), s, 'nothing is skipped');
  s = open(s, 1000);
  v = aloneView(s);
  assert.equal(v.status, 'answer');
  assert.deepEqual(v.q.options, ['a', 'b', 'c', 'd']);
  assert.equal(v.deadline, 15000);

  // Pick one, right, after 2 of 10 seconds: the question closes at once.
  s = stepAlone(s, { type: 'answer', option: 1, now: 7000 });
  v = aloneView(s);
  assert.equal(v.status, 'result');
  assert.deepEqual(v.q.correct, [1]);
  assert.deepEqual(v.q.mine, { option: 1 });
  assert.equal(v.q.gained, pointsFor(2000, 10, 1000));
  assert.equal(v.q.gained, 900);
  assert.deepEqual({ right: v.right, of: v.of, played: v.played, score: v.score, over: v.over }, { right: 1, of: 5, played: 1, score: 900, over: false });
  assert.equal(s.game.deadline, null);
  assert.equal(stepAlone(s, { type: 'answer', option: 0, now: 7100 }), s, 'one answer only');

  // Next: past the top 5, straight to the next question.
  s = stepAlone(s, { type: 'next', now: 10000 });
  assert.equal(aloneView(s).status, 'ready');
  assert.equal(aloneView(s).q.question, 'tick');
  s = open(s, 10000);
  // Tick all, but only one of the two: wrong, no points.
  s = stepAlone(s, { type: 'answer', options: [0], now: 15000 });
  v = aloneView(s);
  assert.equal(v.status, 'result');
  assert.deepEqual(v.q.correct, [0, 2]);
  assert.equal(v.q.gained, 0);
  assert.deepEqual({ right: v.right, played: v.played, score: v.score }, { right: 1, played: 2, score: 900 });

  // Put in order: shuffled (never the written order), and the whole order right after 5 of 20 seconds.
  s = open(stepAlone(s, { type: 'next', now: 20000 }), 20000);
  v = aloneView(s);
  assert.equal(v.q.type, 'order');
  assert.notDeepEqual(v.q.options, ['first', 'second', 'third', 'fourth']);
  assert.deepEqual([...v.q.options].sort(), ['first', 'fourth', 'second', 'third']);
  const order = ['first', 'second', 'third', 'fourth'].map((text) => v.q.options.indexOf(text));
  s = stepAlone(s, { type: 'answer', order, now: 29000 });
  v = aloneView(s);
  assert.deepEqual(v.q.correct, order);
  assert.equal(v.q.gained, pointsFor(5000, 20, 1000));
  assert.deepEqual({ right: v.right, played: v.played, score: v.score }, { right: 2, played: 3, score: 900 + 875 });

  // Double points, at once: 2000.
  s = open(stepAlone(s, { type: 'next', now: 30000 }), 30000);
  s = stepAlone(s, { type: 'answer', option: 0, now: 34000 });
  assert.equal(aloneView(s).q.gained, 2000);
  assert.equal(aloneView(s).q.gained, pointsFor(0, 10, 2000));

  // No points: a right answer counts as right, but gives nothing.
  s = open(stepAlone(s, { type: 'next', now: 40000 }), 40000);
  s = stepAlone(s, { type: 'answer', option: 1, now: 45000 });
  v = aloneView(s);
  assert.equal(v.q.points, 0);
  assert.equal(v.q.gained, 0);
  assert.deepEqual({ right: v.right, played: v.played, score: v.score, over: v.over }, { right: 4, played: 5, score: 3775, over: false });
  assert.deepEqual(resultOf(s), { right: 4, of: 5, points: 3775 });

  // The last result goes to the end, and the score stays.
  s = stepAlone(s, { type: 'next', now: 50000 });
  v = aloneView(s);
  assert.equal(v.status, 'over');
  assert.equal(v.over, true);
  assert.equal(v.q, null);
  assert.deepEqual(resultOf(s), { right: 4, of: 5, points: 3775 });
  for (const type of ['next', 'timeout', 'answer']) assert.equal(stepAlone(s, { type, option: 0, now: 60000 }), s, type);
});

test('every question answered right, by the rules of a real game, on the sample quizzes', () => {
  for (const name of ['quick-sample', 'lynquiz']) {
    const { set, left } = textOnly(load(name));
    let s = startAlone(set, { left, now: 0 });
    assert.equal(s.of, 16 - left.length, name); // 15 to pick and one anagram
    let now = 0;
    let points = 0;
    for (let guard = 0; guard < 100 && s.game.phase !== 'over'; guard++) {
      if (s.game.phase === 'section' || s.game.phase === 'result') s = stepAlone(s, { type: 'next', now });
      else if (s.game.phase === 'ready') s = stepAlone(s, { type: 'timeout', now: (now += 4000) });
      else {
        s = stepAlone(s, { type: 'answer', ...rightAnswer(s), now });
        points += s.game.q.points; // answered the moment the answers opened: the full points
      }
    }
    assert.deepEqual(resultOf(s), { right: s.of, of: s.of, points }, name);
    assert.equal(s.played, s.of);
  }
});

test('the clock running out: too slow, no points, and the question still counts as played', () => {
  let s = open(startAlone(kinds(), { now: 0 }), 0);
  assert.equal(stepAlone(s, { type: 'timeout', now: 13999 }), s);
  s = stepAlone(s, { type: 'timeout', now: 14000 });
  const v = aloneView(s);
  assert.equal(v.status, 'result');
  assert.equal(v.q.mine, null, 'no answer: the page says "too slow"');
  assert.equal(v.q.gained, 0);
  assert.deepEqual(v.q.correct, [1]);
  assert.deepEqual({ right: v.right, played: v.played, score: v.score }, { right: 0, played: 1, score: 0 });
  // An answer at the last moment still counts, with half the points.
  let late = open(startAlone(kinds(), { now: 0 }), 0);
  late = stepAlone(late, { type: 'answer', option: 1, now: 14000 });
  assert.equal(aloneView(late).q.gained, 500);
  assert.equal(late.right, 1);
});

test('questions that lost a picture or clip are left out, and so are sections that became empty', () => {
  const set = parts();
  const before = JSON.stringify(set);
  assert.deepEqual(playable(set).of, 4);
  assert.equal(playable(set).set.sections.length, 3);
  const cut = playable(set, [{ s: 0, i: 0 }, { s: 1, i: 0 }]);
  assert.equal(cut.of, 2);
  assert.deepEqual(cut.set.sections.map((sec) => [sec.name, sec.questions.map((q) => q.question)]), [['En', ['Hvem?']], ['Tre', ['Sist']]]);
  assert.equal(cut.set.title, 'Deler');
  assert.equal(JSON.stringify(set), before, 'the quiz itself is not changed');
  assert.equal(playable(set, [{ s: 9, i: 9 }, null, 'x']).of, 4, 'entries that point nowhere change nothing');
  assert.equal(playable(null).of, 0);

  let s = startAlone(set, { left: [{ s: 0, i: 0 }, { s: 1, i: 0 }], now: 0 });
  assert.equal(s.of, 2);
  assert.equal(aloneView(s).sections.length, 2);
  s = open(stepAlone(s, { type: 'next', now: 0 }), 0);
  assert.equal(aloneView(s).q.question, 'Hvem?');

  // Straight from a quiz with pictures: textOnly() gives the list.
  const pics = kinds();
  pics.sections[0].questions[0].image = 'a.png';
  pics.sections[0].questions[2].audio = 'b.mp3';
  const { set: text, left } = textOnly(pics);
  assert.equal(playable(text, left).of, 3);
  assert.deepEqual(playable(text, left).set.sections[0].questions.map((q) => q.question), ['tick', 'double', 'free']);
});

test('canPlayAlone: a Quick quiz without problems and with something to play', () => {
  assert.equal(canPlayAlone(kinds()), true);
  assert.equal(canPlayAlone(parts(), [{ s: 0, i: 0 }]), true);
  assert.equal(canPlayAlone(load('sample')), false, 'a board quiz');
  assert.equal(canPlayAlone(null), false);
  assert.equal(canPlayAlone({ v: 1, kind: 'quick', title: 'Empty', sections: [] }), false);
  const broken = kinds();
  delete broken.sections[0].questions[0].correct;
  assert.equal(canPlayAlone(broken), false, 'a question without a right answer');
  const one = { v: 1, kind: 'quick', title: 'One', sections: [{ name: 'A', questions: [{ question: 'q', options: ['a', 'b'], correct: 0 }] }] };
  assert.equal(canPlayAlone(one), true);
  assert.equal(canPlayAlone(one, [{ s: 0, i: 0 }]), false, 'nothing left to play');
  assert.equal(startAlone(one, { left: [{ s: 0, i: 0 }] }), null);
  assert.equal(startAlone(load('sample')), null);
});

test('the section card shows only when there are several sections', () => {
  assert.equal(aloneView(startAlone(kinds(), { now: 0 })).status, 'ready');

  let s = startAlone(parts(), { now: 0 });
  let v = aloneView(s);
  assert.equal(v.status, 'section');
  assert.deepEqual(v.pos, { s: 0, i: 0 });
  assert.deepEqual(v.sections, [{ name: 'En', n: 2 }, { name: 'To', n: 1 }, { name: 'Tre', n: 1 }]);
  assert.equal(stepAlone(s, { type: 'timeout', now: 99999 }), s, 'the card waits for Next');
  s = stepAlone(s, { type: 'next', now: 0 });
  assert.equal(aloneView(s).status, 'ready');
  s = steps(s, { type: 'timeout', now: 4000 }, { type: 'answer', option: 0, now: 5000 }, { type: 'next', now: 6000 });
  assert.equal(aloneView(s).status, 'ready', 'the next question of the same section');
  s = steps(s, { type: 'timeout', now: 10000 }, { type: 'answer', option: 0, now: 11000 }, { type: 'next', now: 12000 });
  v = aloneView(s);
  assert.equal(v.status, 'section', 'the next section starts with its card');
  assert.deepEqual(v.pos, { s: 1, i: 0 });
  assert.deepEqual({ right: v.right, played: v.played }, { right: 1, played: 2 });
  s = steps(s, { type: 'next', now: 13000 }, { type: 'timeout', now: 17000 }, { type: 'timeout', now: 37000 }, { type: 'next', now: 38000 });
  assert.equal(aloneView(s).status, 'section');
  s = steps(s, { type: 'next', now: 39000 }, { type: 'timeout', now: 43000 }, { type: 'answer', option: 0, now: 44000 }, { type: 'next', now: 45000 });
  assert.equal(aloneView(s).over, true);
  assert.equal(s.right, 2);
  assert.equal(s.played, 4);
});

test('a player who reads the quiz in another language gets the translated texts', () => {
  let s = startAlone(parts(), { lang: 'en', now: 0 });
  let v = aloneView(s);
  assert.equal(v.textLang, 'en');
  assert.deepEqual(v.sections.map((sec) => sec.name), ['One', 'To', 'Tre']);
  s = steps(s, { type: 'next', now: 0 }, { type: 'timeout', now: 4000 });
  v = aloneView(s);
  assert.equal(v.q.question, 'What?');
  assert.deepEqual(v.q.options, ['yes', 'no']);
  // A question without a translation falls back to the written text.
  s = steps(s, { type: 'answer', option: 0, now: 5000 }, { type: 'next', now: 6000 });
  assert.equal(aloneView(s).q.question, 'Hvem?');
  // The translated options of a "put in order" question follow the same shuffle.
  s = steps(s, { type: 'timeout', now: 10000 }, { type: 'answer', option: 1, now: 11000 }, { type: 'next', now: 12000 }, { type: 'next', now: 13000 }, { type: 'timeout', now: 17000 });
  v = aloneView(s);
  assert.equal(v.q.question, 'Order');
  assert.deepEqual(v.q.options, s.game.q.order.map((k) => ['one', 'two', 'three'][k]));

  // The main language, a language the quiz doesn't have, and none at all: the written texts.
  for (const lang of ['no', 'de', 'xx', null, undefined]) {
    const main = steps(startAlone(parts(), { lang, now: 0 }), { type: 'next', now: 0 }, { type: 'timeout', now: 4000 });
    assert.equal(aloneView(main).textLang, null, String(lang));
    assert.equal(aloneView(main).q.question, 'Hva?');
    assert.deepEqual(aloneView(main).q.options, ['ja', 'nei']);
  }
});

test('the same seed gives the same shuffle, so a game can be played again the same way', () => {
  const shown = (seed) => aloneView(steps(startAlone(parts(), { left: [{ s: 0, i: 0 }, { s: 0, i: 1 }], seed, now: 0 }), { type: 'next', now: 0 }, { type: 'timeout', now: 4000 })).q.options;
  assert.deepEqual(shown(5), shown(5));
  assert.equal(new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => shown(seed).join())).size > 1, true, 'and other seeds give other shuffles');
});

test('compare: right answers first, then points; challengeFits: only the same number of questions', () => {
  const r = (right, points) => ({ right, of: 15, points });
  assert.equal(compare(r(12, 9000), r(11, 14000)), 'won', 'more right answers beat more points');
  assert.equal(compare(r(11, 14000), r(12, 9000)), 'lost');
  assert.equal(compare(r(12, 9100), r(12, 9000)), 'won', 'the tie-break');
  assert.equal(compare(r(12, 9000), r(12, 9100)), 'lost');
  assert.equal(compare(r(12, 9000), r(12, 9000)), 'draw');
  assert.equal(compare(r(0, 0), r(0, 0)), 'draw');

  const challenge = { name: 'Kari', right: 12, of: 15, points: 9000 };
  assert.equal(challengeFits(challenge, 15), true);
  assert.equal(challengeFits(challenge, 14), false);
  assert.equal(challengeFits(null, 15), false);
  assert.equal(challengeFits(undefined, 15), false);
});

test('the view never has the right answer before the result, and never the game itself', () => {
  let s = startAlone(kinds(), { now: 0, seed: 3 });
  let now = 0;
  const seen = [];
  for (let guard = 0; guard < 100 && s.game.phase !== 'over'; guard++) {
    const v = aloneView(s);
    if (v.status === 'ready') now += 4000;
    seen.push(v.status);
    const text = JSON.stringify(v);
    assert.doesNotMatch(text, /"history"|"set"|"rng"/, v.status);
    if (v.q) assert.equal('order' in v.q, false, 'never the shuffle itself');
    if (v.status === 'ready') {
      assert.equal('correct' in v.q, false);
      assert.equal('options' in v.q, false, 'no answers while reading');
    }
    if (v.status === 'answer') {
      assert.equal('correct' in v.q, false);
      assert.equal('gained' in v.q, false);
      assert.ok(Array.isArray(v.q.options));
    }
    if (v.status === 'result') assert.ok(Array.isArray(v.q.correct));
    assert.equal(s.game.history.length, 0, 'nothing to undo');
    s = stepAlone(s, v.status === 'ready' ? { type: 'timeout', now } : v.status === 'answer' ? { type: 'answer', ...rightAnswer(s), now } : { type: 'next', now });
  }
  assert.deepEqual(seen, Array.from({ length: 5 }, () => ['ready', 'answer', 'result']).flat());
  assert.equal(ME, 'me');
  assert.equal(aloneView(s).you.id, ME);
});

test('stepAlone never changes the state passed in, and ignores what it does not know', () => {
  const s = open(startAlone(kinds(), { now: 0 }), 0);
  const before = JSON.stringify(s);
  const after = stepAlone(s, { type: 'answer', option: 1, now: 5000 });
  assert.notEqual(after, s);
  assert.equal(JSON.stringify(s), before);
  for (const action of [{ type: 'skip', now: 1 }, { type: 'undo' }, { type: 'restart' }, {}, null, { type: 'answer', option: 9, now: 5000 }, { type: 'answer', options: [0], now: 5000 }]) assert.equal(stepAlone(s, action), s, JSON.stringify(action));
});

// ----- one of your own quizzes, played with its pictures and clips (the page's local mode) -----

// Two sections; a picture question, a slowly appearing picture and a clip among the plain ones.
const media = () => ({
  v: 1,
  kind: 'quick',
  title: 'Media',
  cover: 'cover.png',
  sections: [
    {
      name: 'One',
      questions: [
        { question: 'plain 1', options: ['a', 'b'], correct: 0, seconds: 10 },
        { question: 'picture', options: ['a', 'b'], correct: 0, seconds: 10, image: 'pic.png' },
        { question: 'unveil', options: ['a', 'b'], correct: 0, seconds: 10, image: 'slow.png', unveil: 30, unveilStyle: 'blur' },
      ],
    },
    {
      name: 'Two',
      questions: [
        { question: 'clip', options: ['a', 'b'], correct: 0, seconds: 10, audio: 'song.mp3', audioStart: 2, audioLength: 5 },
        { question: 'plain 2', options: ['a', 'b'], correct: 0, seconds: 10 },
      ],
    },
  ],
});
// Plays the question showing ("get ready" at `at`): answers right or wrong one second after the answers open.
function playOne(state, at, right) {
  state = open(state, at);
  const a = rightAnswer(state);
  return stepAlone(state, { type: 'answer', ...(right ? a : { option: a.option === 0 ? 1 : 0 }), now: at + 5000 });
}
// A whole game of media(): `rights` says which of the five questions are answered right.
function playMedia(rights) {
  let state = startAlone(media(), { now: 0 });
  let at = 0;
  state = stepAlone(state, { type: 'next', now: at }); // the first section's card
  for (let n = 0; n < 5; n++) {
    assert.equal(state.game.phase, 'ready');
    state = playOne(state, at, rights[n]);
    at += 10_000;
    state = stepAlone(state, { type: 'next', now: at });
    if (state.game.phase === 'section') state = stepAlone(state, { type: 'next', now: at });
  }
  assert.equal(state.game.phase, 'over');
  return state;
}

test('every question that got its result is kept with where it sits, whether it was right, and its points', () => {
  const state = playMedia([true, false, true, true, false]);
  assert.deepEqual(
    state.marks.map(({ s, i, right }) => ({ s, i, right })),
    [
      { s: 0, i: 0, right: true },
      { s: 0, i: 1, right: false },
      { s: 0, i: 2, right: true },
      { s: 1, i: 0, right: true },
      { s: 1, i: 1, right: false },
    ],
  );
  const one = pointsFor(1000, 10, 1000);
  assert.deepEqual(state.marks.map((m) => m.points), [one, 0, one, one, 0]);
  assert.equal(state.marks.reduce((n, m) => n + m.points, 0), resultOf(state).points);
  assert.deepEqual(resultOf(state), { right: 3, of: 5, points: 3 * one });
  // Nothing left out: the same as the whole score.
  assert.deepEqual(resultOn(state), resultOf(state));
  assert.deepEqual(resultOn(state, []), resultOf(state));
});

test('a challenge from a game with pictures carries the score on only the questions that survive in the link', () => {
  const state = playMedia([true, true, true, true, false]);
  const { left } = textOnly(media());
  assert.deepEqual(left, [{ s: 0, i: 1 }, { s: 0, i: 2 }, { s: 1, i: 0 }]);
  const sub = resultOn(state, left);
  assert.deepEqual(sub, { right: 1, of: 2, points: pointsFor(1000, 10, 1000) });
  // The friend opens the text-only link: the same two questions, so the challenge fits and the scores compare.
  const friendOf = playable(textOnly(media()).set, left).of;
  assert.equal(friendOf, 2);
  assert.equal(challengeFits({ name: '', ...sub }, friendOf), true);
  assert.equal(challengeFits({ name: '', ...resultOf(state) }, friendOf), false);
  let friend = startAlone(textOnly(media()).set, { left, now: 0 });
  friend = stepAlone(friend, { type: 'next', now: 0 });
  friend = playOne(friend, 0, true);
  friend = steps(friend, { type: 'next', now: 10_000 }, { type: 'next', now: 10_000 });
  friend = playOne(friend, 10_000, true);
  friend = stepAlone(friend, { type: 'next', now: 20_000 });
  assert.equal(friend.game.phase, 'over');
  assert.deepEqual(friend.marks.map(({ s, i }) => ({ s, i })), [{ s: 0, i: 0 }, { s: 1, i: 1 }]); // where they sit in the quiz the link has
  assert.equal(compare(resultOf(friend), sub), 'won');
  // Part-way through, only the questions played so far count, and `of` is still the whole subset.
  let half = startAlone(media(), { now: 0 });
  half = playOne(stepAlone(half, { type: 'next', now: 0 }), 0, true);
  assert.deepEqual(resultOn(half, left), { right: 1, of: 2, points: pointsFor(1000, 10, 1000) });
  // Every question needs a file: nothing survives.
  assert.equal(resultOn(state, state.at.flat()).of, 0);
});

test('playable() says where each question sits in the quiz it came from', () => {
  const { at, of } = playable(media(), [{ s: 0, i: 0 }, { s: 1, i: 0 }, { s: 1, i: 1 }]);
  assert.equal(of, 2);
  assert.deepEqual(at, [[{ s: 0, i: 1 }, { s: 0, i: 2 }]]);
  assert.deepEqual(playable(media()).at.map((sec) => sec.length), [3, 2]);
});

test('the picture, the slowly appearing picture and the clip follow the question as on the TV', () => {
  let state = startAlone(media(), { now: 0 });
  assert.deepEqual(aloneMedia(state), { key: null, image: null, unveil: null, clip: null, media: null, credit: null, clipCredit: null }); // a section card
  state = stepAlone(state, { type: 'next', now: 0 });
  assert.equal(aloneMedia(state).image, null); // a plain question
  assert.equal(aloneMedia(state).key, '0-0');
  state = stepAlone(playOne(state, 0, true), { type: 'next', now: 10_000 });
  // A picture: there from "get ready", no unveil.
  assert.equal(aloneMedia(state).image, 'pic.png');
  assert.equal(aloneMedia(state).unveil, null);
  state = stepAlone(playOne(state, 10_000, true), { type: 'next', now: 20_000 });
  // A slowly appearing picture: waits through "get ready", runs with the answers open (cut to the question's 10 s),
  // complete at the result.
  let m = aloneMedia(state);
  assert.equal(m.image, 'slow.png');
  assert.deepEqual(m.unveil, { ms: 10_000, done: 0, since: null, style: 'blur' });
  state = open(state, 20_000);
  assert.equal(aloneMedia(state).unveil.since, 24_000);
  state = stepAlone(state, { type: 'answer', ...rightAnswer(state), now: 26_000 });
  m = aloneMedia(state);
  assert.equal(m.unveil.done, m.unveil.ms);
  assert.equal(m.image, 'slow.png');
  state = steps(state, { type: 'next', now: 30_000 }, { type: 'next', now: 30_000 });
  // A clip: plays from "get ready" and through the answers, stops at the result.
  m = aloneMedia(state);
  assert.deepEqual(m.clip, { file: 'song.mp3', start: 2, length: 5 });
  assert.equal(m.media.playing, true);
  state = open(state, 30_000);
  assert.equal(aloneMedia(state).media.playing, true);
  state = stepAlone(state, { type: 'answer', ...rightAnswer(state), now: 36_000 });
  assert.equal(aloneMedia(state).media.playing, false);
  // The player's own view still has no file names.
  assert.doesNotMatch(JSON.stringify(aloneView(state)), /song\.mp3|pic\.png|slow\.png|cover\.png/);
});

// ----- spelling questions -----

const spelling = () => ({
  v: 1,
  kind: 'quick',
  title: 'Stavelek',
  lang: 'no',
  languages: ['en'],
  sections: [
    {
      name: 'Ord',
      questions: [
        { question: 'Et krydder', type: 'anagram', answer: 'Kardemomme', translations: { en: { question: 'A spice', answer: 'Cardamom' } } },
        { question: 'Et bær', type: 'gaps', answer: 'Blåbær', accept: ['blaabaer'] },
        { question: 'En by', type: 'spell', answer: 'New York', seconds: 10 },
        { question: 'Vanlig', options: ['a', 'b'], correct: 0, seconds: 10 },
      ],
    },
  ],
});

test('spelling questions played alone: a typed word is the answer, and the word only comes with the result', () => {
  assert.ok(canPlayAlone(spelling()));
  const words = ['KARDEMOMME', 'CARDAMOM', 'BLÅBÆR', 'BLAABAER', 'NEW YORK', 'NEWYORK'];
  const leaks = (v) => words.filter((w) => JSON.stringify(v).toUpperCase().includes(w));
  let s = startAlone(spelling(), { now: 0, seed: 5 });
  assert.equal(aloneView(s).q.type, 'anagram');
  assert.deepEqual(leaks(aloneView(s)), []);
  s = open(s, 0);
  let v = aloneView(s);
  assert.deepEqual([v.status, v.q.question, v.q.seconds, v.q.slots, v.q.options, v.q.n], ['answer', 'Et krydder', 30, Array(10).fill(null), [], 0]);
  assert.deepEqual([...v.q.letters].sort(), [...'KARDEMOMME'].sort());
  assert.deepEqual(leaks(v), []);
  assert.equal('answer' in v.q, false);
  // Nothing typed, or the shape of another kind, is no answer; a word is, and the question closes at once.
  assert.equal(stepAlone(s, { type: 'answer', text: '  ', now: 5000 }), s);
  assert.equal(stepAlone(s, { type: 'answer', option: 0, now: 5000 }), s);
  s = stepAlone(s, { type: 'answer', text: 'karde momme', now: 4000 });
  v = aloneView(s);
  assert.deepEqual([v.status, v.q.right, v.q.mine, v.q.answer, v.right, v.played, v.score], ['result', true, { text: 'karde momme' }, 'Kardemomme', 1, 1, 1000]);
  // Missing letters: the given letters and the row make the word; another spelling that counts.
  s = open(stepAlone(s, { type: 'next', now: 6000 }), 6000);
  v = aloneView(s);
  assert.equal(v.q.type, 'gaps');
  assert.deepEqual([...v.q.slots.filter(Boolean), ...v.q.letters].sort(), [...'BLÅBÆR'].sort());
  assert.deepEqual(leaks(v), []);
  s = stepAlone(s, { type: 'answer', text: 'BLAABAER', now: 10_000 + 15_000 });
  assert.deepEqual([aloneView(s).q.right, aloneView(s).right, aloneView(s).score], [true, 2, 1000 + pointsFor(15_000, 30, 1000)]);
  // Type the answer: nothing is given. A wrong word scores nothing.
  s = open(stepAlone(s, { type: 'next', now: 30_000 }), 30_000);
  v = aloneView(s);
  assert.deepEqual([v.q.type, 'slots' in v.q, 'letters' in v.q, v.q.seconds], ['spell', false, false, 10]);
  assert.deepEqual(leaks(v), []);
  s = stepAlone(s, { type: 'answer', text: 'Boston', now: 35_000 });
  v = aloneView(s);
  assert.deepEqual([v.q.right, v.q.mine, v.q.answer, v.q.gained, v.right, v.played], [false, { text: 'Boston' }, 'New York', 0, 2, 3]);
  // The ordinary question after it, and the end.
  s = open(stepAlone(s, { type: 'next', now: 40_000 }), 40_000);
  s = stepAlone(s, { type: 'answer', option: 0, now: 44_000 });
  s = stepAlone(s, { type: 'next', now: 50_000 });
  assert.equal(aloneView(s).over, true);
  assert.deepEqual([resultOf(s).right, resultOf(s).of], [3, 4]);
  assert.deepEqual(s.marks.map((m) => m.right), [true, true, false, true]);
});

test('spelling questions played alone: the same seed gives the same letters, and another language its own word', () => {
  const lettersAt = (opts) => aloneView(open(startAlone(spelling(), { now: 0, ...opts }), 0)).q.letters.join('');
  assert.equal(lettersAt({ seed: 3 }), lettersAt({ seed: 3 }));
  assert.ok(new Set(Array.from({ length: 20 }, (_, seed) => lettersAt({ seed }))).size > 10);
  let s = open(startAlone(spelling(), { now: 0, seed: 3, lang: 'en' }), 0);
  const v = aloneView(s);
  assert.deepEqual([v.q.question, v.q.slots.length], ['A spice', 8]);
  assert.deepEqual([...v.q.letters].sort(), [...'CARDAMOM'].sort());
  s = stepAlone(s, { type: 'answer', text: 'cardamom', now: 5000 });
  assert.deepEqual([aloneView(s).q.right, aloneView(s).q.answer], [true, 'Cardamom']);
  // The time running out on a spelling question: wrong, nothing typed.
  let t = open(startAlone(spelling(), { now: 0 }), 0);
  t = stepAlone(t, { type: 'timeout', now: 4000 + 30_000 });
  assert.deepEqual([aloneView(t).status, aloneView(t).q.right, aloneView(t).q.mine, aloneView(t).q.answer], ['result', false, null, 'Kardemomme']);
});
