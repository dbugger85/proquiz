# Spelling questions for the Quick quiz: plan

Status: plan only, nothing built. Written 2026-12-10 by a Fable planner for the owner to review. Owner's words: "add anagrams and other spelling questions as a question type for quick quiz" and "For anagrams, it should fade out each letter used when player types".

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
