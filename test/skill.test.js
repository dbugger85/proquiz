// The Claude skill (skill/proquiz/, docs/dev/claude-plan.md): its generated files are fresh, the links its Python
// script makes open with decodeShare(), and its checks agree with validateSet() on the samples and on a few thousand
// automatically broken copies of them. Every Python case runs in one process (the script's --cases mode). Without
// python3 the Python tests are skipped; without zip the zip test is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatGuide, limits, TRUE_FALSE, SOFT_OPTION, SOFT_QUICK_QUESTION } from '../lib/quizguide.js';
import { RULES, quickRules, spellingRules, parseReply, LEVELS } from '../lib/aiquiz.js';
import { lettersOf } from '../lib/spelling.js';
import { decodeShare, textOnly, isShareLink, WEBSITE, MAX_SHARE_CHARS, LINK_VERSION } from '../lib/sharelink.js';
import { packageSets, BUILT_IN } from '../lib/store-core.js';
import { validateSet, usedFiles, isSpelling, MAX_CATEGORIES, MAX_SECTION_QUESTIONS } from '../lib/validate.js';
import { LANGUAGES } from '../lib/languages.js';

const path = (rel) => fileURLToPath(new URL(rel, import.meta.url));
const read = (rel) => JSON.parse(readFileSync(path(rel), 'utf8'));
const SKILL = '../skill/proquiz/';
const SCRIPT = path(`${SKILL}scripts/quiz_link.py`);
const BUILD = path('../scripts/skill-build.mjs');
const QUIZZES = [...BUILT_IN.map((id) => [id, read(`../sets/${id}.json`)]), ...['barnequiz-2', 'lynquiz-barn'].map((n) => [n, read(`../examples/${n}.proquiz.json`).set])];
const CASES = read('fixtures/skill-cases.json');
const has = (cmd, arg) => spawnSync(cmd, [arg]).status === 0;
const PYTHON = has('python3', '--version');
const ZIP = has('zip', '-v');
const skip = PYTHON ? false : 'python3 is not installed, so the skill\'s script is not tested';
const tmp = mkdtempSync(join(tmpdir(), 'proquiz-skill-'));
process.on('exit', () => rmSync(tmp, { recursive: true, force: true }));

// The codes the script shares with validateSet(); the others are its own stricter extras.
const EXTRAS = ['too-long', 'unknown-language', 'answer-not-option', 'share-too-big', 'bad-text', 'not-json'];
const pick = ({ code, c, i, r, field, lang }) => JSON.stringify({ code, c, i, r, field, lang });
const sorted = (problems) => problems.map(pick).sort();
const jsProblems = (quiz) => sorted(validateSet(quiz));
const pyProblems = (result) => sorted(result.problems.filter((p) => !EXTRAS.includes(p.code)));

// ----- the broken copies -----

