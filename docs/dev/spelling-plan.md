# Spelling questions for the Quick quiz: plan

Status: **built 2026-12-11 (Steps 1–6), released as v2.8.0.** Approved 2026-12-10 with all seven recommended answers (tap letter tiles, all three kinds, one try, no accent folding, the game picks the hidden letters, a plain typing field when phones get no question text, AI adds spelling questions only when asked). Owner's words: "add anagrams and other spelling questions as a question type for quick quiz" and "For anagrams, it should fade out each letter used when player types".

**Progress:** Step 1 (rules and file format, no screens) built 2026-12-10: `npm test` (378), `e2e:quick`, `e2e:play` and `e2e:board` pass. Step 2 (phone and Play alone) built 2026-12-11: `npm test` (400), `e2e:quick`, `e2e:play` and `e2e:board` pass. Step 3 (TV and host) built 2026-12-11: `npm test` (400), `e2e:quick` and `e2e:single` pass. Step 4 (editor and samples) built 2026-12-11: `npm test` (400), `e2e:quick`, `e2e:board`, `e2e:play`, `e2e:single`, `e2e:brand` and `e2e:remote` pass. Step 5 (AI and the Claude skill) built 2026-12-11: `npm test` (406), `e2e:quick` and `e2e:board` pass, and `npm run skill` was run (the owner must upload the new `dist/proquiz-skill.zip` to claude.ai). Steps 1–5 are pushed. Step 6 (finish: the review of "answer never before result", the docs and the full test runs) done 2026-12-11, not committed; its note is the last one in this file. Build notes, with every deviation and the exact shapes the next steps need, are at the end of this file.

## For the owner, in plain language

Three new kinds of Quick quiz question, all answered by spelling a word on the phone:

1. **Anagram.** The TV and the phones show the letters of a word mixed up (MOKARDEMEM). The player builds the word. Each letter they use fades out of the mixed-up row, so they see what is left. A letter that appears twice fades one copy at a time. Backspace brings the last letter back.
2. **Missing letters.** The word is shown with holes (K_RD_M_MM_). The missing letters sit in a row underneath, mixed up, and fade as they are used.
3. **Type the answer.** No letters given. The player reads a clue, sees a picture or hears a sound clip, and types the word with the phone's keyboard.

How it plays:

- **On phones you tap the letters** for anagrams and missing letters. Each letter is a big button. Tapping needs no phone keyboard, so æ, ø and å are always there and autocorrect cannot interfere. On a computer keyboard (or `/play` on a laptop) you can type, and the same letters fade.
- **One try**, then Submit. Right answers score like every other kind: 1000 points at once, down to 500 at the last moment. There are no half points.
- **Capital letters, spaces and hyphens do not matter.** Letters must be exact: Å is not A, and é is not e. You can add extra spellings that also count.
- **Spelling questions get at least 30 seconds**, unless you set the seconds on the question yourself.
- **In the editor** you choose the kind and type the answer. For an anagram you see the mixed-up letters at once, with a **Shuffle again** button. What you see is what the players get.
- **Other languages:** a translated answer is mixed up by itself, so a Norwegian phone gets Norwegian letters.
- **Older ProQuiz versions** open a quiz with these questions but mark them as broken and cannot play it. Updating fixes it. Quizzes without spelling questions are saved exactly as before.

## Decisions

