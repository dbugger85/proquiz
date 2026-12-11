# Plan: easy to start, easy to share, hosting from a phone (next release, 2.5.0)

Status: **approved 2026-12-10, built the same day (Steps 1–8), not committed, released or deployed yet.** The owner answered "yes" to all four questions at the end (twin swap, PIN in the join text, download fallback on Android, read aloud or TV link for a board quiz). When it is built, the "how it works" parts move into the area docs (`web.md`, `editor.md`, `board-game.md`, `network-and-remote.md`) and this file stays as the decision record, like `web-plan.md`.

**Progress:** Steps 1–6 built (2026-12-10): one sample per quiz type with the twin swap, `lib/sharelink.js`, `public/js/share.js`, Share and Import in the editor, the website's `/quiz` page, the front page's two buttons, My quizzes, the lobby's and the editor's welcome, and Share / WhatsApp / Copy for the join link and the TV link. Step 7 (hosting from a phone) and Step 8 (docs, the full test runs) built the same day. What is left is the owner's: the real-phone list under Step 8 (also in PLAN.md), then commit, release and `npm run web:deploy`. Build notes are at the end of this file.

**2026-12-11:** the Share window now offers a **short link** first (kept on the website for 90 days, with pictures and clips; `shortlink-plan.md`), and the long link described here sits under **Other ways to send it**, unchanged, as the way that stores nothing and works without internet. "Nothing is stored on any server" below is still true for the long link, the file and the challenge.

## For the owner: what you get

1. **Making a quiz is easy to find.** The website's front page gets a second button, **Make a quiz**, next to **Host a game**. The host screen gets a **My quizzes** button in the top bar. Until you have a quiz of your own, the lobby and the editor show a small welcome with three ways in: **Write it yourself**, **Let an AI write it**, **Open a quiz someone sent you**.
2. **One sample per quiz type.** The quiz list shows two samples instead of four: the English pair when the page is in English, the Norwegian pair when it is in Norwegian. Nothing is deleted; a game saved with one of the hidden ones still continues.
3. **Share a quiz as a link.** The editor gets a **Share** button on each of your quizzes. The whole quiz is packed into the link itself, so nothing is stored on any server. Whoever opens the link sees "You got a quiz: *title*, 25 questions" and a button **Add to my quizzes**. Pictures and sound clips do not fit in a link, so a quiz that has them is shared as a text-only copy, and the Share window says so and lists the questions that had a picture or clip (they may not make sense without it). To send everything, share the **file** instead.
4. **WhatsApp.** On a phone, Share opens the phone's own share sheet (WhatsApp, Messages, mail and so on). Everywhere there is also **Copy link** and a **WhatsApp** button. The quiz file can be shared the same way where the phone allows it, otherwise it is downloaded as today.
5. **Hosting from a phone.** The host screen works on a phone during the game (today the game part is squeezed into a strip). The phone stays awake, and coming back from WhatsApp reconnects by itself. A Quick quiz needs no TV at all. A board quiz still needs the questions to reach the players: read them aloud, or open the TV link on any screen (a TV, a laptop, a tablet).
6. **Share the join link.** The lobby gets **Share** and **Copy link** for the players' link (with a friendly text and the room code), and the same for the TV link. On the laptop version over Wi-Fi the text says it only works on the same Wi-Fi.

**What it will not do:** no accounts, no quiz stored online, no real "cast to Chromecast" button (not realistic, see Step 7), no pictures inside a link.

**What you need to try yourself on real phones** (cannot be tested here): sending a long quiz link through WhatsApp and tapping it on the other side; sharing the quiz file from an iPhone and from an Android phone; hosting a Quick quiz from your phone while switching to WhatsApp and back.

## Build steps at a glance

| Step | What | Touches the shared files (editor.js / host.js / style.css / i18n.js) |
|---|---|---|
| 1 | One sample per quiz type | host.js, editor.js |
| 2 | The link machinery (no screens) | none (new files only) |
| 3 | Share and Import in the editor | editor.js, style.css, i18n.js |
| 4 | The "You got a quiz" page on the website | style.css, i18n.js |
| 5 | Finding your way (home, My quizzes, welcomes) | host.js, editor.js, style.css, i18n.js |
| 6 | Share the join link and the TV link | host.js, style.css, i18n.js |
| 7 | Hosting from a phone | host.js, style.css, i18n.js (+ net.js) |
| 8 | Docs, full test run, real-phone checklist | none |

**The steps run one after the other, never in parallel** (almost all touch the same four files). Each step ends with its tests green and its area doc updated. Nothing is committed, released or deployed unless the owner asks.

## Rules for every step (from CLAUDE.md, repeated because they are easy to miss)

- Every visible text through `t()` / `data-t` in `public/js/i18n.js`, in English **and** Norwegian, same `{placeholders}` (`test/i18n.test.js`).
- **No full stop after the last sentence of a UI text** (only between sentences). **No "+" in front of button labels.**
- Never `alert`/`confirm`/`prompt`: use `ask()`/`tell()` from `public/js/ui.js`.
- Tap targets at least 48px. Plain JS modules, no framework, no new dependency.
- Nothing is loaded from the internet. A WhatsApp button is a plain link the user taps (`<a href="https://wa.me/…" target="_blank" rel="noopener">`); the page itself fetches nothing. The CSP (`web/headers.js`) needs no change: `connect-src 'self'` is untouched, and links out are not restricted.
- Never touch ports 3000/3001. Suites use 3456–3498 (website suites 3499). Run long tests in the foreground.
- Build elements with `h()` and `textContent` only. A quiz from a link is untrusted text: never `innerHTML`.
- Add a row to `docs/dev/files.md` for every new file.

