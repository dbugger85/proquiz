# Short share links with pictures: plan

Status: **planned 2026-12-10, building.** The owner decided the direction the same day: short links, kept on the website for 90 days, with pictures and sound clips, in one release, and said yes to creating the free storage on Cloudflare and to releasing when green. The owner was asleep when the plan came back, so the four questions at the end were settled with the recommended answers (question 2: the removal password is supported in code; the owner sets it with one command when they like). Storage is Durable Object storage instead of the KV the owner was first told about: same idea, free, more room, nothing created by hand. When built, the "how it works" parts move into `web.md`, `editor.md` and `docs/file-format.md`, and this file stays as the decision record.

**Progress:** Step 1 (rules, `lib/shortlink.js` and `audioKind()`) built 2026-12-11: `npm test` passes (400). Step 2 (website storage: `web/shelf.js`, `web/share.js`, `web/serve.js`, the routes) built 2026-12-11: `npm test` passes (400), `npm run test:web` passes (32), `wrangler deploy --dry-run` bundles. Nothing on screen yet, not committed, not deployed. Next: Step 3 (opening a short link). Build notes, with the exact shapes the next steps need, are at the end of this file.

## For the owner, in plain words

**What you get**

- **A short link.** Share gets a button **Make a short link**. The link looks like `proquiz.dbugger85.workers.dev/q/K7M2XQ4R` instead of thousands of characters.
- **Pictures and sound come along.** Whoever opens the link gets the whole quiz: cover, pictures, slowly appearing pictures and sound clips. Big photos are made smaller for the link (as the website already does); your own quiz is not changed.
- **Kept for 90 days, and opening it keeps it alive.** A link that nobody opens for about three months stops working, and the page then says "This link has expired".
- **Playing alone gets the pictures too.** "Play it yourself" from a short link plays every question, with pictures and sound.
- **Challenge links are short too.** `…/p/K7M2XQ4R#c1.12.15.9450.Kari`. The score sits in the link itself, so a challenge stores nothing new.
- **The long link stays.** It is used when there is no internet, when the website says no, and for the Claude skill. Old long links keep working forever.

**What changes in principle**

- Until now nothing was stored on the website. Now a shared quiz is, for 90 days, but only when you press **Make a short link**. Nothing is uploaded by itself.
- Anyone who has the link can see the quiz with its answers, as with the long link. There is no list of shared quizzes, no search and no accounts. The code is 8 random characters.
- You can press **Stop sharing this link** and it is gone at once.
- The laptop version sends the quiz to the website when you press the button. That needs internet at that moment. It is your own action in the editor and never happens during a game.

**The limits (free Cloudflare plan, no paid plan)**

- One shared quiz: up to 24 MB of pictures and sound, 8 MB per file. Bigger quizzes get a short link without pictures, or go as a file as today.
- All shared quizzes together: 4 GB (Cloudflare gives 5 GB free), roughly 500 picture quizzes alive at the same time. When it is full, new links are made without pictures until old ones expire.
- One person can make 20 short links an hour.

## Decisions

