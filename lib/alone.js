// Playing a Quick quiz alone (the /play page), and challenging a friend with the score. No room, no host and no
// TV: the ordinary Quick rules (lib/quick.js, through apply() in game.js) run with one player in the browser, so
// the question kinds, the shuffle, the clock and the points are the same as in a real game.
//
// Pure, like the rules: no DOM and no Date.now(). The page passes the time as `now` with every step, and sends
// { type: 'timeout', now } when `game.deadline` has passed.
//
//   state = { game, right, of, played, at, marks }
//                                           game   the ordinary game state (one player, id ME)
//                                           right  questions answered right so far
//                                           of     questions in this game (the playable ones)
//                                           played questions that have got their result so far
//                                           at     where each played question sits in the quiz as it was given:
//                                                  at[s][i] = { s, i } (the indexes `left` uses)
//                                           marks  one entry per question that has got its result:
//                                                  { s, i, right, points } (s and i as in `at`)
//
// The quiz usually comes out of a quiz link (lib/sharelink.js), which has no pictures or clips: `left` lists the
// questions that needed one ({ s, i }), and they are left out here. Both players of a challenge play the same link,
// so they get the same questions.
//
// One of your own quizzes played on the device it is saved on (the page's "local" mode) is played whole, with its
// pictures and clips: aloneMedia() says what to show and play. A challenge sent from such a game is still a
// text-only link, so the friend plays fewer questions: resultOn(state, left) is the score on only those.

import { apply, newGame, COLORS } from './game.js';
import { quickPhoneView, quickDisplayView, isRightAnswer } from './quick.js';
import { validateSet, modeOf } from './validate.js';
import { languagesOf } from './languages.js';

export const ME = 'me'; // the one player's id

const list = (x) => (Array.isArray(x) ? x : []);

const keyOf = (x) => `${x?.s}-${x?.i}`;

// The quiz as it is played alone: { set, of, at }. `set` is a copy without the questions listed in `left` and
// without the sections that became empty; `of` is how many questions are left; `at[s][i]` is where the copy's
// question s, i sits in the quiz passed in ({ s, i }). The quiz passed in is never changed.
export function playable(set, left = []) {
  const gone = new Set(list(left).map(keyOf));
  const kept = list(set?.sections)
    .map((sec, s) => ({ sec, at: list(sec?.questions).map((_, i) => ({ s, i })).filter((x) => !gone.has(keyOf(x))) }))
    .filter((x) => x.at.length > 0);
  const sections = kept.map(({ sec, at }) => ({ ...sec, questions: at.map((x) => sec.questions[x.i]) }));
  return { set: { ...set, sections }, of: sections.reduce((n, sec) => n + sec.questions.length, 0), at: kept.map((x) => x.at) };
}

// Can this quiz be played alone? A Quick quiz without problems (validateSet(), as before a real game) and with at
// least one question that doesn't need a picture or a clip.
export function canPlayAlone(set, left = []) {
  if (!set || typeof set !== 'object' || modeOf(set) !== 'quick') return false;
  if (validateSet(set).length > 0) return false;
  return playable(set, left).of > 0;
}

// A new game, started: { game, right: 0, of, played: 0, at, marks: [] }, or null when the quiz can't be played alone. A quiz with
// one section is already on its first question ("get ready", then the answers open by themselves); with several
// it waits on the first section's card for `next`. `lang` is the language to read the quiz in (used when the quiz
// has that translation; else the main language). `seed` decides how "put in order" questions are shuffled.
export function startAlone(set, { left = [], lang = null, seed = 1, now = 0 } = {}) {
  if (!canPlayAlone(set, left)) return null;
  const { set: quiz, of, at } = playable(set, left);
  // No streak bonus (so a score means the same for both players of a challenge), nobody to send reactions to, and
  // the question and answer texts on the "phone", because there is no TV.
  let game = newGame(quiz, { quickStreak: false, quickReactions: false, quickPhoneText: true, quizLanguages: true });
  game = apply(game, { type: 'join', teamId: ME, name: ME, color: COLORS[0], ...(languagesOf(quiz).includes(lang) && { lang }) });
  game = apply(game, { type: 'start', seed });
  if (quiz.sections.length === 1) game = apply(game, { type: 'next', now });
  return { game: forget(game), right: 0, of, played: 0, at, marks: [] };
}

// Nothing can be undone when playing alone, so the snapshots for undo are not kept (the state stays small).
function forget(game) {
  if (game.history.length) game.history = []; // apply() has just made this copy, so it is ours to change
  return game;
}