---

## Step 1: One sample per quiz type

**Goal.** The host picker and the editor list show only the two samples of the page language: `en` → `sample`, `quick-sample`; `no` → `eksempel`, `lynquiz`. All four files stay; the stores keep listing all four (so `api.get()`, `/editor#eksempel`, the autosave, `restore` and `proquiz.lastSet` keep working untouched).

**How.**
- `lib/store-core.js`: add `SAMPLES = { en: ['sample', 'quick-sample'], no: ['eksempel', 'lynquiz'] }`, `TWIN = { sample: 'eksempel', eksempel: 'sample', 'quick-sample': 'lynquiz', lynquiz: 'quick-sample' }` and `shownQuizzes(list, lang, keepId)`: drops built-ins not in `SAMPLES[lang]` unless `id === keepId`. `BUILT_IN` is unchanged.
- `public/js/host.js` `renderSetPicker()`: run `quizList` through `shownQuizzes(quizList, view.settings.lang, view.setId)` before the existing archived filter. The chosen quiz therefore always stays in the picker (same idea as the archived rule).
- `public/js/editor.js` `renderList()`: `shownQuizzes(quizzes, getLang(), currentId)`; the start-up's "first quiz" choice uses the shown list.
- **Twin swap (owner question 1; build it only if the answer is yes):** when the host changes the Language pill in the lobby, no team has joined, and the chosen quiz is a sample of the other language, choose its twin (`chooseQuiz(twin)` on the website, `net.send({type: 'chooseSet', id: twin})` on the laptop). Only on the pill's own `change` event in host.js, never from a `state` message, so tests that set the language through `srv.hub.dispatch` are not affected. Check `test/e2e.mjs:233` and `:1160` (they click the pill with the sample chosen): if no team has joined at those points, the test's expectations about the quiz need adjusting.

**Tests to change.**
- `test/e2e-web.mjs:238` → `['sample', 'quick-sample']`; add: switch the lobby to Norsk → `['eksempel', 'lynquiz']` (or with the chosen one kept, depending on question 1), back to English.
- `test/e2e-web.mjs:481` (4 rows → 2), `:669` (8 → 6), `:675` (7 → 5), and check `:693`.
- New in `test/export.test.js` (it already covers store-core): `shownQuizzes` per language, the kept id, own quizzes untouched.
- Unchanged on purpose: `test/quick.test.js:283-288`, `test/export.test.js:213`, `test/languages.test.js:210` (the store list and the four files stay).
- Grep every suite for `#set-picker option` and `#quiz-list .ed-row` counts before finishing.

**Run.** `npm test`, `npm run e2e:board`, `npm run e2e:quick`, `npm run e2e:web`.
**Docs.** `docs/dev/editor.md` (Quizzes and the editor), `docs/dev/web.md` (browser store paragraph, one line).

---

## Step 2: The link machinery (no screens)

**Goal.** Two new modules with unit tests; nothing visible yet.

### `lib/sharelink.js` (pure, no DOM; runs in the browser and in Node tests)

- **Link shape:** `<site>/quiz#<kind>1.<base64url>` where kind `d` = deflate-raw packed, `j` = plain (not packed). The `1` is the link version. Everything after `#` never reaches a server.
- **What is inside:** the JSON text of `{ proquiz: FORMAT_VERSION, set, left? }`, the same shape as a one-quiz `.proquiz.json` without `files`, so it goes through the existing `packageSets()` → `upgradeExport()` → `importPackage()` path, including the "made by a newer ProQuiz" refusal. `left` is the list of questions that lost a picture or clip (below); the import ignores unknown fields.
- `textOnly(set)` → `{ set, left, cover }`: a copy passed through `clean()` with `image`, `answerImage`, `audio`, `audioStart`, `audioLength`, `unveil`, `unveilStyle`, `cover` and `credits` removed everywhere (board categories, `round2`, `final`, Quick sections). `left` = one entry per question that had `image` or `audio` (the ones whose meaning may depend on it): `{ r: 1|2|'final', c, i }` for a board, `{ s, i }` for a Quick quiz. A lost `answerImage` or cover alone is harmless and not listed (`cover: true` says a cover was dropped). Translations are kept.
- `encodeShare(set)` → `{ fragment, chars, left, cover }`. Uses `CompressionStream('deflate-raw')` when it exists, else kind `j` (bigger, still works). Throws `ShareError('share-too-big')` when the fragment is longer than `MAX_SHARE_CHARS`.
- `decodeShare(text)` → `{ pkg, left }`. Accepts a whole link or just the part after `#`, trims spaces and line breaks (pasted links). Kind `d` needs `DecompressionStream`; without it throws `share-old-browser`. Reads at most `MAX_SET_BYTES` (600 KB, from `lib/room.js` or its own constant) of unpacked text and stops (a tiny link must not unpack into something huge). Runs `textOnly()` again on what it read, so a link can never carry file names. Throws `share-bad` for anything unreadable, `share-too-new` for a higher link version.
- `isShareLink(text)`: true for something that looks like one (for the Import dialog).
- `WEBSITE = 'https://proquiz.dbugger85.workers.dev'`: used only by the laptop version; the website uses `location.origin`. `shareUrl(origin, fragment)`.
- **Caps:** `MAX_SHARE_CHARS = 12000` for making a link (the biggest real quiz is about 5,200; the four samples are 2,200–4,650); reading accepts up to 64,000 characters. Over the cap there is no link: the Share window says the quiz is too big for a link and offers the file.
- **Fallback plan, in order:** (1) packed with the browser's own `CompressionStream` (Chrome 80+, Safari 16.4+, Firefox 113+, Node 18+); (2) making a link on a browser without it: plain kind `j`, about three times longer, refused over the cap; (3) opening a packed link on a browser without `DecompressionStream`: a friendly message ("This browser is too old to open quiz links. Ask for the quiz as a file instead"). A bundled unpacker in `public/vendor/` is deliberately left out for now; add one only if real users hit (3).

