# The ProQuiz quiz file (`.proquiz.json`)

**Export** in the editor writes one of these files, and **Import** reads them. The code is in `lib/fileformat.js` (the version rules) and `store.js` (`exportPackage`, `exportAll`, `importPackage`). The quiz itself is described in `lib/validate.js`.

## One quiz

```json
{
  "proquiz": 1,
  "app": "2.3.0",
  "exported": "2026-10-11T18:30:00.000Z",
  "set": { "v": 1, "title": "My quiz", "description": "…", "cover": "3fa9c0d1e2b4a6f8.jpg", "categories": [ … ], "credits": { … } },
  "files": { "3fa9c0d1e2b4a6f8.jpg": "<base64>", "0b1c2d3e4f5a6b7c.mp3": "<base64>" }
}
```

| Field | What it is |
|---|---|
| `proquiz` | The **file-format version** (`FORMAT_VERSION` in `lib/fileformat.js`). 1 since the first export. |
| `app` | The ProQuiz version that wrote the file (from `package.json`), or `null` when it isn't known. Only for information. |
| `exported` | When the file was written, as an ISO date. Only for information. |
| `set` | The quiz, exactly as it is saved in `<data dir>/sets/<id>.json` (a board quiz or a Quick quiz). The `description` and `cover` belong to the quiz, so they travel with it; `credits` are the picture and song credits by file name (a song clip from "Find a song clip" has `title`, `author` (the artist), `source: "deezer"` and `sourceUrl`). A question's clip can be trimmed: `audioStart` (seconds) and `audioLength` (seconds, 0.5–600; left out = to the end), both optional, so the version stays 1. A question picture can appear slowly: `unveil` (seconds until it is clear, 1–120; in a Quick quiz it is cut to the question's seconds when played) and `unveilStyle` (`"pixels"`, the default and left out of the file: big blocks that get smaller; or `"blur"`: a heavy blur that sharpens), both optional and only kept with a picture, so the version stays 1. |
| `files` | Every picture and sound clip the quiz uses (`usedFiles()` in `lib/validate.js`: the cover, both boards, the sections, the final; question pictures, answer pictures and clips), base64 by file name. The names are made from the content (sha256, 16 hex characters), so the same file twice is the same name. |

A plain quiz (just the `set` object, without `proquiz` and `files`) can be imported too; it then has no pictures.

### Spelling questions (Quick quiz)

A Quick quiz question can be answered by spelling a word instead of picking an option. Three kinds, by `type`:

```json
{ "question": "A spice", "type": "anagram", "answer": "Cardamom", "scramble": "MOMADRAC", "accept": ["Cardamon"] }
{ "question": "A berry", "type": "gaps", "answer": "Blueberry" }
{ "question": "Which city is this?", "type": "spell", "answer": "New York", "accept": ["NYC"], "image": "3fa9c0d1e2b4a6f8.jpg" }
```

| Field | What it is |
|---|---|
| `type` | `"anagram"` (the letters are shown mixed up), `"gaps"` (the word is shown with about half its letters missing; the game picks which) or `"spell"` (no letters are given: the player types the word). |
| `answer` | The word, at most 40 characters. For `anagram` and `gaps` it must have 3 to 20 letters (spaces and hyphens are not counted), and an anagram needs at least two different letters. |
| `accept` | Optional: up to 5 other spellings that also count. |
| `scramble` | Optional, `anagram` only: the mixed-up letters as the maker chose them, in capitals. It must be the answer's letters in another order; left out, the game mixes them itself. |

These questions have **no `options` and no `correct`**. `seconds`, `points`, pictures and clips work as on every Quick question; without its own `seconds` a spelling question gets at least 30. Capital letters, spaces, hyphens and apostrophes do not matter when an answer is judged; the letters themselves must be exact (Å is not A, é is not e). A translation of the question holds `{ question, answer }`, and the word in any of the quiz's languages counts as right.

They are a new `type` value and new optional fields, so the version stays 1, and a quiz without them is written exactly as before. `validateSet()` reports a missing word as `no-answer` and a word with the wrong number of letters as `bad-letters`; `clean()` tidies `accept` and drops a `scramble` that no longer fits. **A ProQuiz from before spelling questions** opens such a quiz but marks these questions as broken (`bad-type`, `bad-options`) and cannot play it, and saving the quiz there loses their answers; update ProQuiz and import the file again.

### A link at the end

A quiz (board or Quick) can carry one link that is shown when the game is over: a QR code on the TV, a button on every phone and on the end screen of Play alone.

```json
{ "v": 1, "title": "My quiz", "endLink": { "url": "https://example.com/sign-up", "text": "Sign up for the next quiz" }, "categories": [ … ] }
```

