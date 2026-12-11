# ProQuiz plan

A Jeopardy-style quiz for teams in one room. The host laptop runs the game, a TV shows the board, and each team's phone is a buzzer. A second kind of quiz, the **Quick quiz** (multiple choice, every phone a player), runs on the same server and screens.

This file holds the owner's decisions, the status and the open items. What was built, when and how (the full build log with every decision quoted) is in `docs/dev/history.md`; how things work now is in `CLAUDE.md` and `docs/dev/`.

## Decisions (made by the user on 2026-09-26)

| Topic | Decision |
|---|---|
| How it runs | A small server on the host laptop. Phones join over the room's Wi-Fi via a QR code. No internet needed |
| Players' computers | They download one program file (Windows, Mac or Linux) made with `deno compile`. No npm needed |
| Wrong answer | A setting: none, half or full. Default is half. Negative scores are allowed (also a setting) |
| Buzzers | Turn on when the host presses Space. Buzzing early locks that phone for 0.5 s |
| Timers | Settings. Defaults: 10 s to buzz, 15 s to answer, 30 s for the final. 0 means off. Running out of answer time counts as wrong |
| Who picks next | The last team to answer correctly |
| Teams | Up to 8, each with its own colour and buzzer tone (16 colours to pick from since 2026-10-11) |
| Language | English and Norwegian, chosen in settings |
| Screens | `/host` on the laptop (answers and controls) and `/display` on the TV (no answers until revealed) |
| Extras in v1 | A Final round: teams bet, type their answer on the phone, and the host judges each one. Daily Double and round 2 come later |
| Repo | Public, `dbugger85/proquiz` |

## Decisions since (one line each; the full record is in `docs/dev/history.md`)