| # | Topic | Decision | Why |
|---|---|---|---|
| 1 | Where shared quizzes live | **Durable Object storage (SQLite), not KV and not R2.** One small object per shared quiz (class `Share`, quiz JSON plus files in 1 MiB pieces), and one bookkeeping object (class `Shelf`) | Table below |
| 2 | Link shape | `<site>/q/<CODE>` opens the "You got a quiz" page, `<site>/p/<CODE>` the play-alone page. `CODE` is 8 characters from `CODE_ALPHABET` in `lib/room.js` (32 symbols, no 0/O/1/I), random: 40 bits. Lower case is redirected to upper case | Short, readable aloud; room codes are 6 long |
| 3 | Challenge | `<site>/p/<CODE>#c1.<right>.<of>.<points>.<name, URI-encoded>`; read with `tidyChallenge()` | Nothing after `#` reaches the server: no write per challenge |
| 4 | Lifetime | 90 days. Reading `GET /q/<CODE>/quiz.json` pushes the end to 90 days from now, only when fewer than 60 days are left | "Each open restarts the clock" at most one write a month |
| 5 | Making a link is a button | The Share window never uploads when it opens. **Make a short link** does. A quiz already shared from this device and unchanged shows its link again | Privacy; re-sharing costs nothing |
| 6 | Caps | Quiz JSON 600 KB (`MAX_SET_BYTES`). One file 8 MB (`MAX_ROOM_FILE`). Files per quiz together **24 MB**. At most 150 files | 4 GB / 24 MB ≥ 170 full-size quizzes |
| 7 | Shrinking | Before upload the browser shrinks JPG/PNG photos over 1920 px (`shrinkPicture()`) into a copy; every file is named by its content hash | Laptop photos are 3–5 MB each |
| 8 | What the server accepts | Only a quiz that survives `clean()` with **no problems** in `validateSet()`. Only files the quiz names, each `<sha256, 16 hex>.<ext>`, hash checked, bytes sniffed | Not free file hosting |
| 9 | Abuse limits | Per sender: 20 links an hour, 60 a day, 200 MB a day. Everybody: 1 GB a day, 4 GB stored. Sender = `sha256(IP + daily secret)`, kept 2 days; no IP stored | Strict counting in `Shelf` |
| 10 | Removing | The maker's browser keeps a secret key per link: **Stop sharing this link**. The owner can remove any link with a secret (`SHARE_ADMIN`) | Wrong quiz shared; strangers' pictures |
| 11 | Laptop version | The **editor page itself** talks to the website (CORS only for `http://localhost`/`127.0.0.1`/`[::1]` origins) for Make a short link and Import of a short link. Fifth exception to "nothing from the internet": the host's own action in the editor, never in a game | One code path; the browser can shrink photos |
| 12 | Long links | Unchanged, and the fallback: under "Other ways" in the Share window; shown by itself when the upload fails, the quiz has problems or the site is unreachable | Offline, old links, the skill |
| 13 | Play alone | `/p/<CODE>` plays the whole quiz with files from the website (same origin). `/play#d1…` and `/play#local.<id>` unchanged, except a local game whose quiz has a live short link sends its challenge as `/p/<CODE>#c1…` | No upload without a press |
| 14 | Claude skill | Unchanged: long links | claude.ai's sandbox may not reach the site |
| 15 | Privacy headers | `/q/…` and `/p/…` get `X-Robots-Tag: noindex`; `quiz.json` is `no-store`; CSP unchanged | |

### Why Durable Object storage (limits checked 2026-12-10)

| | KV | Durable Object SQLite (chosen) | R2 |
|---|---|---|---|
| Free storage | 1 GB | **5 GB** per account | 10 GB |
| Free writes | 1,000 a day (~47 picture shares a day) | **100,000 rows a day** (~30 rows a quiz) | 1 million a month |
| Expiry | `expirationTtl`; refresh = full re-write | an alarm per quiz; refresh = one row | lifecycle rules |
| Counting how full | not exact | exact, in `Shelf` | not from the Worker |
| Set-up | namespace by hand | **nothing**: a migration in `wrangler.toml` | possibly a payment card |

- A Durable Object request has 30 s CPU; the Worker 10 ms. Hashing and checking belong in the object.
- Reads count against the 100,000 DO requests a day that games share; 100 opens of a 20-picture quiz ≈ 2 %.
- Not used: the rate-limit binding, the Cache API, WAF rules (need an own domain).

## How it works

### Routes (`web/worker.js`; `run_worker_first` gets `/q/*` and `/p/*`)

| Route | What |
|---|---|
| `POST /api/share` | Body `{ proquiz, set, left?, media: [{ name, size }] }`, ≤ 700 KB. To `Shelf`: checks, counts, code, creates the `Share`. Answers `{ code, key, expires, need }`. Errors: 400 `not-a-quiz` / `share-has-problems` / `share-bad-media`, 413 `share-too-big`, 429 `share-busy` (`Retry-After`), 507 `share-full` |
| `PUT /api/share/<CODE>/files/<name>` | Header `x-proquiz-share: <key>`. Checks key, name in list, size, kind, hash. Live when the last file is in. 403, 404, 413, 400 `share-bad-file` |
| `DELETE /api/share/<CODE>` | With the key, or `Authorization: Bearer <SHARE_ADMIN>` |
| `GET /q/<CODE>`, `GET /p/<CODE>` | `quiz.html` / `play.html` through `page()` plus `noindex` |
| `GET /q/<CODE>/quiz.json` | `{ proquiz, set, left?, media, expires }`, `no-store`; 404 `share-gone`. Extends life (decision 4) |
| `GET /q/<CODE>/files/<name>` | Bytes, whole or Range, `nosniff`, script-blocking CSP, `Cache-Control: private, max-age=86400` |
| `OPTIONS` | CORS preflight |