const BAD_VALUES = [null, '', '  ', 0, -1, 1.5, true, [], {}];
// Every place in a quiz as a path, without what is inside a `translations` object (validateSet() never looks there).
function pathsOf(x, at = []) {
  if (!x || typeof x !== 'object') return [];
  const out = [];
  for (const key of Array.isArray(x) ? x.keys() : Object.keys(x)) {
    out.push([...at, key]);
    if (key !== 'translations') out.push(...pathsOf(x[key], [...at, key]));
  }
  return out;
}
const shapeOf = (p) => p.map((k) => (typeof k === 'number' ? '*' : k)).join('.');
const parentOf = (x, p) => p.slice(0, -1).reduce((o, k) => o[k], x);
function broken(quiz) {
  // The first and the last place of every shape ("categories.*.questions.*.answer" …).
  const byShape = new Map();
  for (const p of pathsOf(quiz)) byShape.set(shapeOf(p), [...(byShape.get(shapeOf(p)) ?? []), p]);
  const places = [...byShape.values()].flatMap((list) => (list.length > 1 ? [list[0], list.at(-1)] : list));
  const copies = [];
  const change = (p, what, fn) => {
    const copy = structuredClone(quiz);
    fn(parentOf(copy, p), p.at(-1));
    copies.push({ what: `${p.join('.')} ${what}`, quiz: copy });
  };
  for (const p of places) {
    change(p, 'deleted', (o, k) => (Array.isArray(o) ? o.splice(k, 1) : delete o[k]));
    for (const v of BAD_VALUES) change(p, `= ${JSON.stringify(v)}`, (o, k) => (o[k] = v));
    const value = parentOf(quiz, p)[p.at(-1)];
    if (Array.isArray(value)) {
      change(p, 'too long a list', (o, k) => (o[k] = Array.from({ length: 31 }, (_, n) => structuredClone(o[k][n % o[k].length]))));
      change(p, 'emptied', (o, k) => (o[k] = []));
    }
    if (typeof value === 'number') for (const v of [3, 7, 121, 1000, 2000, '100']) change(p, `= ${JSON.stringify(v)}`, (o, k) => (o[k] = v));
    if (p.at(-1) === 'special') change(p, '= "banana"', (o, k) => (o[k] = 'banana'));
    // A Quick question: every way its right answer and its type can be wrong.
    if (quiz.kind === 'quick' && p.at(-2) === 'questions') {
      const n = (value.options ?? []).length;
      const all = Array.from({ length: n }, (_, x) => x);
      const q = (what, fn) => change(p, what, (o, k) => fn(o[k]));
      q('correct: one too far', (x) => (x.correct = n));
      q('correct: a list with one too far', (x) => (x.correct = [0, n]));
      q('correct: the same option twice', (x) => (x.correct = [0, 0]));
      q('correct: an empty list', (x) => (x.correct = []));
      q('correct: a text', (x) => (x.correct = '0'));
      q('every option right', (x) => (x.correct = all));
      q('every option right, multi', (x) => Object.assign(x, { type: 'multi', correct: all }));
      q('multi with a number', (x) => Object.assign(x, { type: 'multi', correct: 0 }));
      q('an unknown type', (x) => (x.type = 'banana'));
      q('type choice', (x) => (x.type = 'choice'));
      q('order', (x) => (x.type = 'order'));
      if (isSpelling(value)) {
        // A word to spell: every way its letters can be wrong (`bad-letters`), in each of the three kinds.
        const words = { 'two letters': 'ab', 'three letters': 'æøå', 'the same letter': 'aaaa', 'the same letter in both cases': 'åÅå', 'no letters': '?! -', 'one digit': '7', '21 letters': 'abcdefghijklmnopqrstu', '20 letters in three words': 'abcde fghij-klmno pqrst', '41 characters': `abc${' '.repeat(38)}`, '40 characters': `abc ${'-'.repeat(33)} de`, 'marks written apart': 'e\u0301e\u0301a\u030a', 'a number': 1984 };
        for (const type of ['anagram', 'gaps', 'spell']) for (const [what, answer] of Object.entries(words)) q(`${type}: ${what}`, (x) => Object.assign(x, { type, answer }));
        q('options and a mark on a word to spell', (x) => Object.assign(x, { options: ['A', ''], correct: 7 }));
        q('other spellings that are not texts', (x) => (x.accept = [5, null, '']));
        continue;
      }
      q('a word to spell', (x) => Object.assign(x, { type: 'anagram', answer: 'Elephant' }));
      q('a word to spell with too few letters', (x) => Object.assign(x, { type: 'gaps', answer: 'ab' }));
      q('a word to spell without its word', (x) => (x.type = 'spell'));
      q('order with two options', (x) => Object.assign(x, { type: 'order', options: x.options.slice(0, 2) }));
      q('one option', (x) => (x.options = x.options.slice(0, 1)));
      q('five options', (x) => (x.options = [...x.options, 'E', 'F'].slice(0, 5)));
      q('an empty option', (x) => (x.options[1] = ' '));
      q('a number as an option', (x) => (x.options[1] = 5));
    }
  }
  return copies;
}

// A Quick quiz far too big for a link: 10 sections of 30 questions in made-up words (so it doesn't pack well).
function hugeQuick() {
  let seed = 7;
  const letter = () => 'abcdefghijklmnopqrstuvwxyz'[(seed = (seed * 1103515245 + 12345) % 2147483648) % 26];
  const word = (n) => Array.from({ length: n }, letter).join('');
  return {
    kind: 'quick',
    title: 'Huge',
    sections: Array.from({ length: 10 }, (_, s) => ({
      name: `Section ${s + 1}`,
      questions: Array.from({ length: MAX_SECTION_QUESTIONS }, () => {
        const options = [word(12), word(12), word(12), word(12)];
        return { question: `${word(10)} ${word(10)} ${word(10)}?`, type: 'choice', options, answer: options[2] };
      }),
    })),
  };
}

