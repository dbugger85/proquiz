// The parts of a Quick quiz player's screen that more than one page draws: the coloured answer buttons, the chips
// that show an answer, and the "the right answer was" block. The phone in a game (phone.js) uses them, and so does
// the page where a quiz is played alone (/play). Nothing here knows about the server: every function takes the
// question `q` as the player's view has it (`view.q` from quickPhoneView() in lib/quick.js: `type`, `n`, and when
// the texts are shown `options`; from the result on also `correct` and `mine`), and choiceButtons() gets a
// callback for the answer. The spelling kinds ('anagram', 'gaps', 'spell') have no options: letterTiles() and
// typeField() draw them (answerParts() picks the right one), and their `q` is described in quick-quiz.md
// "Spelling questions".
import { SHAPES, OPTION_COLORS } from '/lib/game.js';
import { isSpelling, MAX_TYPED } from '/lib/validate.js';
import { lettersOf } from '/lib/spelling.js';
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

// Is my own answer right? (`correct` is the right options, or for "put in order" the right order. A spelled word
// is judged by the game, which says so in `right`.)
export function mineRight(q) {
  if (isSpelling(q)) return q.right === true;
  const rights = [].concat(q?.correct ?? []);
  const m = q?.mine;
  if (!m) return false;
  const same = (list) => Array.isArray(list) && list.length === rights.length && list.every((x, k) => x === rights[k]);
  if (q.type === 'multi') return same(m.options);
  if (q.type === 'order') return same(m.order);
  return rights.includes(m.option);
}

// "The right answer was" with its chips (from the result on, for a player who got it wrong): the right options
// (any of them counts for 'choice'), or for "put in order" the right order as a numbered list. A spelling question
// shows the word, when this screen gets it (a phone without the question texts does not: null).
export function rightWas(q) {
  if (isSpelling(q)) return q.answer ? h('div', { class: 'right-was' }, h('span', {}, t('quickRightWas')), h('b', { class: 'right-word', dir: 'auto' }, q.answer)) : null;
  const rights = [].concat(q?.correct ?? []);
  if (q.type === 'order') return h('div', { class: 'right-was' }, h('span', {}, t('quickRightOrder')), h('div', { class: 'right-chips as-list' }, rights.map((p, k) => optionChip(q, p, false, k + 1))));
  return h('div', { class: 'right-was' }, h('span', {}, t(rights.length > 1 ? 'quickRightWere' : 'quickRightWas')), h('div', { class: 'right-chips' }, rights.map((i) => optionChip(q, i))));
}

// ----- Spelling questions: letter tiles to tap, or a field to type in -----

// "You wrote: KARDEMOME", from the moment the answer is sent (null for other kinds, and when nothing was sent).
// The text is the player's own, so it only ever goes on the page as text.
export function ownText(q) {
  const text = isSpelling(q) ? q.mine?.text : null;
  return typeof text === 'string' && text ? h('p', { class: 'own-text' }, h('span', {}, t('spellYouWrote')), ' ', h('b', { dir: 'auto' }, text)) : null;
}

// The answer parts for any kind of question: the letter tiles when this screen has the letters, the typing field
// for "type the answer" and for a phone that doesn't get the letters (they are on the TV), else the buttons.
export function answerParts(args) {
  if (!isSpelling(args.q)) return choiceButtons(args);
  return Array.isArray(args.q.slots) && Array.isArray(args.q.letters) ? letterTiles(args) : typeField(args);
}

const PER_ROW = 10; // places of the word in one row; a longer word goes on two
const isGap = (slot) => slot === ' ' || slot === '-';