| Field | What it is |
|---|---|
| `endLink.url` | The address. It must start with `http://` or `https://`, then a plain host name (letters, digits, dots and hyphens; no `user@`), an optional port and an optional path without spaces or control characters. At most 300 characters (`MAX_LINK_URL`). The exact pattern is `LINK_URL` in `lib/validate.js`. |
| `endLink.text` | Optional: what the link is called, at most 80 characters (`MAX_LINK_TEXT`). Left out, the screens say "Find out more" in the game's language. |

It is an optional field, so the version stays 1, and a quiz without it is written exactly as before. `validateSet()` reports anything else as `bad-end-link`; `clean()` (every save and import) trims the address, puts the text on one line, and **drops the whole link when the address is not a web address**, so a saved quiz never holds a broken one. A quiz link keeps it (it is text). The text has no translations: every phone shows the same words.

### Extra languages

A quiz can carry translations into other languages (`lib/languages.js`). They are optional fields, so the version stays 1, and a quiz without them is written exactly as before.

```json
{
  "v": 1,
  "title": "Sample quiz",
  "lang": "en",
  "languages": ["no", "th"],
  "translations": { "no": { "title": "Prøvequiz", "description": "…" } },
  "categories": [
    {
      "name": "Capitals",
      "translations": { "no": { "name": "Hovedsteder" } },
      "questions": [
        { "value": 100, "question": "What is the capital of Norway?", "answer": "Oslo",
          "translations": { "no": { "question": "Hva er hovedstaden i Norge?", "answer": "Oslo" }, "th": { "question": "…" } } }
      ]
    }
  ],
  "final": { "category": "Norway", "question": "…", "answer": "…", "translations": { "no": { "category": "Norge", "question": "…", "answer": "…" } } }
}
```

| Field | What it is |
|---|---|
| `lang` | The quiz's **main language**: the one the texts are written in and the TV shows. One of the codes in `LANGUAGES` (`en`, `no`, `sv`, `da`, `fi`, `de`, `fr`, `es`, `it`, `pt`, `nl`, `pl`, `lt`, `ro`, `uk`, `ru`, `tr`, `ar`, `fa`, `ur`, `so`, `ti`, `hi`, `th`, `vi`, `tl`, `zh`, `ja`, `ko`). Left out = English. |
| `languages` | The added languages, as codes. Only known codes other than the main one are kept. |
| `translations` | On the thing it translates: on the quiz `{ title, description }`, on a category or a Quick quiz section `{ name }`, on a board question `{ question, answer }`, on a Quick question `{ question, options }` (a list **by index**: `options[2]` translates `options[2]`, `""` = not translated yet) or, for a spelling question, `{ question, answer }`, on the final `{ category, question, answer }`. Keyed by language code. A missing or empty field falls back to the main text when played. `clean()` keeps only the codes in `languages`, trims, and drops empty ones; when it drops an empty Quick option it drops the translations of that option too, so the lists stay in step. |

A quiz with `translations` but no `languages` is saved without them.

## Every quiz at once ("Export all quizzes")

```json
{
  "proquiz": 1,
  "app": "2.3.0",
  "exported": "…",
  "sets": [ { "set": { … } }, { "set": { … }, "archived": true } ],
  "files": { … }
}
```

`sets` has every quiz the host made (the built-in samples are left out). `archived: true` marks a quiz that was put away in the editor; the import puts it away again. A file shared by several quizzes is in `files` once. Importing one of these imports every quiz and says how many.

## Quiz links

A quiz can also travel as a link (`lib/sharelink.js`): `https://<site>/quiz#d1.<data>`. Everything after the `#` stays in the browser and is never sent to a server.

- `d` means the data is packed (deflate-raw), `j` means plain; `1` is the link version. The data is base64url.
- Inside is the JSON text of `{ "proquiz": 1, "set": {…}, "left": […] }`: a one-quiz file as above, without `files`. It is read through the same import as a file, so a link from a newer ProQuiz is refused the same way.
- Pictures and sound clips do not fit in a link. The quiz in a link is a text-only copy: no `image`, `answerImage`, `audio`, `audioStart`, `audioLength`, `unveil`, `unveilStyle`, `cover` or `credits`. Translations and the link at the end (`endLink`) stay.
- `left` (optional) lists the questions that had a picture or clip to go with the question: `{ "r": 1, "c": 0, "i": 2 }` (round, category, question) or `{ "r": "final" }` for a board quiz, `{ "s": 0, "i": 3 }` (section, question) for a Quick quiz.
- A link is made only up to 12,000 characters; longer quizzes are shared as a file. Reading accepts up to 64,000 characters and at most 600 KB of unpacked text.

### Short links

