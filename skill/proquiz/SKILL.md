---
name: proquiz
description: Makes a ProQuiz quiz (Jeopardy-style board or multiple-choice Quick quiz) and returns a link that opens it. Use when asked to make, write or fix a quiz for ProQuiz.
---

# ProQuiz quiz maker

ProQuiz is a quiz game for a TV and phones. You write a quiz as JSON, a small script checks it and packs it into a link, and the user taps the link: the "You got a quiz" page opens and they press **Add to my quizzes**. The whole quiz travels inside the link. Nothing is uploaded or stored anywhere.

Files in this skill's folder:

- `format.md`: the quiz format, the rules for good questions, the limits and examples. Read it before you write a quiz.
- `scripts/quiz_link.py`: checks a quiz and prints the link (Python 3, nothing to install).
- `limits.json`: numbers the script reads. You don't need to open it.

## Steps

1. **Settle what to make** from the request. Ask when the topic is missing, and ask about the kind when it isn't clear (both in one question if both are missing).
   - Kind: a **board quiz** when the user says Jeopardy-style, board, categories or points. A **Quick quiz** when they say multiple choice, Kahoot-style, options, "quick", Quick quiz, or ask for spelling questions or anagrams. If the request says neither, ask before writing anything: "A Jeopardy-style board (categories and points, teams buzz in and answer out loud) or a Quick quiz (multiple choice, everyone answers on their phone)?" Ask this once and in the user's language. Never write the name of another quiz app yourself, even when the user does. If you have no way to ask, make a board quiz.
   - Size, when the user names none: a board of 5 categories with 5 questions each and a final, or a Quick quiz of 3 sections with 5 questions each. A round 2 only when asked for.
   - Difficulty: medium, unless the user says otherwise or names the players (children, experts and so on). The levels are in `format.md`.
   - Language: the language the user writes in, unless they ask for another. Set `"lang"` to its code.
2. **Read `format.md`** and write the quiz as JSON to a file, for example `quiz.json` in your working folder (not inside the skill's folder). Follow its rules to the letter. In a Quick quiz every question has a `"type"`, and `"answer"` is copied exactly from `"options"` (a spelling question, see below, has the word as `"answer"` and no `"options"`).
3. **Run the script** with the path of this skill's folder: `python3 <skill folder>/scripts/quiz_link.py quiz.json`
4. **If it lists problems**, fix the JSON and run it again until it prints a link. For a Quick quiz it also prints the right answer of every question: read them through and correct any wrong mark or misspelled word.
5. **Answer** with: the quiz's title, one line about what is in it, the link, and a reminder to check every answer before playing, because an AI can get facts wrong. Mention anything the script listed under "Worth a look" that the user should know.

## The link

- Give the link as **one markdown link**, like `[Open the quiz in ProQuiz](https://…)`, with the address copied character for character from the script's output.
- Never retype it, shorten it, wrap it over several lines, or change a single character. One wrong character and the link is broken.
- Don't show the address a second time as plain text or in a code block, and don't make a link without running the script.
- In Claude Code, add `--open` to the command when the user wants the quiz opened in their browser straight away.

## When a link won't do

- **The quiz is too big for a link** (the script says so), or **the user says the link is broken**: run `python3 <skill folder>/scripts/quiz_link.py quiz.json --file <title>.proquiz.json` and give the user that file. They open it in ProQuiz with **Make a quiz > Import**.
- **You cannot run code here** (code execution is turned off): say so plainly. Then give the quiz as JSON in a code block, in the stored form (in a Quick quiz `"correct"` with the position of the right option counting from 0, not `"answer"`; a spelling question keeps its `"answer"`), and tell the user to save it as a `.json` file and open it with **Make a quiz > Import**. Suggest turning on code execution in Claude's settings to get a link next time.

## Spelling questions (only when asked)

A Quick quiz can also have questions where the players spell a word on their phone: an **anagram** (the letters mixed up), **missing letters** (the word with holes) and **type the answer** (no letters given).

- Use them **only when the user asks**: for spelling questions, anagrams, missing letters, "type the answer" or a spelling quiz. Otherwise every question of a Quick quiz has options.
- When asked without a number, make about 1 in 4 questions a spelling question, or all of them when the user wants a spelling quiz.
- The types are `"anagram"`, `"gaps"` and `"spell"`. `"answer"` is the word itself and there are no `"options"`. The rules and an example are in `format.md` under "Spelling questions".
- A spelling question makes the quiz a Quick quiz. A board quiz has none: its answers are said out loud.
- Check the spelling of every answer letter by letter. A misspelled answer marks every player who spells it right as wrong.

## Changing or fixing a quiz

When the user wants changes to a quiz you made, or pastes a quiz of their own as JSON, edit the JSON, run the script again and give the new link. The old link still opens the old version.

## Good to know

- **Languages:** `"lang"` is the main language. Add translations only when the user asks for the quiz in more than one language (the shape is in `format.md`). They make the link longer.
- **No pictures or sound.** A link is text only. If the user asks for them, say they are added afterwards in the ProQuiz editor ("Find a free picture" and "Find a song clip").
- **Facts:** only use facts you are sure of, and never reuse the example questions from `format.md`.
- The link opens on the ProQuiz website. Someone who uses the ProQuiz program on a laptop can paste the same link into **Make a quiz > Import** there.
