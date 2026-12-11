// The quiz format explained for an AI that writes a whole quiz on its own (the Claude skill in skill/proquiz/,
// docs/dev/claude-plan.md): formatGuide() is the text of skill/proquiz/format.md and limits() the content of
// skill/proquiz/limits.json. Both files are written by `npm run skill` (scripts/skill-build.mjs) and checked by
// test/skill.test.js, so the rules, the examples and every number come from the code that the game itself uses.
// Pure and without Node modules, so the same text can feed something else later.
import { LEVELS, RULES, quickRules, spellingRules, spellingOnOneLine, EXAMPLE, EXAMPLE_ROUND2, EXAMPLE_QUICK, EXAMPLE_SPELLING, MAX_NAME, MAX_TITLE, MAX_QUESTION, MAX_ANSWER, DIFFICULTIES, valuesFor } from './aiquiz.js';
import {
  MAX_CATEGORIES,
  MAX_QUESTIONS,
  MAX_SECTIONS,
  MAX_SECTION_QUESTIONS,
  MAX_OPTIONS,
  MAX_OPTION,
  MIN_SECONDS,
  MAX_SECONDS,
  DEFAULT_SECONDS,
  QUICK_POINTS,
  QUESTION_TYPES,
  SPELL_TYPES,
  MIN_LETTERS,
  MAX_LETTERS,
  MAX_SPELL_ANSWER,
  MAX_ACCEPT,
  SPELL_SECONDS,
  MIN_ORDER_OPTIONS,
  MAX_DESCRIPTION,
  MAX_LINK_URL,
  MAX_LINK_TEXT,
} from './validate.js';
import { KINDS as SPECIALS } from './crazy.js';
import { LANGUAGES } from './languages.js';
import { FORMAT_VERSION } from './fileformat.js';
import { LINK_VERSION, MAX_SHARE_CHARS, WEBSITE, MEDIA } from './sharelink.js';

// The two options of a true-or-false question, as quickRules() words them for an AI that picks the language itself.
export const TRUE_FALSE = '["True", "False"] (in the quiz\'s language, for example ["Sant", "Usant"] in Norwegian)';
// The lengths quickRules() asks for ("at most 60 characters", "at most 120 characters"): longer texts still play,
// so the skill's script only mentions them (test/skill.test.js checks that the rules still say these numbers).
export const SOFT_OPTION = 60;
export const SOFT_QUICK_QUESTION = 120;
// What a link leaves out besides the MEDIA fields of a question (textOnly() in sharelink.js).
export const DROPPED = ['cover', 'credits'];

// Every number and list the skill's script needs (skill/proquiz/limits.json).
export function limits() {
  return {
    formatVersion: FORMAT_VERSION,
    linkVersion: LINK_VERSION,
    maxShareChars: MAX_SHARE_CHARS,
    website: WEBSITE,
    media: [...MEDIA],
    dropped: [...DROPPED],
    maxTitle: MAX_TITLE,
    maxName: MAX_NAME,
    maxQuestion: MAX_QUESTION,
    maxAnswer: MAX_ANSWER,
    maxDescription: MAX_DESCRIPTION,
    maxLinkUrl: MAX_LINK_URL,
    maxLinkText: MAX_LINK_TEXT,
    maxCategories: MAX_CATEGORIES,
    maxQuestions: MAX_QUESTIONS,
    specials: [...SPECIALS],
    maxSections: MAX_SECTIONS,
    maxSectionQuestions: MAX_SECTION_QUESTIONS,
    maxOptions: MAX_OPTIONS,
    maxOption: MAX_OPTION,
    minSeconds: MIN_SECONDS,
    maxSeconds: MAX_SECONDS,
    quickPoints: [...QUICK_POINTS],
    questionTypes: [...QUESTION_TYPES],
    // The kinds answered by spelling a word, and what their "answer" may be (lib/spelling.js counts the letters).
    spellTypes: [...SPELL_TYPES],
    minLetters: MIN_LETTERS,
    maxLetters: MAX_LETTERS,
    maxSpellAnswer: MAX_SPELL_ANSWER,
    maxAccept: MAX_ACCEPT,
    minOrderOptions: MIN_ORDER_OPTIONS,
    softOption: SOFT_OPTION,
    softQuickQuestion: SOFT_QUICK_QUESTION,
    languages: LANGUAGES.map((l) => l.code),
  };
}

// One question per line keeps an example short (the same tidying as the requests in aiquiz.js).
const boardJson = (x) => JSON.stringify(x, null, 2).replace(/\{\s+("value": \d+),\s+("question": ".*"),\s+("answer": ".*")\s+\}/g, '{ $1, $2, $3 }');
const quickJson = (x) =>
  spellingOnOneLine(JSON.stringify(x, null, 2)).replace(/\{\s+("question": ".*")(,\s+"type": "\w+")?,\s+"options": \[\s+([^\]]*?)\s+\](?:,\s+"answer": (".*"|\[[^\]]*?\]))?\s+\}/g, (_, q, type, opts, a) => {
    const list = (y) => `[${y.trim().split(/,\s+/).join(', ')}]`;
    return `{ ${q}${type ? `, ${type.trim().slice(1).trim()}` : ''}, "options": ${list(opts)}${a ? `, "answer": ${a.startsWith('[') ? list(a.slice(1, -1)) : a}` : ''} }`;
  });