// An anagram or "missing letters": the word as a row of places (`q.slots`: null = to fill, ' ' or '-' between
// words, any other text = a letter already there), the letters to pick from as tiles (`q.letters`; a tile may be
// more than one character and is never split or re-cased), and Backspace, Clear and Submit.
//
// A tap on a tile puts its letter in the first empty place and the tile fades (it stays where it is, dimmed with a
// dashed edge and aria-disabled, so a repeated letter goes one copy at a time). Backspace brings the last one back.
// `draft.picks` holds the tiles used, in order, so drawing again loses nothing. Submit works once every place is
// filled and calls `onAnswer(e, { text })` with the whole word (the letters already there included).
//
// A real keyboard works too: the pages hand their key presses to spellKey() below.
export function letterTiles({ q, draft, onAnswer }) {
  const { slots, letters } = q;
  const holes = slots.filter((s) => s === null).length;
  draft.picks = (draft.picks ?? []).filter((p, k, all) => Number.isInteger(p) && p >= 0 && p < letters.length && all.indexOf(p) === k).slice(0, holes);
  const complete = () => draft.picks.length === holes;

  // The places, word by word, so a row breaks between words (a word longer than a row breaks anywhere).
  const holeEls = [];
  const words = [[]];
  for (const s of slots) {
    if (isGap(s)) words.push(s, []);
    else {
      const el = h('span', { class: s === null ? 'slot hole' : 'slot given' }, s ?? '');
      if (s === null) holeEls.push(el);
      words.at(-1).push(el);
    }
  }
  const longest = Math.max(...words.filter(Array.isArray).map((w) => w.length));
  const slotsRow = h(
    'div',
    { class: 'spell-slots', style: `--cols: ${Math.min(slots.length, PER_ROW)}`, role: 'group', 'aria-label': t('spellYourWord'), 'aria-live': 'polite' },
    words.map((w) => (Array.isArray(w) ? h('span', { class: `slot-word${longest > PER_ROW ? ' loose' : ''}` }, w) : h('span', { class: 'slot-sep', 'aria-hidden': 'true' }, w === '-' ? '-' : ''))),
  );

  const pick = (i) => {
    if (draft.sent || complete() || draft.picks.includes(i)) return false;
    draft.picks = [...draft.picks, i];
    navigator.vibrate?.(10);
    show();
    return true;
  };
  const tileEls = letters.map((letter, i) => h('button', { class: 'letter-tile', type: 'button', onclick: () => pick(i) }, letter));
  const lettersRow = h('div', { class: `spell-letters${letters.length > 12 ? ' many' : ''}` }, tileEls);
  // The row shakes: that letter is not there (or every place is filled).
  const nope = () => {
    lettersRow.classList.remove('nope');
    void lettersRow.offsetWidth; // restart the animation
    lettersRow.classList.add('nope');
    navigator.vibrate?.([20, 40, 20]);
  };
  const undo = () => {
    if (draft.sent || !draft.picks.length) return;
    draft.picks = draft.picks.slice(0, -1);
    show();
  };
  const clear = () => {
    if (draft.sent) return;
    draft.picks = [];
    show();
  };
  const submit = (e) => {
    if (draft.sent || !complete()) return;
    let k = 0;
    const text = slots.map((s) => (s === null ? letters[draft.picks[k++]] : s)).join('');
    if (onAnswer(e, { text }) === false) return;
    draft.sent = true;
    show();
  };

  const backBtn = h('button', { class: 'btn btn-quiet spell-back', type: 'button', id: 'spell-back', 'aria-label': t('spellBack'), title: t('spellBack'), onclick: undo }, '⌫');
  const clearBtn = h('button', { class: 'btn btn-quiet', type: 'button', id: 'clear-picks', onclick: clear }, t('quickClear'));
  // Submit acts on the press, as for the other kinds; a keyboard's Enter or Space on it comes as a click without one.
  const submitBtn = h('button', { class: 'btn btn-ink', type: 'button', id: 'submit-answers', onpointerdown: submit, onclick: (e) => e.detail === 0 && submit(e) }, t('spellSubmit'));
  const bar = h('div', { class: 'answer-bar spell-bar' }, h('p', { class: 'small' }, t(q.type === 'gaps' ? 'spellGapsHint' : 'spellTilesHint')), h('div', { class: 'answer-bar-btns' }, backBtn, clearBtn, submitBtn));

  function show() {
    holeEls.forEach((el, k) => {
      const p = draft.picks[k];
      const text = p == null ? '' : letters[p];
      if (el.textContent !== text) el.textContent = text;
      el.classList.toggle('filled', p != null);
      el.classList.toggle('next', k === draft.picks.length && !draft.sent);
    });
    tileEls.forEach((b, i) => {
      const used = draft.picks.includes(i);
      b.classList.toggle('used', used);
      b.setAttribute('aria-disabled', used || draft.sent ? 'true' : 'false');
    });
    submitBtn.disabled = !complete() || draft.sent;
    backBtn.disabled = clearBtn.disabled = !draft.picks.length || draft.sent;
  }

  const box = h('div', { class: 'spell' }, slotsRow, lettersRow);
  // A key press (see spellKey()): a letter uses the first unused tile with that letter, whatever its case;
  // Backspace brings the last one back; Enter is Submit once the word is whole. True when the key was used.
  box.spellKey = (e) => {
    if (draft.sent || e.ctrlKey || e.metaKey || e.altKey) return false;
    const on = e.target instanceof Element ? e.target : null;
    if (on?.closest('input, textarea, select, [contenteditable]')) return false;
    if (e.key === 'Backspace') {
      if (!draft.picks.length) return false;
      undo();
    } else if (e.key === 'Enter') {
      // A focused button or link handles its own Enter, except a letter tile (the one just clicked with a mouse).
      if (e.repeat || !complete() || on?.closest('button:not(.letter-tile), a')) return false;
      submit(e);
    } else {
      const typed = lettersOf(e.key); // "Enter", "Shift", "F5" and the like are more than one letter
      if (typed.length !== 1) return false;
      if (!e.repeat) {
        const i = letters.findIndex((letter, k) => letter === typed[0] && !draft.picks.includes(k));
        if (i < 0 || !pick(i)) nope();
      }
    }
    e.preventDefault();
    return true;
  };
  show();
  return [box, bar];
}