### `public/js/share.js` (browser helper, shared by the editor, the host page and the quiz page)

- `canShare(data)`: `navigator.share` exists and, for files, `navigator.canShare?.({ files })` is true. The website is https and the laptop host page is `localhost`, both secure contexts; desktop browsers vary (Chrome on Windows/ChromeOS/Mac and Safari have it, Firefox and Chrome on Linux do not), so always feature-detect and never rely on it.
- `share(data)` → `'shared' | 'cancelled' | 'failed'`: wraps `navigator.share`; `AbortError` (the user closed the sheet) is silent.
- `copyText(text)`: `navigator.clipboard.writeText`, falling back to the hidden-textarea `execCommand('copy')` the AI dialogs already use (`editor.js:813`); move that code here and reuse it.
- `whatsappUrl(text)` → `https://wa.me/?text=${encodeURIComponent(text)}`.
- `shareRow({ text, url, title, onCopied })`: returns the three buttons used everywhere: **Share** (only when `canShare`), **WhatsApp**, **Copy link** (shows "Copied" for 2 s).
- **Important:** browsers only allow `navigator.share` straight from a tap. Anything slow (packing the quiz, building the file) must be done **before** the tap, when the window opens, so the button's click handler calls `navigator.share` at once.

**Tests.** New `test/sharelink.test.js`: every sample and both `examples/*.proquiz.json` survive encode → decode equal to `clean(textOnly(set))`; `left` lists exactly the picture/clip questions; kind `j` round trip (with `CompressionStream` hidden); a pasted link with spaces/line breaks; garbage, a cut-off link, a higher version, an over-long link, a "zip bomb" (small link, huge content) refused; a link whose quiz names files comes out without them; the result passes `packageSets()`. `share.js` is covered in the browser suites of Steps 3, 4 and 6.
**Run.** `npm test`.
**Docs.** `docs/dev/files.md` (two rows), `docs/file-format.md` (a short "Quiz links" section), `docs/dev/tests.md` (test file row).

---

## Step 3: Share and Import in the editor

**Goal.** A **Share** button on each own quiz (next to Export, `editor.js` around line 433), and **Import** accepts a file or a pasted link. Same on the laptop and the website.