// ----- one Python process for everything -----

// The samples without their pictures and clips, and one fixture quiz with a special tile and a round 2.
const base = [...QUIZZES.map(([id, set]) => [id, textOnly(set).set]), ['fixture', CASES.find((c) => c.quiz?.round2 && c.good).quiz]];
const mutants = base.flatMap(([id, quiz]) => broken(quiz).map((m) => ({ ...m, id })));
const batch = [
  ...QUIZZES.map(([id, set]) => ({ name: `sample:${id}`, quiz: set })),
  ...CASES.map((c, n) => ({ name: `case:${n}`, ...('text' in c ? { text: c.text } : { quiz: c.quiz }) })),
  ...mutants.map((m, n) => ({ name: `mutant:${n}`, quiz: m.quiz, brief: true })),
  { name: 'huge', quiz: hugeQuick() },
  { name: 'huge:file', quiz: hugeQuick(), file: true },
  { name: 'site', quiz: CASES[0].quiz, site: 'http://localhost:8787/' },
];
let results = new Map();
if (PYTHON) {
  const file = join(tmp, 'cases.json');
  writeFileSync(file, JSON.stringify(batch));
  const run = spawnSync('python3', [SCRIPT, '--cases', file], { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`quiz_link.py --cases failed:\n${run.stderr}`);
  results = new Map(JSON.parse(run.stdout).map((r) => [r.name, r]));
}
const result = (name) => {
  const r = results.get(name);
  assert.ok(r, `no result for ${name}`);
  assert.equal(r.crash, undefined, `${name} crashed:\n${r.crash}`);
  return r;
};
const py = (args, input) => spawnSync('python3', [SCRIPT, ...args], { encoding: 'utf8', input });

// A good result's link opens as the text-only copy of the script's quiz, and that quiz imports.
async function linkOpens(r, name) {
  assert.deepEqual(r.problems, [], name);
  assert.equal(r.ok, true, name);
  assert.ok(r.link.startsWith(`${WEBSITE}/quiz#d${LINK_VERSION}.`), name);
  assert.ok(isShareLink(r.link), name);
  assert.equal(r.chars, r.link.length - `${WEBSITE}/quiz#`.length, name);
  assert.ok(r.chars <= MAX_SHARE_CHARS, name);
  const { pkg, left } = await decodeShare(r.link);
  assert.deepEqual(left, [], name);
  assert.deepEqual(pkg.set, textOnly(r.set).set, name);
  assert.deepEqual(validateSet(pkg.set), [], name);
  assert.deepEqual(packageSets(pkg).sets, [{ set: pkg.set }], name);
  return pkg.set;
}

// ----- 1. the generated files -----

test('skill: format.md and limits.json are fresh (run `npm run skill` after changing the AI rules or a limit)', () => {
  assert.equal(readFileSync(path(`${SKILL}format.md`), 'utf8'), formatGuide());
  assert.deepEqual(read(`${SKILL}limits.json`), limits());
  assert.equal(readFileSync(path(`${SKILL}limits.json`), 'utf8'), `${JSON.stringify(limits(), null, 2)}\n`);
  const check = spawnSync(process.execPath, [BUILD, '--check'], { encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr);
});

test('skill: format.md has every rule, level, language and limit', () => {
  const lines = formatGuide().split('\n');
  for (const rule of [...RULES, ...quickRules(TRUE_FALSE), ...spellingRules()]) assert.ok(lines.includes(rule), rule);
  // The spelling kinds are only for when the user asks: the main rules never name them, their own section says so.
  assert.doesNotMatch(quickRules(TRUE_FALSE).join('\n'), /anagram|gaps|spell/);
  assert.match(formatGuide(), /## Spelling questions\n\n\*\*Only when the user asks for them\*\*/);
  for (const level of Object.values(LEVELS)) assert.ok(formatGuide().includes(level), level);
  for (const l of LANGUAGES) assert.ok(formatGuide().includes(`\`${l.code}\` ${l.name}`), l.code);
  for (const key of [...limits().media, ...limits().dropped]) assert.ok(formatGuide().includes(`"${key}"`), key);
  // The "worth a look" lengths are the ones the rules ask for.
  const rules = quickRules(TRUE_FALSE).join('\n');
  assert.ok(rules.includes(`at most ${SOFT_OPTION} characters`));
  assert.ok(rules.includes(`at most ${SOFT_QUICK_QUESTION} characters`));
  // Every example in it is a quiz the script's rules accept.
  const blocks = [...formatGuide().matchAll(/```json\n([\s\S]*?)\n```/g)].map((m) => m[1]).filter((b) => !b.includes('…'));
  assert.equal(blocks.length, 5);
  for (const b of blocks) assert.deepEqual(parseReply(b).problems, []);
  assert.deepEqual(blocks.map((b) => parseReply(b).summary).filter(Boolean).map((s) => (s.anagram ?? 0) + (s.gaps ?? 0) + (s.spell ?? 0)), [3, 0, 0]);
});

test('skill: SKILL.md has the name and a description short enough for claude.ai', () => {
  const text = readFileSync(path(`${SKILL}SKILL.md`), 'utf8');
  const front = /^---\n([\s\S]*?)\n---\n/.exec(text);
  assert.ok(front, 'frontmatter');
  assert.equal(/^name: (.*)$/m.exec(front[1])[1], 'proquiz');
  const description = /^description: (.*)$/m.exec(front[1])[1];
  assert.ok(description.length > 20 && description.length <= 200, `${description.length} characters`);
  for (const file of ['format.md', 'scripts/quiz_link.py', '--file', '--open']) assert.ok(text.includes(file), file);
  assert.match(text, /## Spelling questions \(only when asked\)/);
  for (const type of ['"anagram"', '"gaps"', '"spell"']) assert.ok(text.includes(type), type);
});

// ----- 2. links -----

test('skill: the link of every sample and example opens with decodeShare()', { skip }, async () => {
  for (const [id, set] of QUIZZES) {
    const r = result(`sample:${id}`);
    const got = await linkOpens(r, id);
    assert.deepEqual(got, textOnly(set).set, id); // the same quiz the editor's Share makes a link of
    assert.doesNotMatch(JSON.stringify(got), /\.(png|jpe?g|gif|webp|svg|mp3|m4a|ogg|wav)"/i, id);
    assert.equal(r.notes.some((n) => n.code === 'media-removed'), usedFiles(set).length > 0 || Boolean(set.credits), id);
  }
});

test('skill: the good fixture cases give a link that opens', { skip }, async () => {
  for (const [n, c] of CASES.entries()) {
    if (!c.good) continue;
    const r = result(`case:${n}`);
    const got = await linkOpens(r, c.name);
    assert.deepEqual(r.notes.map((x) => x.code).sort(), [...(c.notes ?? [])].sort(), c.name);
    for (const word of c.absent ?? []) assert.ok(!JSON.stringify(got).includes(word) && !JSON.stringify(r.set).includes(word), `${c.name}: ${word}`);
    if (c.correct) assert.deepEqual(got.sections.map((s) => s.questions.map((q) => q.correct ?? null)), c.correct, c.name);
    // A word to spell is still there as "answer" (never turned into a mark), with its other spellings.
    for (const [at, want] of Object.entries(c.words ?? {})) {
      const [s, i] = at.split('-').map(Number);
      const { type, answer, accept, options, correct, translations } = got.sections[s].questions[i];
      assert.deepEqual({ type, answer, accept, options, correct, translations }, { accept: undefined, options: undefined, correct: undefined, translations: undefined, ...want }, `${c.name}: ${at}`);
    }
    for (const [at, options] of Object.entries(c.options ?? {})) {
      const [s, i] = at.split('-').map(Number);
      assert.deepEqual(got.sections[s].questions[i].options, options, c.name);
    }
  }
  const local = result('site');
  assert.ok(local.link.startsWith('http://localhost:8787/quiz#d1.'));
  assert.deepEqual((await decodeShare(local.link)).pkg.set, textOnly(local.set).set);
});

// ----- 3. the checks agree with validateSet() -----

test('skill: the checks agree with validateSet() on broken copies of every sample', { skip }, () => {
  assert.ok(mutants.length > 1500, `${mutants.length} broken copies`);
  for (const [id, quiz] of base) assert.deepEqual(jsProblems(quiz), [], id);
  const codes = new Set();
  let bad = 0;
  for (const [n, m] of mutants.entries()) {
    const js = jsProblems(m.quiz);
    assert.deepEqual(pyProblems(result(`mutant:${n}`)), js, `${m.id}: ${m.what}`);
    for (const p of validateSet(m.quiz)) codes.add(p.code);
    if (js.length) bad++;
  }
  assert.ok(bad > mutants.length / 3, `${bad} of ${mutants.length} copies have a problem`);
  // Every text rule of validateSet() was hit at least once. A new problem code needs a new way to break a quiz here.
  const all = ['no-title', 'bad-description', 'bad-end-link', 'no-categories', 'too-many-categories', 'no-category-name', 'no-questions', 'too-many-questions', 'bad-value', 'no-question', 'no-answer', 'bad-special', 'no-final-category', 'no-final-question', 'no-final-answer', 'no-sections', 'too-many-sections', 'no-section-name', 'bad-seconds', 'too-many-section-questions', 'bad-options', 'bad-type', 'order-options', 'bad-correct', 'all-correct', 'bad-points', 'bad-letters'];
  assert.deepEqual([...codes].sort(), [...all].sort());
  assert.ok(MAX_CATEGORIES < 31);
});

test('skill: the script counts the letters of a word exactly as lettersOf() does', { skip }, () => {
  // Norwegian letters, marks written apart or together, letters that grow in upper case (ß, the ﬁ ligature), digits
  // and other numbers, Thai and Hindi marks, a mark with no letter in front, emoji, and signs that are left out.
  const words = ['Elephant', 'blåbærsyltetøy', 'ÆØÅ æøå', 'e\u0301 E\u0301 é É', 'a\u030a\u0301', 'Stra\u00dfe', '\ufb01x', '\u01c6', "Rock 'n' roll", 'R2-D2', '\u2167 \u00bd \u2460 \u0663', '\u0e01\u0e33\u0e25\u0e31\u0e07', '\u0939\u093f\u0902\u0926\u0940', '\u0301abc', 'ab \u0301c', 'a\u200db', '\ud83d\udc4d ok \ud83d\udc68\u200d\ud83d\udc69', '?! -_', '', 'i\u0307 \u0130 \u0131', '\u03c3\u03c2 \u1e9e', 'd\u0323\u0307 \u1e0d\u0307', '\u1100\u1161\u11a8 \uac01', '\u00aa \u02b0 \u2082'];
  const file = join(tmp, 'words.json');
  writeFileSync(file, JSON.stringify(words));
  const code = 'import json, sys; sys.path.insert(0, sys.argv[1]); import quiz_link; print(json.dumps([quiz_link.letters_of(w) for w in json.load(open(sys.argv[2], encoding="utf-8"))]))';
  const run = spawnSync('python3', ['-B', '-c', code, path(`${SKILL}scripts`), file], { encoding: 'utf8' }); // -B: no __pycache__ left in the skill's folder
  assert.equal(run.status, 0, run.stderr);
  const got = JSON.parse(run.stdout);
  for (const [n, w] of words.entries()) assert.deepEqual(got[n], lettersOf(w), JSON.stringify(w));
  assert.deepEqual(got[1].length, 14);
  assert.deepEqual(got[3], ['É', 'É', 'É', 'É']);
  assert.deepEqual(got[6], ['F', 'I', 'X']);
  assert.deepEqual(got[12].length, 2); // Hindi: two letters, each with its marks
  assert.deepEqual([got[17], got[18]], [[], []]);
});

// ----- 4. the "answer" form -----

test('skill: a Quick quiz written with "answer" is read as parseReply() reads it', { skip }, () => {
  const forms = CASES.map((c, n) => [c, n]).filter(([c]) => c.answerForm);
  assert.ok(forms.length > 0);
  for (const [c, n] of forms) {
    const want = parseReply(JSON.stringify(c.quiz)).set;
    const got = result(`case:${n}`).set;
    const view = (set) => ({ kind: set.kind, sections: set.sections.map((s) => s.questions.map((q) => ({ type: q.type, options: q.options, correct: q.correct }))) });
    assert.deepEqual(view(got), view(want), c.name);
    const types = c.quiz.sections.flatMap((s) => s.questions.map((q) => q.type));
    for (const type of ['choice', 'multi', 'any', 'order']) assert.ok(types.includes(type), type);
    assert.ok(c.quiz.sections.some((s) => s.questions.some((q) => q.options.length === 2)), 'true or false');
  }
});

// ----- 5. the extras and the traps -----

test('skill: the fixture cases with problems give exactly those problems', { skip }, () => {
  const seen = new Set();
  for (const [n, c] of CASES.entries()) {
    if (c.good) continue;
    const r = result(`case:${n}`);
    assert.equal(r.ok, false, c.name);
    assert.equal(r.link, null, c.name);
    assert.deepEqual(sorted(r.problems), sorted(c.problems), c.name);
    for (const p of r.problems) seen.add(p.code);
  }
  for (const code of ['too-long', 'answer-not-option', 'unknown-language', 'not-json', 'bad-text']) assert.ok(seen.has(code), code);
});

test('skill: the traps of porting JavaScript to Python give what validateSet() gives', { skip }, () => {
  const traps = CASES.map((c, n) => [c, n]).filter(([c]) => c.sameAsJs);
  assert.ok(traps.length >= 12);
  for (const [c, n] of traps) {
    const quiz = 'text' in c ? JSON.parse(c.text) : c.quiz;
    assert.deepEqual(pyProblems(result(`case:${n}`)), jsProblems(quiz), c.name);
  }
});

test('skill: a quiz too big for a link is refused, unless it goes to a file', { skip }, () => {
  const huge = result('huge');
  assert.deepEqual(huge.problems.map((p) => p.code), ['share-too-big']);
  assert.ok(huge.problems[0].chars > MAX_SHARE_CHARS);
  assert.equal(huge.link, null);
  const filed = result('huge:file');
  assert.equal(filed.ok, true);
  assert.equal(filed.link, null);
  assert.deepEqual(filed.notes.map((p) => p.code), ['share-too-big']);
  assert.deepEqual(validateSet(filed.set), []);
});

// ----- 6. the command itself -----

test('skill: the command prints the link on its own line, reads stdin, and writes a file for Import', { skip }, async () => {
  const quizFile = join(tmp, 'quiz.json');
  const quick = CASES.find((c) => c.answerForm).quiz;
  writeFileSync(quizFile, JSON.stringify(quick));
  const plain = py([quizFile]);
  assert.equal(plain.status, 0, plain.stderr);
  const lines = plain.stdout.trimEnd().split('\n');
  assert.ok(lines.at(-1).startsWith(`${WEBSITE}/quiz#d1.`));
  assert.ok(plain.stdout.includes(`(${lines.at(-1).length} characters)`));
  assert.ok((await decodeShare(lines.at(-1))).pkg.set.sections.length === 2);
  // The right answer of every Quick question is listed.
  assert.match(plain.stdout, /1\.1 Which animal says moo\? -> Cow\n/);
  assert.match(plain.stdout, /1\.3 .* -> Whale \+ Bat \(all of them\)\n/);
  assert.match(plain.stdout, /2\.2 .* -> Venus \/ Mercury \(any one counts\)\n/);
  assert.match(plain.stdout, /2\.3 .* -> in this order: Pyramids of Giza > Colosseum > Eiffel Tower > Sydney Opera House\n/);
  // A word to spell is listed with its kind, its number of letters and the other spellings that count.
  const spelled = py(['-'], JSON.stringify(CASES.find((c) => c.words).quiz));
  assert.equal(spelled.status, 0, spelled.stdout + spelled.stderr);
  assert.match(spelled.stdout, /1\.2 .* -> Elephant \(anagram: the letters mixed up, 8 letters\)\n/);
  assert.match(spelled.stdout, /1\.3 .* -> Jordbær \(missing letters, 7 letters\)\n/);
  assert.match(spelled.stdout, /1\.4 .* -> Rock 'n' roll \(typed, 9 letters\), also counts: Rock and roll\n/);

  const json = py(['-', '--json'], JSON.stringify(quick));
  assert.equal(json.status, 0, json.stderr);
  assert.equal(JSON.parse(json.stdout).link, lines.at(-1));

  const out = join(tmp, 'out.proquiz.json');
  const filed = py([quizFile, '--file', out]);
  assert.equal(filed.status, 0, filed.stderr);
  const pkg = JSON.parse(readFileSync(out, 'utf8'));
  assert.deepEqual(Object.keys(pkg), ['proquiz', 'app', 'exported', 'set']);
  assert.equal(pkg.app, null);
  assert.ok(!Number.isNaN(Date.parse(pkg.exported)));
  const { sets, files } = packageSets(pkg);
  assert.equal(sets.length, 1);
  assert.deepEqual(files, {});
  assert.deepEqual(validateSet(sets[0].set), []);
  assert.deepEqual(textOnly(sets[0].set).set, (await decodeShare(lines.at(-1))).pkg.set);
});

test('skill: problems are sentences with the place, and the exit codes are 0, 1 and 2', { skip }, () => {
  const bad = py(['-'], JSON.stringify({ kind: 'quick', title: 'T', sections: [{ name: 'A', questions: [{ question: 'Q?', type: 'choice', options: ['Oslo', 'Bergen'], answer: 'Oslo' }] }, { name: 'B', questions: [{ question: 'Q1?', type: 'choice', options: ['Oslo', 'Bergen'], answer: 'Oslo' }, { question: 'Q2?', type: 'choice', options: ['Oslo', 'Bergen'], answer: 'Oslo' }, { question: 'Q3?', type: 'choice', options: ['Bergen', 'Paris'], answer: 'Oslo' }] }] }));
  assert.equal(bad.status, 1);
  assert.ok(bad.stdout.includes('Section 2, question 3: the answer "Oslo" is not one of the options'), bad.stdout);
  assert.ok(!bad.stdout.includes('/quiz#'));
  const board = py(['-'], JSON.stringify({ title: 'T', categories: [{ name: 'A', questions: [{ value: 100, question: 'Q', answer: 'A' }] }], round2: { categories: [{ name: 'B', questions: [{ value: 200, question: 'Q', answer: '' }] }] } }));
  assert.equal(board.status, 1);
  assert.ok(board.stdout.includes('Round 2, category 1, question 1: the "answer" text is missing'), board.stdout);
  const notJson = py(['-'], 'Here is your quiz!');
  assert.equal(notJson.status, 1);
  assert.ok(notJson.stdout.includes('not valid JSON'));
  const notText = spawnSync('python3', [SCRIPT, '-'], { input: Buffer.from([0x7b, 0xff, 0xfe, 0x7d]) });
  assert.equal(notText.status, 1);
  assert.equal(py([join(tmp, 'nothing-here.json')]).status, 2);
  assert.equal(py([]).status, 2);
  assert.equal(py(['--banana']).status, 2);
  for (const run of [bad, board, notJson]) assert.ok(!run.stderr.includes('Traceback'), run.stderr);
});

// ----- 7. the zip -----

test('skill: the zip holds the one folder with the four files', { skip: !ZIP ? 'the zip command is not installed' : skip }, () => {
  const out = join(tmp, 'zip');
  const build = spawnSync(process.execPath, [BUILD, '--no-install', '--no-write', '--out', out], { encoding: 'utf8' });
  assert.equal(build.status, 0, build.stderr);
  assert.ok(build.stdout.includes('claude.ai'));
  assert.ok(!build.stdout.includes('Installed'));
  const list = spawnSync('python3', ['-c', 'import sys, zipfile; print("\\n".join(sorted(zipfile.ZipFile(sys.argv[1]).namelist())))', join(out, 'proquiz-skill.zip')], { encoding: 'utf8' });
  assert.equal(list.status, 0, list.stderr);
  assert.deepEqual(list.stdout.trim().split('\n'), ['proquiz/SKILL.md', 'proquiz/format.md', 'proquiz/limits.json', 'proquiz/scripts/quiz_link.py']);
});