// Hands a key press to the letter tiles on the page, if there are any. True when they used it. The phone and /play
// call it from their `keydown` listener.
export function spellKey(e) {
  return document.querySelector('.spell')?.spellKey?.(e) ?? false;
}

// "Type the answer", and any spelling question on a phone that doesn't get the letters: one text field and Submit.
// The phone's keyboard must not help or change the word (no autocorrect, no capitals, no spell check; some
// keyboards ignore that), and the text is at least 16px so an iPhone doesn't zoom in. `draft.text` keeps what is
// typed, so drawing again loses nothing. Enter or Submit calls `onAnswer(e, { text })` once something is typed.
export function typeField({ q, draft, onAnswer }) {
  const input = h('input', {
    id: 'spell-input',
    type: 'text',
    maxlength: String(MAX_TYPED),
    autocomplete: 'off',
    autocorrect: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    enterkeyhint: 'send',
    dir: 'auto',
  });
  input.value = typeof draft.text === 'string' ? draft.text : '';
  const typed = () => input.value.trim();
  const show = () => {
    submitBtn.disabled = !typed() || draft.sent;
    input.readOnly = Boolean(draft.sent);
  };
  const submit = (e) => {
    e.preventDefault();
    if (draft.sent || !typed()) return;
    if (onAnswer(e, { text: typed() }) === false) return;
    draft.sent = true;
    show();
  };
  input.addEventListener('input', () => {
    draft.text = input.value;
    show();
  });
  const submitBtn = h('button', { class: 'btn btn-ink', type: 'submit', id: 'submit-answers', onpointerdown: submit }, t('spellSubmit'));
  const form = h(
    'form',
    { class: 'final-form spell-form', onsubmit: submit },
    h('label', { for: 'spell-input' }, t('spellTypeLabel')),
    // The letters of an anagram or "missing letters" are on the TV when this phone doesn't get them.
    q.type !== 'spell' ? h('p', { class: 'small spell-on-tv' }, t('spellOnTv')) : null,
    input,
    submitBtn,
  );
  show();
  // The field is the only thing to do here: the keyboard goes straight to it (once it is on the page).
  queueMicrotask(() => input.isConnected && !draft.sent && input.focus({ preventScroll: true }));
  return [form];
}