**Share window** (`shareQuiz()`, an `.ed-dialog` with `dialogHead()`), prepared when it opens:
- **Send a link**: the link is made with `encodeShare(set)`; origin is `location.origin` when `HOSTED`, else `WEBSITE`. Then `shareRow()` with the text "Here is a quiz for ProQuiz: {title}" / "Her er en quiz til ProQuiz: {title}".
  - Quiz with pictures or clips: a clear note above the buttons: "Pictures and sound clips do not fit in a link, so this is a text-only copy" and, when `left` is not empty, "{n} questions use a picture or a clip and may not make sense without it:" followed by where they are (the editor's existing `edWhere…` texts, at most 8, then "and {n} more"), and "To send everything, share the file below".
  - Over the cap: no link buttons, "This quiz is too big for a link. Share the file instead".
  - On the laptop a small line: "The link opens on {site}" (the website), since that is where it points.
  - A small line for everyone: "Anyone with the link can read the questions and the answers".
- **Send the file**: the `.proquiz.json` with everything. New `api.exportFile(id)` → `{ name, blob }` in both `httpApi` (fetch `/api/export/<id>`) and `browserApi` (`store.exportPackage`), reused by `exportDownload`. Built when the window opens; then **Share the file** when `canShare({ files: [file] })` (a `File` with type `application/json`), and always **Download the file** (today's export; on the website it records `lastExport` as now).
- Not shown for built-in samples (they are never exported either).

**Import window** (`openImport()`): the Import label in `editor.html` becomes a button that opens a small window "Open a quiz someone sent you" with **Choose a file** (today's hidden file input, unchanged handler) and a field "or paste a quiz link" with **Add**. A pasted link: `decodeShare()` → `api.importFile(JSON.stringify(pkg))` (the existing validation and clean path on both versions) → `loadList()`, `select(id)`. When `left` is not empty, a `tell()` afterwards: "This quiz came without its pictures and clips. {n} questions had one". Errors through `tell()`: not a quiz link, too old browser, too new, plus the existing `edImportFailed`/`edImportTooNew`. `/editor?import` opens this window on load (like `?new`), for Step 5.

**Files.** `public/js/editor.js`, `public/editor.html`, `public/js/quizapi.js`, `public/style.css`, `public/js/i18n.js`.
**Tests.**
- `test/e2e.mjs` (laptop editor): Share on a quiz with a picture: the note and the listed question; Copy link puts a `https://proquiz.dbugger85.workers.dev/quiz#d1.` link on the clipboard (grant clipboard permission in the context); the WhatsApp button's `href` starts with `https://wa.me/?text=`; with `navigator.share` stubbed through `addInitScript`, the Share button calls it with the url, and the file button with a `.proquiz.json` File; without the stub neither button exists. Paste that link into Import → a new quiz with the same questions and no pictures, and the "came without pictures" message. A garbage link → the friendly message. Screenshots `editor-share.png`, `editor-share-phone.png` (390px), `editor-import.png`.
- `test/e2e-web.mjs`: the same Share → Copy on the website gives a link on the test origin; kept for Step 4.
- Update any test that clicks the old Import label/`#import-file` directly (`setInputFiles` on the hidden input keeps working if the input stays in the page; keep it there).
**Run.** `npm test`, `npm run e2e:board`, `npm run e2e:quick`, `npm run e2e:web`.
**Docs.** `docs/dev/editor.md` (new "Sharing" section, Import), `docs/dev/web.md` (one line).

**Owner check after this step (early, because it decides a fallback):** make a link of your biggest quiz, press WhatsApp, send it to yourself, tap it on a phone. If WhatsApp cuts the link or `wa.me` refuses it, tell the build agent: the WhatsApp button is then hidden for links over a measured length, and the window says "Copy the link and paste it into WhatsApp, or share the file".

---

## Step 4: The "You got a quiz" page (website)

**Goal.** `https://<site>/quiz#d1.…` shows a preview and adds the quiz to this browser.

- New `public/quiz.html` + `public/js/quiz.js` (the build copies and stamps every page; `/quiz` is served by the existing `auto-trailing-slash`; not under `/r/*` or `/api/*`, so it is a free static page). The laptop server does not route it (links always point to the website). Same shell as `home.html` (wordmark, language buttons, `proquiz.lang`).
- On load: `decodeShare(location.hash)`, validate (`validateSet`), then a card: "You got a quiz" / "Du har fått en quiz", the title, "Board quiz" or "Quick quiz", "{n} questions", the first line of the description, the first few category or section names. When `left` is not empty: "It came without pictures and clips. {n} questions had one". When the quiz has problems: still addable (drafts are allowed), with "It needs some fixing before it can be played".
- **Add to my quizzes** → `createBrowserStore().importPackage(pkg)` (the same call the file import uses), then the card changes to "Added" with two buttons: **Host a game with it** (sets `localStorage proquiz.lastSet` to the new id, then `/host`; `restoreLastSet()` already picks it up) and **Open in the editor** (`/editor#<id>`). The hash is removed with `replaceState` after adding, so a reload does not add it twice. Opening the same link again later adds a second copy (acceptable; the title is the same and the editor can delete).
- A small line: "Using the ProQuiz program on a laptop? Copy this link and paste it under Import there".
- No link or a broken one: "This quiz link does not work. Ask for it again, or for the quiz as a file" and a button to the front page. Too old browser: the message from Step 2.
- `<meta property="og:title" content="A quiz for ProQuiz">` and a description, so the link looks sensible in a chat preview (the preview never sees the quiz, which is after the `#`).
- `quiz.js` announces the change on `BroadcastChannel('proquiz-store')` if the store does not already (check `importPackage`), so an open host lobby updates.

**Files.** `public/quiz.html`, `public/js/quiz.js`, `public/style.css` (reuse `.home-card`), `public/js/i18n.js`; check `scripts/web-build.mjs` needs nothing.
**Tests.** `test/web.test.mjs`: `/quiz` is served with the security headers. `test/e2e-web.mjs`: open the link copied in Step 3 → the preview (title, count, the no-pictures note) → Add → the quiz is in IndexedDB and in the host picker → Host a game with it lands in the lobby with it chosen; a broken link; a reload after adding does not add again; 48px targets; screenshots `web-quiz-link.png`, `web-quiz-link-phone.png`, `web-quiz-link-bad.png`.
**Run.** `npm test`, `npm run test:web`, `npm run e2e:web` (never both website suites at once).
**Docs.** `docs/dev/web.md` (Routes table, a "Quiz links" section), `docs/dev/files.md` (two rows).

---

## Step 5: Finding your way

**Home page** (`public/home.html`, `home.js`): the "Hosting?" card gets two buttons side by side (`.home-actions`): **Host a game** (`/host`, primary) and **Make a quiz** (`/editor`). `homeHostText` is rewritten to cover both and to say "laptop, tablet or phone" (after Step 7 it is true), for example: "Host from a laptop, tablet or phone: you get a room code, sample quizzes and the settings. Or make your own quiz first: write it, let an AI write it, or open one somebody sent you".

**Host top bar** (`public/host.html`): a **My quizzes** link (`#my-quizzes`, `/editor`) before Keys. Shown in the lobby only (during a game the bar has Main menu; leaving by accident mid-game is not wanted). On a narrow or touch screen the bar must stay one row (`test/e2e.mjs:324` checks < 80px): hide **Keys** there (no keyboard) and hide **Open TV screen** below 640px (the join card's TV link, with Share from Step 6, replaces it).

**Lobby welcome card** (`#welcome` in `host.html`, same banner family as `#backup`, spanning the lobby): shown when the list has no quiz of the host's own (archived ones count as own) and it was not closed. Text "Make your own quiz" with three buttons: **Write it yourself** (`/editor?new`), **Let an AI write it** (`/editor?ai`), **Open a quiz someone sent you** (`/editor?import`), and a × that remembers the choice in `localStorage proquiz.welcomeDone`. The existing **New quiz** and **Edit** buttons by the picker stay (tests and habits use them).

**Editor welcome** (`renderWelcome()` in `editor.js`): when there is no own quiz and the address names none, the main area shows the same three ways as three big cards (reuse the `.ed-kind` card look) with one line each, instead of opening a read-only sample by itself: Write it yourself → `newQuiz()`; Let an AI write it → `openAiDialog()` with the line "You copy a request into ChatGPT, Claude or another AI and paste the answer back. No account needed here"; Open a quiz someone sent you → `openImport()` "A file or a link". Under them: "Or look at a sample quiz on the left". The samples stay clickable in the list. `?ai` and `?import` are handled like `?new` (tidy the address, open the window).

**Files.** `public/home.html`, `public/js/home.js`, `public/host.html`, `public/js/host.js`, `public/js/editor.js`, `public/editor.html` (if needed), `public/style.css`, `public/js/i18n.js`.
**Tests.**
- `test/e2e.mjs:763` and `test/e2e-web.mjs:480` wait for `.ed-note` because the sample opened by itself: change to assert the welcome first (three cards, 48px), then click the sample row and continue as before. Check `test/e2e-quick.mjs` and the pictures/songs suites for the same assumption (they open `/editor#…` or make a quiz first; verify).
- `test/e2e.mjs`: the lobby welcome shows with only samples, each button's address, × hides it and it stays hidden after a reload; gone once an own quiz exists; My quizzes in the bar; the narrow host bar still one row (existing check) with My quizzes visible. Screenshots `host-welcome.png`, `host-welcome-phone.png`, `editor-welcome.png`, `editor-welcome-phone.png`.
- `test/e2e-web.mjs`: the home card's two buttons and their addresses; refresh `web-home.png`, `web-host-lobby.png`.
**Run.** `npm test`, `npm run e2e:board`, `npm run e2e:quick`, `npm run e2e:web`, plus `e2e:pictures`/`e2e:songs` if their editor start changed.
**Docs.** `docs/dev/editor.md`, `docs/dev/board-game.md` (lobby), `docs/dev/web.md` (front page row), `docs/dev/look-and-branding.md` (top bar).

---

## Step 6: Share the join link and the TV link

**Where.** The join card in `host.html`, under the address (`#url`): a row from `shareRow()` (**Share**, **WhatsApp**, **Copy link**) for the players' link, and a smaller row under the TV hint for the TV link (**Share TV link** / **Copy TV link**). Lobby only.

**Which link and which words** (all through `t()`):

| Situation | Link | Text that is shared |
|---|---|---|
| Website | `info.phoneUrl` (`https://…/r/CODE`) | "Join my quiz on ProQuiz: {url} (room code {code})" |
| Laptop, internet address ready | `remote.url` | "Join my quiz on ProQuiz: {url}" |
| Laptop, on Wi-Fi | `info.phoneUrl` (`http://192.168…`) | "Join my quiz on ProQuiz: {url} (works only on the same Wi-Fi as me)" |
| TV link | `info.tvUrl` / `{remote.url}/display` | "Open this on the TV or a big screen to show the quiz: {url}" (+ the same-Wi-Fi words on the laptop over Wi-Fi) |

- With a PIN set, the players' text ends with "PIN: {pin}" (owner question 2). The TV text never has the PIN.
- Hidden while there is no address (no network, or the internet address is still starting: the existing `waiting` state).
- On the laptop over Wi-Fi a small hint under the row: "This link only works for phones on the same Wi-Fi"; when the host chose "over the internet" the internet link is the one shared.
- The share uses `navigator.share({ text })` with the link inside the text (one message in WhatsApp, link tappable), not separate `url` + `text`, which some apps join badly; the builder should check the result on a real phone and switch to `{ text, url }` if it reads better.

**Files.** `public/host.html`, `public/js/host.js` (`renderQr()`, `renderRoomCard()`), `public/style.css`, `public/js/i18n.js`.
**Tests.** `test/e2e.mjs` (laptop, Wi-Fi): Copy link gives the Wi-Fi address; the WhatsApp `href` contains the same-Wi-Fi words; stubbed `navigator.share` receives the text; 48px. `test/e2e-remote.mjs`: with the pretend tunnel on, the internet address and the PIN are in the text; while waiting, no buttons. `test/e2e-web.mjs`: `/r/CODE` and the room code in the text, the TV link row; refresh `web-host-lobby.png`, new `web-host-lobby-phone.png`.
**Run.** `npm test`, `npm run e2e:board`, `npm run e2e:remote`, `npm run e2e:web`.
**Docs.** `docs/dev/network-and-remote.md`, `docs/dev/web.md` (what the join card shows).

---

## Step 7: Hosting from a phone

### What happens today (from the code and the existing 390px screenshots; this step starts by taking real screenshots)

| Area | Today at about 390px | Verdict |
|---|---|---|
| Lobby | One column below 900px, top bar one row (`host-narrow-sticky.png`, tested in `e2e.mjs:314`) | Works; long, but fine |
| Game, host view | `.host-game` (`style.css:907`) is a fixed grid `1fr 330px` with no narrow rule: the scores column takes 330px and the question about 60px | **Broken** |
| Game height | `height: calc(100vh - 73px)` for `.host-game` and `.stage-area`: on a phone `100vh` includes the area under the address bar, and the bar is not 73px there | Controls can end up off screen |
| Controls | Every action has a button (`controls()`); only F (full screen) is key-only. `.controls .team-btn` is 40px high | Fine after the layout fix; raise to 48px |
| No TV (single-screen mode) | The page shows the TV view (answers hidden) in an iframe with the controls under it; H shows the host view with a red warning | Wrong default for a phone in the host's hand: the host needs the answers |
| Screen sleep | host.js never calls `keepAwake()` (only phone.js does) | Phone locks mid-game |
| Going to WhatsApp and back | The room keeps the game: it closes 30 min after the host left, or 5 min when nobody at all is connected and the lobby is empty, and then the same key reopens a room with the same code (so a shared link still works) and the quiz comes back (`offerAutosave`/`restoreLastSet`). Timers keep running in the room. `net.js` reconnects on return only when the socket says CLOSED; a phone can leave a dead socket that still says OPEN | Mostly fine; add a watchdog |
| Sound | With no TV the host page plays sounds, music and clips (after the first tap, `#sound-unlock`) | Works |
| Editor | Already has narrow rules and phone screenshots (`editor-*-phone.png`) | Check with screenshots, fix only what breaks |

### The minimum that makes it genuinely work

1. **Screenshots first.** A throwaway check (inside `test/e2e-single.mjs` or `e2e-quick.mjs` as new steps, not a loose script) at 390×844 of: the lobby, a Quick quiz through section/ready/open/result/ranks/over, a board question through reading/armed/answering/revealed, the board, the final judging. Look at them before changing CSS.
2. **Layout** (`style.css`, at `max-width: 640px`): `.host-game` becomes one column (question, then scores, then the controls bar sticky at the bottom with `padding-bottom: env(safe-area-inset-bottom)`); the scores list becomes a folded "Scores" `<details>` or a short horizontal strip so the question and the answer are on the first screen; heights use `100dvh` and flex instead of `100vh - 73px` (keep a `100vh` fallback line as the file already does elsewhere); `.controls .team-btn` 48px; the primary control (Space) is full width, the rest wrap. `<kbd>` hints hidden on touch (`@media (hover: none)`). `host.html` gets `viewport-fit=cover` like `home.html`.
3. **The host's own view by default on a phone.** In `host.js`, when the game starts with no TV and the screen is narrow (`matchMedia('(max-width: 640px)')`), `peek` starts as true (host view with the answers), without the red warning note, and the switch button stays ("TV view" / "Host view"). Wider screens behave exactly as today. Turning the phone sideways changes nothing by itself.
4. **Keep the screen on:** `document.addEventListener('pointerdown', keepAwake)` in host.js (Wake Lock on https and localhost; `wake.js` already re-requests it when the page is shown again).
5. **Reconnect reliably** (`public/js/net.js`, website connections only, recognised by the first `ping` message, which the laptop server never sends): remember when the last message came; if the page was hidden for more than 30 s, reconnect on return instead of trusting the old socket; and if nothing arrives for 70 s (two missed room pings) while visible, close and reconnect. The host's hello carries the key again, so the room recognises it; phones rejoin their team as they already do.
6. **Honest words about the TV** (lobby, shown only when no TV is connected and the screen is narrow):
   - Quick quiz with "Show question and answers on the phones" on: "No TV needed: everyone sees the questions on their own phone".
   - Quick quiz with it off, or a board quiz: "Players need to see the questions. Read them aloud, or open the TV link on any screen" with the TV link share row from Step 6.
7. `homeHostText` already says phone (Step 5). `hostedHint` ("Keep this tab open while you play…") gets a phone-friendly ending: "You can switch to another app for a moment; the game waits for you".

### Showing a board quiz from a phone: what is realistic

- **Works today, nothing to build:** any second screen with a browser (smart TV, laptop, tablet, a console) opens the front page, types the room code and presses **Show on a TV**, or opens the shared TV link. This is the recommended way and Step 6 makes it one tap to send.
- **Works with the phone's own mirroring** (AirPlay, "Cast screen", Smart View): mirror the phone and switch the host page to **TV view**; the answers stay hidden. Fiddly, because the host then has no private view, but possible. Mention it in the README, do not build anything.
- **Reading aloud:** the host view on the phone has the question and the answer; players buzz on their phones. Fine for text questions; a picture question means holding up the phone.
- **Not realistic:** a real "Cast" button (Chromecast needs a registered receiver app loaded from Google, the Presentation API is missing in Safari and Firefox), and putting board questions on players' phones (breaks the "phones never get questions" rule; it is on PLAN.md's Later list as its own piece of work).

**Files.** `public/js/host.js`, `public/host.html`, `public/style.css`, `public/js/i18n.js`, `public/js/net.js`.
**Tests.**
- `test/e2e-quick.mjs` or a new block in `test/e2e-web.mjs`: a host context at 390×844 plays a Quick quiz with no TV: the host view shows at start (answers visible to the host), every control is on screen and at least 48px, nothing wider than the window (`scrollWidth <= clientWidth`), the right answer marked in `result`. Screenshots `host-phone-quick-*.png`.
- `test/e2e-single.mjs`: the same at 390px for a board question (reading, answering with Correct/Wrong on screen, the board, final judging buttons); the desktop single-screen behaviour unchanged (TV view first). Screenshots `host-phone-board-*.png`.
- `test/e2e-web.mjs`: the host page reconnects after its socket is cut without a close event (use CDP `Network.emulateNetworkConditions` offline, wait past the watchdog with a shortened limit passed for the test, back online): the lobby or game is still there and the room code is the same. The existing restart-in-mid-game test keeps passing.
- `test/web.test.mjs`: nothing new unless the room changes (it should not).
- Wake Lock cannot be asserted in headless Chromium beyond "the request was made": stub `navigator.wakeLock` in an init script and check it was called after a tap.
**Run.** `npm test`, `npm run e2e:single`, `npm run e2e:quick`, `npm run e2e:board`, `npm run test:web`, `npm run e2e:web`.
**Docs.** `docs/dev/board-game.md` (single-screen: the phone default), `docs/dev/network-and-remote.md` (the watchdog, keep-awake on the host page), `docs/dev/web.md`, `docs/dev/look-and-branding.md` (narrow game layout).

---

## Step 8: Docs, full run, hand-over

- Read through every area doc touched; `docs/dev/files.md` has rows for `lib/sharelink.js`, `public/js/share.js`, `public/quiz.html`, `public/js/quiz.js`, `test/sharelink.test.js`; `docs/dev/tests.md` table and test-file rows updated; `docs/dev/history.md` entry; `PLAN.md` "Status and open items" gets the new "Waiting for the owner" list below; README gets a short "Share a quiz" and "Host from your phone" part (English, plain).
- `npm test`, `npm run e2e` (all eight), `npm run test:web`, then `npm run e2e:web`. Look at every new and changed screenshot, at 390px too.
- Sweep the new texts: no full stop at the end, no "+" on buttons, Norwegian present and natural, no jargon ("link", not "URL"; "pictures and clips", not "media").
- Do **not** bump the version, commit, release or deploy; the owner asks for that. Reminder for then: the website needs `npm run web:deploy` after the release, never during a game, and links made on the laptop only work once the website has the `/quiz` page.

**Waiting for the owner after the build (real hardware):**
1. A long quiz link through WhatsApp (phone to phone, and from WhatsApp on a computer): does it arrive whole and open?
2. Share the file from an iPhone and from an Android phone: does WhatsApp appear, does the file arrive and import?
3. Host a Quick quiz from a phone: share the join link to a group, come back, play; lock and unlock the phone once mid-game.
4. A board quiz from a phone with the TV link opened on a TV or laptop.
5. The Norwegian texts read by a native speaker.

## Risks

- **Long links in WhatsApp (not verified).** A quiz link is typically 1,000–6,000 characters. Browsers handle that easily, but whether `wa.me/?text=…` accepts it and whether WhatsApp keeps it as one tappable link is not something this plan could confirm. Mitigations: the native share sheet (no `wa.me` involved), Copy link, the file, and the early owner check after Step 3.
- **Sharing the file on Android (likely limited).** Chrome on Android only lets web pages share certain file types and `.json` is probably not one of them, so `canShare` will say no and the button becomes Download. iPhones are expected to work.
- **Old browsers** (iPhones before iOS 16.4, old Firefox) cannot open packed links; they get a clear message.
- **The website address is inside every link.** If the site moves to its own domain, keep the old address alive or old links stop working.
- **Anyone with the link can read the answers**, like a file. The Share window says so.
- **The twin swap and the sample filter change what several browser tests see**; Step 1 lists the lines, but a full `npm run e2e` at the end of Step 1 is worth the five minutes.
- **The reconnect watchdog touches `net.js`, which every page uses.** It is limited to website connections and covered by a test, but it is the one change here that could disturb a running game if wrong; review it carefully.
- **Phone layout work is visual:** screenshots must be looked at, and real phones (notch, address bar, keyboard) behave a little differently from headless Chromium.

## Questions for the owner

1. **Samples and the language switch:** when you change the lobby language while a sample quiz is chosen (and nobody has joined yet), should it swap to the same sample in the new language? Recommended: yes. Without it, a Norwegian host can see the English sample still chosen next to the two Norwegian ones.
2. **PIN in the join message:** when a PIN is set, should the shared text include it ("PIN: 1234")? Recommended: yes, since you are sending it to your players anyway.
3. **File sharing on Android:** if Android will not share the quiz file directly, is "it downloads, and you attach it in WhatsApp yourself" good enough for this release? Recommended: yes, and decide on a workaround only after trying it on a real phone.
4. **Board quiz from a phone without a TV:** is "read the questions aloud, or open the TV link on any screen" enough for now? Recommended: yes. Showing board questions on the players' phones is possible but a bigger, separate change.

## Notes from the build (for the next steps)

**Steps 1–2.**
- `shareRow({ text, url, title, onCopied })` returns one `<div class="share-row">` with the buttons inside (`.share-native` only when the browser has a share sheet, `a.share-whatsapp`, `.share-copy`). Share and WhatsApp send `shareMessage(text, url)`: the words and the link as one message, or `text` as it is when it already contains the link (the Step 6 texts). Copy link copies `url` only.
- `encodeShare()` and `decodeShare()` are `async` (the browser's packing is a stream). Call `encodeShare` when the Share window opens, never in the tap.
- `decodeShare()` returns `pkg = { proquiz, set }`, already text-only and tidied; `JSON.stringify(pkg)` goes straight into `api.importFile()`. Errors are `ShareError` with `code` `share-bad`, `share-too-new`, `share-old-browser` (reading) or `share-too-big` (making); their texts (`share-…` keys) are for Step 3 to add.
- Texts added early because `shareRow()` needs them: `shareShare`, `shareCopy`, `shareCopied`, `shareCopyFailed`. A bare `.share-row` rule is in `style.css`.
- `copyText(text)` is what the three AI dialogs now use; it returns true or false.
- The twin swap on the website goes through `chooseQuiz()`, so it also sends the sample's files into the room and sets `proquiz.lastSet` (like picking it in the list).
- The editor's start-up and "after delete" pick from `shownQuizzes(...)`, so a hidden sample never opens by itself.

**Steps 3–4.**
- The editor has `openImport()` (and `/editor?import` opens it) and `shareQuiz()`; both windows are `.ed-dialog.ed-small-dialog` (600px). Step 5's welcome cards can call `openImport()` directly. `?ai` is not handled yet (Step 5).
- The hidden `#import-file` field is still in `editor.html` (outside the old label); tests keep using `setInputFiles('#import-file', …)`. The visible button is `#import-quiz`.
- Texts without plural trouble: instead of "{n} questions had one" the texts read "Questions that had one: {n}" (and the Share window's list heading ends "({n}):"), since `t()` has no singular/plural.
- **Deviation:** on the `/quiz` page **Host a game with it** is left out when the quiz has problems (the lobby refuses such a quiz, so the button would land on the sample); **Open in the editor** is then the main button.
- **Deviation:** "Share the file" does not record a backup on the website (only Download does, as before): the page can't know the file was really sent or kept.
- **Deviation:** the file for "Share the file" is only built when the browser has a share sheet at all (`canShare()`), so a laptop browser without one never reads a big quiz's files for nothing. The button appears a moment after the window opens.
- The bad-link text on `/quiz` and in Import is the `ShareError` code used as the text key (`t('share-bad')` and so on); a too-new quiz inside a readable link also says `share-too-new`.
- `/quiz` state names and selectors for tests: `#quiz-card`, `.quiz-title`, `.quiz-meta`, `.quiz-no-media`, `.quiz-fix`, `.quiz-add`, `.quiz-host`, `.quiz-edit`, `.quiz-bad`.
- Tests: reading the clipboard needs `grantPermissions` on the context and `bringToFront()`; a pretend share sheet is an init script in its own context (see e2e.mjs, "A browser with a share sheet").
- The website suite now makes a second room (the friend's browser pressing Host a game with it); it closes by itself after the suite's 20 s idle time.

**Steps 5–6.**
- `shareRow()` takes three more options: `shareLabel`, `copyLabel` and `whatsapp: false` (the TV row).
- The join card: `#join-share` (players' link) and `#tv-share` (TV link, under `#tv-url`), filled by `renderShare({ join, tv, wifi })` from `renderQr()` and `renderRoomCard()`; `#join-share-hint` is the same-Wi-Fi line. Both rows are visible at phone width (checked in `e2e:web`, `web-host-lobby-phone-share.png`); Step 7's "open the TV link on any screen" words can point at `#tv-share` as it is.
- Under 640px the bar hides **Keys** and **Open TV screen** (CSS only, `#help-btn` also on `hover: none`); the `?` key still opens the help. On the website the TV hint is then `tvHostedHintPhone` (it no longer says "press Open TV screen up here"); `narrowScreen` in host.js is the `matchMedia('(max-width: 640px)')` to reuse in Step 7. The laptop's `hostOnLaptopHint` ("Drag the TV screen window…") is unchanged at phone width.
- **Deviation:** the editor's line under the cards reads "Or look at a sample quiz in the list" (not "on the left"): on a narrow window the list is under the welcome, not left of it.
- **Deviation:** with a PIN the words are "… (room code ABC123) PIN: 1234", built by adding the existing `remotePinShow` text, so there is no separate text per case.
- **Deviation:** the lobby welcome has one extra line under its title ("The samples are there to try. Your own quiz can be ready in a few minutes").
- After deleting a quiz the editor opens the first sample as before while own quizzes remain, and the welcome when that was the last one. (Opening the next own quiz instead looked nicer but raced the website suite's "click the quiz, wait for its name" steps.)
- The welcome banner shows in every suite's first lobby (nothing of the host's own there), so most lobby screenshots have it. `e2e.mjs` closes it early on the main host page (× and a reload), and checks it again on the 390px page and on the second host page near the end (hidden because quizzes exist).
- `homeHost` now reads "Host a game" (was "Host a quiz").

**Steps 7–8.**
- The phone default lives in `renderGame()`: `peek` is null until a game is on screen with no TV, then `inHand = narrowScreen.matches` and `peek = inHand`; null again in the lobby and when a TV connects. `handheld()` = `inHand && singleScreen()`.
- **Deviation:** the scores on a phone are a strip to swipe sideways with a button that opens the whole list (`.side-toggle`, `scoresOpen`), not a `<details>`: the game area is drawn again on every change, which would close a `<details>`.
- **Deviation:** the TV view (the iframe) is not loaded on a phone until **TV view** is tapped; until then the phone plays the sounds itself.
- **Added:** three Quick-quiz host lines for a phone with no TV (`quickHandReady`, `quickHandReadyWait`, `quickHandRanks`) and a section card without "is on the TV. Press Space to start", since those pointed at a TV and a keyboard that aren't there; and `tapForSoundPhone` ("Tap anywhere to turn on the sound").
- **Added:** in a phone's host view the final round is judged with the buttons on each team's row, so the controls bar doesn't repeat them as team buttons.
- `hostedHint` keeps the 30 minutes: "Keep this page open while you play. You can switch to another app for a moment; the game waits for you. The room closes 30 minutes after you leave". The laptop's "Drag the TV screen window…" hint is hidden on a narrow window (there is no Open TV screen button there).
- The watchdog test freezes a socket from an init script (open but deaf) instead of CDP's offline switch; the limits are shortened through `globalThis.proquizWatchdog` for a moment.
- The Quick quiz from a phone is tested in `e2e:single` (the suite without a TV) on the laptop server; the website's part is the watchdog in `e2e:web`.

## Next release (after this one): play alone and challenge friends

Decided by the owner on 2026-12-10, to be planned with Fable after this release is out:
- **Play alone:** Quick quizzes only (answers are checked automatically), in the browser, without a room or a host.
- **Share the result as a challenge link:** for example "I got 12 of 15 on Julebord 2026, can you beat me?". The link opens the same quiz and shows the score to beat. Nothing is stored online, so it works the same way as quiz links. There is no shared scoreboard

## After this release: ask Claude for a quiz, get a link

Decided by the owner on 2026-12-10, to be built right after this release is online and before "play alone":
- **A ProQuiz skill:** Claude writes the quiz in ProQuiz's format, using the rules from lib/aiquiz.js. It checks the quiz with validateSet and packs it into a quiz link (`/quiz#d1.…`). The helper script is written in Python, so it also runs on claude.ai and in the phone app (code execution on). Claude Code here gets it too.
- **No MCP server for now** (the owner decided on 2026-12-10: the skill comes first)