const block = (text) => ['```json', text, '```'];
// A small Quick quiz with one spelling question of each kind next to ordinary ones.
const spellingExample = (lang) => {
  const { title, sections } = EXAMPLE_QUICK[lang];
  const [anagram, gaps, spell] = EXAMPLE_SPELLING[lang];
  return {
    kind: 'quick',
    title,
    lang,
    sections: [
      { name: sections[0].name, questions: [sections[0].questions[0], anagram, gaps] },
      { name: sections[1].name, questions: [sections[1].questions[0], spell] },
    ],
  };
};
const boardExample = (lang) => {
  const base = EXAMPLE[lang];
  return { title: base.title, lang, categories: base.categories, round2: EXAMPLE_ROUND2[lang], final: base.final };
};
const quickExample = (lang) => {
  const { title, sections } = EXAMPLE_QUICK[lang];
  return { kind: 'quick', title, lang, sections };
};

// The text of skill/proquiz/format.md.
export function formatGuide() {
  const values = valuesFor(5);
  const lines = [
    '# The ProQuiz quiz format',
    '',
    '<!-- Generated by `npm run skill` from lib/quizguide.js. Do not edit this file by hand. -->',
    '',
    'A quiz is one JSON object in a file. There are two kinds: a **board quiz** (Jeopardy style: categories of questions worth points, teams buzz in and say the answer out loud) and a **Quick quiz** (multiple choice in sections, every player answers on their phone). Write the quiz, then run `scripts/quiz_link.py` on the file: it checks every rule below and prints the link.',
    '',
    '## Board quiz',
    '',
    ...block(
      [
        '{',
        '  "title": "…",',
        '  "lang": "en",',
        '  "description": "optional: one or two sentences about the quiz",',
        '  "categories": [',
        '    { "name": "…", "questions": [ { "value": 100, "question": "…", "answer": "…" } ] }',
        '  ],',
        '  "round2": { "categories": [ … ] },',
        '  "final": { "category": "…", "question": "…", "answer": "…" }',
        '}',
      ].join('\n'),
    ),
    '',
    `- 1 to ${MAX_CATEGORIES} categories, each with 1 to ${MAX_QUESTIONS} questions. Give every category the same number of questions.`,
    `- "value" is the points, a whole number above 0. With 5 questions in a category the points are ${values.join(', ')}: steps of 100, the ${values[0]} question the easiest in its category and the ${values.at(-1)} question the hardest.`,
    `- "round2" (optional, only when asked for) is a second board, played after the first: new categories in the same shape, with double points (${values.map((v) => v * 2).join(', ')}) and a step harder. No question in round 2 may ask about the same fact, or have the same answer, as a question on the first board.`,
    '- "final" (optional) is one last question in its own category, a little harder than the rest. Teams bet points on it and type their answer.',
    `- "special" on a question (optional, only when the user asks for a special tile on a certain question) is one of ${SPECIALS.map((k) => `"${k}"`).join(', ')}. Leave it out otherwise: the game can place specials by itself.`,
    '',
    'Rules for the questions and answers of a board quiz:',
    '',
    ...RULES,
    '',
    '## Quick quiz',
    '',
    ...block(
      [
        '{',
        '  "kind": "quick",',
        '  "title": "…",',
        '  "lang": "en",',
        '  "description": "optional: one or two sentences about the quiz",',
        '  "sections": [',
        '    {',
        '      "name": "…",',
        '      "questions": [',
        '        { "question": "…", "type": "choice", "options": ["…", "…", "…", "…"], "answer": "…" }',
        '      ]',
        '    }',
        '  ]',
        '}',
      ].join('\n'),
    ),
    '',
    '- `"kind": "quick"` is what makes it a Quick quiz. Never leave it out.',
    `- 1 to ${MAX_SECTIONS} sections, each with 1 to ${MAX_SECTION_QUESTIONS} questions. A section is a named group of questions, like a round in a pub quiz. Within a section, start easy and get a little harder.`,
    `- "seconds" (optional, on a section or on one question) is the time to answer, a whole number from ${MIN_SECONDS} to ${MAX_SECONDS}. Left out, it is ${DEFAULT_SECONDS}.`,
    '- "points" (optional, on a question) is 2000 for a double-points question or 0 for one that gives no points. Leave it out for a normal question.',
    '- The right option is given by its text, as "answer". The script turns it into the form the game stores ("correct": the position of the right option counting from 0, or a list of positions). That stored form is accepted too, and when a question has both, "answer" is the one used.',
    '',
    'Rules for the questions and options of a Quick quiz:',
    '',
    ...quickRules(TRUE_FALSE),
    '',
    '## Spelling questions',
    '',
    '**Only when the user asks for them** (spelling questions, anagrams, missing letters, "type the answer", a spelling quiz). Never add one on your own: without such a request every question of a Quick quiz has options. When asked, these three types may be used next to the others, or for the whole quiz:',
    '',
    ...spellingRules(),
    `- The game mixes the letters and gives a spelling question at least ${SPELL_SECONDS} seconds. Write nothing for that.`,
    '- In a translation, a spelling question is `{ "question", "answer" }`: the word in that language, which is mixed up by itself.',
    '',
    ...block(quickJson(spellingExample('en'))),
    '',
    '## A link at the end',
    '',
    `Only when the user asks for one (a sign-up page, a website, a thank you): \`"endLink": { "url": "https://example.com/sign-up", "text": "Sign up for the next quiz" }\` on the quiz itself, in either kind of quiz. When the game is over, the TV shows it as a QR code and every phone gets a button. "url" must start with https:// or http:// and have no spaces (at most ${MAX_LINK_URL} characters); "text" is optional (at most ${MAX_LINK_TEXT} characters). Never make up an address: use the one the user gave.`,
    '',
    '## Difficulty',
    '',
    ...DIFFICULTIES.map((d) => `- **${d}:** ${LEVELS[d]}`),
    '',
    '## Language and translations',
    '',
    '- "lang" is the language the quiz is written in, as one of these codes:',
    `  ${LANGUAGES.map((l) => `\`${l.code}\` ${l.name}`).join(', ')}.`,
    '- Write the title, the names, the questions, the answers and the options in that language. Norwegian is `no` (bokmål).',
    '- Translations are only for when the user asks for the quiz in more than one language. List the extra languages in "languages" (codes from the list above, never the main one), and put a "translations" object on every thing that has text:',
    '',
    ...block(
      [
        '{',
        '  "title": "Friday quiz",',
        '  "lang": "en",',
        '  "languages": ["no"],',
        '  "translations": { "no": { "title": "Fredagsquiz", "description": "…" } },',
        '  "categories": [',
        '    {',
        '      "name": "Animals",',
        '      "translations": { "no": { "name": "Dyr" } },',
        '      "questions": [',
        '        { "value": 100, "question": "Which animal says moo?", "answer": "A cow", "translations": { "no": { "question": "Hvilket dyr sier mø?", "answer": "En ku" } } }',
        '      ]',
        '    }',
        '  ],',
        '  "final": { "category": "Rivers", "question": "…", "answer": "…", "translations": { "no": { "category": "Elver", "question": "…", "answer": "…" } } }',
        '}',
      ].join('\n'),
    ),
    '',
    '- The quiz itself: `{ "title", "description" }`. A category or a section: `{ "name" }`. A board question: `{ "question", "answer" }`. The final: `{ "category", "question", "answer" }`.',
    '- A Quick question: `{ "question", "options": […] }`, with the translated options in the same order as the question\'s own "options". A spelling question: `{ "question", "answer" }`.',
    '- Every key of a "translations" object must be a code listed in "languages".',
    '',
    '## Limits',
    '',
    'The script refuses a quiz that breaks one of these. Lengths are in characters.',
    '',
    `- Title: at most ${MAX_TITLE}. Description: at most ${MAX_DESCRIPTION}.`,
    `- A category name, a section name and the final's category: at most ${MAX_NAME}.`,
    `- A question: at most ${MAX_QUESTION}. A board answer: at most ${MAX_ANSWER}.`,
    `- A Quick question has 2 to ${MAX_OPTIONS} options (an "order" question at least ${MIN_ORDER_OPTIONS}), each at most ${MAX_OPTION} characters and none empty.`,
    `- A spelling answer ("anagram", "gaps"): ${MIN_LETTERS} to ${MAX_LETTERS} letters. Any spelling answer: at least one letter or digit and at most ${MAX_SPELL_ANSWER} characters. "accept": at most ${MAX_ACCEPT} texts.`,
    `- The script also mentions, without refusing, an option over ${SOFT_OPTION} characters, a Quick question over ${SOFT_QUICK_QUESTION} characters and an answer that is used twice.`,
    `- The whole link holds at most ${MAX_SHARE_CHARS.toLocaleString('en-US')} characters after the #. A quiz that is too big for a link (very many questions, or several translations) is handed over as a file instead: run the script with \`--file\`.`,
    '',
    '## What a link cannot carry',
    '',
    `A link is text only: no pictures and no sound. The script removes ${[...MEDIA, ...DROPPED].map((k) => `"${k}"`).join(', ')} and says so. Pictures and sound clips are added afterwards in the ProQuiz editor.`,
    '',
    '## Examples',
    '',
    'These are smaller than a real quiz, and their questions must not be reused.',
    '',
    'A board quiz with round 2 and a final, in English:',
    '',
    ...block(boardJson(boardExample('en'))),
    '',
    'The same in Norwegian:',
    '',
    ...block(boardJson(boardExample('no'))),
    '',
    'A Quick quiz in English:',
    '',
    ...block(quickJson(quickExample('en'))),
    '',
    'The same in Norwegian:',
    '',
    ...block(quickJson(quickExample('no'))),
    '',
    'Straight double quotes, no comments, no trailing commas and no other fields.',
    '',
  ];
  return lines.join('\n');
}
