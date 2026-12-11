# Ask Claude for a quiz, get a link: the ProQuiz skill

**Approved 2026-12-10** with all recommended answers: name `proquiz`; `npm run skill` installs into Claude Code; no README line yet; the file fallback is enough (no stored short links); defaults are a 5 × 5 board with a final, medium, in the user's language. Decided by the owner on 2026-12-10 (share-plan.md, "After this release"). Scope: the skill. The MCP server was dropped (one line under "Later").

## For the owner, in plain language

- **What you get:** you say "make me a quiz about the 80s" to Claude. Claude writes the quiz, checks it, and answers with a link. You tap the link, the "You got a quiz" page opens, and you press **Add to my quizzes**.
- **Where it works:** Claude Code on this laptop, claude.ai in the browser, and the Claude phone app. On claude.ai and the phone, "Code execution" must be on, because Claude runs a small checking program.
- **How you install it:** one command (`npm run skill`) makes `dist/proquiz-skill.zip` and puts the skill into Claude Code. For claude.ai you upload that zip once under Customize > Skills > Add; the phone app then has it too.
- **What it can make:** board quizzes (with round 2 and a final) and Quick quizzes, in any of ProQuiz's languages, with translations if you ask. No pictures or sound: a link is text only, and you add those in the editor afterwards.
- **What does not change:** nothing on the website, in the game or in the laptop program. ProQuiz still never contacts an AI. The quiz travels inside the link, and nothing is stored anywhere.
- **The one weak spot:** the link is long (about 1,500 to 5,000 characters) and Claude has to copy it exactly. If a link ever fails to open, Claude can also give you the quiz as a file to import. We test this before calling it done.
- **Always check the answers.** An AI can get facts wrong, here as in the editor's AI dialog.

## Decisions in this plan

