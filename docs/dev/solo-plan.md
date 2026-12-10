# Plan: play alone and challenge a friend

Status: **approved 2026-12-10** with all recommended answers (right answers first with points as the tie-break; questions that lost a picture or clip are left out with a note; optional name at the end; one score per link; sound effects without music; no front-page button yet; Try it yourself on the laptop). Built after the skill. Written 2026-12-10 for the owner to review. It builds on the quiz links from `share-plan.md` (Steps 1–6) and must start only after the phone-hosting step there is finished, because it touches the same shared files (`i18n.js`, `style.css`).

## For the owner: what you get

1. **Play a Quick quiz by yourself.** When you open a quiz link for a Quick quiz, there is a new button, **Play it yourself**, next to **Add to my quizzes**. No room, no host, no TV: the quiz runs in your own browser.
2. **It looks like a player's phone in a real game.** You see the question, then the coloured shapes with the answers and a timer. After each question you see whether you were right, the right answer, and your score so far. All three question kinds work (pick one, tick all, put in order).
3. **Challenge a friend.** At the end you see for example "You got 12 of 15", and a **Challenge a friend** row with Share, WhatsApp and Copy link. The message reads "I got 12 of 15 on Julebord 2026. Can you beat me?". Your friend opens the link, sees "Kari got 12 of 15. Can you beat that?", plays the same quiz, and is told at the end who won.
4. **Which score counts.** Right answers come first ("12 of 15"). Points (faster answers give more, as in a real game) are shown too and settle a tie. Same right answers and same points is a draw.
5. **Nothing is stored online.** The quiz, your name and your score travel inside the link itself, as quiz links do today. There is no shared scoreboard: a link carries one score, the sender's.
6. **Pictures and sounds.** A link has no pictures or sound clips. Questions that needed one are left out when playing alone, and the start screen says how many. "12 of 15" counts only the questions that were played.
7. **Languages.** If the quiz has translations, you choose which language to read it in before you start.
8. **The laptop version.** The editor's Share window gets **Try it yourself**, which plays the quiz on the laptop. Challenge links made there point to the website, as quiz links do.

**What it will not do**
- Board quizzes cannot be played alone (someone has to judge the answers).
- A score can be faked: the link holds the answers, and anyone can play twice. It is for fun between friends.
- No music in this version, only a few sound effects with an on/off button.
- A quiz too long for a link (over 12,000 characters) cannot be played alone yet.

**What you need to try yourself on real phones:** play a quiz on an iPhone and an Android phone, send the challenge through WhatsApp, open it on the other phone, and check the sounds and that the screen stays awake.

## Decisions in this plan

| Question | Decision | Why |
|---|---|---|
| Rules: reuse `lib/quick.js` or a new runner | Reuse the reducer through a small pure wrapper, `lib/alone.js` | Scoring, the three question kinds, the shuffle and the timer are then the same as in a real game, and already tested. `lib/quick.js` is not changed. |
| Which score | Right answers first, points as the tie-break, both shown | Matches the owner's example and is easy to say in a chat. |
| What the challenge link contains | The same `d1`/`j1` link, with one extra field `challenge` inside the JSON | Older decoders ignore unknown fields, so an older ProQuiz reads it as an ordinary quiz link. No new link version. |
| Address | `<site>/play#d1.…` | A new page, `/play`. Pasting the link into the editor's Import window still adds the quiz (it reads what comes after the `#`). |
| Tamper-proofing | None | Not needed (owner). The reader only tidies the values. |
| Where it starts | The `/quiz` page and the editor's Share window. Not the host lobby | The lobby is for hosting, and `host.js` is busy. |
| Questions that lost a picture or clip | Left out, with a note on the start screen | "Which flag is this?" cannot be answered without the flag. Both players play the same link, so it is fair. |
| Sounds | A few effects from `sounds.js`, no music | Small and optional. |
| Names | `alone…` for text keys, `lib/alone.js`, `/play` | `solo…` keys already belong to the Kaosmodus solo special. |