- 2026-09-26: a modern redesign (ink-violet stage, glass tiles, the Unbounded font).
- 2026-09-27: background music (built-in tunes that follow the game, own files, on/off and volume); slowly appearing pictures (per question, no dropping points, not on the final); Kaosmodus / Crazy mode (bomb, triple, hot seat, rescue, turbo, jackpot, freeze; off / a little / lots; no badge on the TV).
- Asked for by the user (early): sound clips in questions with a start time; pictures with the question and with the answer; the final question can have a picture.
- 2026-10-04: picking the tile from the phone (on by default, the host can still click); making a quiz with AI by copy and paste (no API key, no internet in ProQuiz).
- 2026-10-05: Daily Double as a special (the picking team bets, answers alone, a wrong answer loses the whole bet); the picking phone chooses who to freeze; AI fills only the empty spots; specials placed by hand in the editor.
- 2026-10-06: fairer buzzing (a lobby setting, off by default; the server measures each phone's delay); round 2 (an optional second board, the team with the fewest points picks first, the pot carries over).
- 2026-10-10: the Quick quiz (sections, 2–4 coloured answers, faster is more points, the host presses Space between screens, the "question first, then the answers" wait is automatic, a top 5 with arrows, a podium; "Kahoot" is never shown); players elsewhere over a Cloudflare quick tunnel with an optional PIN; **Players join: On this Wi-Fi / Over the internet** as a saved lobby setting with one QR code; several right answers in a Quick quiz (any one counts, not every option may be right); branding (logo, event name, accent colour; never in exports); calm music after the answer; an animated top 5 (no lobby setting); avatars and mascots (drawn offline, optional in the rules).
- 2026-10-11: find a free picture (Openverse and Wikimedia Commons, credits saved in the quiz, a credit line on the TV after the answer); two more Quick question kinds, **Tick all that are right** and **Put in order** (all or nothing, question texts never say how many are right); bigger crowds and reactions (16 colours, up to 100 players in a Quick quiz, the newest player first on the TV lobby, six fixed emoji reactions, nothing stored); the new-version notice (a lobby banner, at most every 6 hours, a tick to turn it off); **Update now** (download from the GitHub release, check SHA256SUMS.txt, swap and restart in the same window, roll back if the new one dies); louder defaults (80 %), archive, description and cover picture, a versioned export and **Export all quizzes**; **Quit ProQuiz** (a quiet button at the bottom of the lobby, asks first, saves, says goodbye to every screen); trim every sound clip with a trim bar; **Find a song clip** (Deezer 30 s previews, editor only; Spotify was decided against: its policy forbids trivia quizzes); extra languages in a quiz (translations on each item, flags as bundled SVGs, Thai included, a host switch, the TV always in the main language, the phone's own buttons follow the choice only for en/no); slowly appearing pictures in the Quick quiz with a new blur style; fill empty spots with AI for Quick quizzes; and the fixes after the first real game (the top 5 about 60 % of the screen wide with no cut names, the last result straight to the podium, AI-made quizzes keep their question kinds); a **New quiz** button in the lobby and one New quiz button in the editor that asks "What kind of quiz?" (board or Quick, with small pictures); editor tidy-ups (quiz rows with the cover as a slim banner and no sideways scroll, Archive as a small box icon, New quiz + Import side by side, Export all at the bottom of the list, the list keeps its place whether its scroll bar shows or not); and an editor layout pass (question dialogs up to 1100 px wide in two columns, an × in the corner of every editor dialog, description/cover/languages folded into "About the quiz").
- 2026-10-15: a **website version** next to the laptop version (Cloudflare free plan, one codebase, no accounts, quizzes in the host's browser, 6-character room codes; the owner accepted all recommended defaults). Replaces the 2026-10-11 "not online for now". Plan and decisions: `docs/dev/web-plan.md`.
- 2026-12-10: **spelling questions** for the Quick quiz (anagram, missing letters, type the answer; tap letter tiles that fade, one try, exact letters, AI only when asked; `docs/dev/spelling-plan.md`); **short links with pictures** (a shared quiz kept on the website for 90 days behind an 8-character code, only when the host presses the button, free Cloudflare storage; changes the 2026-10-15 "the website stores nothing"; `docs/dev/shortlink-plan.md`).
- 2026-12-11: a **top list** for Play alone through a short link (owner: "Now that we have storage, save the leaderboard at the end as well. Maybe ask for name in the start?"; one list per link, best score per name and device, the name asked for on the start screen and skippable; `docs/dev/leaderboard-plan.md`); **Report this quiz** on shared quizzes, hidden after three reports until the owner keeps or removes it on a private page with a password, and one line about only sharing what you have the right to share (`docs/dev/safety-plan.md`); the whole website tells search engines to stay away.

## Status and open items (2026-12-11)

**Built 2026-12-11 after v2.8.0, not committed, not released, not deployed:** the **top list** on short links (`/p/<CODE>`: name on the start screen, the ten best and your own place on the end screen, kept with the shared quiz) and **reporting** (the Report this quiz button, "This quiz is being checked" after three reports, the owner's page `/admin/reports`). `npm test`, `npm run test:web`, `npm run e2e:web` and `npm run e2e:play` pass. **For the owner before it goes live:** set the password once with `npx wrangler secret put SHARE_ADMIN` (a long one), or the reports page stays closed and hidden quizzes can't be looked at; then release and deploy as usual. Worth trying on a real phone: the name field and the top list at the end of a short link.

**Latest release: v2.4.0** (2026-10-11: song clips, quiz languages, Quick quiz reveal, editor tidy-up; commit 0a2c875). Releases this weekend: 2.0.0, 2.0.1, 2.0.2, 2.1.0 (picture search), 2.2.0 (tick-all / put-in-order questions, reactions, 100 players, 16 colours), 2.2.1 (icon, new-version notice, review fixes), 2.3.0 (Update now, louder defaults, archive, quiz description and cover, versioned export), 2.3.1 (Quit ProQuiz).

**Released as v2.4.0 on 2026-10-11:** everything built that day (see "Decisions since").

**Small layout issues seen in the last screenshot (`test/screenshots/editor-space-question-1280.png`), left for later at the owner's choice:** in the two-column question dialog with a picture, a clip and the slow reveal, the right column is much longer than the left (half empty), and the floating Done button covers part of the sound clip's player. Possible fix: move the sound clip under the words on the left and give Done its own bar at the bottom.

**How to release:** bump with `npm version X.Y.Z --no-git-tag-version`, commit, push, `npm run build`, then `gh release create vX.Y.Z dist/ProQuiz-X.Y.Z-*.zip dist/SHA256SUMS.txt --title "ProQuiz X.Y.Z" --notes-file <notes> --latest`. Upload all five zips and `SHA256SUMS.txt`, or Update now refuses the release; name them like this, since `dist/web` and `proquiz-skill.zip` may sit in `dist/` too and are not release files. Start the notes with one friendly summary sentence: the lobby's update banner shows the first paragraph.

**Released as v2.5.0 on 2026-12-10 (website deployed the same day):** easy to start, easy to share, hosting from a phone. One sample per quiz type, a quiz shared as a link or a file (Share and Import in the editor, the website's "You got a quiz" page), **Make a quiz** on the front page, **My quizzes** and a welcome in the lobby and the editor, Share / WhatsApp / Copy for the join link and the TV link, and the host screen working on a phone during the game. Decisions and build notes: `docs/dev/share-plan.md`; the build log: `docs/dev/history.md`. When it is released, the website needs `npm run web:deploy` too (never during a game): links made on the laptop only open once the website has the `/quiz` page.

**Released with v2.6.0 on 2026-12-10 (committed; the zip is not a release file, make it with `npm run skill`):** the **ProQuiz skill for Claude** (`skill/proquiz/`, `npm run skill`, docs/dev/claude-plan.md). Ask Claude for a quiz and get a link that opens it. Installed in Claude Code on this laptop; `dist/proquiz-skill.zip` is for claude.ai. **Waiting for the owner:** upload the zip at claude.ai (Customize > Skills > Add) with Code execution on, then try a board quiz, a Quick quiz, one large quiz (6 × 6 with round 2) and one with a translation, in the browser and in the phone app; tap every link and note any that fails with its length.

**Released as v2.6.0 on 2026-12-10, website deployed the same day:** **play alone and challenge a friend** (`docs/dev/solo-plan.md`, how it works in `docs/dev/web.md` "Play alone"). A Quick quiz from a quiz link can be played by yourself on the new `/play` page (**Play it yourself** on the "You got a quiz" page, **Try it yourself** in the editor's Share window), and the score sent on as a challenge link that tells the friend who won. **When it is released, deploy the website before or together with the laptop release** (`npm run web:deploy`, never during a game): challenge links made on a laptop open the website's `/play`, which is a missing page until then.

**Released as v2.7.0 on 2026-12-10, website deployed the same day:** a **link at the end** of a quiz (two fields in the editor's About fold; a QR code on the TV, a button on the phones and in Play alone when the game is over; docs/dev/editor.md "Link at the end"), **background music when playing alone** (`/play`, on the speaker button), and **Play alone** on the website's front page (`/play` without a link lists the quizzes in this browser that can be played alone). **Waiting for the owner:** look at the screenshots (`glass-on-tv-end-link.png`, `quick-tv-podium-link.png`, `phone-end-link.png`, `play-end-link.png`, `editor-end-link.png`, `play-picker.png`, `web-home-play.png`); on real devices scan the QR code from across the room, tap the button on an iPhone, and listen to the music on `/play` on an iPhone. After changing the skill's rules the zip must be made again (`npm run skill`) and uploaded to claude.ai.

**Released as v2.7.1 on 2026-12-10, website deployed the same day:** **your own quizzes are played alone with their pictures and sound** (owner: "it should"; `docs/dev/web.md` "Play alone", "Local mode"). From the front page's **Play alone**, the editor's **Try it yourself**, and on the laptop from the host's own browser, a quiz saved on the device is played whole (`/play#local.<quiz id>`): the cover on the start screen, question pictures, slowly appearing pictures and sound clips (with **Play the sound again**), and no left-out note. A quiz from a link stays text-only. A challenge sent from such a game is still a text-only link, so it carries the score on only the questions without pictures or sound, and the end screen says so. **Waiting for the owner:** look at `play-local-*.png` and `web-play-local-*.png`; on an iPhone, play a quiz of your own with a sound clip (does the clip start with the question, and again after switching apps?). Deploy the website before or together with the laptop release, as before.

**Built 2026-12-11, pushed (the finishing review and docs not committed), not released, not deployed:** **spelling questions** and **short links with pictures** (`docs/dev/spelling-plan.md`, `docs/dev/shortlink-plan.md`; the build log is in `docs/dev/history.md`). Three new Quick quiz kinds where players spell a word (anagram, missing letters, type the answer), in the game, the editor, Play alone, the AI requests and the Claude skill. **Make a short link** in the Share window keeps a quiz with its pictures and sound on the website for 90 days (`/q/<CODE>`, played alone at `/p/<CODE>`), with **Stop sharing this link**; the long link and the file stay under **Other ways to send it**. All suites green on 2026-12-11.

**To release it (only when the owner says so):**
1. Deploy the website first (`npm run web:deploy`, never during a game): it lists the new `v2` migration and the bindings `SHARES` and `SHELF`; nothing is made by hand. Until then **Make a short link** from a laptop fails and falls back to the long link.
2. Optional: `npx wrangler secret put SHARE_ADMIN` (a long password the owner keeps), to be able to remove anybody's shared quiz (the command is in `docs/dev/web.md` "Short links").
3. Then the laptop release as usual. The notes should say: older versions can't play spelling questions and drop their answers on import (update first), and an older laptop version can't import a short link.
4. Upload the new `dist/proquiz-skill.zip` at claude.ai (Customize > Skills), replacing the old one.

**Waiting for the owner after spelling questions and short links are deployed (real devices, cannot be tested here):**
- [ ] A **short link from WhatsApp on an iPhone**: does it open "You got a quiz" with the cover, and does **Add to my quizzes** bring the pictures along?
- [ ] A **sound clip question in `/p/<CODE>`** on a phone (**Play it yourself** from a short link): does the clip play, and **Play the sound again**?
- [ ] **Make a short link from the laptop program on Windows** (a quiz with a few photos): does the link come, does it open on a phone, and does **Stop sharing this link** remove it? Note any firewall prompt.
- [ ] **Spelling tiles on a real phone** with a word that has **æ, ø or å**: tap the letters, watch them fade, Backspace, Submit. Try a 20-letter word on a small phone, and **Type the answer** (does autocorrect leave the word alone?).
- [ ] **The skill:** upload the new zip, then ask Claude for "a quiz with anagrams" and open the link (the by-hand list in `docs/dev/claude-plan.md`).
- [ ] Read the new Norwegian texts (the spelling questions, the Share window) as a native speaker.
- [ ] After a week or so: the Cloudflare dashboard (Workers & Pages → proquiz → Durable Objects) now shows **stored data**; the free plan has 5 GB and ProQuiz stops at 4.

**Waiting for the owner after play alone is deployed (real phones, cannot be tested here):**
- [ ] Play a Quick quiz alone on an **iPhone**: open a quiz link, tap **Play it yourself**, play to the end.
- [ ] The same on an **Android** phone.
- [ ] Do the **sounds** play (the answers opening, right and wrong, the ticks in the last three seconds, the fanfare), and does the sound button turn them off?
- [ ] Does the **screen stay awake** through a whole quiz without touching it between questions?
- [ ] Type your name at the end: does the keyboard cover the buttons, and do they come back when it closes?
- [ ] Send the challenge with **Share** and with **WhatsApp**: does the whole link arrive, and does the chat show "A quiz challenge on ProQuiz"?
- [ ] Open the challenge on the **other phone**: is the name and the score to beat there, and does the end say who won?
- [ ] Send the score back the other way.
- [ ] A long quiz (40 questions or more) as a challenge through WhatsApp: does the link arrive whole?
- [ ] Read the new Norwegian texts (the start, the result, the challenge) as a native speaker.

**Waiting for the owner after 2.5.0 (real phones, cannot be tested here):**
1. A long quiz link through WhatsApp (phone to phone, and from WhatsApp on a computer): does it arrive whole and open? If WhatsApp cuts it, the WhatsApp button will be hidden for long links.
2. Share the quiz file from an iPhone and from an Android phone: does WhatsApp appear, does the file arrive and import? (Android probably only downloads it; then attach it in WhatsApp yourself.)
3. Host a Quick quiz from a phone on the website: share the join link to a group, come back, play; lock and unlock the phone once in the middle of the game. Does the screen stay on, and is the game there when you come back?
4. A board quiz from a phone with the TV link opened on a TV or a laptop. Also how the bottom buttons sit on a phone with a notch and a home bar, and with the address bar showing.
5. The new Norwegian texts read by a native speaker.

**Waiting for the owner (older):**
- The Windows test of **Update now**: install 2.3.0 by hand (from the v2.3.0 release page, not "latest"), press Update now, check that the black window stays, the page says "ProQuiz was updated to 2.3.1", `ProQuiz.old.exe` appears, and Quit ProQuiz stops it. Also note any SmartScreen or firewall prompt.
- Whether the new icon looks right on `ProQuiz.exe` in Windows.
- The loudness of the new 80 % defaults, by ear.
- Try today's features for real: a real Deezer search in the editor (the tests used a pretend Deezer), dragging the trim handles on a touch screen, a quiz with Thai and Norwegian translations on real phones, the blur reveal on the TV, and the wider top 5 on the smart TV's own browser.

**Never tried on real hardware:** the Mac builds (and Update now on a Mac), internet play on Windows and Mac, more than 30 real phones on a real router (marked experimental in the lobby), reactions on a smart TV browser, the buzz notes of the 8 new colours, and the new Norwegian texts read by a native speaker.

**Decided against for now:** Spotify for song clips (its Developer Policy forbids trivia quizzes; Apple MusicKit and YouTube embeds were ruled out too). A Mac `.app` with its own icon and a Linux desktop shortcut were left out because they can't be tested here.

**Website version (built 2026-10-15/16, committed db5716b and live since 2026-10-16 at <site>):** a hosted ProQuiz on Cloudflare (free plan) next to the laptop version, one codebase, no accounts, quizzes kept in the host's browser, six-letter room codes. Built and reviewed (`docs/dev/web.md` is how it works, `docs/dev/web-plan.md` the decisions and the phase-by-phase status); `npm test`, `npm run test:web`, `npm run e2e:web` and the full `npm run e2e` are green, and the Worker bundles (`wrangler deploy --dry-run`). **Waiting for the owner:**
- Done 2026-10-16: wrangler logged in on this laptop (`npx wrangler login --browser=false` prints the link when no browser opens; open it on this laptop), first `npm run web:deploy`; the account's workers.dev subdomain was changed by the owner on 2026-10-17 (see web.md, Deploying); pages, an unknown room and a host hello checked on the live site.
- A real test game with phones: open the host page, choose a quiz, a TV and a few phones with the code, a picture and a clip question, a Quick quiz. Then read the day's **request count on the Cloudflare dashboard** (Workers & Pages → proquiz → Metrics, and the Durable Object's requests): the free plan allows 100,000 a day, and the open question from `web-plan.md` §9 is whether socket messages count 20 to 1 (then a 100-player, 2-hour Quick quiz is about 7 % of a day) or one to one (then that game alone would run out, and the answer is the Workers Paid plan, USD 5 a month, or slower pings).
- Close the host tab when not playing: a host page left open keeps its room awake all day, which the free plan's Durable Object duration counts (web.md, Limits).
- Never deploy during a game (a deploy restarts every room; the game comes back from the host's browser, but everyone waits and the host presses Continue). Later, maybe: an own domain, and hibernating rooms (web-plan.md Phase 8) if the limits bite.

**Review screenshots:** 300 numbered screenshots of every screen are in `~/Work/proquiz-review/index.html` (outside the repo). They were made by scripts in a session scratchpad that is gone after the session, so make new ones the same way if needed: a Playwright script per area that starts `startServer()` on its own port with a temporary data folder, joins pretend players and numbers each shot.

## Later
Branding in the backup (talked about 2026-10-16, left out for now by the owner): "Export all quizzes" would also hold the logo, name and colour, single-quiz exports stay without, and importing such a backup asks "Also use the logo and colours from this backup?"; on the website the branding is otherwise lost when the browser is cleared. Showing the board quiz's questions on the phones for players elsewhere, a time limit for picking, sound files instead of synthesized sounds.

Ideas for connecting an AI directly (talked about 2026-10-14, nothing decided; the Copy button in all three AI dialogs stays the main way): an **Open in ChatGPT / Claude** button that opens the chat with the request already typed in (works with a normal subscription, no key; very long requests may not fit in a link); an optional API key in settings for one-click filling (needs internet, goes against the 2026-10-04 "no API key, no internet" choice, so only as an extra); a local AI through Ollama (comes almost free with the API key option); ProQuiz as a connector (MCP) for Claude Desktop. A ChatGPT Plus or Claude Pro subscription can't be used by another program, only an API key can.