The website can also keep a quiz for 90 days, with its pictures and clips, behind an 8-character code (`lib/shortlink.js`; how it is stored: `docs/dev/web.md` "Short links"): `https://<site>/q/<CODE>` opens it, `https://<site>/p/<CODE>` plays it alone. The code uses 32 symbols (no 0, O, 1 or I).

- What the pages read is `GET /q/<CODE>/quiz.json`: `{ "proquiz": 1, "set": {…}, "left": […], "media": [{ "name": "…", "size": 12345 }], "expires": 1773300000000 }`. `set` is the quiz as in a file, `proquiz` the format version it was stored in, `left` (left out when empty) the same list as in a quiz link, for a quiz that was shared without its pictures. `expires` is a time in milliseconds.
- The pictures and clips are not inside the JSON: each is at `/q/<CODE>/files/<name>`, and `media` lists them. Every file is named by its content, `<the first 16 hex characters of its sha256>.<ext>`, and the quiz uses those names (the same way the editor names an upload, so an imported file keeps its name).
- A Quick quiz's short link also has a top list for those who play it alone: `GET /q/<CODE>/scores` gives `{ "top": [{ "rank": 1, "name": "Kari", "right": 12, "points": 9500 }], "count": 23, "me": null, "of": 15 }`, and `POST` adds a finished game (`{ "name", "right", "of", "points", "device" }`). `POST /q/<CODE>/report` with `{ "reason": "explicit" | "illegal" | "other" }` reports the quiz; a quiz that is hidden after reports answers 404 `share-checking`. Details: `docs/dev/web.md` "The top list" and "Reporting a shared quiz".
- A challenge is the sender's score after the `#`: `/p/<CODE>#c1.<right>.<of>.<points>.<name>`, the name URI-encoded (it may be empty) and the same limits as below. The `1` is the challenge's own version. Nothing after the `#` reaches the server, so a challenge stores nothing.
- Long quiz links (above) keep working and are still what is made without internet.

### Challenge links

A Quick quiz can be played alone, and the score sent to a friend as a challenge. That is the same link on another page, `https://<site>/play#d1.<data>`, with one more optional field in the JSON: `{ "proquiz": 1, "set": {…}, "left": […], "challenge": { "name": "Kari", "right": 12, "of": 15, "points": 9450 } }`.

- `name` is the sender's name: one line, at most 20 characters, and it may be empty. `right` and `of` are how many questions were answered right and how many were played (`of` is 1 to 300, `right` is 0 to `of`). `points` is 0 to 1,000,000. All three numbers are whole.
- A `challenge` that does not follow this is ignored, and the quiz still opens. A name is tidied (control characters removed, cut to 20 characters) rather than refused.
- The questions in `left` are not played, so `of` counts only the others. A challenge whose `of` does not match the quiz is not shown.
- A challenge sent from your own quiz played with its pictures and sound (`/play#local.<id>`, which is an address on your own device and not a link to send) is the same text-only link: `right`, `of` and `points` then count only the questions that are not in `left`, the ones the friend gets.
- The link version stays 1. A ProQuiz from before challenges ignores the field and reads the link as an ordinary quiz link, and pasting a `/play` link into the editor's Import window adds the quiz.
- A link with a challenge may be 300 characters longer than a quiz link (12,300), so a quiz that just fits as a link can still be sent as a challenge.
- A link carries one score, the sender's. Whoever opens it plays the same quiz and sees who won: more right answers wins, and with the same number the points decide; the same of both is a draw. Their own score can then be sent back the same way.
- Nothing stops a made-up score. It is for fun between friends.

## Versions

- **Adding an optional field keeps `proquiz` at 1.** An older ProQuiz just ignores what it doesn't know (`clean()` in `store.js` drops unknown fields when the quiz is saved).
- **Only a change an older ProQuiz could misread** (a renamed or reshaped field) bumps `FORMAT_VERSION`, together with an upgrade step for the files written before.
- On import, a file with a **newer** `proquiz` than this ProQuiz knows is refused with the code `quiz-too-new`; the editor says "This quiz was made with a newer ProQuiz. Update ProQuiz to open it." An **older** file is run through `upgradeExport()` first, which applies the steps in `UPGRADES` one after the other until the file is current.

### Adding an upgrade step

When `FORMAT_VERSION` goes from 1 to 2, add to `UPGRADES` in `lib/fileformat.js`:

```js
UPGRADES[1] = (data) => ({
  ...data,
  proquiz: 2,
  set: data.set && fixSet(data.set),
  sets: data.sets?.map((s) => ({ ...s, set: fixSet(s.set) })),
});
```

The step for version *n* takes a file in format *n* and returns it in format *n* + 1 (`upgradeExport()` checks that). It must handle both a single `set` and the `sets` list. Add a test to `test/export.test.js` that imports a file in the old format.