## Build steps at a glance

| Step | What | Shared files touched |
|---|---|---|
| 1 | The rules and the link (no screens) | none |
| 2 | Move the phone's answer buttons into a shared file | `phone.js` only |
| 3 | The play page: start, questions, result, end | `i18n.js`, `style.css`, `server.js` |
| 4 | The challenge, and the ways in | `i18n.js`, `style.css`, `editor.js`, `quiz.js` |
| 5 | Docs, full test run, real-phone checklist | none |

The steps run one after the other, one build agent each. Each ends with its tests green and its area doc updated. Nothing is committed, released or deployed unless the owner asks.

**Rules for every step** (from CLAUDE.md):
- Every text through `t()` / `data-t`, in English and Norwegian, with the same `{placeholders}`.
- No full stop after the last sentence of a UI text. No "+" on button labels.
- No browser dialogs: `ask()` / `tell()` from `ui.js`.
- Tap targets at least 48px. Plain JS modules. Nothing loaded from the internet.
- Everything from a link (quiz texts, the challenger's name) is somebody else's text: `h()` and `textContent` only.
- Points on screen through `pts(n)`.
- A row in `docs/dev/files.md` for every new file.
- Suites use ports 3456–3498; never touch 3000/3001.

---

## Step 1: The rules and the link (no screens)

### `lib/sharelink.js`: the `challenge` field

- `encodeShare(set, { challenge, left } = {})`: when `challenge` is given it is written into the JSON as `challenge: { name, right, of, points }`. `left` is passed through, because a set decoded from a link is already text-only and `textOnly()` would find nothing.
- A challenge link may be up to `MAX_SHARE_CHARS + CHALLENGE_ROOM` (300) characters, so a quiz that just fits as a quiz link still gets a challenge link.
- `decodeShare()` returns `{ pkg, left, challenge }`. `challenge` is `null` unless it passes `tidyChallenge()`:
  - `name`: a string, trimmed, spaces collapsed, control characters removed, at most 20 characters; may be empty.
  - `right` and `of`: whole numbers, `1 ≤ of ≤ 300`, `0 ≤ right ≤ of`.
  - `points`: a whole number, 0 to 1,000,000.
- `playUrl(origin, fragment)` → `<origin>/play#<fragment>`, next to `shareUrl()`.
- `LINK_VERSION` stays 1. `isShareLink()` is unchanged.

### `lib/alone.js` (new, pure: no DOM, no `Date.now()`)

- `playable(set, left)`: a copy of the quiz without the questions listed in `left` and without sections that became empty, plus the number of questions.
- `canPlayAlone(set, left)`: a Quick quiz, `validateSet()` finds no problems, at least one playable question.
- `startAlone(set, { left, lang, seed, now })`: `newGame()` with `quickStreak` off, `quickReactions` off and `quickPhoneText` on; one player joins (id `me`, with `lang` when the quiz has that language); `start`. A quiz with one section goes straight to the first question; with several it stops on the section card. Returns `{ game, right: 0, of }`.
- `stepAlone(state, action)`, with `action.type` one of:
  - `answer` (`{ option | options | order, now }`): with one player the reducer closes the question at once.
  - `timeout` (`{ now }`).
  - `next` (`{ now }`): from the result it passes through the top 5 (meaningless with one player) to the next question, the next section card, or the end.
  - When a question reaches `result`, `right` goes up if `isRightAnswer()` says so. The undo history is emptied in the returned copy (nothing can be undone here).
- `aloneView(state)`: `quickPhoneView(game, 'me')` plus `{ right, of, played, score, over }`.
- `resultOf(state)` → `{ right, of, points }`.
- `compare(mine, theirs)` → `'won' | 'lost' | 'draw'`: right answers first, then points.
- `challengeFits(challenge, of)`: false when the link's `of` differs from the playable count; the challenge is then not shown.

### Tests

- `test/alone.test.js` (new):
  - a whole quiz with all three question kinds, with points equal to `pointsFor()`;
  - a timeout gives "too slow" and no points;
  - a double-points and a no-points question;
  - `left` questions and empty sections are left out;
  - the section card shows only when there are several sections;
  - a translated player gets the translated texts;
  - `compare()` in all three outcomes, with the tie-break;
  - the view never has `correct` before `result`.
- `test/sharelink.test.js`:
  - a round trip with a challenge;
  - a bad challenge (text for a number, `right > of`, a long name, control characters) comes back `null` while the quiz still reads;
  - a link with a challenge decoded by a copy of the old logic still gives the quiz;
  - the extra 300 characters.

### Docs

- `docs/file-format.md` "Quiz links": the `challenge` field and `/play`.
- `docs/dev/files.md`: rows for the two new files.

---

## Step 2: Move the phone's answer buttons into a shared file

**Goal.** The play page must look like the phone without copying 150 lines. This is a move with no change in behaviour.

- New `public/js/quickparts.js`, from `phone.js`:
  - `choiceButtons({ q, draft, onAnswer })` (the shape tiles, ticks and numbers, Submit and Clear);
  - `optionChip(q, i, big, n)`, `answerChips(q, a)`, `mineRight(q)`;
  - the "right answer was" block.
- They take the question and a callback instead of reading `phone.js`'s `view` and `net`.
- `phone.js` keeps its own `draft`, `pressAt()` and `sendAnswer()`, and calls the shared functions.
- Element ids and classes stay exactly as they are (`.choices`, `.choice`, `#submit-answers`, `#clear-picks`, `.right-chips`, `.opt-chip`).

**Tests.** `npm test` and `npm run e2e:quick` green with no test changed; compare the phone screenshots before and after.

**Docs.** A row in `files.md`; one line in `quick-quiz.md`.

**If this turns out risky:** stop, leave `phone.js` alone, and copy the functions into the play page instead (say so in the notes).

---

## Step 3: The play page

**Files.** New `public/play.html` and `public/js/play.js`; `server.js` (one line: `'/play': 'public/play.html'` in `PAGES`); `i18n.js`; `style.css`. The website build copies `public/` and serves `/play` by itself; `web/worker.js` and the CSP need no change.

**The page.** The `/quiz` page's shell (wordmark, English/Norsk buttons, `proquiz.lang`) plus a sound on/off button (48px, remembered). Chat-preview words in the head ("A quiz challenge on ProQuiz"). It reads `decodeShare(location.hash)` and draws from one small state. All screens are made for 390px first and reuse the phone's classes (`.stage`, `.phone-question`, `.choices`, `.countdown`, `.verdict-badge`, `.right-was`).

1. **Start** (`.play-start`):
   - the title, "Quick quiz · 15 questions";
   - a yellow note "Questions left out because they need a picture or sound: 3" when there are any;
   - "Read questions in:" pills when the quiz has translations (default: the browser's language when the quiz has it, else the main one);
   - **Start** (primary).
   - A bad link shows the same texts as `/quiz`. A board quiz, a quiz with problems, or nothing playable shows a short explanation and a link to `/quiz#<same link>`.
2. **Section card** (only with several sections): "Section 2 of 3", the name, **Next**.
3. **Get ready:** "Question 4 of 15", the question text, the countdown bar (4 seconds, as in a real game).
4. **Answer:** the question, the shape tiles with texts, the countdown bar. Pick one sends at once; tick all and put in order have Submit, as on the phone.
5. **Result:**
   - ✓ or ✗, "Right!" / "Wrong" / "Too slow", the points gained;
   - the right answer as chips when wrong;
   - the running score "7 of 9 right · 6 450 points";
   - **Next question** (the last one says **See your result**).
6. **End:** "You got 12 of 15", the points, **Play again**. On the website also a quiet link **Add to my quizzes** (to `/quiz#<link>`). The challenge parts come in Step 4.

**Clock.** `Date.now()`. After every change `play.js` sets one `setTimeout` for `game.deadline` and sends `timeout`; it checks again on `visibilitychange` (a hidden tab slows timers). The clock does not pause when the tab is hidden. `runCountdowns(() => Date.now())` moves the bar.

**Sounds.** `unlockAudio()` on the Start tap. `sounds.armed()` when the answers appear, `sounds.correct()` / `sounds.wrong()` at the result, ticks in the last three seconds, `sounds.fanfare()` at the end. No music.

**Awake.** `keepAwake()` from `wake.js` on the Start tap.

**Accessibility.**
- Every tile's `aria-label` is its option text.
- The stage is `aria-live="polite"`; focus moves to the Next button at the result and to the heading on a new screen.
- Keys: 1–4 pick or tick, Enter is Submit or Next.
- Right and wrong are never colour alone (shape, text, ✓/✗).
- `prefers-reduced-motion` is respected. All buttons at least 48px.

**Texts** (keys start with `alone`). Examples: "Play it yourself" / "Spill selv", "Start" / "Start", "Next question" / "Neste spørsmål", "See your result" / "Se resultatet", "You got {right} of {of}" / "Du fikk {right} av {of}", "{right} of {of} right · {points} points" / "{right} av {of} riktige · {points} poeng", "Play again" / "Spill igjen". Existing keys are reused where they fit (`quickRight`, `quickWrong`, `quickTooSlow`, `quickPlus`, `readIn`, `quickSubmit`).

**Tests.**
- New suite `test/e2e-play.mjs` (`npm run e2e:play`, port 3460; added to `npm run e2e`). It runs against the laptop server with a link made in the test by `encodeShare()`, using a small fixture quiz with 5-second questions:
  - the start screen with the left-out note;
  - a right answer, a wrong one, one that times out, a tick-all and a put-in-order question;
  - the running score, the end screen, Play again;
  - Norwegian texts; the language pills with a translated quiz; a bad link; a board quiz link;
  - the keys.
- Screenshots at 390px: `play-start.png`, `play-question.png`, `play-result-right.png`, `play-result-wrong.png`, `play-end.png`; one at desktop width.
- `test/server.test.js`: `/play` is served.

**Docs.** `web.md` (a "Play alone" section, the `/play` row in the routes table), `quick-quiz.md` (a short "Playing alone" paragraph pointing to `lib/alone.js`), `tests.md` (the new suite and a row in the table), `files.md`, the commands in CLAUDE.md.

---

## Step 4: The challenge, and the ways in

**The end screen** (`play.js`).
- A field "Your name (your friend sees it)", optional, at most 20 characters, remembered in `localStorage` as `proquiz.aloneName`.
- Under it the heading **Challenge a friend** and `shareRow({ text, url, title })`.
- The link is made with `encodeShare(set, { left, challenge })` as soon as the end screen shows, and again shortly after the name changes. The row is drawn only when the link is ready, because a share sheet opens only straight from a tap.
- The address is `playUrl(HOSTED ? location.origin : WEBSITE, fragment)`. On the laptop the "opens on proquiz.dbugger85.workers.dev" line is shown, as in the Share window.
- The message: "I got {right} of {of} on {title}. Can you beat me?" / "Jeg fikk {right} av {of} på {title}. Klarer du å slå meg?". The link's `challenge.name` is the typed name.
- If the link cannot be made (too long, or an old browser), the result shows without the row, with one line saying why.

**Opening a challenge link.**
- The start screen leads with "{name} got {right} of {of}. Can you beat that?" (without a name: "Somebody got …"), and the button reads **Take the challenge**.
- While playing, a small line under the running score: "To beat: {name}, {right} of {of}".
- The end screen, from `compare()`:
  - "You beat {name}" / "Du slo {name}";
  - "{name} is still ahead" / "{name} leder fortsatt";
  - "A draw with {name}" / "Uavgjort mot {name}".
  - Both scores sit side by side (right answers and points).
- The share row then sends the player's own score, so the challenge can go back.
- A challenge whose `of` does not match the quiz is ignored.

**The ways in.**
- `public/js/quiz.js`: **Play it yourself** (`.quiz-play`, an `<a>` to `/play#<the same link>`) beside **Add to my quizzes**, and on the "added" card. Only when `canPlayAlone()` is true. A link with a challenge opened on `/quiz` gets the same button.
- `public/js/editor.js` `shareQuiz()`: for a Quick quiz with a link, a line **Try it yourself** (`.share-play`) opening `/play#<link>` on the same origin in a new tab. This works on the website and on the laptop.
- Not in the host lobby.

**Tests.**
- `e2e-play.mjs`:
  - a pretend share sheet (as in `e2e.mjs`) and the clipboard;
  - the copied link opened in a second context shows the challenger's name and score;
  - the three outcomes (win, lose, draw), by playing with chosen answers against links made in the test;
  - a name with `<b>` in it shows as text;
  - a challenge with a wrong `of` is ignored.
- `e2e-web.mjs`: a block — `/quiz` → Play it yourself → play two questions → copy the challenge link → open it in another browser context → the score to beat is there.
- `e2e.mjs` (or `e2e-quick.mjs`): the editor's **Try it yourself** link for a Quick quiz, and its absence for a board quiz.
- Screenshots at 390px: `play-challenge-start.png`, `play-end-won.png`, `play-end-lost.png`, `play-end-share.png`, `web-quiz-link-play.png`.

**Docs.** `web.md` (the challenge, the ways in), `editor.md` "Sharing" (Try it yourself), `file-format.md` if anything changed since Step 1.

---

## Step 5: Docs, full run, hand-over

- `npm test`, `npm run e2e` (now nine suites), `npm run test:web`, `npm run e2e:web`; look at every new screenshot.
- README: a short "Play alone and challenge a friend" paragraph. `PLAN.md` status. `docs/dev/history.md` entry.
- This file becomes the decision record; the "how it works" lives in `web.md` and `quick-quiz.md`.
- The real-phone checklist from the owner summary, as a list the owner can tick.
- A release note for the owner: the website must be deployed before or together with the laptop release, or **challenge links made on a laptop open a missing page**.

## Risks

- **Step 2 touches the phone page**, which every Quick game uses. It is a pure move covered by `e2e:quick`; the fallback is to copy instead of move.
- **Long quizzes:** a quiz over the link limit cannot be played alone. The Share window already says when a quiz is too big for a link.
- **Old browsers** without `CompressionStream` make longer `j1` links, so a challenge link may not fit; the result still shows.
- **Timing in tests:** the timers are real, so the suite uses 5-second questions and waits on screens, never on time.
- **Deploy order:** laptop links point at the website's `/play`, which exists only after a deploy.
- **Shared files:** `i18n.js` and `style.css` are being edited by the phone-hosting work; this plan starts after it.
- **Cheating and replays** are possible by design and stated in the owner summary.

## Questions for the owner

1. **Which score decides: right answers, with points as the tie-break?** Recommended: yes. It matches "12 of 15" and is easy to say in a chat.
2. **Leave out questions that lost their picture or sound, with a note?** Recommended: yes. The other choice is to show them with a "this question had a picture" note, which keeps the count but gives unanswerable questions.
3. **Ask for the name at the end, optional?** Recommended: yes. Nobody is asked anything before playing; without a name the friend sees "Somebody got 12 of 15".
4. **One score per link** (the sender's), not a growing list of everyone who played? Recommended: yes for now. A short list could be added later without changing the link format.
5. **Sound effects but no music?** Recommended: yes for this version.
6. **A "Try a quiz alone" button on the front page that plays the sample Quick quiz?** Recommended: later, once you have tried playing alone on real phones.
7. **The laptop version gets "Try it yourself" in the Share window, and its challenge links open on the website.** Recommended: yes, the same as quiz links today.