// One step: returns a new state, or the same one when the action does nothing right now. `action.type` is
//   'answer'  { option | options | order | text, now }  my answer (`text` for a spelling question); with one player the question closes at once
//   'timeout' { now }                            the clock ran out (get ready → the answers; the answers → result)
//   'next'    { now }                            from a section card to its first question; from a result to the
//                                                next question, the next section's card or the end (the top 5 in
//                                                between means nothing with one player and is passed through).
//                                                Does nothing while a question is showing: nothing is skipped.
export function stepAlone(state, action) {
  const before = state.game;
  const now = action?.now;
  let game = before;
  if (action?.type === 'answer') {
    const { option, options, order, text } = action;
    game = apply(before, { type: 'answer', teamId: ME, option, options, order, text, now });
  } else if (action?.type === 'timeout') {
    game = apply(before, { type: 'timeout', now });
  } else if (action?.type === 'next' && (before.phase === 'section' || before.phase === 'result')) {
    game = apply(before, { type: 'next', now });
    if (game.phase === 'ranks') game = apply(game, { type: 'next', now });
  }
  if (game === before) return state;
  const closed = before.phase !== 'result' && game.phase === 'result';
  const right = closed && isRightAnswer(game.q, game.q.answers[ME]);
  // What this question gave, kept per question (for a challenge on only some of them, see resultOn()).
  const mark = closed && { ...state.at[game.pos.s][game.pos.i], right, points: pointsIn(game) - pointsIn(before) };
  return { ...state, game: forget(game), right: state.right + (right ? 1 : 0), played: state.played + (closed ? 1 : 0), marks: mark ? [...state.marks, mark] : state.marks };
}

const pointsIn = (game) => game.teams.find((t) => t.id === ME)?.score ?? 0;
const scoreOf = (state) => pointsIn(state.game);

// What the page draws: the player's phone view from a real game (quickPhoneView: the question from "get ready", the
// answers once they are open, the right answer only from the result), plus the running score: `right`, `of`,
// `played`, `score` (points) and `over`.
export function aloneView(state) {
  return { ...quickPhoneView(state.game, ME), right: state.right, of: state.of, played: state.played, score: scoreOf(state), over: state.game.phase === 'over' };
}

// The score as it goes into a challenge link: { right, of, points }.
export const resultOf = (state) => ({ right: state.right, of: state.of, points: scoreOf(state) });

// The score on only the questions that are not listed in `left` ({ s, i } in the quiz as it was given to
// startAlone()): { right, of, points }, `of` being how many such questions this game has. For a challenge sent from
// a game played with its pictures and clips: the link is text-only, so the friend plays only the questions that
// survive in it, and is measured against the sender's score on the same ones. With nothing in `left` (and the game
// played to its end) this is resultOf().
export function resultOn(state, left = []) {
  const gone = new Set(list(left).map(keyOf));
  const kept = (x) => !gone.has(keyOf(x));
  const marks = state.marks.filter(kept);
  return { right: marks.filter((m) => m.right).length, of: state.at.flat().filter(kept).length, points: marks.reduce((n, m) => n + m.points, 0) };
}

// What goes with the question when the quiz is played with its files (the page's local mode), taken from what the
// TV gets in a real game: { key, image, unveil, clip, media, credit, clipCredit }. `image` is the question's
// picture (a file name) from "get ready" on; `unveil` how far a slowly appearing picture is ({ ms, done, since,
// style }: hidden through "get ready", running while the answers are open, complete from the result); `clip`
// ({ file, start, length? }) and `media` ({ playing, seq }) the sound clip, which starts with the question and stops
// at the result; the credits only come with the result. `key` names the question (null between questions).
export function aloneMedia(state) {
  const v = quickDisplayView(state.game);
  const q = v.q;
  return {
    key: q ? `${v.pos.s}-${v.pos.i}` : null,
    image: q?.image || null,
    unveil: (q?.image && q.unveil) || null,
    clip: q ? v.clip : null,
    media: q ? v.media : null,
    credit: q?.credit ?? null,
    clipCredit: q?.clipCredit ?? null,
  };
}

// My result against the challenger's: 'won', 'lost' or 'draw'. Right answers first, then points.
export function compare(mine, theirs) {
  const diff = mine.right - theirs.right || mine.points - theirs.points;
  return diff > 0 ? 'won' : diff < 0 ? 'lost' : 'draw';
}

// Does a link's challenge belong to this quiz as it is played here? Not when its number of questions differs
// from the playable ones (`of` from playable()): the challenge is then not shown.
export const challengeFits = (challenge, of) => Boolean(challenge) && Number.isInteger(of) && challenge.of === of;