- CORS `Access-Control-Allow-Origin` only for localhost origins, with `Vary: Origin`. Writes with any other foreign `Origin` → 403. No `Origin` or the site's own is fine. Early refusals drain the body.

### `Shelf` (`web/shelf.js`, `idFromName('shelf')`)

- Tables `shares(code, bytes, expires)`, `senders(who, hour, day, n, bytes)`, `days(day, bytes)`, the daily secret.
- `reserve`: `checkShare()`, purge expired, per-sender and global limits, `sum(bytes) + this <= SHARE_BUDGET` (text-only may use the last 200 MB), free random code, create the `Share`, insert row.
- `extend(code, expires)`, `drop(code)` called by the `Share`.
- Test variables: `SHARE_TTL_MS`, `SHARE_PER_HOUR`, `SHARE_BUDGET_BYTES`.

### `Share` (`web/share.js`, `idFromName(code)`)

- Nothing written for an unknown code (tables made in `create`).
- Holds cleaned quiz, `left`, media list, key, `expires`, state `pending`/`live`, `chunks(name, n, bytes)` in 1 MiB pieces.
- Alarm: `pending` → delete after 30 min; `live` → delete at `expires`. `deleteAlarm()` before `deleteAll()`.
- Files served through the Range helper moved from `web/room.js` into `web/serve.js` (room unchanged).

### Pure rules (`lib/shortlink.js`, no Node modules)

- Constants: `SHARE_CODE_LENGTH = 8`, `SHARE_DAYS = 90`, `SHARE_REFRESH_DAYS = 60`, `MAX_SHARE_FILE` (= `MAX_ROOM_FILE`), `MAX_SHARE_MEDIA = 24 MiB`, `MAX_SHARE_FILES = 150`, `SHARE_BUDGET = 4 GB`, `SHARE_FILE = /^[0-9a-f]{16}\.(png|jpg|gif|webp|svg|mp3|m4a|aac|ogg|oga|opus|wav|webm)$/`.
- `newShareCode()`, `normalizeShareCode()`, `shortCodeOf(text)` (pasted `/q/` or `/p/` address, bare code → code or null; host ignored), `quizAddress()`, `playAddress()`.
- `challengeFragment(c)`, `readChallengeFragment(hash)` via `tidyChallenge()`.
- `renameFiles(set, map)`: `image`, `answerImage`, `audio`, `cover`, `credits` keys.
- `checkShare({ set, left, media })` → cleaned or throws a code (`looksLikeSet`, size, no problems, `usedFiles` == media names, names match, caps).
- `fileKindOk(name, bytes)`: `imageKind()` and a new `audioKind()` in `lib/mime.js`.

### Browser side (`public/js/shortshare.js`)

- `site()` is `''` on the website, `WEBSITE` on the laptop.
- `makeShort(set, { fileBlob, onProgress })`: collect, shrink, hash, rename; over cap → `{ tooBig }`; `POST`, then `PUT` each `need`; → `{ code, key, expires }`.
- `readShort(code)`, `fetchShortFile(code, name)`, `removeShort(code, key)`.
- Remembered links: `localStorage proquiz.shares`, `{ <quiz id>: { hash, code, key, expires } }`, ≤ 50; `hash` = sha256 of `JSON.stringify(clean(set))`.

## Build steps (one build agent each, in this order)

Each step leaves `npm test` green and the laptop version unchanged unless it says otherwise.