| Question | Decision | Why |
| --- | --- | --- |
| Where does the skill live? | Source in the repo at `skill/proquiz/`. `npm run skill` copies it to `~/.claude/skills/proquiz/` and zips it. | In the repo it is tested and versioned with the rules it copies. A personal skill works in every folder, not only inside the repo. A copy (not a symlink) so a half-edited repo never breaks the owner's skill. |
| What does Claude write? | The quiz format of `docs/file-format.md`, but Quick questions use `"answer"` (the option's text) and `"type"` including `"any"`, exactly as `quickRules()` asks. The stored form (`correct` as a number or list) is accepted too. | The rules text is reused word for word from `lib/aiquiz.js`. AIs copy a text more reliably than a position (comment on `EXAMPLE_QUICK`). |
| How much of ProQuiz is ported to Python? | The text rules of `validateSet` (exact same problem codes), the `answer` → `correct` step, and a few stricter length checks. `clean()` is not ported. | `decodeShare()` runs `textOnly()`/`clean()` on every link it reads, so tidying happens anyway. Porting `clean()` and the translation tidying would double the code that can drift. |
| How do rules and limits stay in step? | A generator writes `skill/proquiz/format.md` and `limits.json` from the JS. Both are committed, and a test fails when they are stale. The Python reads `limits.json` and holds no numbers of its own. | One source: `lib/aiquiz.js`, `lib/validate.js`, `lib/sharelink.js`, `lib/languages.js`. |
| Who proves the Python right? | `test/skill.test.js`, part of `npm test`: links decode with `decodeShare`, and the checks agree with `validateSet` on samples and on automatically broken copies. | Python logic can only drift if a test goes red. |

## What gets built

```
skill/proquiz/
  SKILL.md                 hand-written: when to use, the steps, how to answer
  format.md                generated: format, rules, limits, examples (do not edit)
  limits.json              generated: every number and list the script needs
  scripts/quiz_link.py     Python 3, stdlib only (json, zlib, base64, sys, argparse, pathlib, datetime, webbrowser)
lib/quizguide.js           pure: builds the format text and the limits object
scripts/skill-build.mjs    writes format.md + limits.json, zips, installs
test/skill.test.js         generated files fresh, Python vs JS, the zip
test/fixtures/skill-cases.json   hand-made cases with expected results
```

### SKILL.md (hand-written, short)

- Frontmatter: `name: proquiz`; `description` of **at most 200 characters** (the claude.ai limit; Claude Code allows more, one text serves both). Draft: "Makes a ProQuiz quiz (Jeopardy-style board or multiple-choice Quick quiz) and returns a link that opens it. Use when asked to make, write or fix a quiz for ProQuiz." A test checks the length.
- Steps for Claude:
  1. Settle kind (board when the user says Jeopardy-style or board; Quick when they say multiple choice or "quick"; otherwise ask once (the question names no other quiz app), board if asking is impossible), size, difficulty and language from the request. Ask when the topic is missing. Defaults follow the editor's dialog: 5 categories of 5 with a final, or 3 sections of 5, medium.
  2. Read `format.md`, write the quiz as JSON to a file.
  3. Run `python3 scripts/quiz_link.py quiz.json`.
  4. If it lists problems, fix the JSON and run again.
  5. Answer with the title, a one-line summary, the link, and "check every answer".
- Link rule: give the link as one markdown link, copied character for character from the script's output. Never retype, shorten or wrap it.
- Claude Code: add `--open` to open the link in the browser when the user wants that.
- Fallback: when the script says the quiz is too big for a link, or the user reports a broken link, run with `--file` and hand over the `.proquiz.json` (Editor > Import).
- Languages: `lang` is the main language; translations only when asked (shape in `format.md`).
- No pictures or sound: say so if the user asks for them.

### format.md and limits.json (generated)

`lib/quizguide.js` exports `formatGuide()` (a string) and `limits()` (an object). It has no Node modules, so the same text can feed something else later. It needs small exports from `lib/aiquiz.js` and no behaviour change there: `LEVELS`, `RULES`, `quickRules`, `EXAMPLE`, `EXAMPLE_ROUND2`, `EXAMPLE_QUICK`, and the text limits `MAX_NAME` (40), `MAX_TITLE` (80), `MAX_QUESTION` (300), `MAX_ANSWER` (120).

`format.md` contains:
- The board shape with `round2` and `final`, and the points rule from `valuesFor()` (100 steps, round 2 double).
- The Quick shape with `type` and `answer`, plus the optional `seconds` and `points`.
- The rule lines of `RULES` and `quickRules()` word for word, and the five difficulty levels.
- The examples in English and Norwegian.
- Optional fields: `description`, `lang`, `languages`, and `translations` per item as in the header of `lib/languages.js`, with the list of language codes.
- The hard limits, and what a link cannot carry (the `MEDIA` list of `sharelink.js`, `cover`, `credits`).

`limits.json` contains: the caps of `validate.js` (categories, questions, sections, section questions, options, option length, seconds range, points, question types, minimum order options, description length), the text limits above, the specials (`KINDS` of `lib/crazy.js`), the language codes, `FORMAT_VERSION`, `LINK_VERSION`, `MAX_SHARE_CHARS`, `WEBSITE` and the media field names.

### scripts/quiz_link.py

```
python3 quiz_link.py quiz.json [--site URL] [--file OUT.proquiz.json] [--open] [--json]
python3 quiz_link.py -          (reads the quiz from stdin)
```

1. **Read.** Accepts a bare quiz or `{ "proquiz": 1, "set": {…} }`. Text that is not JSON gives the problem `not-json`.
2. **Strip.** Removes what a link cannot carry (the media fields, `cover`, `credits`) and notes it.
3. **Convert Quick questions.**
   - `answer` (a text or a list of texts) is matched to the options, trimmed and case-insensitive, and becomes `correct`. No match gives `answer-not-option`.
   - `type: "any"` becomes a pick-one with a list. `multi` always gets a list.
   - `order` loses any `answer`.
   - When both `answer` and `correct` are present, `answer` wins.
4. **Check.** A port of the text rules of `validateSet` with the same codes and the same `c`, `i`, `r`: `not-a-set`, `no-title`, `bad-description`, `no-categories`, `too-many-categories`, `no-category-name`, `no-questions`, `too-many-questions`, `bad-value`, `no-question`, `no-answer`, `bad-special`, `no-final-category`, `no-final-question`, `no-final-answer`, `no-sections`, `too-many-sections`, `no-section-name`, `bad-seconds`, `too-many-section-questions`, `bad-options`, `bad-type`, `order-options`, `bad-correct`, `all-correct`, `bad-points`. It keeps the early return when there is no first board.
5. **Stricter extras** (things `clean()` would cut silently, or the editor's boxes don't allow):
   - `too-long` with a `field`, for title, names, question, answer, option and final category.
   - `unknown-language` for a `lang`, a `languages` entry or a `translations` key that is not in the list or not declared.
   - Notes only, never blocking: an option over 60 characters, a Quick question over 120, the same answer twice.
6. **Encode.** `json.dumps({"proquiz": V, "set": set}, ensure_ascii=False, separators=(",", ":"))` → UTF-8 → `zlib.compressobj(9, zlib.DEFLATED, -15)` → `base64.urlsafe_b64encode` without `=` → `<site>/quiz#d<LINK_VERSION>.<data>`. A fragment over `MAX_SHARE_CHARS` gives `share-too-big`, with its length and the advice to cut questions or translations, or use `--file`.
7. **Print.**
   - Plain mode: problems as sentences with the place ("Section 2, question 3: the answer "Oslo" is not one of the options"). On success: a short summary, the right answer of every Quick question (so Claude can catch a wrong mark), the link alone on its own line, and its length.
   - `--json`: `{ ok, problems, notes, set, link, chars }`, for the test.
   - Exit codes: 0 fine, 1 problems, 2 bad usage or an unreadable file.
8. **`--file`** writes `{ proquiz, app: null, exported, set }` for Import. **`--open`** calls `webbrowser.open(link)`.

Porting traps the build agent must handle (each one gets a case in the fixtures):
- `Number.isInteger`: Python's `True` is not an integer here, and `1.0` is.
- Lengths are counted the way JavaScript counts them (UTF-16 units), so an emoji counts as 2.
- A `null`, a list or a text where an object is expected must give the same codes as JS does with `?.`, never a crash.
- `text(x)` means a string that is not only whitespace.
- A lone surrogate in a text must end as the problem `not-json` or `bad-text`, not as a traceback.

### scripts/skill-build.mjs and package.json

- `npm run skill`: regenerates `format.md` and `limits.json`, zips to `dist/proquiz-skill.zip` with the single folder `proquiz/` inside (`zip -q -r -X`, as `scripts/build.mjs` does; no `__pycache__`), copies the folder to `~/.claude/skills/proquiz/`, and prints the next step for claude.ai in plain words.
- `npm run skill -- --no-install`: everything except the copy.
- `--check` mode (used by the test): writes nothing, exits 1 when a generated file is stale.
- `dist/` is already in `.gitignore`.

## Tests (`test/skill.test.js`, runs in `npm test`)

All Python cases go through one process (a `--cases` batch mode in `--json` form) to keep the run short. When `python3` is not installed, the Python tests are skipped with a clear message and the rest still run.

1. **Fresh:** `format.md` and `limits.json` on disk equal what `lib/quizguide.js` produces now. `format.md` contains every line of `RULES` and `quickRules()`. The `SKILL.md` description is at most 200 characters and the name is `proquiz`.
2. **Links decode:** for the four built-in quizzes, the two in `examples/` and the good fixture cases, `decodeShare(link)` succeeds, `pkg.set` deep-equals `textOnly(set from --json).set`, `validateSet(pkg.set)` is empty and `packageSets(pkg)` accepts it. The link starts with `WEBSITE + '/quiz#d1.'` and passes `isShareLink`. No file name survives from the samples that have pictures.
3. **Checks agree, by mutation:** from each sample (media stripped) the test makes a few hundred broken copies from a fixed list: delete a field, set it to `null`, `""`, `"  "`, `0`, `-1`, `1.5`, `true`, `[]`, `{}`, a too-long list, a wrong `correct`, a duplicated `correct`, every option right, an unknown `type`, an `order` with two options. For each copy the Python's `validateSet`-class problems equal `validateSet(copy)` exactly (code, `c`, `i`, `r`, as sorted lists).
4. **The `answer` form:** for fixture quizzes written as an AI writes them, the Python's converted set equals `parseReply(JSON.stringify(input)).set` from `lib/aiquiz.js` on kind, type, options and `correct`. Covered: choice, true or false, multi, any, order.
5. **Extras:** the fixtures list the expected codes for `too-long`, `answer-not-option`, `unknown-language`, `share-too-big` (a 10 × 30 Quick quiz), `not-json`, and the traps above.
6. **`--file`:** the written file goes through `packageSets()` and validates.
7. **The zip** (only when the `zip` command exists): built into a temporary folder, it lists exactly `proquiz/SKILL.md`, `proquiz/format.md`, `proquiz/limits.json` and `proquiz/scripts/quiz_link.py`.

By hand, with the owner, before it counts as done (the copying risk cannot be unit-tested):
- Claude Code: "make me a quiz about X" for a board and a Quick quiz. The link opens `/quiz` and Add to my quizzes works.
- claude.ai in a browser and the phone app: the same, plus one large quiz (6 × 6 with round 2) and one with a translation. Tap the link each time. Note any link that fails and its length.
- Since 2026-12-11 (spelling questions, `spelling-plan.md` step 5; upload the new `dist/proquiz-skill.zip` first): ask Claude for "a quiz with anagrams". The link opens, the quiz is a Quick quiz, the anagram questions show their word in the editor, and a quiz asked for without mentioning spelling has none.

**2026-12-11:** the skill still makes long links only, on purpose (`shortlink-plan.md` decision 14: claude.ai's sandbox may not reach the website). The "nothing is stored anywhere" lines in this file are still true for what the skill makes; the website itself now stores quizzes that a host makes a short link for.

## Build steps (one build agent, in this order)

1. Add the exports to `lib/aiquiz.js`, write `lib/quizguide.js` and the generator half of `scripts/skill-build.mjs`, and commit the generated files to the working tree. Test 1.
2. Write `scripts/quiz_link.py`: read, strip, convert, check, encode, print, `--json`, `--cases`, `--file`, `--open`. Write `test/fixtures/skill-cases.json`. Tests 2 to 6.
3. Write `SKILL.md`. Finish `skill-build.mjs` (zip, install, the printed next step) and the `skill` script in `package.json`. Test 7.
4. Docs:
   - `docs/dev/ai.md`: a section "The Claude skill" (files, the `answer` form, how to regenerate).
   - `docs/dev/files.md` and `docs/dev/tests.md`: the new rows.
   - `CLAUDE.md`: `npm run skill` under Commands, and "after changing the AI rules or a limit, run `npm run skill`".
   - `README.md`: one short line under "Make a quiz with AI", if the owner wants it (question 3).
   - `docs/dev/history.md` and `PLAN.md` status.
5. Run `npm test`. No browser suites are needed: no page changes. Walk through the by-hand list with the owner. No commit, no upload and no deploy without the owner.

Nothing here touches `host.js`, `style.css`, `net.js` or `i18n.js`, so it does not collide with the phone-hosting work. No new user-facing text in the app means no new translation keys.

## Risks

- **A long link copied wrong.** Measured on the repo's quizzes: 1,478 to 4,691 characters (the 50-question samples with one translation are the longest). One wrong character gives "this link is broken". Countermeasures: the copy rule in `SKILL.md`, `--open` in Claude Code, the `.proquiz.json` fallback, and the by-hand test. If links fail often on claude.ai, the real fix is a short stored link, which the owner has so far said no to (question 4).
- **The upload rules of claude.ai may differ from what the help page says.** It says: one folder in the zip named like the skill, a name of at most 64 characters, a description of at most 200. It writes the file name as `skill.md`. The plan uses `SKILL.md`, as Claude Code does. Confirm on the first upload and adjust the zip step if the upload is refused.
- **Code execution off** on claude.ai or the phone: the skill cannot run. `SKILL.md` tells Claude to say so plainly and to give the quiz as JSON for the editor's Import instead.
- **Python and JS drifting apart.** Covered by tests 1, 3 and 4. A new rule in `validateSet` that the Python lacks shows up only if a mutation hits it, so the tests doc says: a new problem code needs a new mutation.
- **Wrong facts in the quiz.** Unchanged from the editor's AI dialog. The answer always ends with "check every answer".
- **The site address changes** (it did on 2026-12-11, to the website's own address): it comes from `WEBSITE` in `lib/sharelink.js` through `limits.json`. Then run `npm run skill` and upload the zip again.
- **An old zip on claude.ai** after a rule change: the owner must upload again. `npm run skill` prints this reminder. Links made by an old skill keep working as long as `FORMAT_VERSION` and `LINK_VERSION` stay.

## Questions for the owner

1. **Name:** is `proquiz` fine as the skill's name (what you see in the list of skills)?
2. **Install:** may `npm run skill` copy the skill into `~/.claude/skills/proquiz/` on this laptop by itself (the plan), or do you want that as a separate step?
3. **README:** a short line telling others they can download the skill zip (from a release, say)? Or keep it for yourself for now?
4. **If long links turn out unreliable on claude.ai:** live with the file fallback, or allow a short link that the website stores for a limited time (a new decision; today nothing is stored)?
5. **Defaults when you only name a topic:** a board of 5 × 5 with a final, medium, in the language you wrote in. Right?

## Later

- An MCP server on the website (`/mcp` on the Worker, a custom connector in claude.ai, no code execution needed) was dropped from this round. `lib/quizguide.js` is written without Node modules so it could reuse the same format text.

## Notes from the build (2026-12-10)

Built as planned, steps 1 to 4. The small differences:

- **One more export:** `MEDIA` from `lib/sharelink.js` (the plan listed only the exports from `lib/aiquiz.js`, but `limits.json` needs that list). No behaviour change.
- **`limits.json` also has `softOption` (60) and `softQuickQuestion` (120)**, the lengths the notes use, so the Python really holds no numbers. They live in `lib/quizguide.js`, and the test checks that `quickRules()` still says the same numbers.
- **The script imports `re` and `traceback`** besides the modules the plan listed (both standard library).
- **An `order` question whose `answer` lists all its options** gets its options put in that order before `answer` is dropped, as `parseReply()` does. The plan only said "`order` loses any `answer`".
- **A bare number as `answer`** matches an option like "8". A question with `answer-not-option` does not get `bad-correct` as well.
- **`--file` with a quiz too big for a link** is a success (exit 0): the file is written and `share-too-big` becomes a note.
- **The 10 × 30 Quick quiz for `share-too-big`** is made by the test, not stored in the fixtures file (300 made-up questions).
- **The broken copies** in the test are made at the first and the last place of every shape of path, about 2,000 in all, and the fixture quiz with a special tile and a round 2 is broken too (no sample has a `special`). The test fails if any of the 25 codes is never hit.
- **`scripts/skill-build.mjs` got `--out <dir>` and `--no-write`** so the zip test never writes into the repo or `dist/`. The zip has no folder entries (`zip -D`), only the four files.
- **`SKILL.md` says "Make a quiz > Import"** (where the button is) and covers changing a quiz Claude made earlier.
- A link made by the skill has no `left` list (the questions that lost a picture): the script removes pictures before it packs and says so to Claude instead.
