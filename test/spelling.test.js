// Spelling questions (lib/spelling.js): what a letter is, when two answers are the same, the two shuffles and
// what the players get to see. The rules that use them are tested in quick.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lettersOf, keyOf, sameAnswer, partsOf, scramble, hiddenPlaces, scrambleOk, puzzleOf } from '../lib/spelling.js';

const sortedCopy = (list) => [...list].sort();

test('lettersOf: upper case, one entry per letter, marks stay with their letter, signs are left out', () => {
  assert.deepEqual(lettersOf('Kardemomme'), ['K', 'A', 'R', 'D', 'E', 'M', 'O', 'M', 'M', 'E']);
  assert.deepEqual(lettersOf('blåbær-syltetøy'), [...'BLÅBÆRSYLTETØY']);
  assert.deepEqual(lettersOf(" Rock 'n' roll! "), [...'ROCKNROLL']);
  assert.deepEqual(lettersOf('R2-D2'), ['R', '2', 'D', '2']);
  assert.deepEqual(lettersOf('café'), ['CAF', 'É'].join('').split(''), 'e + a loose accent is the one letter é');
  assert.equal(lettersOf('café').length, 4);
  assert.deepEqual(lettersOf('กี่'), ['กี่'], 'a Thai letter keeps its marks');
  assert.deepEqual(lettersOf('की'), ['की'], 'and a Hindi one');
  for (const nothing of ['', '  ', '-!?', null, undefined, 12, {}]) assert.deepEqual(lettersOf(nothing), []);
});

test('two answers match when their letters do: case, spaces and hyphens do not matter, accents and æøå do', () => {
  assert.ok(sameAnswer('New York', 'new-york'));
  assert.ok(sameAnswer('NEWYORK', ' new  york '));
  assert.ok(sameAnswer("rock 'n' roll", 'Rock n Roll'));
  assert.ok(sameAnswer('café', 'CAFÉ'));
  assert.equal(sameAnswer('café', 'cafe'), false);
  assert.equal(sameAnswer('blåbær', 'blabar'), false);
  assert.equal(sameAnswer('Å', 'A'), false);
  assert.equal(sameAnswer('ab', 'ba'), false, 'the order counts');
  assert.equal(sameAnswer('', ''), false, 'nothing is never an answer');
  assert.equal(sameAnswer('--', '!!'), false);
  assert.equal(keyOf('New-York'), 'NEWYORK');
  assert.equal(keyOf(undefined), '');
});

test('partsOf: letters, and one space or hyphen between words', () => {
  const flat = (text) => partsOf(text).map((p) => p.letter ?? `[${p.sep}]`).join('');
  assert.equal(flat('New York'), 'NEW[ ]YORK');
  assert.equal(flat('  new   york  '), 'NEW[ ]YORK');
  assert.equal(flat('Blå-bær'), 'BLÅ[-]BÆR');
  assert.equal(flat('a - b'), 'A[-]B');
  assert.equal(flat("-don't-"), 'DONT');
  assert.equal(flat(''), '');
});

test('scramble: the same letters (repeated ones too), never the order they came in, the same every time for one number', () => {
  for (const word of ['Kardemomme', 'blåbærsyltetøy', 'AAB', 'ABAB', 'OTTO', 'ab', 'ÆØÅ', 'MISSISSIPPI']) {
    const letters = lettersOf(word);
    for (let mix = 0; mix < 400; mix++) {
      const out = scramble(letters, mix * 2654435761);
      assert.deepEqual(sortedCopy(out), sortedCopy(letters), `${word}: the same letters`);
      assert.notDeepEqual(out, letters, `${word} with ${mix}: never the answer`);
      assert.deepEqual(scramble(letters, mix * 2654435761), out, 'the same number, the same order');
    }
  }
  const letters = lettersOf('Kardemomme');
  assert.deepEqual(letters, lettersOf('Kardemomme'), 'the list passed in is not changed');
  const seen = new Set(Array.from({ length: 50 }, (_, mix) => scramble(letters, mix).join('')));
  assert.ok(seen.size > 40, 'different numbers give different orders');
  // Nothing to mix: it comes back as it is.
  assert.deepEqual(scramble(['A'], 5), ['A']);
  assert.deepEqual(scramble(['A', 'A', 'A'], 5), ['A', 'A', 'A']);
  assert.deepEqual(scramble([], 5), []);
});

