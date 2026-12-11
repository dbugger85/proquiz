# Report a quiz, and the owner's page: plan

Status: **built 2026-12-11, released as v2.9.0 the same day.** `SHARE_ADMIN` still to be set by the owner. Owner-approved the same day, together with the top list (`leaderboard-plan.md`) and the site-wide "not for search engines" header. How it works is in `web.md` ("Reporting a shared quiz"); this file is the decision record.

## For the owner, in plain words

**What you get**

- Every shared quiz (`/q/<CODE>` and `/p/<CODE>`) has one quiet line at the bottom, "Only share what you have the right to share. Report a quiz that breaks the rules", and a small **Report this quiz** button. The Share window in the editor has the same line next to **Make a short link**.
- The button opens a small form in the page: what is wrong (**Offensive or explicit**, **Illegal or copied**, **Something else**), then **Send the report**.
- When **three different people** have reported a quiz, it is **hidden**: the link shows "This quiz is being checked" instead of the quiz, for everyone, until you have looked at it.
- Your own page, **`<site>/admin/reports`** (nothing links to it; write the address yourself). It asks for your password, lists the reported quizzes with the number of reports, the reasons, the cover and the name, and has three buttons for each: **Look at the quiz** (every question, picture and sound clip, right there, also while it is hidden), **Keep** (the reports are cleared and the link works again) and **Remove** (the quiz is deleted for good).

**What you must do once**

- Set the password (a long one): `npx wrangler secret put SHARE_ADMIN`. Until then the page says "The password is not set yet", and nobody can open it.

**What you should know**

- The password is typed in the page and remembered only until you close the tab (or press **Lock**). The website checks it on every request and never stores it.
- **Keep is final for that link**: after you have kept a quiz, new reports of it are not counted. Otherwise three people could hide it again and again. If a kept quiz turns out to be bad after all, you can still remove it with your password (the command is in `web.md`, "Removing a link as the owner"); it just no longer shows up on the page.
- One person counts once per quiz. "A person" is an internet address (a home, a school or a phone network), so three friends on the same Wi-Fi are one reporter, and one person on three networks is three. Nobody checks who reports.
- A hidden quiz is not deleted. If you never look, it stays hidden until its 90 days run out.
- The maker is not told. Their link simply says the quiz is being checked. They can still stop sharing it.
- No address is stored with a report, only a scrambled mark that lets the website count each sender once.

## Decisions

| # | Question | Decision |
|---|---|---|
| 1 | Where is the button? | On the start card of `/q/<CODE>` and `/p/<CODE>` (short links only: a long link stores nothing, so there is nothing to report or hide). Quiet: small grey text and a text-only button |
| 2 | The form | In the page, never a browser dialog. Three reasons as pills, Send disabled until one is chosen, Cancel. Afterwards one line: "Thank you. The report is sent" |
| 3 | Reasons | `explicit`, `illegal` (also copyright), `other`. No free text: nothing a stranger writes is stored or shown to the owner |
| 4 | Counting | One report per sender per quiz, first reason kept. The sender is `senderOf(IP)` (an IPv6 home network is one), stored as `sha256(sender + the quiz's secret key)`, 32 hex characters; the address itself is never stored. At most 50 reports are kept per quiz |
| 5 | Hiding | 3 reports (`REPORTS_TO_HIDE`) set `hidden`. `quiz.json`, the files and the top list then answer 404 `share-checking` to everyone but the owner. The pages `/q/` and `/p/` show their own card. The answer to the reporter is always the same `{ ok: true }`, so nobody learns how many reports there are |
| 6 | Limits | 5 report requests an hour per sender per quiz (429 `report-busy`), in memory |
| 7 | The owner's list | The `Shelf` keeps `reported(code, n, hidden, at)`, written by the quiz's object on every counted report, removed when the quiz goes or is kept. `GET /api/share/reports` with the password |
| 8 | The password | The existing `SHARE_ADMIN` secret, sent as `Authorization: Bearer …` on every request, kept in `sessionStorage` (this tab only). Without the secret set: 404 `admin-unset` and the page says so. Ten wrong passwords an hour from one sender lock that sender out for the hour (also the right password), on the list and on each quiz |
| 9 | Looking at a hidden quiz | **In the owner's page itself**, not by opening the normal quiz page: the page reads `quiz.json` and every file with the password and lays out every question, answer, picture and clip. (The normal pages show pictures with `<img>`, which can't send a password, and a password in an address would end up in history and logs.) This is also faster to judge than playing the quiz through |
| 10 | Keep | Clears the reports, unhides, takes the quiz off the list and marks it `kept`: later reports are answered but not counted |
| 11 | Remove | The existing `DELETE /api/share/<CODE>` with the password: everything goes, the top list too |
| 12 | Where the page lives | `web/pages/reports.html` and `web/pages/admin.js`, copied by the build to `/admin/reports` and `/js/admin.js`. Only on the website: the laptop program never has it. A static page, so it gets the site's headers (CSP, `noindex, nofollow`) and needs nothing new in `wrangler.toml` |
| 13 | The one line (C) | `shareRules`, in the editor's Share window under the "kept on the website" line, and above the Report button on both pages |

## Risks

- **Three people can hide any quiz** until the owner looks. Accepted: hiding is harmless and undone with one press, and Keep makes it permanent.
- **Nobody tells the owner.** The page must be opened to see reports. A later step could be an email or a daily check.
- **The password is the only lock.** Choose a long one. Wrong guesses are limited per sender, in memory (the count starts over when Cloudflare puts an object to sleep).
- **A reporter behind a shared address** (a school) counts as one with everybody else there.

## Build notes

- `lib/report.js` (pure): `REPORT_REASONS`, `REPORTS_TO_HIDE` 3, `MAX_REPORTS` 50, `REPORT_TRIES_PER_HOUR` 5, `ADMIN_TRIES_PER_HOUR` 10, `tidyReason`, `shouldHide`, `reasonCounts`, `tooMany` (the in-memory counter, also used for scores).
- `web/share.js`: `takeReport()`, `readReports()`, `keepQuiz()`, `isOwner()`; `info.reports`, `info.hidden`, `info.kept`; table `reports(who, reason, at)` made with the first report. `web/shelf.js`: `listReported()`, RPC `reported()` and `unreport()`, `drop()` also clears the row. `web/worker.js`: `POST /q/<CODE>/report`, `GET /api/share/reports`, `GET` and `DELETE /api/share/<CODE>/reports`.
- `public/js/report.js` (`reportBox(code, redraw)`), `sendReport()` and the `share-checking` code in `shortshare.js`, the `checking` step in `quiz.js` and `play.js`.
- Tests: `test/report.test.js`, `test/web.test.mjs` ("reports: …"), `test/e2e-web.mjs` (`web-report-*.png`, `web-admin-*.png`).
