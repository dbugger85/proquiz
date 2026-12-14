# ProQuiz

A party quiz for the people in the room. A laptop runs the game, a TV shows it, and everyone plays on their own phone. ProQuiz has **two ways to play**: pick the one that suits your crowd.

**Two ways to run it:** play straight in the browser at the ProQuiz website (nothing to install, see [ProQuiz on the web](#proquiz-on-the-web)), or [download the program](#get-it) for your laptop (works without internet).

| Board quiz | Quick quiz |
|---|---|
| ![ProQuiz: the TV shows the question with the team that buzzed first, and each team's phone says who was first](docs/screenshots/hero.jpg) | ![A Quick quiz question on the TV: "Which is the largest ocean on Earth?" with four coloured answer tiles, a countdown and how many have answered](docs/screenshots/quick-tv-question.jpg) |
| **Jeopardy style, for teams.** A board of categories and points. Each team's phone is a buzzer, and the fastest team answers out loud. | **Quick quiz, for everyone.** Multiple choice in sections. Every phone is a player, and everyone answers every question by tapping a coloured shape. |
| Up to 8 teams | Up to 100 players (more than 30 is untested) |

### Board quiz

- A board of categories and questions (100–500 points). The team that answers right picks the next question, on the laptop or on its own phone.
- Phones buzz in, and the first team is shown on the TV in its colour. A wrong answer costs points (none, half or all, your choice), and the other teams can try.
- A picture can appear slowly: as big blocks that get smaller, or as a blur that sharpens.
- An optional **round 2**: a second board with new questions and double points. The team with the fewest points picks first.
- A **final round**: teams bet, type their answers on their phones, and you judge each one.
- **Crazy mode (Kaosmodus):** hidden special tiles, revealed on the TV with a spinning reel: bombs, triple points, a hot seat, a jackpot and more.
- **Fairer buzzing** (optional): the team that pressed first wins, even if its phone has slower Wi-Fi.

### Quick quiz

- Questions in **sections**, like rounds in a pub quiz, each starting with a title card on the TV.
- 2 to 4 answers per question (or true or false). Six kinds of question: **pick one**, **tick all that are right** and **put in order**, and three where the players spell a word: **anagram**, **missing letters** and **type the answer**.
- The faster a right answer, the more points (1000 down to 500). A question can count double, or for no points. An optional streak bonus rewards right answers in a row.
- After every question the TV shows how many picked each answer and who was fastest, then an animated **top 5**. A **podium** at the end.
- The question and answers can show on the phones too, so nobody has to look at the TV.

### In both

- Players join by scanning a **QR code** on the TV. There's no app to install: the phone's web browser is enough.
- **No internet needed.** Everything runs over the room's Wi-Fi. Friends elsewhere can join **over the internet** too, with an optional PIN. See [Playing with people elsewhere](#playing-with-people-elsewhere).
- **Avatars:** every player (or team mascot) gets a face they can build on their phone.
- Game-show sounds, timers and background music. You can swap in your own music files.
- Pictures and sound clips in questions ("Which song is this?"), with a trim bar to choose which part of a clip plays.
- **Your own logo, event name and colour** on every screen. See [Your own logo and colours](#your-own-logo-and-colours).
- **English and Norwegian.**
- A **question editor** that saves by itself, and an autosave that survives a crash.
- **Free pictures:** the editor can search Openverse and Wikimedia Commons for pictures that are free to use, and the TV shows who made each one after the answer.
- **Song clips:** the editor can search Deezer for a song and use its 30-second preview (for private, non-commercial quizzes); the TV names the artist after the answer.
- **Quizzes made with AI:** describe your topics, paste the request into Claude or ChatGPT, and paste the answer back. Or ask Claude directly with the [ProQuiz skill](#ask-claude-for-a-quiz-the-proquiz-skill) and get a quiz link back.
- **Play alone and challenge a friend:** a Quick quiz sent as a link can be played by yourself, and your score sent on as a challenge. See [Play alone and challenge a friend](#play-alone-and-challenge-a-friend).

## Screenshots

### Board quiz

| | |
|---|---|
| ![The board: five categories with 100 to 500 points, and the scores along the bottom](docs/screenshots/tv-board.jpg) | ![A picture question that appears slowly: a flag still in big blocks, with "This flag flies over which capital city?" and "Buzz now!"](docs/screenshots/tv-picture.jpg) |
| The board | A picture that appears slowly |
| ![A sound clip question, with moving sound bars while the clip plays](docs/screenshots/tv-sound-clip.jpg) | ![The final round: each team's answer and bet, marked right or wrong, and the correct answer](docs/screenshots/tv-final.jpg) |
| A sound clip question | The final round, judged |
| ![Crazy mode: a Triple tile revealed](docs/screenshots/tv-crazy-triple.jpg) | ![Crazy mode: a bomb goes off, BOOM, Blue Steel loses 200](docs/screenshots/tv-crazy-boom.jpg) |
| Crazy mode: triple points | Crazy mode: the bomb |

| | | | |
|---|---|---|---|
| ![The buzzer](docs/screenshots/phone-buzzer.jpg) | ![Betting in the final round](docs/screenshots/phone-bet.jpg) | ![Typing the final answer](docs/screenshots/phone-answer.jpg) | ![The host screen: the question with its answer, who buzzed first, Correct and Wrong buttons, and the scores](docs/screenshots/host-question.jpg) |
| The buzzer | Bet in the final | Type the final answer | On the laptop, only you see the answer |

### Quick quiz

| | |
|---|---|
| ![The result on the TV: bars showing how many picked each answer, the right one ticked, "5 of 7 got it right" and the fastest player, Jonas, in 0.5 seconds](docs/screenshots/quick-tv-result.jpg) | ![The top 5 on the TV: players with their avatars, the points they just won, and arrows for who moved up or down](docs/screenshots/quick-tv-top5.jpg) |
| How many picked each answer, and who was fastest | The top 5, animated |
| ![The podium at the end: Alex wins, with Sofie second and Mira third, and the rest of the players below](docs/screenshots/quick-tv-podium.jpg) | ![A phone in a Quick quiz: the question and four big answer buttons with their text and shapes](docs/screenshots/quick-phone-answer.jpg) |
| The podium | Answer on the phone |

### In both

| | |
|---|---|
| ![The host lobby: the QR code to join, three teams with their mascots, and the settings for the quiz, language, round 2, the final and Crazy mode](docs/screenshots/host-lobby.jpg) | ![The question editor: points, question, answer, pictures and a sound clip](docs/screenshots/editor.jpg) |
| The lobby: players and settings | The question editor |
| ![The TV lobby with your own branding: a logo, the event name "Nordlys Christmas Quiz", a teal accent colour and the QR code](docs/screenshots/tv-branding.jpg) | ![Joining: a team name, a mascot and a colour](docs/screenshots/phone-join.jpg) |
| Your own logo, name and colour | Join with a name, avatar and colour |
| ![The avatar builder on the phone: a face with a crown and glasses, tabs for skin, hair, eyes, mouth, glasses and hat, and a choice of colours](docs/screenshots/phone-avatar.jpg) | |
| Build your own avatar | |

## Get it

**No download needed:** open the ProQuiz website in a browser and host from there. The program below is for playing without internet, over the room's Wi-Fi.

Download the zip for your computer from the [latest release](https://github.com/dbugger85/proquiz/releases/latest) and unzip it. There's nothing to install. Each zip has a "START HERE" note.

**Stopping:** closing your browser doesn't stop ProQuiz. Click **Quit ProQuiz** at the bottom of the host screen's settings (during a game: **Main menu** first); the game is saved, the phones and the TV say the host closed ProQuiz, and the program ends. Closing the black (or Terminal) window stops it too.

**New versions:** ProQuiz tells you in the lobby when one is out. Click **Update now** and it downloads the new version, checks it and restarts itself; the host page connects again by itself and your quizzes and settings stay where they are. The window ProQuiz runs in (the black window on Windows, the Terminal window on a Mac) stays, and closing it still stops ProQuiz. The old program is kept next to the new one as `ProQuiz.old` until the next start, and if anything goes wrong ProQuiz says so and keeps running as before; **Download** then opens the release page so you can do it by hand. You can turn the version check off under **Look and branding**.

| Computer | Download |
|---|---|
| Windows | `ProQuiz-…-windows.zip` → double-click `ProQuiz.exe` |
| Mac from late 2020 onwards (M1, M2, …) | `ProQuiz-…-mac-apple-silicon.zip` → right-click `ProQuiz` → Open |
| Older Mac (Intel) | `ProQuiz-…-mac-intel.zip` → right-click `ProQuiz` → Open |
| Linux | `ProQuiz-…-linux-x64.zip` → run `./ProQuiz` |

- **Windows:** before you unzip, right-click the zip → **Properties** → tick **Unblock** → **OK**. Without this, Windows may refuse to start ProQuiz and offer only "Don't run". If it still warns, click **More info → Run anyway**. Then **Allow** network access, or phones can't connect. The program isn't signed (signing costs money), which is why Windows is careful.
- **Mac** blocks a normal double-click the first time for the same reason. Right-click → **Open** once, and allow incoming connections if asked.

## Before the night

1. Start ProQuiz. Your browser opens the **host screen**.
2. Click **New quiz** next to the quiz picker (or **Edit**, then **New quiz** in the editor) and choose **Board quiz** or **Quick quiz** (see below), or open one of the samples. Two sample quizzes are included, a board quiz and a Quick quiz, in English or Norwegian (they follow the language you choose). The editor saves by itself, and a list tells you what's missing.
3. Try it once with two phones, so you know how it feels.

### Every quiz

- **Description and cover picture:** at the top of a quiz you can write a line or two about it (up to 300 letters) and choose a cover picture (**Choose a file** or **Find a free picture**). Both show in the editor's list and in the lobby under the quiz list, and they go with the quiz when you export it.
- **Link at the end:** under **About the quiz** you can give the quiz a web address and a short text, for example a sign-up page for the next quiz night. When the game is over, the TV shows it as a QR code, every phone gets a button that opens it, and it is there when the quiz is played alone too. Only addresses that start with `http://` or `https://` are accepted (`example.com` gets `https://` by itself).
- **Archive:** click **Archive** next to a quiz you're done with (the samples too). It leaves the lobby's list but is kept, folded away under **Archived** at the bottom of the editor's list; **Bring back** puts it back. This is personal to your computer and isn't part of the quiz file.

### Several languages in one quiz

A quiz can be read in more than one language at the same time. The TV always shows the quiz in its **main language**; a player whose phone picks another language reads each question on the phone instead.

- In the editor, under the description, **Languages** shows the main language and **Add a language** (about 25 to choose from, each with a small flag: Norwegian, Swedish, English, German, Arabic, Thai, Somali, Ukrainian, Chinese and more). Each added language gets a chip with how many texts are still missing and a **Translations** button: the original text on the left, the translation on the right, with **Show only missing**. Empty translations simply fall back to the original, so a half-translated quiz still works. **Translate with AI** works like Fill empty spots: copy the request (only the missing texts), paste it into Claude or ChatGPT, paste the answer back, and only the empty ones are filled in. Read through them: an AI can change a meaning so the answer no longer fits.
- In the lobby the quiz says **Also in: Norsk, ไทย**, and a tick **Phones may read the questions in another language** (on by default) lets you turn the whole thing off for tonight, so everyone plays in the main language.
- On the phone, the join form asks **Read the questions in:** with a flag per language (the phone's own language is picked when the quiz has it). A flag pill in the header changes it later. In a board quiz such a phone shows the question while the TV shows it and the answer once it is revealed (phones in the main language stay plain buzzers, as always); in a Quick quiz it shows the question and the answer buttons in that language, whatever the **Show question and answers on the phones** setting says. If the chosen language is English or Norwegian, the phone's own buttons switch too.
- The host sees a flag next to each team that reads in another language, and that language's text in small grey lines under the question and the answer (and under each answer option in a Quick quiz). The TV never changes.
- The four sample quizzes each come with one translation (the English ones in Norwegian, the Norwegian ones in English).

### Making a board quiz

- Click a tile to write its question and answer, and add a picture or sound clip if you like. Under a picture, **Show the picture slowly** makes it appear bit by bit once the buzzers are on, as **Pixels** (big blocks that get smaller) or **Blur** (a blur that sharpens); set the seconds until it is clear. Under a clip, a **trim bar** shows the whole clip: drag the left handle to where it should start and the right one to where it should stop (leave it at the very end to play to the end), and press **Try it** to hear just that part. The handles also move with the arrow keys.
- **Round 2:** tick **This quiz has a round 2** under the board. A second board appears, the same size, with double points (you can change them). Write its questions like the first board's.
- **Special tiles:** you can place Crazy mode specials yourself. See [Crazy mode](#crazy-mode-kaosmodus).

### Making a quick quiz

- A quick quiz is split into **sections**. Each section has a name and a time per question (20 seconds if you leave it empty).
- Click a question to write it. Choose the **Kind of question** at the top:
  - **Pick one:** type 2 to 4 answers and tick **Right** next to the right one. You can tick several if any of them counts: players still pick one. Not every answer can be right. For a true-or-false question, leave answers 3 and 4 empty.
  - **Tick all that are right:** tick every right answer. Players tick the ones they think are right and press **Submit answers**; only exactly the right ones score. Every answer may be right.
  - **Put in order:** write at least 3 answers in the right order, the first at the top, and say which way in the question ("oldest to newest"). The game shuffles them; players tap them in order and submit. Only the whole order scores.
  - **Anagram:** type the word. The TV and the phones show its letters mixed up, and players tap the letters in the right order; each letter fades as it is used. You see the mixed-up letters at once and can press **Shuffle again**.
  - **Missing letters:** type the word. The game hides about half of its letters, and players tap the missing ones into the holes.
  - **Type the answer:** type the word. Players get no letters and type it with their keyboard, from your clue, picture or sound clip.
  - For the three spelling kinds: one try, and capital letters, spaces and hyphens don't matter, but the letters must be exact (Å is not A, é is not e). Add **Other spellings that count** with commas between. An anagram or missing-letters word has 3 to 20 letters. These questions get at least 30 seconds unless you set the time yourself. Older ProQuiz versions can't play them: update first.
  - Don't say in the question how many answers are right: the TV and the phones tell the players what kind of question it is.
- Each question can have its own time, **Normal**, **Double** or **No points**, a picture and a sound clip (with the same trim bar as a board quiz). A picture can appear slowly here too (**Show the picture slowly**, then **Pixels** or **Blur**): it starts hidden when the answers open and is clear when the time to answer is up, so a quick guess from a blurry picture earns more points.
- Use ▲ and ▼ to change the order of questions and sections, and × to remove one. **Add a question** and **Add a section** are under them.

### Find a free picture

In a question, click **Find a free picture** next to **Choose a file**. Type what you want to see (English words work best on Openverse; Wikimedia Commons also knows Norwegian names, and is good for flags, maps, places and famous people), click a picture to see it bigger, and click **Use this picture**. Keep **Free for any use** for company events; **Also non-commercial** adds more pictures that are only fine for a quiz with friends. The picture is copied into your quiz, so the game doesn't need the internet; only the search does. Who made it and its licence are kept with the quiz (listed under **Picture credits**), and the TV shows them in small text after the answer (turn that off under **Look and branding** in the lobby).

### Find a song clip

In a question, click **Find a song clip** next to **Choose a file** under the sound clip. Type the artist and the song, press ▶ to listen to a result, and click **Use this clip**. ProQuiz copies the song's **30-second preview from Deezer** into your quiz, so the game doesn't need the internet; only the search does. Trim it with the trim bar if 30 seconds is too long. The previews are meant for private, non-commercial quizzes (that is Deezer's rule), so don't use them at paid or company events. The song's title and artist are kept with the quiz (under **Picture and song credits**), and the TV shows "ABBA · preview from Deezer" in small text after the answer, never the title before it (turn the line off under **Look and branding** in the lobby).

### Make a quiz with AI

In the editor, click **Make questions with AI**. Under **Kind of quiz** at the top, choose **Board quiz** or **Quick quiz (multiple choice)** and its size, since that decides how many topics to write:
- For a board quiz, the board size, the final question and a round 2 (with its own topics if you like).
- For a quick quiz, the number of sections and questions per section. Tick **Spelling questions too** if you want anagrams, missing letters and type-the-answer questions among them (about one in four); without the tick the AI writes none.

Then type the topics (one per line; each becomes a category, or a section in a quick quiz; the hint under the box says how many), add example questions if you like, and choose the difficulty (kids 5–9, easy, medium, hard or expert) and the language.

Click **Copy the request**, paste it into Claude or ChatGPT, then copy the AI's whole answer back into the box and click **Fill the board** (**Make the quiz** for a quick quiz). Your new quiz opens in the editor. **Check every answer: AI can get facts wrong.** ProQuiz itself never contacts an AI.

For a quick quiz the request asks the AI to say the kind of every question: pick one, tick all that are right, put in order, or pick one where several answers count. If the AI leaves that out anyway, ProQuiz guesses from the wording (a question that asks you to sort or rank becomes "put in order"; "Which of these are…" with several right answers becomes "tick all that are right"). The note above the new quiz says what it read, for example "Read 19 questions: 14 pick one, 3 tick all that are right, 2 put in order", and points out any question that sounds like tick-all or put-in-order but came in as pick one, so you can check its kind in the question dialog.

**Fill the empty spots with AI**: started a quiz but ran out of ideas? Open it in the editor and click **Fill empty spots with AI** under the board (or under the sections of a quick quiz). ProQuiz shows what is missing. For a board quiz: empty questions, questions without an answer, answers without a question, category names and the final, on both boards if the quiz has a round 2. For a quick quiz: empty questions, questions with fewer than four answer options (a true-or-false question with its two is fine), questions with no right answer marked, and section names; a number **Fill each section up to this many questions** also lets the AI add new questions at the end of the shorter sections (it starts at the most any section has, at least 5). The request includes everything you have already written, so the AI matches its topics, difficulty and language and avoids repeating your answers. You can choose a difficulty yourself, and give topics for categories or sections that are completely empty. Paste the answer back and only the empty spots are filled: nothing you wrote changes (not a question, an option, a mark or the kind of question), and the new tiles or rows get a dashed edge so you can check them. Picture and sound questions without text are left for you, because the AI can't see them.

### Ask Claude for a quiz (the ProQuiz skill)

With the ProQuiz skill, you just ask Claude, for example "make me a Quick quiz about the 80s, 15 questions". If you don't say which kind, Claude first asks: a board quiz (Jeopardy-style) or a Quick quiz. Claude writes the quiz, checks it with ProQuiz's own rules and answers with a quiz link. Tap the link and press **Add to my quizzes**, or send it to someone. Board quizzes, Quick quizzes (including put-in-order questions, and anagrams and other spelling questions when you ask for them) and translations all work; pictures and sound you add in the editor afterwards. **Check every answer: AI can get facts wrong.**

- **Send it to friends to play:** open Claude's link and tap **Share with friends** on the "You got a quiz" page (a Quick quiz). You get a short link they can only play, with a top list. Claude can't make that link itself: its code can't reach the ProQuiz website.
- **Claude Code:** from a copy of this repository, run `npm run skill`. It installs the skill for you.
- **claude.ai and the Claude phone app:** `npm run skill` also makes `dist/proquiz-skill.zip`. Upload it once at claude.ai under **Settings → Capabilities → Skills → Upload skill**, and make sure **Code execution** is on (**Settings → Capabilities**). The phone app then has it too.

### Ready-made quizzes to import

Download the file, then click **Import** in the editor:
- [Barnequiz 2 (5–9 år)](examples/barnequiz-2.proquiz.json): a Norwegian board quiz for children aged 5 to 9, about animals, food, fairy tales, numbers, Norway and the world, and nature and space, with six pictures.
- [Lynquiz for barn (6–9 år)](examples/lynquiz-barn.proquiz.json): a Norwegian Quick quiz for children aged 6 to 9, in four sections (animals, fairy tales and cartoons, numbers and shapes, Norway and the world), with four pictures and a double-points last question.

### Share a quiz

Click **Share** next to one of your quizzes in the editor to send it to someone.

- **Make a short link:** press **Make a short link** and you get a short address like `<site>/q/K7M2XQ4R`, with the quiz's pictures and sound clips. Share it from your phone's share menu, with the **WhatsApp** button, or with **Copy link**. A Quick quiz gets two links from the one press:
  - **For players** (the address with `/p/` in it): they play the quiz on their phone and land on the top list. They don't get the quiz itself. This is the one to send to the people who should answer the questions.
  - **For another quiz host** (**Copy link** beside that heading; the address has `/q/` in it): whoever opens it sees "You got a quiz" and taps **Add to my quizzes**, and can then host it, answers included. A board quiz has only this link.
  - Tick **Only for playing** before you make the link if nobody should be able to add the quiz: there is then no host link, the players' link never offers **Add to my quizzes**, and **Import** refuses it. It is not a lock: someone who knows how could still read the answers in their browser. To change your mind, stop sharing and make a new link.
  - The quiz is kept on the ProQuiz website for 90 days, and every time someone opens the link it is kept longer. Nothing is sent before you press the button. **Stop sharing this link** removes it at once.
  - Anyone with the host link can read the questions and the answers. There is no list of shared quizzes and no search.
  - One quiz can have up to 24 MB of pictures and sound (8 MB per file); big photos are made smaller for the link, and your own quiz is not changed. A bigger quiz gets a short link without its pictures, or goes as a file.
  - The laptop program needs internet at the moment you press the button (and when you import a short link). Nothing else in it uses the internet for this.
- **Only share what you have the right to share.** Every shared quiz has a small **Report this quiz** button. A quiz that three different people report is hidden ("This quiz is being checked") until the website's owner has looked at it and either keeps it or removes it.
- **Other ways to send it** (under the short link): the **long link** packs the whole quiz into the link itself, so nothing is stored anywhere and it never expires. Pictures and sound clips don't fit in it, so a quiz that has them is sent as a text-only copy, and ProQuiz lists the questions that had one. It is also what you get when there is no internet.
- **Send the file:** the file has everything, pictures and clips too. **Share the file** where your phone allows it, otherwise **Download the file** and attach it yourself.
- **Share with friends** on the "You got a quiz" page: when you open a long link to a Quick quiz (for example one Claude made), this button makes a short link that can only be played, and shows it with **Share**, **WhatsApp** and **Copy link**. Press it again and you get the same link. On a short link's page it shows that link's players' address.
- **Got a quiz from someone?** Open the link, or click **Import** in the editor and choose the file or paste the link (short or long).

### Play alone and challenge a friend

A **Quick quiz** you got as a link can be played by yourself: tap **Play it yourself** on the "You got a quiz" page. There is no host, no TV and no room; the quiz runs in your own browser and looks like a player's phone in a real game.

- At the end you see for example "You got 12 of 15" and your points. Type your name if you like and send the score with **Share**, **WhatsApp** or **Copy link**: "I got 12 of 15 on Julebord 2026. Can you beat me?"
- Your friend opens the link, sees your score, plays the same quiz and is told who won. Most right answers wins; with the same number, the points decide (faster answers give more). Then they can send their score back.
- Nothing is stored for a challenge: the name and the score travel inside the link. So a score can be faked, and anyone can play twice. It is for fun between friends.
- **A short link has a top list.** The start screen asks for your name (it remembers it, and you can leave it empty). When you finish, you see the ten best and your own place, for example "You are number 4 of 23". Everyone who plays the same link under a name is on the same list, for as long as the link lives. Only your best score counts, so playing again never fills the list. Anyone with the link can see the names, and like a challenge the scores are for fun: they come from the player's own browser. With no name you are not on the list. Long links and your own quizzes have no top list.
- **A short link is played with everything:** its pictures, slowly appearing pictures and sound clips, and no question is left out. A long link has no pictures or sound clips, so questions that need one are left out, and the start screen says how many.
- **Your own quizzes are played with everything.** On the website's front page, **Play alone** lists the Quick quizzes kept in your browser (and the sample). A quiz you pick there is played from your own device, so you get its cover, its pictures (also the slowly appearing ones) and its sound clips, and no question is left out. A sound clip has a **Play the sound again** button. Nothing is sent anywhere.
- In the editor, the **Share** window of a Quick quiz has **Try it yourself**, which plays your quiz the same way in a new tab. Board quizzes can't be played alone (someone has to judge the answers).
- A challenge from one of your own quizzes is a link without pictures, unless you have made a short link for the quiz (with its pictures): then the challenge uses that, and your friend gets every question. Otherwise, if your quiz has picture or sound questions, your friend only gets the other questions, and the challenge carries your score on those. The end screen tells you so.
- You get the same background music as in a real game. The speaker button at the top turns the music and the sound effects off and on.
- If the quiz has a **link at the end**, it shows as a button on the end screen.

## On the night

These steps are the same for both kinds of quiz.

1. **Wi-Fi:** connect the laptop and all the phones to the **same Wi-Fi**.
2. **Start** ProQuiz. Keep its black (or Terminal) window open while you play. When you are done, click **Quit ProQuiz** at the bottom of the host screen's settings (closing the black window works too): the game is saved, so you can continue it next time.
3. **TV:** the TV screen is a web page, so you can show it in two ways.
   - **With a cable:** connect the laptop to the TV as a **second screen** (extend, not mirror). On the host screen click **Open TV screen**, drag that window onto the TV, and press **F** for full screen. Click the TV screen once so it's allowed to play sound.
   - **On another device on the same Wi-Fi** (an iPad, another computer, or a smart TV with a web browser): open the TV address in its browser. ProQuiz prints that address when it starts, and the host lobby shows it under the QR code (something like `192.168.1.23:3000/display`). Tap the screen once to turn on the sound. As soon as it connects, the laptop shows the host view with the answers, instead of the TV view.
     - **Apple TV** has no web browser. Open the TV address on an iPhone, iPad or Mac, then use **Screen Mirroring** (AirPlay) to send it to the Apple TV. Turn the iPhone or iPad sideways, and keep it plugged in. Mirroring shows the picture a split second late, but that doesn't change who buzzed first.
     - Smart TV browsers differ, and ProQuiz hasn't been tested on them. If the sound or the board doesn't work there, use a cable or an iPad instead.
   - **Only one screen** (just the laptop, or the laptop mirrored to the TV)? Skip "Open TV screen". Once the game starts, the laptop shows the TV view itself, with the controls underneath: click the tiles on the board, and the answers stay hidden until you reveal them. Press **H** to peek at the host view (with the answer and score changes), and **H** again to go back. **F** is full screen.
4. **Choose the quiz** and the language at the top of the lobby's settings. A Quick quiz says **Quick quiz** after its name in the list, and the quiz's cover picture and description (if it has them) show under the list. Quizzes you archived in the editor aren't listed.
5. **Players join:** they scan the QR code on the TV, type a name, build an avatar (or mascot) and pick one of 16 colours. In a board quiz, each phone is a team (every team its own colour), and teams can press **Try your buzzer** to hear their tone. The TV shows the newest player first, so whoever just joined sees their name at once.
6. **Settings:** the lobby's settings come in folding sections, and a closed section shows a short summary of what's set. Some sections are only for one kind of quiz (see [Playing a board quiz](#playing-a-board-quiz) and [Playing a quick quiz](#playing-a-quick-quiz)). These are in both:
   - **Sound:** effects and music, each with its own volume (both start at 80 %, so the TV is heard over a room; turn them down if it's too much). **Your own music**, at the end of this section, lets you choose a music file for each moment (lobby, between questions, thinking, final, after the game).
   - **Look and branding:** the **Glass look** (on by default): frosted, see-through panels with a soft glow slowly moving behind them, on the TV, the phones and the laptop. Untick it if the TV or an older laptop stutters, and every screen switches to the plain look at once. Underneath, your own [branding](#your-own-logo-and-colours).
   - **How players join:** on this Wi-Fi, or [over the internet](#playing-with-people-elsewhere).
7. **Start game.**

**Main menu** (top right, during a game) leaves the game for the lobby, just like closing ProQuiz and starting it again: the game is saved, and the lobby asks **Continue the last game?** Phones show the join form, filled in; players tap **Join** to come back, or are put back in their team when you continue. New players can join first, and they play on with zero points.

## Playing a board quiz

### Settings

- **At the top:** tick round 2 and the final round on or off (with the time for the final answer). **Play round 2** is ticked when the quiz has one; untick it to skip it tonight.
- **Crazy mode** (already open): off, a little or lots, and which specials to use. See [Crazy mode](#crazy-mode-kaosmodus).
- **Rules:** what a wrong answer costs, the timers, picking on the phone and fairer buzzing.
  - **Fairer buzzing:** tick it if close calls matter. Normally the laptop goes by whose buzz *arrives* first, so a phone with weak Wi-Fi can lose by a few hundredths of a second. With this on, ProQuiz measures how slow each phone's Wi-Fi is (you'll see it in milliseconds next to each team) and goes by who *pressed* first. The winner shows a tiny moment later (0.15 s), which most people won't notice.
  - **Picking on the phone:** with **Teams pick the next question on their phone** ticked (it is by default), the team whose turn it is chooses a category and then the points on its phone, and the question opens on the TV at once. You can always click a tile on the laptop instead, for example if their phone has run out of battery.

### Playing

| Key | What it does |
|---|---|
| Click a tile | Open the question the team picked (or let them pick it on their phone) |
| **Space** | Turn the buzzers on (after reading the question), or go back to the board |
| **Y** / **N** | The answer is correct / wrong |
| **R** | Show the answer (nobody got it) |
| **Esc** | Put the question back (picked by mistake) |
| **U** | Undo the last judgement or score change |
| **P** / **0** | Play or pause the sound clip / play it from the start (a trimmed clip stops by itself at the end of its part) |
| **M** | Sound effects on or off |
| **B** | Background music on or off |
| **H** | Without a separate TV screen: switch between the TV view and the host view |
| **E** | End the board early and go to round 2 (if it's on) or the final round |
| **?** | Show all the keys |

You also have buttons to **Change score** and **Let them pick** for each team.

**Round 2:** when the first board is done (or you press **E**), round 2 starts with a big intro on the TV: the team with the fewest points picks first, and **Space** opens the new board. Crazy mode gets new hidden specials on it, and an unwon jackpot carries over.

**The final round:** the teams bet on their phones, then type their answers. You mark each one **Correct** or **Wrong**, and it flips up on the TV.

### Crazy mode (Kaosmodus)

Turn it on in the lobby's settings: **A little** hides about 3 special tiles on a 5×5 board, and **Lots** about 6. They land anywhere, and nobody (except you, on the laptop) knows where. Untick any specials you don't want under **Specials to use**.

**Place specials yourself:** in the editor, open a question and choose a **Special tile**. Its icon shows on the tile in the editor (and on your laptop's board), never on the TV. A quiz's own specials always play, even with Crazy mode off; untick **Use this quiz's own special tiles** in the lobby to play without them. With Crazy mode on, the random specials are added on other tiles.

When a team picks one, the TV spins a reel and lands on the special. Press **Space** to go on.

| Special | What happens |
|---|---|
| ×3 **Triple** | Three times the points, and three times the penalty for every wrong answer |
| 💣 **Bomb** | No question: the picking team loses the tile's points |
| 🔥 **Hot seat** | Only the picking team may answer |
| 🛟 **Rescue** | The team in last place answers alone, and a wrong answer costs nothing |
| ⚡ **Turbo** | The picking team gets three questions in a row, 5 seconds each, with no penalty |
| 💰 **Jackpot** | Every point lost to wrong answers and bombs has gone into a secret pot. Answer right to win it |
| 🧊 **Freeze** | The picking team chooses, on its phone, a team that can't buzz on this question (you can also click it on the laptop) |
| 🎲 **Daily Double** | The picking team bets on its phone first: up to its score, or the board's top value if that's more. Then it answers alone. Right wins the bet, wrong loses all of it (whatever the wrong-answer setting says). If nobody bets, the tile's value is played, and you can also type the bet on the laptop |

## Playing a quick quiz

### Settings

- Each phone is one player, up to 100. Players type their own name, and colours may repeat. **More than 30 players hasn't been tried in a real game yet** (the lobby says so): it should work, but it depends on your Wi-Fi router more than on ProQuiz. With more than about 48 players the TV lobby shows the newest ones and counts the rest.
- Crazy mode, the rules, round 2 and the final are hidden, because they belong to the board quiz.
- The **Quick quiz** section: how long the question shows before the answers appear (4 seconds; 0 waits for you to press Space), a **streak bonus** (+100 for each right answer in a row, up to +500; off by default), **Show question and answers on the phones** (on by default, so nobody has to look at the TV; turn it off if you want everyone watching the TV), and **Players can send reactions** (on by default, see below).

### Playing

1. Each section starts with a title card on the TV, with the standings once anyone has points. Press **Space**.
2. The question shows on the TV. A moment later the answers appear on the TV, and as big coloured buttons on the phones. For a **tick all that are right** question the TV says so, and the phones get a **Submit answers** button: tick, then submit. For a **put in order** question the answers come shuffled; players tap them in order (each gets its number; a tap on a numbered one takes its number and the later ones away, **Clear** starts over) and submit.
3. A right answer is worth 1000 points at once, and less the longer you wait, down to 500 at the last moment (twice that for a double-points question). For tick-all and put-in-order questions the whole answer must be right, and the time counts from the Submit press. A wrong answer costs nothing. When every player has answered, the question closes by itself.
4. The TV shows how many picked each answer, the right one (or ones; for put in order, the right order), and who was fastest. Each phone says right or wrong, the player's place, and how many points they are behind the next player.
5. **Space** shows the top 5, with arrows for who moved up or down. **Space** again goes to the next question or the next section. After the very last question there is no top 5: **Space** goes straight to the podium.
6. **Reactions:** while the result and the top 5 show, every phone has six emoji (😂 🔥 😱 👏 😭 🎉). A tap sends it to the TV, where it floats up with the player's name. One a second per player, and at most twelve on the screen at once, so a big crowd can't flood it. Untick **Players can send reactions** in the lobby to turn it off.

| Key | What it does |
|---|---|
| **Space** | Go on: start the section, show the answers now, stop the clock early, show the top 5, next question (after the last question: the podium) |
| **Esc** | Skip this question (nobody scores) |
| **U** | Undo the last step |
| **P** / **0**, **M**, **B**, **H**, **F** | The same as in the board quiz |

## Your own logo and colours

In the lobby's **Look and branding** section you can make ProQuiz look like your company's or your event's:

- **Logo:** click **Choose a logo…** and pick a picture (PNG, JPG, SVG or WebP, up to 2 MB). It replaces the "ProQuiz" name in the top left corner of the TV (during the whole game), the laptop, the editor and the phones' join screen, and shows big on the TV's "Scan to join" screen and on the winner's screen. A logo with transparent edges looks best. If it is dark and hard to see on the dark screens, tick **White backing behind the logo**. **Remove logo** brings back "ProQuiz".
- **Event name** (optional), for example "Office Christmas Quiz": shown on the TV's "Scan to join" screen, on the winner's screen and on the phones when players join.
- **Accent colour:** ProQuiz's own violet, blue, teal, green, orange or red, or the **+** for a colour of your own. It colours the buttons, the highlights and the glow in the background on every screen. Team colours don't change. A very light colour is made a little darker, so white text on it stays easy to read.

Every screen changes at once. Your branding is kept in the ProQuiz folder (`brand`), so it stays for every quiz and the next time you start ProQuiz, and it is never part of an exported quiz. It can only be changed on the laptop running ProQuiz.

## Playing with people elsewhere

Friends who aren't in the room can play too, from their own phone, anywhere with internet. ProQuiz makes a temporary web address for the game with a free service from Cloudflare (no account, nothing to pay).

**What you need:** internet on the laptop while you play, and a small free program from Cloudflare called **cloudflared** (about 40 MB). ProQuiz can download it for you the first time.

**How to do it:**
1. In the lobby, open **How players join** (at the bottom of the settings) and choose **Over the internet** instead of **On this Wi-Fi**.
2. The first time, ProQuiz says cloudflared isn't on this computer. Click **Download cloudflared**. It is downloaded once from Cloudflare's own page on GitHub and kept in the ProQuiz folder (`bin`). Or install it yourself (below) and click **Try again**.
3. While the address is being made (a few seconds), the lobby and the TV say so, and show the Wi-Fi code for now. Then the QR code is the internet one, and it's the only one: everyone uses it, in the room or elsewhere. You can also send the address under it, for example in a chat. It looks like `https://some-random-words.trycloudflare.com`.
4. When you are done, choose **On this Wi-Fi** again (closing ProQuiz turns it off too). Next time you get a new address, so the old one stops working.

ProQuiz remembers the choice. Next time, the internet address is made again when you open the lobby (not before), and it is a new one.

**A PIN (optional).** Tick **Ask players elsewhere for a PIN** to get a 4-digit code. It shows in the lobby and on the TV, and players joining over the internet have to type it. Use it if you post the address somewhere others could see it. **New PIN** makes a new one.

**What players elsewhere see:**
- **Quick quiz:** they can't see your TV, so ProQuiz makes sure **Show question and answers on the phones** is on when the internet address is ready. Then they play just like everyone else.
- **Board quiz:** the phone is only the buzzer, as always. To see the board and the questions, they open the TV page over the internet: the address plus `/display` (the lobby shows it). Or share the TV screen in a video call.
- The host screen, the editor and your quizzes can never be opened over the internet. Only this laptop can.

**Delay.** Over the internet there is a short delay, usually a tenth of a second or two. ProQuiz measures each phone's delay and evens it out: with **Fairer buzzing** on, the earliest press wins even if it arrives a little later, and in a quick quiz a player far away doesn't get fewer points for seeing the answers a moment later. Players who joined this way are marked **elsewhere** in the lobby.

**Installing cloudflared yourself** (instead of the download button), then click **Try again**:
- **Windows:** `winget install --id Cloudflare.cloudflared` in a terminal, or download `cloudflared-windows-amd64.exe` from [github.com/cloudflare/cloudflared/releases](https://github.com/cloudflare/cloudflared/releases), rename it to `cloudflared.exe` and put it next to `ProQuiz.exe`.
- **Mac:** `brew install cloudflared`.
- **Linux:** your package manager, or download `cloudflared-linux-amd64` (or `-arm64`) from the same page, rename it to `cloudflared`, make it executable and put it next to `ProQuiz`.

**Good to know:** the free Cloudflare service is meant for trying things out, so it has no uptime promise. If it stops working, the lobby says so, and during a game a small warning shows at the top of the host screen. Click **Try again** for a new address (the players elsewhere need the new address). Players can join from anywhere and in the room in the same game.

## ProQuiz on the web

ProQuiz also runs as a website, so nobody has to download anything: open it in a browser on the laptop, and everyone else types a six-letter **room code** on their phone (or scans the QR code). The TV page is opened with the same code. It works the same as the program on the laptop, with the same quizzes, the same two ways to play and the same editor. The address is the ProQuiz website.

**Good to know:**
- **Your quizzes stay in your browser.** There are no accounts: the quizzes you make, their pictures and clips, and your logo and colours are kept by the browser on the computer you host from, and the website keeps nothing about you. The one thing it stores is a quiz you make a **short link** for (see [Share a quiz](#share-a-quiz)). Open the editor in the same browser next time and they are there. Another computer, or another browser, starts empty.
- **Put it on your phone like an app.** The website's front page has an **Install ProQuiz** card: on Android tap **Install**; on iPhone or iPad tap Share, then **Add to Home Screen**. It then opens full screen with its own icon. You still need internet to play
- **The website moved to a new address in December 2026.** The old address sends you on by itself, and links you already shared keep working. Quizzes you made at the old address stay in the browser under that address: if you have a file from **Export all quizzes**, open the editor at the new address and **Import** it.
- **Make a backup now and then.** Use **Export all quizzes** in the editor (the same file as on the laptop, so it also opens in the laptop version and the other way round). ProQuiz reminds you when it has been a month, or when the browser won't promise to keep its storage. The logo and colours aren't in that file: in a new browser, choose them again.
- **Safari** (iPhone, iPad, Mac) throws away a website's storage after **7 days** without a visit. If you host from Safari, export your quizzes after editing them, or use another browser on the laptop.
- A picture or clip can be at most 8 MB, and a quiz's pictures and clips together at most 48 MB. Big photos are shrunk when you add them, so this rarely matters.
- Everyone is "elsewhere" on the web, so the same tips apply as under [Playing with people elsewhere](#playing-with-people-elsewhere): a short delay, evened out by ProQuiz; a **PIN** if the room code might get around; players see the board on the TV page. Your own music files aren't available on the website (the built-in music is).
- If the host's browser is closed, the room stays open for half an hour; the game is kept in your browser, so opening the host page again offers **Continue the last game?** just like on the laptop.

### Host from your phone

On the web you can host from a phone or a tablet as well as a laptop: open the website, tap **Host a game**, and share the join link with the **Share**, **WhatsApp** or **Copy link** buttons under the room code. The phone stays awake while you host, and you can pop over to another app for a moment; the game waits for you.

- **A Quick quiz needs no TV:** everyone sees the questions on their own phone. Your phone shows the question, the right answer and the buttons.
- **A board quiz** still has to reach the players. Read the questions aloud from your phone, or open the TV link on any screen with a browser (a TV, a laptop, a tablet): **Share TV link** sends it there, or type the room code on the front page of that screen and press **Show on a TV**.
- **Mirroring your phone to a TV** (AirPlay, Cast screen, Smart View) works too: tap **TV view** on the host screen first, so the answers stay hidden. Tap **Host view** to get your own view back.

## If something goes wrong

- **Phones can't connect.**
  - Check they're on the same Wi-Fi as the laptop, not mobile data.
  - Guest or hotel Wi-Fi often stops devices seeing each other. Turn on a hotspot on one phone and put the laptop and all the phones on it.
  - On Windows, check ProQuiz is allowed through the firewall.
- **A phone went to sleep or lost its connection.** Unlock it or reload the page. It comes back as the same team, with the same score.
- **The laptop crashed, or you closed ProQuiz.** Start it again. The host screen asks **Continue the last game?** (So does **Main menu** during a game.)
- **The TV screen on an iPad or smart TV won't open.** Check it's on the same Wi-Fi as the laptop, and type the address exactly as the lobby shows it, including the part after the colon (like `:3000/display`; the number can differ). Guest networks often keep devices apart, so use the main Wi-Fi.
- **Players elsewhere can't join.**
  - Check the laptop has internet, then click **Try again** (under **How players join**, or in the warning during a game) for a new address.
  - "Wrong PIN": the PIN is in the lobby and on the TV, and changes with **New PIN**.
  - If a company or school network blocks it, try another internet connection (like a phone's hotspot).
- **No sound.** Click the TV screen once. Check **Sound effects** is on and the TV isn't muted. Sound clips play from the TV screen, or from the laptop when no TV screen is open.

Your quizzes, their pictures and clips, your logo and colours, and the autosave are kept in a **ProQuiz** folder in your home folder. Use **Export** in the editor to share a quiz, pictures and clips included, and **Import** to open one. **Export all quizzes** (in the editor's list) puts every quiz you made into one file, a handy backup or a way to move to a new computer: **Import** reads it back and tells you how many quizzes it got (archived ones stay archived). A quiz made with a newer ProQuiz than yours says so when you import it: update ProQuiz to open it. The file is described in [docs/file-format.md](docs/file-format.md).

## For developers

```sh
npm install
npm start        # starts the server and opens the host page (PROQUIZ_NO_OPEN=1 to skip)
npm test         # unit and server tests
npm run e2e      # all the browser tests (about 5 minutes): a host, a TV and phones in headless Chromium
npm run e2e:quick  # one browser suite; also e2e:board, e2e:crazy, e2e:single, e2e:remote, e2e:brand, e2e:pictures, e2e:songs, e2e:play
npm run build    # the zips in dist/ (needs Deno and zip)
npm run web:dev  # the website version, here, on http://localhost:8787 (Cloudflare's wrangler); npm run test:web and npm run e2e:web test it
```

See [CLAUDE.md](CLAUDE.md) for how it's built (with the detailed notes per area in [docs/dev/](docs/dev/)), [PLAN.md](PLAN.md) for the decisions, status and open items, and [docs/dev/history.md](docs/dev/history.md) for what was built when.