test('hiddenPlaces: about half, at least one, never all, sorted, the same every time for one number', () => {
  for (let n = 1; n <= 20; n++) {
    const letters = Array.from({ length: n }, (_, k) => String.fromCharCode(65 + k));
    for (let mix = 0; mix < 100; mix++) {
      const places = hiddenPlaces(letters, mix * 7919);
      assert.equal(places.length, n === 1 ? 1 : Math.max(1, Math.min(n - 1, Math.round(n / 2))), `${n} letters`);
      assert.deepEqual(places, [...new Set(places)].sort((a, b) => a - b));
      assert.ok(places.every((p) => p >= 0 && p < n));
      assert.deepEqual(hiddenPlaces(letters, mix * 7919), places);
    }
  }
  assert.deepEqual(hiddenPlaces([], 3), []);
  const letters = lettersOf('Kardemomme');
  assert.ok(new Set(Array.from({ length: 50 }, (_, mix) => hiddenPlaces(letters, mix).join())).size > 20);
});

test('scrambleOk: the answer\'s letters in another order, and nothing else', () => {
  assert.ok(scrambleOk('MOKARDEMEM', 'Kardemomme'));
  assert.ok(scrambleOk('mokar demem', 'Kardemomme'));
  assert.equal(scrambleOk('KARDEMOMME', 'Kardemomme'), false, 'not the answer itself');
  assert.equal(scrambleOk('MOKARDEMEMX', 'Kardemomme'), false);
  assert.equal(scrambleOk('MOKARDEME', 'Kardemomme'), false);
  assert.equal(scrambleOk('MOKARDEMEA', 'Kardemomme'), false, 'a repeated letter must be there as many times');
  assert.equal(scrambleOk('', ''), false);
  assert.equal(scrambleOk(undefined, 'abc'), false);
  assert.equal(scrambleOk(['B', 'A'], 'ab'), false, 'only a text');
});

test('puzzleOf: an anagram gives every letter mixed up, missing letters gives the hidden ones, type the answer gives nothing', () => {
  const fill = ({ slots, letters }, answer) => {
    // Put the hidden letters back where they belong, as a player who knows the word would.
    const want = lettersOf(answer);
    const left = [...letters];
    let k = -1;
    return slots.map((slot) => {
      if (slot === ' ' || slot === '-') return slot;
      k += 1;
      if (slot !== null) return slot;
      const at = left.indexOf(want[k]);
      assert.ok(at >= 0, `the letter ${want[k]} is in the row`);
      return left.splice(at, 1)[0];
    });
  };
  for (let mix = 0; mix < 200; mix++) {
    const a = puzzleOf('anagram', 'New York', mix);
    assert.deepEqual(a.slots, [null, null, null, ' ', null, null, null, null]);
    assert.deepEqual(sortedCopy(a.letters), sortedCopy(lettersOf('New York')));
    assert.notEqual(a.letters.join(''), 'NEWYORK');
    assert.equal(fill(a, 'New York').join(''), 'NEW YORK');

    const g = puzzleOf('gaps', 'Kardemomme', mix);
    assert.equal(g.slots.length, 10);
    assert.equal(g.slots.filter((x) => x === null).length, 5);
    assert.equal(g.letters.length, 5);
    assert.equal(fill(g, 'Kardemomme').join(''), 'KARDEMOMME');
    assert.notEqual(g.slots.join(''), 'KARDEMOMME');
    const h = puzzleOf('gaps', 'blå-bær', mix);
    assert.equal(h.slots[3], '-');
    assert.equal(fill(h, 'blå-bær').join(''), 'BLÅ-BÆR');
  }
  assert.deepEqual(puzzleOf('gaps', 'Kardemomme', 77), puzzleOf('gaps', 'Kardemomme', 77));
  // The maker's own order wins while it still fits the answer.
  assert.deepEqual(puzzleOf('anagram', 'Kardemomme', 1, 'MOKARDEMEM').letters, [...'MOKARDEMEM']);
  assert.deepEqual(puzzleOf('anagram', 'Kardemomme', 1, 'KARDEMOMME'), puzzleOf('anagram', 'Kardemomme', 1));
  assert.deepEqual(puzzleOf('anagram', 'Kardemomme', 1, 'something else'), puzzleOf('anagram', 'Kardemomme', 1));
  assert.equal(puzzleOf('spell', 'Kardemomme', 1), null);
  assert.equal(puzzleOf('choice', 'Kardemomme', 1), null);
});