1. **Rules (`lib/`):** `lib/shortlink.js`, `audioKind()`. Tests `test/shortlink.test.js` (codes, challenge fragment incl. hostile names, `renameFiles`, every `checkShare` refusal and a spelling quiz passing, `fileKindOk` incl. a `.jpg` that is HTML). Docs: `files.md`.
2. **Website storage (`web/`):** `share.js`, `shelf.js`, `serve.js`; `room.js` uses `serve.js`; `worker.js` routes, CORS, Origin rule, exports; `headers.js` `NOINDEX`; `wrangler.toml` (`run_worker_first` + `/q/*`, `/p/*`; bindings `SHARES`, `SHELF`; `[[migrations]] tag = "v2"`, `new_sqlite_classes = ["Share", "Shelf"]`); `test/web-dev.mjs` `--persist-to` a fresh temp folder. Tests in `test/web.test.mjs` for every route, refusal, expiry, extend window, `share-busy`, `share-full` (text-only still passes), delete by key and admin, CORS, headers. `npx wrangler deploy --dry-run`. Docs: `web.md`.
3. **Opening a short link:** `shortshare.js` (reading), `quiz.js` (`/q/<CODE>` preview with cover, Add with progress → `store.addFile` + `importPackage`, Play → `/p/<CODE>`, expired card, `replaceState`), `play.js` (`/p/<CODE>`, a shared file source `link.files = { names, url, release }`, challenge from `#c1…`, end share row via `playAddress`, expired card; touch spelling code as little as possible). i18n: `share-gone`, `shareGoneText`, `quizGettingFiles`, `share-offline`. Tests: `e2e:web` (preview, Add, picture in editor, `/p/` with picture, unveil and clip, challenge with `<b>Kari</b>`, expired, screenshots `web-short-*.png`); `e2e:play` stays green. Docs: `web.md`, `docs/file-format.md`.
4. **Making and importing (editor, both versions):** `makeShort`, `removeShort`, remembered links; `shareQuiz()` (Make a short link with the storage sentence, progress, `shareRow()` with "Kept until …", **Stop sharing this link** via `ask()` danger; too big → without pictures; failures `share-busy`, `share-full`, `share-offline`, `share-has-problems` with the long link; **Other ways** `<details>` with today's long link and file); `openImport()` reads short codes first; `play.js` local challenge uses a remembered link; rewrite texts that say nothing is stored. Tests: `e2e:web` (make, open fresh, stop, expired, import); `e2e:board` with `route()` faking the website (short link, unreachable → long link, import with picture, no browser dialog). Docs: `editor.md`, `tests.md`.
5. **Review, docs, hand-over:** read-through (who reads what, no upload without a press, unknown code writes nothing, sizes by header and bytes). `CLAUDE.md` internet rule fifth exception and Website paragraph; `web.md` "shared quizzes are the one thing stored"; one dated line in `web-plan.md`, `share-plan.md`, `claude-plan.md`; `README.md`, `PLAN.md`, `history.md`, `files.md`, `tests.md`. Full `npm test`, `test:web`, `e2e:web`, `npm run e2e`.

### Deploy

1. Website first: `npm run web:deploy` (lists the `v2` migration and bindings `SHARES`, `SHELF`; nothing created by hand).
2. Optional, by the owner: `npx wrangler secret put SHARE_ADMIN` (a long password kept by the owner). Removing a link is one command, written in `web.md`.
3. Try it live: make a short link, open it on a phone, play alone, stop sharing.
4. Then the laptop release as usual.

On the Cloudflare dashboard (Workers & Pages, proquiz): two new Durable Object classes beside `Room`; Durable Objects metrics now show **stored data** (free 5 GB, ProQuiz stops at 4). No page lists shared quizzes, on purpose.

## Risks

- **Strangers' pictures on the owner's site** for up to 90 days. Only real quizzes and media, caps, sender limits, no listing, `noindex`, owner removal.
- **Free limits are hard stops** (5 GB, 100,000 rows/requests a day; share reads share the daily requests with games). The 4 GB, 1 GB/day and sender limits stay well under.
- **Guessing and flooding:** 40 bits, nothing listed; every guess is a request (as for room codes).
- **Cloudflare's pages disagree** on per-object storage; one object per quiz and 1 MiB pieces stay clear. Check again before deploy.
- **A shared quiz is a snapshot**; editing makes a new link.
- **Shared addresses** (school, mobile): 20 an hour shared; the long link is the way out.
- **Older laptop versions** can't import a short link; opening it on the website works.
- **`play.js` and `editor.js` also change for spelling questions**; steps 3–4 touch only loading, file source, Share and Import.
- **To try on real phones (owner):** a short link from WhatsApp on an iPhone, a clip question in `/p/…`, Make a short link from the laptop program on Windows.

## Questions for the owner (settled with the recommended answers while the owner slept)

1. One shared quiz up to **24 MB** of pictures and sound.
2. A removal password: **supported**; the owner sets `SHARE_ADMIN` when they like.
3. The laptop program uploads and imports **from the editor page**, on the press only.
4. Deploy when built and green: the owner said yes to creating the free storage and to releasing.

## Notes from the build

### Step 1 (2026-12-11)

What `lib/shortlink.js` exports (everything is pure; `ShareError` and `tidyChallenge()` come from `lib/sharelink.js`):

- Constants as planned, plus `SHARE_CODE` (the pattern for a code), `DAY_MS` and `CHALLENGE_VERSION`.
- `newShareCode()` → code. `normalizeShareCode(text)` → code or null. `shortCodeOf(text)` → code or null: a bare 8-character code, or an address ending in `/q/<CODE>` or `/p/<CODE>` (with or without `https://` and a host, a trailing `/`, `?…` or `#…`). A long quiz link gives null, so Import can try this first.
- `quizAddress(origin, code)`, `playAddress(origin, code, challenge?)`: the origin comes first, as in `shareUrl()`; `''` gives `/q/<CODE>`.
- `challengeFragment(c)` → `c1.<right>.<of>.<points>.<name>` (no `#`) or null. `readChallengeFragment(hash)` → `{ name, right, of, points }` or null; takes `location.hash` with or without `#`, and reads at most 400 characters.
- `shareExpiry(now, ttl?)`, `shouldRefresh(expires, now, ttl?)`: decision 4. `ttl` is for `SHARE_TTL_MS`; the 60-of-90 share scales with it.
- `renameFiles(set, map)` → a copy; `map` is an object or a `Map` of old name → new name.
- `shareFileName(bytes, ext)` (async) → `<16 hex>.<ext>` (`jpeg` becomes `jpg`); `fileHashOk(name, bytes)` (async) → boolean. Both use `crypto.subtle`.
- `fileKindOk(name, bytes)` → boolean (the name must match `SHARE_FILE`).
- `checkShare({ proquiz?, set, left?, media? })` → `{ set, left, media, setBytes, mediaBytes }` (`media` sorted by name, only `name` and `size`), or throws `ShareError` with `not-a-quiz`, `share-too-new`, `share-has-problems`, `share-bad-media` or `share-too-big`.

Deviations and things the next steps should know:

- **Added beyond the list in "Pure rules":** `shareExpiry()`, `shouldRefresh()`, `shareFileName()`, `fileHashOk()`, so the website and the browser don't each write their own.
- **`share-too-new`** is a code the route table doesn't list: `checkShare()` throws it when the body's `proquiz` is newer than the website's format (400). Without `proquiz` the set is taken as it is.
- **The quiz must already carry content names.** The media list must be exactly `usedFiles()` of the cleaned quiz, and every name must match `SHARE_FILE`; a quiz with the editor's own names (`fox.png`, `.jpeg`, upper case) is `share-bad-media`. The browser renames with `shareFileName()` + `renameFiles()` before it posts. Laptop and website files are already named `<16 hex>.<ext>`, so mostly only shrunk photos and the built-in samples' files change name.
- **A size of 0 is `share-bad-media`**; over a cap is `share-too-big`. Order of the checks: not a quiz, text too big, problems, media list, sizes.
- **`setBytes`** (the cleaned quiz as JSON, in bytes) is returned for the `Shelf`'s budget; `mediaBytes` is the files together.
- **`audioKind()`** only reads the start of the file: `OggS`, `RIFF…WAVE`, `ftyp` at byte 4 (any MP4 container counts as m4a), the EBML mark (webm), an ADTS frame (aac), an MPEG frame or an ID3 tag (mp3; with a tag, the frame after it decides between mp3 and aac when it is among the bytes). An MP3 that starts with junk before its first frame and has no ID3 tag is refused; Step 4 should let that fall back to the long link like any other `share-bad-file`.
- **`tidyLeft()`** in `lib/sharelink.js` is now exported (one word changed), so `checkShare()` tidies `left` the same way a long link does.
- `docs/dev/tests.md` got a row for the new test file as well.

### Step 2 (2026-12-11)

Built as planned: `web/shelf.js` (`Shelf`), `web/share.js` (`Share`), `web/serve.js` (`drain()`, `rangeOf()`, `serveRange()`, `fileHeaders()`, `readUpTo()`; the room serves through it and behaves as before), the routes in `web/worker.js`, `NOINDEX` in `web/headers.js`, `wrangler.toml` (`/q/*`, `/p/*`, `SHARES`, `SHELF`, migration `v2`; `v1` kept). How it works is in `web.md` "Short links"; this is what the next steps need.

**The API, exactly:**

- `POST /api/share` with JSON `{ proquiz, set, left?, media: [{ name, size }] }` → **201** `{ code, key, expires, need }`. `need` is every file name still to upload (all of them at first, `[]` for a quiz without files, which is live at once). `expires` is a time in ms.
- `PUT /api/share/<CODE>/files/<name>` with header `x-proquiz-share: <key>` and the raw bytes → 201 or 200 `{ name, size, need, live }`. `live: true` on the last one. The order doesn't matter, the same file twice is fine (200), and uploads may run side by side.
- `DELETE /api/share/<CODE>` with the same header → 204.
- `GET /q/<CODE>/quiz.json` → `{ proquiz, set, left?, media, expires }`. `set` is `clean()`ed and its files are the content names; `left` is there only when it has entries; `proquiz` is the website's format number when the quiz was stored, so `importPackage({ proquiz, set })` takes it as it is.
- `GET /q/<CODE>/files/<name>` → the bytes (Range works, so `<audio src>` and `<img src>` can point straight at it on the website; the CSP's `'self'` covers it).
- Every error is JSON `{ error: <code> }`; the codes are in `web.md`. Codes Step 3 and 4 need words for: `share-gone` (404), `share-busy` (429, also 503), `share-full` (507), `share-too-big` (413), `share-has-problems`, `share-bad-media`, `share-bad-file`, `share-too-new`, `not-a-quiz` (400), `share-bad-key` (403), `forbidden` (403, a foreign site).

**Deviations and things to know:**

- **`share-gone` is the one answer for "can't be read"**: never made, still pending, removed, expired, or a code of the wrong shape. A file name the quiz doesn't have (or of the wrong shape) is 404 `share-bad-file`.
- **A pending quiz can't be read by anyone**, its maker included, and is thrown away 30 minutes after `POST` if a file is still missing. So Step 4 shows the link only after the last `PUT` said `live: true`; a failed upload is simply left (or `DELETE`d).
- **The bytes are counted at `POST`**, from the sizes in the list, against the sender's day, everybody's day and the 4 GB. A `PUT` must then be exactly that size (400 `share-bad-file` otherwise; 413 when longer). Step 4: put the size of the shrunk copy in the list, not the original's.
- **`/q/<code>` in lower case** is redirected to upper case (302, pages only; `quiz.json` and the files answer 404 `share-gone` for a lower-case code, so pages must fetch with the upper-case code from `shortCodeOf()`). **Something that can't be a code** (`/q/ABC`) gets the same page with status 404: Step 3's pages should read the code with `shortCodeOf(location.pathname)` and show the expired card when that is null, without asking.
- **`quiz.html` and `play.html` are served as they are** at `/q/<CODE>` and `/p/<CODE>` (they use absolute `/js/…` paths already), so the pages find out which kind of address they are on from `location.pathname`.
- **CORS**: the laptop's editor may `fetch()` all of it from `http://localhost:<port>` (also `127.0.0.1` and `[::1]`); allowed request headers are `content-type` and `x-proquiz-share`. The laptop page's own CSP (`connect-src`, and `img-src`/`media-src` if it shows files straight from the site) is Step 4's business; fetching a file as a blob into the store needs only `connect-src`.
- **Two status codes the route table didn't have:** 503 `share-busy` (`Retry-After: 5`) when the quiz's object couldn't be made (a code that was somehow taken, or an error); 405 `not-allowed` for a wrong method. `share-too-new` is 400, as Step 1 noted.
- **`RPC` between the two objects** (`Share.create()`, `Shelf.extend()`, `Shelf.drop()`), `fetch` from the Worker (bodies are streamed through). `extend` also puts a row back if the Shelf had tidied it away.
- **Text-only reserve:** the last 200 MB of the 4 GB; with a small test budget it is half of the budget (`Math.min(200 MB, budget / 2)`).
- **Tests** name their sender with a `CF-Connecting-IP` header: `wrangler dev` passes a client's header through, Cloudflare overwrites it on the real site. `e2e-web.mjs` (Steps 3–4) should pass `SHARE_ADMIN` and, for the expired card, either a short `SHARE_TTL_MS` or simply `DELETE` the link; with a short TTL every link in that run is short-lived.
- **No unit test without wrangler** for the two objects: everything is covered through `npm run test:web` (9 new tests: pages and odd addresses, upload file by file and every refusal on the way, a 2.5 MiB file in pieces with Ranges over the seams, `left`, what `POST` refuses, CORS and the Origin rule, `share-busy`, `share-full` with a text-only quiz still passing, expiry, the extend window and a pending quiz forgotten). Checked by hand once: a code nobody made leaves no table and no row, the alarm alone (nobody reading) removes the quiz and its Shelf row, and with `SHARE_ADMIN` unset no `Bearer` value works.
- **Not done here, for Step 5's read-through:** nothing limits how often one sender may *try* (refused requests aren't counted; each still costs a Durable Object request), and reads aren't limited at all (the plan's "every guess is a request").
