# A top list for Play alone: plan

Status: **built 2026-12-11, not committed, not released, not deployed.** The owner asked for it the same day, right after short links (2.8.0) gave the website somewhere to keep things: "Now that we have storage, save the leaderboard at the end as well. Maybe ask for name in the start?" How it works is in `web.md` ("The top list"); this file is the decision record.

## For the owner, in plain words

**What you get**

- A quiz behind a short link (`/p/<CODE>`) now has one **top list**. Everyone who plays that link and writes a name ends up on the same list, and it is there for as long as the link is.
- The start screen asks for **your name**. It remembers the name from last time, and you can leave it empty: then you play as before and are not on the list. One line under the field says that everyone with the link can see the name.
- The end screen shows the **top 10**, with your own row lit up and "You are number 4 of 23". If you are further down than number 10, your row comes last, under a gap.
- Only **your best** counts. Play again and do better, and the new score takes the old one's place. Play again and do worse, and the list stays as it was. Nobody can fill the list by replaying.
- If the list can't be reached (no internet at that moment), the game ends as usual, with one small line: "The top list could not be reached".
- **Stop sharing this link** removes the list together with the quiz. A link that runs out takes its list with it.

**What does not change**

- Long links (`/play#d1…`), your own quizzes played on your device, and the laptop version: no list, and nothing is sent anywhere.
- Challenge a friend works as before. The name you wrote at the start is already filled in there.

**What you should know**

- **The list can be cheated.** The score is what the player's own browser says. The website refuses scores that are impossible for the quiz (too many points for that many right answers, another number of questions), but somebody who knows how can send a made-up score that looks real. It is a list for fun among friends, like the challenge.
- **Names are public to anyone with the link**, and nobody checks them. A rude name can only be removed by removing the link (Stop sharing, or the owner's password).
- Nothing about the player is stored except the name, the score, the time and a random number the browser made up. No internet address is stored.

## Decisions

| # | Question | Decision |
|---|---|---|
| 1 | Where is there a list? | Only Play alone through a short link (`/p/<CODE>`). One list per link (owner) |
| 2 | Who owns a row? | A name on a device: the browser makes a random id once (`proquiz.device` in localStorage). The same name on the same device is one row, whatever the capitals; the same name on another device is another row. Private browsing gets a new id every time the page is opened |
| 3 | Which score is kept? | The best (owner). Points first, then right answers; an equal score keeps the old row (and its earlier time) |
| 4 | The order | Points, then right answers, then who got there first. Equal scores share a place. (The challenge compares right answers first; a list by points is what people expect from a top list, and with speed points the two rarely disagree) |
| 5 | The name | Asked for on the start screen, prefilled, may be empty (owner). The same remembered name as the challenge field (`proquiz.aloneName`). Tidied on the website with the challenge's rules: one line, no control or direction characters, 20 letters |
| 6 | No name | Not on the list, nothing is sent. The end screen still shows the list, with "Write your name before you start to get on the list" |
| 7 | Where it is stored | In the shared quiz's own Durable Object (`Share`), a `scores` table made with the first score. Removed with the quiz (`deleteAll()`). No new class, nothing new in `wrangler.toml`, no migration |
| 8 | The addresses | `GET /q/<CODE>/scores` reads the list, `POST /q/<CODE>/scores` adds a score and answers with the list. Under `/q/` like the quiz itself, so the Worker's rules for it apply (other sites can't write) |
| 9 | How much a reader gets | The top 10 (not 20: ten rows fit a phone's end screen with the challenge and Play again still within reach), how many there are, and the sender's own row with its place |
| 10 | What the website checks | The link is live and the quiz can be played alone; the name is not empty after tidying; `of` is the quiz's number of playable questions; `right` ≤ `of`; the points are possible for that many right answers (at most the full value of the questions worth the most, at least half the value of those worth the least); the body is small |
| 11 | Limits | 120 scores an hour to one quiz from one sender (a home or a school is one sender), counted in memory and gone when the object sleeps; 500 rows per quiz, the lowest go first |
| 12 | Does the list keep a link alive? | No. Reading or adding a score never moves the end. Whoever plays has just opened the quiz, and that already does it |
| 13 | Privacy | Kept: name, right answers, points, time, and the device id (inside the row's key). The id is never sent back to anyone. The sender's address is only counted in memory, never stored |
| 14 | When it is sent | Once, when the last result is passed (the game reaches its end). Play again sends the new game's score when that one ends. No retry: a score that could not be sent is not on the list |
| 15 | Failure | The end screen says "The top list could not be reached" and everything else works. The page waits at most 8 seconds |
| 16 | The start screen shows no list | Only the name field. The start card is already full on a phone; a peek at the list there is a possible later step |

## Risks

- **Made-up scores** (see above). Accepted; the checks keep impossible numbers out, the limits keep one sender from filling a list fast.
- **Rude names.** Nobody moderates. The only cure is removing the link. If it becomes a problem: a way for the link's maker to clear the list or remove one row (the maker's key is already there).
- **Storage.** A full list is about 50 KB and is not counted in the short links' budget (4 GB of the free 5). It would take tens of thousands of full lists to matter.
- **A school behind one address** shares the 120 an hour per quiz. A class of 30 playing three times each fits.
- **Shared tablets.** Two children on one tablet with different names get a row each; with the same name they share one.

## Build notes

- `lib/leaderboard.js` (pure): `tidyScoreName`, `scoreKey`, `scoreLimits`, `pointsRange`, `checkScore`, `betterScore`, `rankScores`, `addScore`, `boardOf`. Constants `TOP_SHOWN` 10, `MAX_SCORES` 500, `SCORES_PER_HOUR` 120, `DEVICE_ID`.
- `web/share.js`: `readScores()`, `takeScore()`; the list is read once into memory (`this.rows`) and written through. Table `scores (k, name, ok, points, at)`. Refusals: `score-bad`, `score-bad-name`, `score-bad-device` (400), `score-none` (404, a board quiz), `score-busy` (429), `share-gone` (404). The tests pass `SCORES_PER_HOUR` and `SCORES_MAX`.
- `web/worker.js`: the `/q/<CODE>/scores` route; every request to a shared quiz's object now carries `x-proquiz-ip` as Cloudflare saw it (written over whatever came in).
- `public/js/shortshare.js`: `readScores(code)`, `sendScore(code, score)`. `public/js/play.js`: `nameField()`, `loadBoard()`, `drawBoard()`, `endBoard()`; the list has its own element (`#play-top`) so filling it never disturbs the challenge's name field.
- Tests: `test/leaderboard.test.js`, `test/web.test.mjs` ("the top list: …"), `test/e2e-web.mjs` (two players, the hostile name, no name, reload; `web-short-top-*.png`).
