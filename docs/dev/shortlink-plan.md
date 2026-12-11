# Short share links with pictures: plan

Status: **built 2026-12-11 (Steps 1–5; Steps 1–4 pushed, Step 5 not committed), not released, not deployed.** Planned 2026-12-10. The owner decided the direction the same day: short links, kept on the website for 90 days, with pictures and sound clips, in one release, and said yes to creating the free storage on Cloudflare and to releasing when green. The owner was asleep when the plan came back, so the four questions at the end were settled with the recommended answers (question 2: the removal password is supported in code; the owner sets it with one command when they like). Storage is Durable Object storage instead of the KV the owner was first told about: same idea, free, more room, nothing created by hand. When built, the "how it works" parts move into `web.md`, `editor.md` and `docs/file-format.md`, and this file stays as the decision record.

**Progress:** Step 1 (rules, `lib/shortlink.js` and `audioKind()`) built 2026-12-11: `npm test` passes (400). Step 2 (website storage: `web/shelf.js`, `web/share.js`, `web/serve.js`, the routes) built 2026-12-11: `npm test` passes (400), `npm run test:web` passes (32), `wrangler deploy --dry-run` bundles. Step 3 (opening a short link: `public/js/shortshare.js`, `/q/<CODE>` in `quiz.js`, `/p/<CODE>` in `play.js`) built 2026-12-11: `npm test` (400), `npm run test:web` (32), `npm run e2e:web` and `npm run e2e:play` pass. Step 4 (making and importing in the editor, both versions) built 2026-12-11: `npm test` (400), `npm run test:web`, `npm run e2e:web`, `npm run e2e:board` and `npm run e2e:play` pass. Step 5 (review, docs, hand-over) done 2026-12-11; its findings are the last note in this file. Not deployed. Build notes, with the exact shapes the next steps need, are at the end of this file.

## For the owner, in plain words

**What you get**

- **A short link.** Share gets a button **Make a short link**. The link looks like `<site>/q/K7M2XQ4R` instead of thousands of characters.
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

### Step 3 (2026-12-11)

Built as planned; how it works is in `web.md` "Opening a short link". What Step 4 needs:

- **`public/js/shortshare.js` has the reading half only**: `site()`, `ShortError` (`.code` is `share-gone` or `share-offline`), `readShort(code)` → `{ proquiz, set, left, media, expires }`, `shortFileUrl(code, name)`, `fetchShortFile(code, name)` → Blob, and `fetchShortFiles(code, names, keep, onProgress)` (four at a time). Step 4 adds `makeShort()`, `removeShort()` and the remembered links to the same file. Every address already goes through `site()`, so the same functions work from the laptop's editor (its CSP needs `connect-src` for `WEBSITE`).
- **Importing a short link in the editor** is what `addQuiz()`/`getFiles()` in quiz.js do, in a few lines: `readShort(code)`, then each file through the store's `addFile(name, blob)` (check that the name it returns is the name asked for), then `importPackage({ proquiz, set })`. On the laptop the files go through the editor's upload instead (`api.upload`), which also names by content, so the names stay the same there as well; a `.jpg` must not be shrunk or re-encoded on the way in, or its name changes and the quiz points at nothing.
- **`readShort()` treats every answer that is not 200 or 404 as `share-offline`**, 429/503 included. Reading is not limited today, so that is enough; `makeShort()` needs the real codes (`share-busy`, `share-full`, …) and should read the `{ error }` body itself.
- **i18n keys that exist now:** `share-gone` ("This link has expired"), `shareGoneText`, `share-offline`, `quizGettingFiles` (`{n}` of `{total}`). Still to write in Step 4: `share-busy`, `share-full`, `share-has-problems`, `share-bad-media`, `share-bad-file`, `share-bad-key`.
- **play.js: `link.files`** (`{ names, url, release }`) is now the one file source, for local mode and short links; `link.local` is only `{ id, shareLeft }`. A local game whose quiz has a remembered live short link (Step 4, decision 13) should set `dare.url = playAddress(WEBSITE or location.origin, code, { name, ...full score })` in `makeDare()` the way the `link.short` branch does, and skip `dareScore()`'s cut-down score (the friend gets every question) and the `.play-dare-sub` line.
- **A challenge on `/q/<CODE>#c1…`** is passed on to **Play it yourself**; nothing else on that page reads it.
- **Deviations:** (1) `fetchShortFiles()` and `shortFileUrl()` were added beyond the plan's list. (2) The expired card is its own step (`gone`), and "the website did not answer" is the ordinary `bad` card with `share-offline`. (3) After **Add**, a file that was fetched but whose quiz then failed to import stays in the browser's store (harmless: the next try finds it there). (4) Each progress step redraws the card, so the cover `<img>` is made again; the browser has it cached (`max-age=86400`), so it does not flicker outside the test that holds the files back.
- **Tests:** in `e2e:web` the quiz is made with plain `fetch` (`makeShort(set, files)` in the suite), which Step 4 can replace or keep beside the editor's button; `SHARE_ADMIN` is among the suite's wrangler variables. The suite's `wrangler dev` is restarted once mid-run with a fresh storage folder, so short-link tests must stay after that restart (they are, near the end).