| Topic | Decision |
|---|---|
| Kinds | `type`: `anagram`, `gaps` (missing letters), `spell` (type the answer). `QUESTION_TYPES` gets all three; `SPELL_TYPES` and `isSpelling(q)` are new. |
| File fields | `answer` (text), `accept?` (up to 5 other spellings), `scramble?` (anagram only: the letters in the order the maker chose). No `options`, no `correct`. |
| Why not reuse `options` | The TV and phone views send `options` from `open`, so one forgotten branch would leak the answer. With `answer` a forgotten branch shows nothing. |
| Format version | `FORMAT_VERSION` stays 1, as it did for `multi` and `order`: new optional fields and a new `type` value. An older ProQuiz reports `bad-type` and `bad-options`, cannot choose the quiz, and its `clean()` drops `answer`. Nothing is misread. Fix: update, import again. |
| Limits | `MIN_LETTERS` 3 and `MAX_LETTERS` 20 for anagram and gaps; `MAX_SPELL_ANSWER` 40 characters; `MAX_ACCEPT` 5. |
| Problem codes | `no-answer` (exists, with `c`, `i`) and one new code, `bad-letters`: fewer than 3 or more than 20 letters, or an anagram whose letters are all the same. `accept` and `scramble` are tidied by `clean()`, never reported. |
| Letters and matching | New pure file `lib/spelling.js`. `lettersOf(text)`: NFC, `toUpperCase()`, then each letter or digit with its marks (`/[\p{L}\p{N}]\p{M}*/gu`). Two answers match when their letters are the same list. Spaces, hyphens, apostrophes and case are ignored. No accent folding. |
| What counts as right | The answer, every `accept`, and every translation's answer. |
| Shuffle | `openQuestion()` draws one number from `nextRandom(s)` into `state.q.mix`. `scramble(letters, mix)` and `hiddenPlaces(letters, mix)` are pure, so undo, resume and every language give the same result, and never the answer itself. A valid saved `scramble` (same letters, not the answer) wins for the main language. |
| Missing letters | The game hides about half the letters (at least 1, never all), chosen from `mix`. No file field. |
| Views | `q.slots` (a list: `null` for a place to fill, or a given letter, space or hyphen) and `q.letters` (the row to pick from), both from `open`. `q.answer` from `result` (host always). Phone at result also `q.right` and `q.mine = { text }`. `q.correct` is `[]`, `q.counts` is `[]`, `q.nRight` as today. |
| Who sees what | TV: slots and letters from `open`, answer from `result`. Phone: slots and letters only when `quickPhoneText` is on or the player reads another language (`wantsText()`), then in that language. Otherwise the phone gets a plain typing field and the letters are on the TV. No new exception to the rule. The answer never before `result`. |
| Phone input | `letterTiles({ q, draft, onAnswer })` in `quickparts.js`: 48px tile buttons, a slots row, Backspace, Clear, Submit. A key press uses the first unused tile with that letter; a letter that is not there shakes the row. `typeField()` (one text field, autocorrect off, as the final-round answer form) for `spell` and for phones without letters. |
| Message | `answer { text, at }`. `hub.js` passes `text` on; `answerOf()` accepts a non-empty text cut to 60 characters. The server judges by text only. |
| Scoring | All or nothing, `pointsFor()`, Submit press is the time, one answer per player. |
| Seconds | `secondsOf()`: the question's own, else the larger of the section's (or 20) and `SPELL_SECONDS` 30. |
| Result | TV: slots fill with the answer one by one, then "4 of 6 got it right" and the fastest badge; no bars. Host: the answer all along, and at `result` the wrong answers typed, with counts (host only). Phone: right or wrong, own text, "The right answer was". |
| Editor | Three more kind pills. Spelling kinds hide the four answer rows and show Answer, a preview (anagram: tiles and **Shuffle again**; gaps: an example with holes), and "Other spellings that count" (commas between). Question rows get an answer chip and a kind badge. |
| Translations | `TRANSLATION_FIELDS.quickQ` gets `answer`; new slot id `sa<c>-<i>`. The Translations window and "Translate with AI" pick it up through `translationSlots()`. |
| AI and skill | New types in the rules, only when the user asks for spelling questions (a tick in the AI window; a "when asked" section in the skill). `"answer"` is the word, no `"options"`. A reply question with no options and a text answer is read as `spell`. `quiz_link.py` must not turn `answer` into `correct` for these. |
| Quiz links | `textOnly()` already keeps unknown text fields through `clean()`; a spell question with a clip lands in `left` as usual. |
| Play alone | `stepAlone()` passes `text`; `play.js` uses the same `letterTiles()` and `typeField()`. |
| Accessibility | Tiles are buttons with the letter as label; a used tile is dimmed, has a dashed edge and is `aria-disabled` (not colour alone). The slots row is a polite live region. Reduced motion: dim without the fade. |

## Build steps (one build agent each, in this order)

**Step 1: rules and file format (no screens)**
- Files:
  - `lib/spelling.js` (new)
  - `lib/validate.js`: types, limits, `checkQuick`
  - `lib/store-core.js`: `cleanQuick` leaves out `options` and `correct`, keeps `answer`, `accept`, a valid `scramble`
  - `lib/quick.js`: `secondsOf`, `openQuestion` with `mix`, `answerOf`, `isRightAnswer`, `closeQuestion`, the three views; guard every `src.options.length`
  - `lib/hub.js` line 575, `lib/alone.js`, `lib/languages.js`
- Tests:
  - `test/spelling.test.js` (new): repeated letters, æøå, the scramble is never the answer, same seed gives the same result
  - `test/quick.test.js`: scoring, undo and resume keep the shuffle; update the `QUESTION_TYPES` check at line 157
  - Who sees what: the answer is not in the TV or phone view before `result`, no letters on a phone with `quickPhoneText` off, a translated phone gets its own letters
  - `export.test.js` (an old quiz comes out byte-identical), `languages.test.js`, `alone.test.js`, `sharelink.test.js`, `server.test.js` (a text answer through the hub)
- Docs: `quick-quiz.md`, `docs/file-format.md`, `files.md`.

**Step 2: phone and Play alone**
- Files: `public/js/quickparts.js` (`letterTiles`, `typeField`, `mineRight` and `rightWas` for text), `phone.js` (`draft` gets `text`), `play.js` (also the key handler), `style.css`, `i18n.js`.
- Tests: `e2e:quick` and `e2e:play`, with a quiz saved through the API since the editor comes later. Screenshots at 390px for a 20-letter word, fade, backspace and result. `i18n`.
- Docs: `quick-quiz.md`, `web.md` "Play alone", `tests.md`.

