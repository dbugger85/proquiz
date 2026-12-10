// The parts of a Quick quiz player's screen that more than one page draws: the coloured answer buttons, the chips
// that show an answer, and the "the right answer was" block. The phone in a game (phone.js) uses them, and so does
// the page where a quiz is played alone (/play). Nothing here knows about the server: every function takes the
// question `q` as the player's view has it (`view.q` from quickPhoneView() in lib/quick.js: `type`, `n`, and when
// the texts are shown `options`; from the result on also `correct` and `mine`), and choiceButtons() gets a
// callback for the answer.
import { SHAPES, OPTION_COLORS } from '/lib/game.js';
import { t } from './i18n.js';
import { h, shapeSvg, optionStyle, longWord } from './ui.js';

// The text of option `i`, or null when this screen doesn't get the texts.
export const optionText = (q, i) => q?.options?.[i] ?? null;

// Puts the ticks or numbers from `draft` on the tiles, and lets Submit go once the answer is complete.
function showPicks(q, draft, grid, bar) {
  [...grid.children].forEach((b, i) => {
    const k = draft.picks.indexOf(i);
    b.classList.toggle('ticked', k >= 0);
    b.setAttribute('aria-pressed', k >= 0 ? 'true' : 'false');
    b.querySelector('.pick-badge').textContent = k < 0 ? '' : q.type === 'order' ? String(k + 1) : '✓';
  });
  const complete = q.type === 'order' ? draft.picks.length === q.n : draft.picks.length > 0;
  bar.querySelector('#submit-answers').disabled = !complete || draft.sent;
  const clear = bar.querySelector('#clear-picks');
  if (clear) clear.disabled = draft.picks.length === 0 || draft.sent;
}

// The answer buttons (and, for the kinds with a Submit button, the bar under them), as a list of elements.
// Three kinds of question (`q.type`): 'choice' (press one shape and it's sent), 'multi' (tick every right one,
// then Submit) and 'order' (tap the shapes in order, each gets its number, then Submit; tapping a numbered one
// takes its number and every later one away).
//
// `draft` is the page's own `{ picks: [], sent: false }` for the question showing: the ticks (or the tap order)
// live in it, so drawing the buttons again doesn't lose them. The page makes a new one for each question.
// `onAnswer(e, payload)` is called once with the press event and `{ option }`, `{ options }` or `{ order }`; when
// it returns false the answer did not go (no connection, say) and the player may press again. After an answer
// that went, `draft.sent` is true and the buttons do nothing more.
export function choiceButtons({ q, draft, onAnswer }) {
  const picking = q.type === 'multi' || q.type === 'order';
  const send = (e, payload) => {
    if (draft.sent || onAnswer(e, payload) === false) return false;
    draft.sent = true;
    return true;
  };
  const answer = (e, option) => {
    e.preventDefault();
    if (!send(e, { option })) return;
    for (const b of grid.children) b.classList.toggle(b === e.currentTarget ? 'chosen' : 'faded', true);
  };
  const togglePick = (i) => {
    if (draft.sent) return;
    const k = draft.picks.indexOf(i);
    if (k < 0) draft.picks = [...draft.picks, i];
    else draft.picks = q.type === 'order' ? draft.picks.slice(0, k) : draft.picks.filter((p) => p !== i);
    navigator.vibrate?.(15);
    showPicks(q, draft, grid, bar);
  };
  const grid = h(
    'div',
    { class: `choices n${q.n}${q.options ? ' with-text' : ''}${picking ? ' picking' : ''}` },
    Array.from({ length: q.n }, (_, i) =>
      h(
        'button',
        {
          class: 'choice',
          type: 'button',
          style: optionStyle(OPTION_COLORS[i]),
          'aria-label': optionText(q, i) ?? t('quickOption', { n: i + 1 }),
          ...(picking ? { onclick: () => togglePick(i) } : { onpointerdown: (e) => answer(e, i) }),
        },
        picking ? h('span', { class: 'pick-badge', 'aria-hidden': 'true' }) : null,
        shapeSvg(SHAPES[i]),
        optionText(q, i) ? h('span', { class: `choice-text${longWord(optionText(q, i))}`, dir: 'auto' }, optionText(q, i)) : null,
      ),
    ),
  );
  if (!picking) return [grid];
  const submit = (e) => {
    const payload = q.type === 'order' ? { order: draft.picks } : { options: draft.picks };
    if (send(e, payload)) showPicks(q, draft, grid, bar);
  };
  const bar = h(
    'div',
    { class: 'answer-bar' },
    h('p', { class: 'small' }, t(q.type === 'order' ? 'quickOrderHint' : 'quickTickHint')),
    h(
      'div',
      { class: 'answer-bar-btns' },
      q.type === 'order' ? h('button', { class: 'btn btn-quiet', type: 'button', id: 'clear-picks', onclick: () => ((draft.picks = []), showPicks(q, draft, grid, bar)) }, t('quickClear')) : null,
      h('button', { class: 'btn btn-ink', type: 'button', id: 'submit-answers', onpointerdown: submit }, t('quickSubmit')),
    ),
  );
  showPicks(q, draft, grid, bar);
  return [grid, bar];
}

// One option as a coloured chip: its shape (and its text when the screen gets the texts). `n` puts a number in
// front (a place in an order).
export function optionChip(q, i, big = false, n = null) {
  return h(
    'span',
    { class: `opt-chip${big ? ' big' : ''}${n ? ' numbered' : ''}`, style: optionStyle(OPTION_COLORS[i]) },
    n ? h('b', { class: 'chip-n' }, String(n)) : null,
    shapeSvg(SHAPES[i]),
    optionText(q, i) && !big ? h('span', { dir: 'auto' }, optionText(q, i)) : null,
  );
}

// The chips for an answer `a` (`{ option }`, `{ options }` or `{ order }`): ticks as a row, an order as a numbered list.
export const answerChips = (q, a) =>
  q.type === 'order' ? a.order.map((p, k) => optionChip(q, p, false, k + 1)) : q.type === 'multi' ? a.options.map((p) => optionChip(q, p)) : [optionChip(q, a.option)];

// Is my own answer right? (`correct` is the right options, or for "put in order" the right order.)
export function mineRight(q) {
  const rights = [].concat(q?.correct ?? []);
  const m = q?.mine;
  if (!m) return false;
  const same = (list) => Array.isArray(list) && list.length === rights.length && list.every((x, k) => x === rights[k]);
  if (q.type === 'multi') return same(m.options);
  if (q.type === 'order') return same(m.order);
  return rights.includes(m.option);
}

// "The right answer was" with its chips (from the result on, for a player who got it wrong): the right options
// (any of them counts for 'choice'), or for "put in order" the right order as a numbered list.
export function rightWas(q) {
  const rights = [].concat(q?.correct ?? []);
  if (q.type === 'order') return h('div', { class: 'right-was' }, h('span', {}, t('quickRightOrder')), h('div', { class: 'right-chips as-list' }, rights.map((p, k) => optionChip(q, p, false, k + 1))));
  return h('div', { class: 'right-was' }, h('span', {}, t(rights.length > 1 ? 'quickRightWere' : 'quickRightWas')), h('div', { class: 'right-chips' }, rights.map((i) => optionChip(q, i))));
}