### Step 4 (2026-12-11)

Built as planned; how it works is in `editor.md` "Sharing and Import" and `web.md` "Opening a short link". What Step 5 should know:

- **`shortshare.js` now also has** `makeShort()`, `removeShort()`, `SHORT_CODES`, and the remembered links `rememberShort()`, `rememberedShort()`, `forgetShort()` (`localStorage proquiz.shares`). `shrinkPicture()` is imported only when a quiz with files is sent, so `/play` and `/quiz` (which import this file) stay light.
- **The Share window:** the short link first, **Try it yourself**, then **Other ways to send it** (`<details>`: the long link and the file, unchanged inside). Selectors for the long link are now under `.share-long`.
- **Deviations:** (1) a quiz with problems gets no Make button at all: the reason (`share-has-problems`) is shown at once with the long link open, and nothing is asked of the website. (2) The remembered entry also has `plain` (a link made without pictures), and the hash is of the quiz as the host has it, not of what was sent. (3) `makeShort()` takes `plain` and answers `{ tooBig }` both from its own count and from the website's 413 on `POST`; a quiz whose text alone is too big ends as the ordinary `share-too-big` message. (4) `share-full` offers **Make a short link without pictures** directly (the text-only reserve). (5) A remembered link is shown again without asking the website, so a link the owner removed with `SHARE_ADMIN`, or one that ran out early, still shows in its maker's Share window until its date; Stop sharing then simply forgets it (a 404 counts as removed). (6) The made link shows the address itself, so the laptop's "The link opens on …" line is only under the long link. (7) `PUT` bodies are sent as ArrayBuffers (a Blob body can't be read by Playwright's `route()`, and nothing else differs). (8) In `/play`, a remembered link is used for the challenge only when it was made with pictures (`plain` links keep the text-only challenge).
- **The laptop's pages have no CSP**, so nothing in `server.js` changed. The fifth "internet" exception (the editor page calling the website on the host's own press) still has to go into `CLAUDE.md` (Step 5).
- **Texts:** `shareLinkIntro` now describes the long link ("Nothing is kept on the website for it, and it never expires"), `shareUseFile` mentions the short link; no other user-facing text claimed that nothing is stored. `quizLaptop` is unchanged and now true for short links too (a laptop older than this release can't import one).
- **Tests:** `e2e:board` fakes the website with `page.route()` (the fake uses `checkShare()` and `fileHashOk()`, so wrong names or sizes fail there too). `e2e:web`'s Share test moved to a real short link on the imported laptop quiz, whose files have the samples' own names, so the renaming is covered; the shrinking is covered by calling `makeShort()` in the page with a 2600 px photo. Not covered by a browser test: the too-big path and `share-busy`/`share-full` on screen (the codes are covered in `test:web`, the screen states share the code path of the offline case).
- **The sample Quick quiz got a 16th question** from the spelling work while this was built; the "15 questions" in `e2e-web.mjs` and `e2e-play.mjs` were changed to 16 to get the suites through.

### Step 5 (2026-12-11): review, docs, hand-over

**Read through** (`web/worker.js`, `shelf.js`, `share.js`, `serve.js`, `lib/shortlink.js`, `public/js/shortshare.js`, and the short-link parts of `quiz.js`, `play.js` and `editor.js`):

- **Who can read what.** A live quiz and its files: anyone with the code, nobody else (no list, no search, `noindex`, `quiz.json` is `no-store`). A pending quiz: nobody. The key: only in the answer to the `POST` that made the link, and in the maker's `localStorage`; `quiz.json` never has it. Another website's page can't read any of it (no CORS header for it) and can't write (403 by `Origin`).
- **No upload without a press.** `makeShort()` is called from one place, the **Make a short link** button's click (`make()` in `shareQuiz()`); opening the Share window only looks in `localStorage`. `/play` never uploads.
- **An unknown code writes nothing.** `Share.load()` only reads `sqlite_master`; the tables are made in `create()`, which only the Shelf calls after every check.
- **Sizes** are checked by `Content-Length` first and by counting the bytes while reading (`readUpTo()`), for the `POST` (700 KB) and for each file (exactly the size the list said).
- **File headers:** the type from the name (never sniffed, `nosniff`), the bytes checked against the name's kind and hash before they are kept, and `Content-Security-Policy: default-src 'none'; …; sandbox`, so an SVG opened by itself runs nothing.
- **Untrusted text** (the quiz, the challenge's name, file names): the pages build everything with `h()` as text; file names go into addresses through `encodeURIComponent`; a challenge passed from `/q/` to `/p/` is only passed on when `readChallengeFragment()` accepts it. Nothing found.

**Fixed (with tests):**

1. **An IPv6 address counted as one sender each.** A home line or a phone has a whole IPv6 network (2^64 addresses), so the "20 an hour, 60 and 200 MB a day" limits could be walked around by changing address; only the 1 GB a day for everybody would have stopped it, and then nobody else could make a link that day. `senderOf()` in `lib/shortlink.js` now cuts an IPv6 address to its first 64 bits before it is hashed (`test/shortlink.test.js`, and a test in `test/web.test.mjs`).
2. **Tries are counted.** Step 2 noted that refused requests weren't counted. They still cost the sender no link, but the Shelf (one object for the whole site) now counts every try per sender in memory and answers `share-busy` unread after 10 tries for each link the sender may make in an hour (200); nothing is written for it, and the count is forgotten when the object sleeps (`TRIES_PER_LINK` in `web/shelf.js`; a test in `test/web.test.mjs`).

**Decided, not changed:**

- **Reads are not limited.** A limit can only be counted once the request has reached the Worker, and then the free plan has already counted it; a per-code or per-sender counter would add a write or an object request to every open. A flood of requests uses up the day's free requests whatever ProQuiz does (as it could through `/r/…` before short links); the site then answers errors until midnight UTC, and nothing is lost or billed. Written in web.md "Limits".
- **The key and the admin password are compared with `===`.** Both are long random values over a network; a timing attack is not practical.
- **A file stays in a reader's browser cache for a day** after **Stop sharing** (`private, max-age=86400`). Accepted: the reader already had it.
- **A remembered link is shown without asking the website** (Step 4's note 5): a link the owner removed still shows in its maker's Share window until its date.

**Tests at the end:** `npm test` 407 pass; `npm run e2e` all nine suites pass (10 min 37 s); `npm run test:web` 33 pass (53 s); `npm run e2e:web` passes (2 min 45 s). No suite needed a second run. Screenshots looked at: the Share window before and after making a link, `/q/` with the cover, `/p/` with a picture, the challenge with `<b>Kari</b>` shown as text, the expired card.

**Docs:** `CLAUDE.md` (the fifth exception, the Website paragraph, a map row), `web.md` (the first paragraph, the Shelf, the limits), `web-plan.md`, `share-plan.md`, `claude-plan.md` (one dated line each), `README.md`, `PLAN.md` (status, the release steps, the owner's real-device list), `history.md`, `files.md`, `tests.md`.

**Before the deploy:** check Cloudflare's current free-plan numbers for Durable Object storage once more (Risks above), and deploy the website before the laptop release.


## Play links and play-only (2026-12-11)

**The owner's words:** "How do I share it in a way that does not show the questions?", and, when told that the address ending in `/p/<CODE>` already does that: "Yes, since this is not intuitive". Approved: a clear play link in the Share window, and a setting so a shared quiz can only be played, never added.

**Decisions:**

1. **Two labelled links, players first.** For a quiz that can be played alone (`canPlayAlone()`: a finished Quick quiz), a made short link is shown as **For players** (the `/p/<CODE>` address in big letters, Share / WhatsApp / Copy link, "They play it on their phone and land on the top list. They don't get the quiz itself") and under it **For another quiz host** (the `/q/<CODE>` address, "They can add the quiz to their own quizzes and host it, answers included"). One code, two addresses: nothing new is stored for it.
2. **A board quiz is as before:** it has no play page, so one address (`/q/<CODE>`), no headings and no tick. The same for a link made without pictures when no question is left to play.
3. **"Only for playing" is a tick before the link is made, off by default,** so nobody who shares as before is surprised. Its honest line is shown when it is ticked: "Players don't get the quiz in their editor. Someone who knows how could still read the answers in the browser". **It is a setting of the link, not of the quiz**: to change it, stop sharing and make a new link.
4. **What play-only means.** `POST /api/share` gets `playOnly: true`; the quiz's object keeps it (`info.playOnly`) and `quiz.json` carries it. `/q/<CODE>` sends the visitor on to `/p/<CODE>`; the play page shows no **Add to my quizzes** (and no **Open the quiz**); Import in the editor (website and laptop) refuses the link: "This quiz can only be played. Ask its maker for a host link". The Share window shows only **For players**, with "Only for playing: nobody can add the quiz from this link". The link this browser remembers keeps the flag.
5. **The website decides whether a link is play-only** (`checkShare()`): only for exactly `true`, and only when the quiz can be played alone. Anything else is an ordinary share with no flag at all, like every share made before this; the answer to the `POST` says `playOnly: true` when it was kept, and the Share window shows what the website answered.
6. **`/q/<CODE>` of a play-only link is turned in the page, not by the Worker** (`location.replace()` in quiz.js once `quiz.json` is read, the challenge after the `#` kept). A 302 from the Worker would mean asking the quiz's object on every open of the page; today the Worker hands out the page without asking anybody, and the page reads `quiz.json` anyway.
7. **Not a lock, and the window says so.** The play page needs the quiz with its answers, so `quiz.json` still serves it; play-only takes away every button and the Import, not the data. Hiding the answers for real would mean the website checking each answer, which is another, bigger build (and a write per answer on the free plan).
8. **The window is no longer than it was on a phone (390px).** The host's link is one line: its heading with **Copy link** beside it (no address of its own, no Share or WhatsApp button), and the two headings replace "Send a link". Gone from the made link: "Anyone with the link can read the questions and the answers" and "Whoever gets the link can also play the quiz alone…" (the two descriptions say it); a board quiz keeps the first. Measured with the same text-only quiz: about 683px against 685px before, with a share sheet about 741px against 743px; play-only about 610px. The window before the link is made is 48px longer (the tick).

**Tests:** `test/shortlink.test.js` (`checkShare()`), `npm run test:web` (stored and returned; no flag for anything else or for a board quiz), `npm run e2e:web` (`web-share-players*.png`: both links, the copies, play-only, `/q/` → `/p/`, no Add button after the game, Import refused three ways), `npm run e2e:board` (the laptop's window against the pretend website: `editor-share-short.png`, `editor-share-only*.png`).

## Share with friends (2026-12-11)

**The owner's words**, about the quiz link the Claude skill gives: "Can the skill give me the share with friends link right away? Or at least that I can share it straight from the first screen?"

**Decisions:**

1. **Not from the skill.** Claude's code runs in a closed box that can't reach the website, so the skill can't store a quiz there. The link it gives stays a long link.
2. **A Share with friends button on the "You got a quiz" page**, for a quiz that can be played alone. It makes an **Only for playing** short link (text only, like the long link) on the first press, and shows the play address with Share / WhatsApp / Copy link. Friends play and land on the top list, and can't add the quiz.
3. **One link per long link:** this browser remembers it (`proquiz.shares`, id `got:<hash>`), so pressing again gives the same one. On a short link's page the button shows its `/p/` address without making anything.

**Tests:** `npm run e2e:web` (`web-quiz-link-friends.png`: made, play-only on the website, the same link after a reload).