**Step 3: TV and host**
- Files: `public/js/display.js` (`styleLine`, a letters block instead of `optionTiles` and `answerBars`, `verdictText`), `host.js` (`quickOptions`, badge, wrong answers, grey translation line), `public/js/quiz.js` if the `/quiz` preview lists options, `style.css`, `i18n.js`.
- Tests: `e2e:quick` (TV at open and result, at 720p too, glass on and off), `e2e:single`.

**Step 4: editor and samples**
- Files: `public/js/editor.js` (`quickFields`, `questionRow`, problem text `p-bad-letters`), `i18n.js`, `sets/quick-sample.json` and `sets/lynquiz.json` (one anagram each, with its translation).
- Tests: `e2e:quick` (dialog, Shuffle again, saved file), `e2e:board`; fix any test that counts sample questions.
- Docs: `editor.md`.

**Step 5: AI and the Claude skill**
- Files: `lib/aiquiz.js` (rules, `TYPE_NAMES`, `readQuickQuestion`, `quickGapsOf`, `quickSketch` and its one-line formatter, `parseQuickFill`, `summarizeQuick`, `duplicatesIn`), `lib/quizguide.js`, `skill/proquiz/scripts/quiz_link.py` (`convert_quick`, `check_quick`, `sentence`, `summary_lines`; letters counted with `unicodedata`), the AI window's tick in `editor.js`. Then `npm run skill`.
- Tests: `aiquiz.test.js`; `skill.test.js` (new `broken()` cases for `bad-letters`, fixture cases).
- Docs: `ai.md`. Tell the owner to upload the new skill zip.

**Step 6: finish**
- Full `npm test`, `npm run e2e`, `npm run test:web`, `npm run e2e:web`; look at the screenshots.
- `history.md`, `PLAN.md`, the README's list of question kinds, one line in `CLAUDE.md`'s Quick quiz paragraph.

## Risks

- **Answer leak.** The main risk. Step 1 tests search the whole TV and phone view for the answer before `result`.
- **Code that assumes `options` exists.** Known places: `quick.js` (answer handler, `closeQuestion`, views), `display.js`, `host.js`, `aiquiz.js` (`quickAnswers`, `quickGapsOf`), `quiz_link.py`. A miss is a crash, which the tests catch.
- **A rude or too-easy shuffle.** The maker has Shuffle again; AI-made and translated answers use the game's shuffle.
- **Long words on small phones.** 20 tiles is four rows at 320px. Check the screenshot.
- **Other alphabets.** Thai and Hindi marks stay with their letter; Arabic letters look detached as tiles. They work but are not tuned.
- **Phone keyboards for "Type the answer".** Autocorrect is turned off in the field, but some keyboards ignore that.
- **The Python checker and JS counting letters differently** for rare characters. The skill test runs both on the same cases.
- **Old versions drop the answers on import.** Accepted; say so in the release notes.

## Questions for the owner

1. **Tap letters or use the phone's keyboard for anagrams?** Recommended: tap. It keeps the fading, works for æøå and avoids autocorrect; a real keyboard also works. Switching later is small, since the typing field is built anyway.
2. **All three kinds now?** Recommended: yes. Missing letters reuses the anagram parts and can be dropped from every step without changing the rest.
3. **One try, or keep trying until time is up?** Recommended: one try, like every other kind.
4. **Should "cafe" count for "café"?** Recommended: no, since å and a must differ in Norwegian. The maker adds "cafe" under other spellings that count.
5. **Who picks the hidden letters in Missing letters?** Recommended: the game, about half. Choosing them by hand can come later.
6. **Phones with "question text on phones" turned off:** recommended a plain typing field, with the letters only on the TV. The other choice is to send the letters to phones anyway.
7. **Should the AI add spelling questions by itself?** Recommended: only when asked.

## Notes from the build

### Step 1 (2026-12-10): rules and file format

**Built:** `lib/spelling.js` (new, pure, no imports); the three types with `answer`/`accept`/`scramble` in `validate.js` (`SPELL_TYPES`, `isSpelling`, the limits, `checkQuick`) and `store-core.js` (`cleanQuick`); the reducer and the three views in `quick.js`; `text` passed on by `hub.js` and `alone.js`; `languages.js` (`answer` as a translatable field, slot id `sa<c>-<i>`). How it works is in `quick-quiz.md` "Spelling questions"; the file fields are in `docs/file-format.md`.

**Checked against the old code:** `clean()`, `cleanTranslations()` and every host, TV and phone view through a whole game give exactly the same bytes as v2.7.2 for the four samples and the two example quizzes.

**What the next steps get (the exact shapes):**

- `lib/spelling.js`: `lettersOf(text)` → list of letters; `keyOf(text)`; `sameAnswer(a, b)`; `partsOf(text)` → `[{ letter } | { sep }]`; `scramble(letters, mix)`; `hiddenPlaces(letters, mix)`; `scrambleOk(saved, answer)`; `puzzleOf(type, answer, mix, saved?)` → `{ slots, letters }` or `null`. The editor's preview (step 4) can call `puzzleOf()` with any number for `mix`; **Shuffle again** saves `scramble(lettersOf(answer), newNumber).join('')` as `scramble`.
- `lib/validate.js`: `SPELL_TYPES`, `isSpelling(q)`, `MIN_LETTERS` 3, `MAX_LETTERS` 20, `MAX_SPELL_ANSWER` 40, `MAX_ACCEPT` 5, `MAX_TYPED` 60, `SPELL_SECONDS` 30.
- **Phone view** (`quickPhoneView`, and so `aloneView`), `view.q`:
  - always: `type` (`'anagram' | 'gaps' | 'spell'`), `n: 0`, `seconds`, `points`, `mine` (`null` or `{ text }`)
  - with texts (`quickPhoneText` on, or the player reads another language; always when playing alone): `question` from `ready`; from `open` `options: []`, and for anagram and gaps `slots` and `letters`. `spell` has neither.
  - `slots`: one entry per place. `null` = a place to fill; `' '` or `'-'` = between words (never to fill); any other text = a given letter (gaps only). `letters`: the tiles, upper case, one text each (a letter may be more than one character when it has marks: never split or re-case it). The number of `null`s always equals `letters.length`.
  - from `result`: `right` (true/false, also false when nothing was sent), `correct: []`, `gained`, `fastest`; with texts also `answer` (the word as the maker wrote it, in the player's language). `mineRight()` and `rightWas()` must use `q.right` and `q.answer` for these kinds, not `q.correct`.
  - a phone **without** texts gets no `slots`, `letters`, `question` or `answer` at all: show `typeField()` for every spelling kind, and at the result only right or wrong with the player's own text.
- **What the phone sends:** `{ type: 'answer', text, at }`; alone: `stepAlone(state, { type: 'answer', text, now })`. `text` is the **whole word**: for an anagram the picked letters in order; for gaps the slots read left to right with the picked letters filled in (the given letters included). Spaces and hyphens may be left out or sent, it makes no difference. An empty text is refused (the same state comes back and the player may still answer), so keep Submit disabled until every place is filled (or something is typed).
- **TV view** (`quickDisplayView`), `view.q`: `type`, `question`, `n: 0`; from `open` `options: []`, `slots`, `letters` (main language; not for `spell`); from `result` `answer`, `correct: []`, `counts: []`, `nRight`, `fastest`. `aloneMedia()` is unchanged.
- **Host view**: `q.answer` from `ready`, `q.slots`/`q.letters` (as the TV, from `ready`), `q.answers[id] = { text, at }`, and from `result` `q.wrong: [{ text, n }]`. Typed text is tidied by the server (one line, no control characters, 60 characters) but is still what a player wrote: put it on the page as text, never as HTML.

**Deviations from the plan, and choices it left open:**

1. **A phone without question texts gets no word at the result either** (only `right` and its own text). The plan's table says the phone gets `q.answer` from `result`; with the texts off that would be a new exception to "who sees what", which the plan also rules out. The TV shows the word.
2. **`bad-letters` also covers** an answer with no letters at all ("?!") and one over 40 characters, for all three kinds, so a hand-written file is flagged instead of silently cut. `clean()` cuts to 40 as well.
3. **`scramble` is saved as one upper-case text** ("MOKARDEMEM"), and `accept` as a list of texts.
4. **`TRANSLATION_FIELDS.quickQ` is `['question', 'answer']`**, as planned, but `clean()` and `cleanTranslations()` keep a translated `answer` only on a spelling question, and a spelling question keeps no translated `options`.
5. **`MAX_TYPED` 60 and `q.wrong`** are computed for the host in the view (not stored in the state); the same wrong word (by letters) is counted once.
6. **"Type the answer" shows no slots**, not even the number of letters, on any screen.
7. **`state.q.mix` is a whole number** (`floor(nextRandom(s) × 2³²)`), drawn only for spelling questions.
8. **Kept out on purpose until their steps** (each is one line to undo):
   - `public/js/editor.js` `quickFields()`: the kind pills leave out `SPELL_TYPES` (a local `kinds` list), so the editor looks and behaves as before. Step 4 removes the filter. Until then, **opening a spelling question in the editor's dialog and saving would turn it into a pick-one question**.
   - `lib/quizguide.js` `limits().questionTypes` leaves out `SPELL_TYPES`, so `skill/proquiz/limits.json` and the Python checker are untouched and `test/skill.test.js` stays green without running `npm run skill`. Step 5 removes the filter, teaches `quiz_link.py` the kinds and adds the `bad-letters` cases to `skill.test.js` (its "every code was hit" check does not see `bad-letters` yet, because no sample has a spelling question).
9. **Not guarded yet (later steps, as the plan lists them):** `phone.js`, `quickparts.js`, `play.js`, `display.js`, `host.js` and `aiquiz.js` (`quickAnswers` reads `q.options.length`) still assume `options`. Nothing reaches them with a spelling question until a quiz with one is saved through the API or imported, which is how Step 2's browser tests will start.

**Tests added:** `test/spelling.test.js` (7); 11 "spelling:" tests in `quick.test.js`; 2 in `alone.test.js`; 1 each in `languages.test.js`, `sharelink.test.js` and `server.test.js` (port 3482); 2 in `export.test.js`.

### Step 2 (2026-12-11): phone and Play alone

**Built:** `letterTiles()`, `typeField()`, `answerParts()`, `spellKey()` and `ownText()` in `public/js/quickparts.js`, with `mineRight()` and `rightWas()` reading `q.right` and `q.answer` for the spelling kinds; `phone.js` and `play.js` use them (`draft` is now `{ picks, text, sent }`); the styles are one block in `style.css` ("Spelling questions on a phone"); eight texts in `i18n.js` (`spell…`). How it works is in `quick-quiz.md` "Spelling questions" ("On the phone and on `/play`").

**Deviations from the plan, and choices it left open:**

1. **`answerParts({ q, draft, onAnswer })` is new**: it picks `choiceButtons()`, `letterTiles()` or `typeField()`, so the two pages have one line each. `typeField()` takes the same three arguments as the others.
2. **The key handling lives with the tiles, not in each page**: `spellKey(e)` finds the tiles on the page and hands them the key; phone.js (which had no key listener) and play.js call it. In play.js it is asked first, so 1–4, Enter and Space work as before on the other kinds.
3. **The tile class is `.letter-tile`** (`.tile` is the board's), the places are `.slot`.
4. **A used tile stays in its place** (dimmed, dashed edge, a little smaller) rather than disappearing, so the row never jumps and Backspace puts the letter back where it was. Tapping a filled place does nothing: Backspace and Clear are the only ways back.
5. **Tiles are 56px up to 12 letters and 48px above.** Twenty letters: two rows of ten places, and four rows of tiles at 390px, five at 320px (the plan guessed four; the `/play` panel is 246px wide inside at 320px). The page then scrolls a little on a short phone.
6. **"You wrote: …" is shown on every result with an answer** (right and wrong) and on the phone's "Answer locked in" screen. For the tile kinds it is the tiles' upper-case letters; for a typed answer it is what was typed.
7. **The typing field is focused when it appears**, so a laptop can type at once and a phone that allows it opens its keyboard. Submit there needs any typed character (the server refuses only an empty text).
8. **A text for the Submit button of its own** (`spellSubmit`: "Submit" / "Send inn"), since `quickSubmit` says "Submit answers".
9. **Outside the plan:** `/play`'s top row was wider than a 320px phone before this step (361px); the language buttons now sit closer at 370px and narrower, because the 20-letter screenshot at 320px is checked for width.
10. **The browser test of the phones runs on a second server (port 3461) without a TV or host page**, because `display.js` and `host.js` do not know the kinds yet. The game is moved with `srv2.hub.dispatch`.

**What step 3 (TV and host) must know:**

- `display.js` and `host.js` are untouched and still assume `options`; `quickparts.js`, `phone.js` and `play.js` are safe (`answerParts()`, and the phone's "answered" screen has its own branch for these kinds).
- The spelling game in `test/e2e-quick.mjs` is the last block (search for "Spelling questions on the phones"). Add a TV and a host page to it there (`browser.newContext()` on `base2`; the suite's `open()` helper uses the first server), and replace `go({ type: 'next' })` with the host's keys where that is the point of the test. Its quiz and helpers (`places`, `tiles`, `tapLetter`, `spellOut`, `openNext`) can be reused. The seed is fixed (`start` with `seed: 21`).
- For the TV's letters, the phone's look can be reused: `.spell-slots`/`.slot` (places; `--cols` on the row, sizes in `cqw`) and `.letter-tile`. They are sized for a phone, so the TV needs its own sizes. The phone's used-tile state is local to each phone: the TV's row has nothing to fade.
- The phone shows the word in the **player's** language at the result, and the page's own language follows it (a Norwegian reader gets "Du skrev" and "Riktig svar").
- `e2e:single` plays the TV inside the host page: a spelling question there will hit `display.js` too.

**Tests added:** the spelling block in `test/e2e-play.mjs` (fixture `spelling`, screenshots `play-spell-*.png`) and the spelling game at the end of `test/e2e-quick.mjs` (`quick-spell-phone-*.png`).

### Step 3 (2026-12-11): TV and host

**Built:** on the TV (`display.js`) `spellPuzzle()` while the answers are open and `spellAnswer()` at the result, with `styleLine()` saying what to do for the three kinds; on the host page (`host.js`) `quickSpelling()` and a kind badge for every kind but pick-one; one block at the end of `style.css` ("Spelling questions on the TV and the host page"); seven texts in `i18n.js` (`quickStyleAnagram`, `quickStyleGaps`, `quickStyleSpell`, `quickAnswerIs`, `quickAlsoRight`, `quickHostOnTv`, `quickWrongTyped`). How it works is in `quick-quiz.md` "Spelling questions" ("On the TV", "On the host page").

**Deviations from the plan, and choices it left open:**

1. **`public/js/quiz.js` is untouched**: the `/quiz` preview shows only the name, kind, number of questions and description, never options.
2. **The TV's classes are its own** (`.tv-spell`, `.tv-slots`, `.tv-slot`, `.tv-letter`), not the phone's `.spell-slots`/`.slot`/`.letter-tile`, since those are sized for a phone and are buttons. Everything is sized from the number of places and letters, so 20 letters are one row at 1080p and 720p.
3. **The letters stand where the answer tiles would be** (under the clock), bigger when there is no picture or clip above (`.roomy`). At the result the word takes the bars' place in the middle.
4. **"Type the answer" shows nothing on the TV while open** (no places, as decided in step 1): only the question and the line "Type the answer". At the result the word is shown as places like the others.
5. **The verdict line waits for the last letter** (100 ms a letter after half a second: about 1.5 s for 8 letters, 3 s for 20). With reduced motion nothing waits.
6. **An answer with more than letters** ("Rock 'n' roll") is also shown as written under the places at the result.
7. **The host also sees** "Also counts: …" (the question's `accept`) and "On the TV: …" (the mixed-up letters; for missing letters the word with `_` first). The wrong answers are pills with `×n`, also when n is 1.
8. **The kind line and badge use the same three texts** on the TV and the host page.
9. **Tests:** the phone test's "two rows of ten" check failed once while the TV pages were added (a letter still popping in moved its top edge); it now reads `offsetTop`.

**What step 4 (editor and samples) must know:**

- A quiz with spelling questions now plays on every screen, so the samples can get one. The seed decides the letters: a test that reads the TV's letters should compare them with the phone's, not with a fixed text.
- The texts `quickStyleAnagram`, `quickStyleGaps` and `quickStyleSpell` are instructions ("Unscramble the letters"). The editor's kind pills probably want names of their own ("Anagram", "Missing letters", "Type the answer").
- The host shows `accept` as "Also counts", so the editor's field "Other spellings that count" has somewhere to be seen in a game.
- For the editor's preview the TV's look can be reused inside any box: `.tv-spell` with `--n`, `--m` and `--w` (the width to fit, 84vw by default; sizes are in `vh`, so a preview needs its own caps), or the phone's `.spell-slots`/`.letter-tile`, which are in `rem` and fit a dialog better.
- `display.js` and `host.js` no longer crash on a question without `options`; a question the editor leaves half-made (no `answer` yet) shows an empty answer on the host and no places on the TV.
- Still open from step 1: the editor's kind pills filter out `SPELL_TYPES`, and saving a spelling question from the dialog turns it into pick-one until step 4 removes that.

**Tests added:** the TV and host parts of the spelling game in `test/e2e-quick.mjs` (`quick-spell-tv-*.png`, `quick-glass-off-spell-tv-*.png`, `quick-spell-host-*.png`) and the last part of `test/e2e-single.mjs` (`single-spell-*.png`).

### Step 4 (2026-12-11): editor and samples

**Built:** the three kinds in the editor's question dialog (`quickFields()` in `public/js/editor.js`: Answer, the preview with **Shuffle again**, "Other spellings that count"), the word and the kind on a question's row (`questionRow()`), the problem texts, one block in `style.css` (after `.ed-kind-pills`) and 17 texts in `i18n.js`; one anagram in each Quick sample. How it works is in `editor.md` "A word to spell".

**Deviations from the plan, and choices it left open:**

1. **The kind pills moved above both columns of the dialog** (`.ed-q-top`, returned by `quickFields()` as `top`). Six pills in the left column were two rows, and a plain question then needed scrolling at 1280×800 (a check in `e2e:quick`). On a laptop they are one row; on a phone three rows of two.
2. **The dialog always saves `scramble` for an anagram**, so "what you see is what the players get" holds: a changed answer gets new letters at once, and an anagram that came without letters (by hand, or from an AI) gets the ones shown as soon as its dialog is opened (saved when it closes). Only a built-in sample is left alone, and the samples have their own.
3. **Three problem texts, not one:** `p-bad-letters` (missing letters: "3 to 20 letters"), `p-bad-letters-anagram` ("… and at least two different ones") and `p-bad-letters-spell` ("a letter or a number, and at most 40 characters"), picked by the question's kind in `problemText()`. The validator still has the one code `bad-letters`.
4. **The pills have names of their own** (`edStyleAnagram` "Anagram", `edStyleGaps` "Missing letters" / "Manglende bokstaver", `edStyleSpell` "Type the answer" / "Skriv svaret"); the row's kind badge uses the same three.
5. **Switching kind:** both sets of fields live on in the dialog until it closes, and only the chosen kind's are saved (a spelling kind deletes `options`, `correct` and the translated `options` from the quiz; the others delete `answer`, `accept`, `scramble` and the translated `answer`; switching back puts them in again). Outside the plan: from pick-one with exactly one right answer and no word yet, that answer becomes the word.
6. **More than five other spellings:** the first five are saved and the line "Only the first 5 count" shows. Only a comma separates them.
7. **The seconds field** shows 30 (or the section's, if longer) for a spelling kind, with the hint "A word to spell gets at least 30 s"; the row's seconds badge and the slowly appearing picture's cap use `secondsOf()` too.
8. **The Answer's hint turns red** while the word cannot be used, since the problems list is behind the dialog.
9. **The samples' anagram is the sixth question of the first section** (Elephant / Elefant, `scramble` NAPHELET / FALNETE, translated both ways), so the samples have 16 questions and the first section 6. Tests that counted were changed: `quick.test.js`, `alone.test.js`, `server.test.js` (15 → 16), "Question n of 5" → "of 6" in `e2e-quick.mjs`, and `export.test.js` checks "no new fields" on the samples without their anagram.
10. **`test/skill.test.js` checks the samples without their anagram** (`known()` at the top), because the skill's Python script does not know the kinds before step 5. Step 5 must remove it.
11. **New texts have no full stop at the end** (the owner's rule for all apps); the older hints next to them still have one.

**What step 5 (AI and the Claude skill) must know:**

- The editor can now make all three kinds, so the AI windows meet them in real quizzes:
  - **"Fill the gaps with AI"** (`gapsOf()` → `quickGapsOf`) reports a spelling question as lacking `options` and `correct` (checked on the sample: `need: ['options', 'correct']`), also when its answer is there. It must ask for `answer` instead, and `parseQuickFill` must never put `options` on one.
  - `quickAnswers` reads `q.options.length` (step 1's note).
- Remove `known()` in `test/skill.test.js` and the filter in `lib/quizguide.js` `limits().questionTypes` together, once `quiz_link.py` knows the kinds; then the samples exercise them, and `bad-letters` gets its `broken()` cases.
- An AI-made anagram needs no `scramble`: the game mixes it, and the editor gives it one the first time its dialog is opened.
- The AI window's tick ("spelling questions too") goes in `openAiDialog()`; the kind names for a summary can reuse `edStyleAnagram`, `edStyleGaps` and `edStyleSpell`.
- `sets/quick-sample.json` and `sets/lynquiz.json` are also what `npm run skill` and the skill tests read: after step 5, check the sample links still open (the anagram has no file, so it stays in a text-only link).
- Seen, not changed: the section card's button says "+ Add a question" (the owner's rule is no plus on buttons).

**Tests added:** the block "A word to spell" and the sample's anagram (read-only dialog; played as question 6 on the TV, an English phone and a Norwegian phone) in `test/e2e-quick.mjs` (`quick-editor-anagram.png`, `-1280`, `-390`, `quick-editor-anagram-bad.png`, `quick-editor-gaps.png`, `quick-editor-spell.png`, `quick-editor-sections-spelling.png`, `quick-tv-sample-anagram.png`, `quick-phone-sample-anagram-norwegian.png`); the anagram check in `quick.test.js` "the sample quick quizzes are valid".

### Step 5 (2026-12-11): AI and the Claude skill

**Built:** the spelling rules and example (`spellingRules()`, `EXAMPLE_SPELLING`, `quickRules(…, { spelling })`), the readers (`readSpelling()`, `TYPE_NAMES`), the gaps, sketch, fill, summary, duplicates and translate parts in `lib/aiquiz.js`; the tick "Spelling questions too" in `openAiDialog()` and the note's and fill window's lines in `editor.js` (5 texts in `i18n.js`: `aiSpelling`, `aiKindAnagram`, `aiKindGaps`, `aiKindSpell`, `aiGapWord`); `lib/quizguide.js` (the section "Spelling questions" in `format.md`, five more entries in `limits.json`); `quiz_link.py` (`letters_of()`, `is_spelling()`, `convert_quick()`, `check_quick()` with `check_options()`, the sentences, the summary, the same-answer note); SKILL.md's section "Spelling questions (only when asked)". How it works is in `ai.md` "Spelling questions (only when asked)".

**Deviations from the plan, and choices it left open:**

1. **How many:** with the tick the request asks for "about 1 in 4 questions, at least one in every section, all three kinds over the quiz". The skill says the same when the user names no number, and all of them for "a spelling quiz".
2. **The rules are a list of their own** (`spellingRules()`), not more lines in `quickRules()`: the main rules stay word for word as they were (only the first rule's list of types grows, and only with the tick), so a request without the tick is unchanged.
3. **Other spellings:** the AI may write `"accept"` (at most 5), and a list as `"answer"` is read as the word plus other spellings. The plan only named `"answer"`.
4. **"Fill the gaps" has no tick.** The spelling rules are in the request whenever the quiz already has a spelling question, and a new question (fill up to N) may be a spelling question only in a section that already has them. A quiz without any is asked exactly as before.
5. **A picture or clip question with its word and no text is complete** for the fill (the ordinary kinds count such a question as skipped); one without its word is skipped.
6. **An untyped text answer without options is `spell` in ProQuiz's reader only.** The skill's script does not guess: it must give what `validateSet()` gives for the same file (`bad-options`, `bad-correct`), and Claude always writes the type. Its `answer` is now left alone when a question has no options at all (before: `answer-not-option`).
7. **The script drops stray `options` and `correct`** from a spelling question (ProQuiz's `clean()` would too), and a number as the word is `no-answer` ("as a text in quotes"), as in `validateSet()`.
8. **One sentence for `bad-letters`** in the script (it names all three limits); the editor has three.
9. **The summary's spelling counts are only there when the quiz has such a question** (`summary.anagram` is `undefined`, not 0, in a quiz without), so older callers and tests see the same object as before.
10. **A translated word is not checked for its letters** anywhere (not by `validateSet()`, so not by the script): a translation of two letters still plays.

**What step 6 (finish) must know:**

- `npm run skill` was run: `skill/proquiz/format.md` and `limits.json` are regenerated, the zip is in `dist/proquiz-skill.zip` and the skill is installed in `~/.claude/skills/proquiz/`. **Tell the owner to upload the new zip to claude.ai** (Customize > Skills). Run it again if a rule, an example or a limit changes.
- Not run in this step: the full `npm run e2e`, `npm run test:web`, `npm run e2e:web`. The by-hand list in claude-plan.md could get one line: ask Claude for "a quiz with anagrams" and check the link opens with the words.
- The release notes should say: older versions drop the answers of spelling questions on import (step 1), and the skill must be uploaded again.
- Seen, not changed: `EXAMPLE_SPELLING`'s anagram is the same question as the samples' (Elephant); the section card's button still says "+ Add a question".
- `README`, `PLAN.md`, `history.md`, `CLAUDE.md` (the AI paragraph could name the spelling tick) are untouched.

**Tests added:** five "spelling: …" tests in `test/aiquiz.test.js`; in `test/skill.test.js` the letter-counting test, the `bad-letters` copies in `broken()`, four fixture cases in `test/fixtures/skill-cases.json` (good with `words`, two letter traps, the untyped answer) and the summary lines; the tick and two spelling questions in the AI reply in `test/e2e-quick.mjs` (`quick-editor-ai-dialog-spelling.png`).

### Step 6 (2026-12-11): finish

**Read through for "the answer never before the result":** `quickDisplayView()`, `quickPhoneView()`, `quickHostView()` and `puzzleFor()` in `lib/quick.js`, `lib/spelling.js`, what `lib/hub.js` passes on, and the pages (`display.js`, `phone.js`, `quickparts.js`, `host.js`). The TV and the phones get `slots` and `letters` from `open` and `answer` only when `settled()`; `keys`, `mix`, `accept`, `scramble` and the other players' typing never leave the host; a phone without the question texts gets no letters and no word at all. The mixed-up row is never the word itself (`scramble()`), except where it can't be helped (a translated word of one letter, or of one letter repeated: a translation's letters are not checked, step 5's note 10). In single-screen mode the host page shows the TV view until the host presses H, as for every other kind. Typed text is put on the page as text. **Nothing to fix.** The tests that hold it: "spelling: who sees what" and "a phone without the question texts" in `test/quick.test.js` (every phase, seven seeds, texts on and off, three languages).

**Tests at the end:** `npm test` 407 pass; `npm run e2e` all nine suites pass (10 min 37 s; `e2e:quick` and `e2e:play` are about 3 minutes each now); `npm run test:web` 33 pass; `npm run e2e:web` passes. No suite needed a second run. Screenshots looked at: the tiles fading on a phone, the TV at the result, the host's result with a wrong answer, the editor's anagram dialog, the single-screen TV view.

**Docs:** `CLAUDE.md` (the Quick quiz and AI paragraphs, the map row, the test timings), `README.md` (the six kinds, the editor, the AI tick, the skill), `PLAN.md`, `history.md`, `claude-plan.md` (the by-hand check "a quiz with anagrams").

**Seen, not changed** (as steps 4 and 5 noted): the section card's button says "+ Add a question" and some older hints end with a full stop; the owner's rules say no plus and no final full stop.

**For the release notes:** older versions can't play spelling questions and drop their answers on import; the skill zip must be uploaded again.

