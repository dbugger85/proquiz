#!/usr/bin/env python3
"""Checks a ProQuiz quiz written as JSON and turns it into a link that opens it.

    python3 quiz_link.py quiz.json [--site URL] [--file OUT.proquiz.json] [--open] [--json]
    python3 quiz_link.py -            (reads the quiz from stdin)

The link is <site>/quiz#d1.<data>: the whole quiz, packed, after the # (nothing is sent to or stored on a server).
Exit codes: 0 fine, 1 the quiz has problems (they are listed), 2 bad usage or a file that can't be read.

This is a port of the text rules of validateSet() in ProQuiz's lib/validate.js and of encodeShare() in
lib/sharelink.js. Every number and list comes from limits.json next to this folder (written by `npm run skill`),
and test/skill.test.js in the ProQuiz repo compares this script with the JavaScript. Python 3, standard library only.
"""
import argparse
import base64
import datetime
import json
import re
import sys
import traceback
import unicodedata
import webbrowser
import zlib
from pathlib import Path

LIMITS = json.loads((Path(__file__).resolve().parent.parent / "limits.json").read_text(encoding="utf-8"))

# ----- JavaScript's idea of things (the checks must agree with lib/validate.js) -----

# What String.prototype.trim() removes (not the same set as Python's str.strip()).
JS_SPACE = "\t\n\x0b\x0c\r \xa0                　﻿"


def trim(s):
    return s.strip(JS_SPACE)


def is_text(x):
    """A string that is not only whitespace."""
    return isinstance(x, str) and trim(x) != ""


def js_len(s):
    """The length JavaScript gives a string (UTF-16 units: an emoji counts as 2)."""
    return sum(2 if ord(ch) > 0xFFFF else 1 for ch in s)


def is_int(x):
    """Number.isInteger(): true and false are not numbers, and 1.0 is an integer."""
    if isinstance(x, bool):
        return False
    if isinstance(x, int):
        return abs(x) < 2**1024  # anything bigger is Infinity in JavaScript
    return isinstance(x, float) and x.is_integer()


def same(a, b):
    """a === b for the values JSON has."""
    if isinstance(a, bool) or isinstance(b, bool):
        return isinstance(a, bool) and isinstance(b, bool) and a == b
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return a == b
    return isinstance(a, str) and isinstance(b, str) and a == b


def includes(items, x):
    return any(same(v, x) for v in items)


def get(x, key):
    """x?.key: None (JavaScript's undefined or null) for anything that is not an object with that key."""
    return x.get(key) if isinstance(x, dict) else None


def as_list(x):
    return x if isinstance(x, list) else []


def is_quick(quiz):
    return same(get(quiz, "kind"), "quick")


# ----- spelling questions: the letters of a word (lettersOf() in lib/spelling.js) -----


def letters_of(text):
    """The letters of a text as a list: NFC, upper case, then every letter or digit with the marks that belong to it.

    The same as lettersOf() in lib/spelling.js (/[\\p{L}\\p{N}]\\p{M}*/gu): spaces, hyphens and other signs are left
    out, and nothing is folded (Å is not A).
    """
    if not isinstance(text, str):
        return []
    text = unicodedata.normalize("NFC", unicodedata.normalize("NFC", text).upper())
    out = []
    open_letter = False  # the last character was a letter or digit, or one of its marks
    for ch in text:
        kind = unicodedata.category(ch)[0]
        if kind in "LN":
            out.append(ch)
            open_letter = True
        elif kind == "M" and open_letter:
            out[-1] += ch
        else:
            open_letter = False
    return out


def is_spelling(q):
    return includes(LIMITS["spellTypes"], get(q, "type"))


# ----- strip: what a link cannot carry -----


def strip_media(quiz):
    """Removes pictures, clips, the cover and the credits. Returns how many were removed."""
    if not isinstance(quiz, dict):
        return 0
    removed = 0

    def bare(q):
        nonlocal removed
        if not isinstance(q, dict):
            return
        for key in LIMITS["media"]:
            if key in q:
                if key in ("image", "answerImage", "audio") and q[key]:
                    removed += 1
                del q[key]

    for key in LIMITS["dropped"]:
        if key in quiz:
            if quiz[key]:
                removed += 1
            del quiz[key]
    boards = [quiz.get("categories"), get(quiz.get("round2"), "categories"), quiz.get("sections")]
    for board in boards:
        for cat in as_list(board):
            for q in as_list(get(cat, "questions")):
                bare(q)
    bare(quiz.get("final"))
    return removed


# ----- convert: a Quick question written with "answer" (the option's text) into the stored form -----


def answer_text(x):
    """An answer as text: a string, or a number written without quotes (an option like "8"). None for anything else."""
    if isinstance(x, str):
        return x
    if is_int(x):
        return str(int(x))
    if isinstance(x, float) and x == x and abs(x) != float("inf"):
        return repr(x)
    return None


def convert_quick(quiz, problems):
    """"answer" becomes "correct", "any" becomes a pick-one question, "multi" always gets a list.

    A spelling question ("anagram", "gaps", "spell") keeps its "answer": it is the word to spell.
    """
    for c, sec in enumerate(as_list(quiz.get("sections"))):
        for i, q in enumerate(as_list(get(sec, "questions"))):
            if not isinstance(q, dict):
                continue
            kind = q.get("type")
            if is_spelling(q):
                # A word to spell: "answer" is the word itself and stays. It has no options and no marks.
                q.pop("options", None)
                q.pop("correct", None)
                continue
            if same(kind, "any") or same(kind, "choice"):
                del q["type"]  # both are a pick-one question, which the file stores without a type
            options = as_list(q.get("options"))
            norm = lambda x: trim(x).lower() if isinstance(x, str) else None
            texts = [norm(o) for o in options]
            if same(kind, "order"):
                # The options are the answer. A list of all of them as "answer" is the right order.
                given = q.get("answer")
                if isinstance(given, list) and len(given) == len(options) and options:
                    keys = [norm(answer_text(a)) for a in given]
                    by = [texts.index(k) if k is not None and k in texts else -1 for k in keys]
                    if -1 not in by and len(set(by)) == len(options):
                        q["options"] = [options[n] for n in by]
                q.pop("answer", None)
                q.pop("correct", None)
                continue
            if q.get("answer") is not None and options:
                given = q.pop("answer")
                q.pop("correct", None)  # "answer" wins
                wanted = given if isinstance(given, list) else [given]
                found, missing = [], []
                for a in wanted:
                    key = norm(answer_text(a))
                    if key is not None and key != "" and key in texts:
                        found.append(texts.index(key))
                    else:
                        missing.append(a)
                for a in missing:
                    problems.append({"code": "answer-not-option", "c": c, "i": i, "answer": a if isinstance(a, str) else json.dumps(a, ensure_ascii=True)})
                if missing:
                    q["_unmatched"] = True  # taken away again in process(): no second problem for the same thing
                right = sorted(set(found))
                if right:
                    q["correct"] = right[0] if len(right) == 1 and not same(kind, "multi") else right
            else:
                q.pop("answer", None)
                if same(kind, "multi") and is_int(q.get("correct")):
                    q["correct"] = [q["correct"]]


# ----- check: the text rules of validateSet() in lib/validate.js, with the same codes -----


def validate(quiz):
    problems = []

    def add(code, c=None, i=None, r=None):
        p = {"code": code}
        if c is not None:
            p["c"] = c
        if i is not None:
            p["i"] = i
        if r:
            p["r"] = r
        problems.append(p)

    if quiz is None or isinstance(quiz, (str, int, float, bool)):
        return [{"code": "not-a-set"}]
    if not is_text(get(quiz, "title")):
        add("no-title")
    description = get(quiz, "description")
    if description is not None and not (isinstance(description, str) and js_len(description) <= LIMITS["maxDescription"]):
        add("bad-description")
    if not end_link_ok(get(quiz, "endLink")):
        add("bad-end-link")
    if is_quick(quiz):
        check_quick(get(quiz, "sections"), add)
        return problems
    if not check_board(get(quiz, "categories"), add):
        return problems
    round2 = get(quiz, "round2")
    if round2 is not None:
        check_board(get(round2, "categories"), lambda code, c=None, i=None: add(code, c, i, 2))
    final = get(quiz, "final")
    if final is not None:
        if not is_text(get(final, "category")):
            add("no-final-category")
        if not is_text(get(final, "question")):
            add("no-final-question")
        if not is_text(get(final, "answer")):
            add("no-final-answer")
    return problems


# The address of the "link at the end": LINK_URL in lib/validate.js, character for character.
LINK_URL = re.compile(
    "[Hh][Tt][Tt][Pp][Ss]?://[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::[0-9]{1,5})?"
    "(?:[/?#][^\\u0000-\\u0020\\u007f-\\u00a0\\u2028\\u2029<>\"\\\\^`{|}]*)?"
)


def end_link_ok(x):
    """endLinkOk() in lib/validate.js: nothing, or { url, text? } with a web address and a short text."""
    if x is None:
        return True
    if not isinstance(x, dict):
        return False
    url = x.get("url")
    if not (isinstance(url, str) and js_len(url) <= LIMITS["maxLinkUrl"] and LINK_URL.fullmatch(url)):
        return False
    text = x.get("text")
    return text is None or (isinstance(text, str) and js_len(text) <= LIMITS["maxLinkText"])


def check_board(categories, add):
    if not isinstance(categories, list) or len(categories) == 0:
        add("no-categories")
        return False
    if len(categories) > LIMITS["maxCategories"]:
        add("too-many-categories")
    for c, cat in enumerate(categories):
        if not is_text(get(cat, "name")):
            add("no-category-name", c)
        questions = get(cat, "questions")
        if not isinstance(questions, list) or len(questions) == 0:
            add("no-questions", c)
            continue
        if len(questions) > LIMITS["maxQuestions"]:
            add("too-many-questions", c)
        for i, q in enumerate(questions):
            value = get(q, "value")
            if not is_int(value) or value <= 0:
                add("bad-value", c, i)
            if not is_text(get(q, "question")):
                add("no-question", c, i)
            if not is_text(get(q, "answer")):
                add("no-answer", c, i)
            special = get(q, "special")
            if special is not None and not same(special, "") and not includes(LIMITS["specials"], special):
                add("bad-special", c, i)
    return True


def check_quick(sections, add):
    def seconds_ok(x):
        return x is None or (is_int(x) and LIMITS["minSeconds"] <= x <= LIMITS["maxSeconds"])

    if not isinstance(sections, list) or len(sections) == 0:
        add("no-sections")
        return
    if len(sections) > LIMITS["maxSections"]:
        add("too-many-sections")
    for c, sec in enumerate(sections):
        if not is_text(get(sec, "name")):
            add("no-section-name", c)
        if not seconds_ok(get(sec, "seconds")):
            add("bad-seconds", c)
        questions = get(sec, "questions")
        if not isinstance(questions, list) or len(questions) == 0:
            add("no-questions", c)
            continue
        if len(questions) > LIMITS["maxSectionQuestions"]:
            add("too-many-section-questions", c)
        for i, q in enumerate(questions):
            if not is_text(get(q, "question")):
                add("no-question", c, i)
            options = as_list(get(q, "options"))
            kind = get(q, "type")
            if kind is None or same(kind, ""):
                kind = "choice"
            if is_spelling(q):
                # A word to spell: no options and no marks ("accept" is tidied by ProQuiz, never reported).
                word = get(q, "answer")
                if not is_text(word):
                    add("no-answer", c, i)
                else:
                    letters = letters_of(word)
                    counted = not same(kind, "spell")  # shown as tiles: enough to be a puzzle, few enough to fit
                    if (
                        len(letters) == 0
                        or js_len(word) > LIMITS["maxSpellAnswer"]
                        or (counted and not LIMITS["minLetters"] <= len(letters) <= LIMITS["maxLetters"])
                        or (same(kind, "anagram") and len(set(letters)) < 2)
                    ):
                        add("bad-letters", c, i)
            else:
                check_options(q, kind, options, add, c, i)
            if not seconds_ok(get(q, "seconds")):
                add("bad-seconds", c, i)
            points = get(q, "points")
            if points is not None and not includes(LIMITS["quickPoints"], points):
                add("bad-points", c, i)


def check_options(q, kind, options, add, c, i):
    """A question with options: checkOptions() in lib/validate.js."""
    if len(options) < 2 or len(options) > LIMITS["maxOptions"] or not all(is_text(o) for o in options):
        add("bad-options", c, i)
    if not includes(LIMITS["questionTypes"], kind):
        add("bad-type", c, i)
    if same(kind, "order"):
        if len(options) < LIMITS["minOrderOptions"]:
            add("order-options", c, i)
    else:
        correct = get(q, "correct")
        marked = correct if isinstance(correct, list) else [correct]
        in_range = lambda n: is_int(n) and 0 <= n < len(options)
        if len(marked) == 0 or not all(in_range(n) for n in marked) or len(set(marked)) != len(marked):
            add("bad-correct", c, i)
        elif same(kind, "choice") and len(options) >= 2 and len(marked) >= len(options):
            add("all-correct", c, i)


# ----- stricter extras: what ProQuiz would cut or drop without a word -----


def boards_of(quiz):
    """[(round or None, categories)] of a board quiz, [(None, sections)] of a Quick quiz."""
    if is_quick(quiz):
        return [(None, as_list(get(quiz, "sections")))]
    return [(None, as_list(get(quiz, "categories"))), (2, as_list(get(get(quiz, "round2"), "categories")))]


def place(c=None, i=None, r=None):
    out = {}
    if c is not None:
        out["c"] = c
    if i is not None:
        out["i"] = i
    if r:
        out["r"] = r
    return out


def check_lengths(quiz, problems):
    def too_long(x, max_len, field, **where):
        if isinstance(x, str) and js_len(trim(x)) > max_len:
            problems.append({"code": "too-long", "field": field, "max": max_len, **place(**where)})

    quick = is_quick(quiz)
    too_long(get(quiz, "title"), LIMITS["maxTitle"], "title")
    for r, cats in boards_of(quiz):
        for c, cat in enumerate(cats):
            too_long(get(cat, "name"), LIMITS["maxName"], "name", c=c, r=r)
            for i, q in enumerate(as_list(get(cat, "questions"))):
                too_long(get(q, "question"), LIMITS["maxQuestion"], "question", c=c, i=i, r=r)
                if quick:
                    for o in as_list(get(q, "options")):
                        if isinstance(o, str) and js_len(trim(o)) > LIMITS["maxOption"]:
                            too_long(o, LIMITS["maxOption"], "option", c=c, i=i)
                            break
                else:
                    too_long(get(q, "answer"), LIMITS["maxAnswer"], "answer", c=c, i=i, r=r)
    final = None if quick else get(quiz, "final")
    too_long(get(final, "category"), LIMITS["maxName"], "final-category")
    too_long(get(final, "question"), LIMITS["maxQuestion"], "final-question")
    too_long(get(final, "answer"), LIMITS["maxAnswer"], "final-answer")


def check_languages(quiz, problems):
    codes = LIMITS["languages"]

    def unknown(lang, field, **where):
        problems.append({"code": "unknown-language", "field": field, "lang": lang if isinstance(lang, str) else json.dumps(lang, ensure_ascii=True), **place(**where)})

    main = get(quiz, "lang")
    if main is not None and not includes(codes, main):
        unknown(main, "lang")
    languages = get(quiz, "languages")
    declared = []
    if languages is not None:
        if not isinstance(languages, list):
            unknown(languages, "languages")
        for code in as_list(languages):
            if includes(codes, code):
                declared.append(code)
            else:
                unknown(code, "languages")

    def item(x, **where):
        tr = get(x, "translations")
        if tr is None:
            return
        if not isinstance(tr, dict):
            unknown(tr, "translations", **where)
            return
        for key in tr:
            if key not in declared:
                unknown(key, "translations", **where)

    item(quiz)
    for r, cats in boards_of(quiz):
        for c, cat in enumerate(cats):
            item(cat, c=c, r=r)
            for i, q in enumerate(as_list(get(cat, "questions"))):
                item(q, c=c, i=i, r=r)
    if not is_quick(quiz):
        item(get(quiz, "final"))


def right_indices(q):
    """The right options of a stored Quick question (rightSet() in lib/validate.js)."""
    correct = get(q, "correct")
    marked = correct if isinstance(correct, list) else [] if correct is None else [correct]
    return sorted({int(n) for n in marked if is_int(n)})


def make_notes(quiz, notes):
    """Things worth a look that never stop a link."""
    seen = {}

    def answer(text):
        if not isinstance(text, str):
            return
        key = re.sub(r"^(the|a|an|en|et|ei)\s+", "", trim(text).lower())
        if key:
            seen.setdefault(key, []).append(trim(text))

    if is_quick(quiz):
        for c, sec in enumerate(as_list(get(quiz, "sections"))):
            for i, q in enumerate(as_list(get(sec, "questions"))):
                options = as_list(get(q, "options"))
                if any(isinstance(o, str) and js_len(trim(o)) > LIMITS["softOption"] for o in options):
                    notes.append({"code": "long-option", "c": c, "i": i, "max": LIMITS["softOption"]})
                question = get(q, "question")
                if isinstance(question, str) and js_len(trim(question)) > LIMITS["softQuickQuestion"]:
                    notes.append({"code": "long-question", "c": c, "i": i, "max": LIMITS["softQuickQuestion"]})
                if is_spelling(q):
                    answer(get(q, "answer"))
                elif len(options) > 2 and not same(get(q, "type"), "order"):
                    for n in right_indices(q):
                        if n < len(options):
                            answer(options[n])
    else:
        for _, cats in boards_of(quiz):
            for cat in cats:
                for q in as_list(get(cat, "questions")):
                    answer(get(q, "answer"))
        answer(get(get(quiz, "final"), "answer"))
    for same_ones in seen.values():
        if len(same_ones) > 1:
            notes.append({"code": "same-answer", "answer": same_ones[0], "times": len(same_ones)})


# ----- encode -----


def quiz_json(quiz):
    return json.dumps({"proquiz": LIMITS["formatVersion"], "set": quiz}, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def encode(quiz, site):
    """(link, characters after the #)."""
    raw = quiz_json(quiz).encode("utf-8")
    packer = zlib.compressobj(9, zlib.DEFLATED, -15)  # deflate-raw, as the browser's CompressionStream makes it
    packed = packer.compress(raw) + packer.flush()
    data = base64.urlsafe_b64encode(packed).rstrip(b"=").decode("ascii")
    fragment = "d%d.%s" % (LIMITS["linkVersion"], data)
    return "%s/quiz#%s" % (site.rstrip("/"), fragment), len(fragment)


# ----- the whole way: read, strip, convert, check, encode -----


class NotJson(Exception):
    pass


def parse(text):
    def no_constant(name):
        raise ValueError("not a JSON number: " + name)

    try:
        return json.loads(text.lstrip("﻿"), parse_constant=no_constant)
    except (ValueError, RecursionError) as err:
        raise NotJson(str(err))


def process(data, site=None, to_file=False):
    """`data` is the parsed JSON. Returns { ok, problems, notes, set, link, chars }."""
    site = site or LIMITS["website"]
    problems, notes = [], []
    quiz = data
    if isinstance(data, dict) and "proquiz" in data and "set" in data:
        quiz = data["set"]  # a .proquiz.json export

    try:
        json.dumps(quiz, ensure_ascii=False, allow_nan=False).encode("utf-8")
    except (UnicodeEncodeError, ValueError):
        problems.append({"code": "bad-text"})

    removed = strip_media(quiz)
    if removed:
        notes.append({"code": "media-removed", "count": removed})
    unmatched = set()
    if isinstance(quiz, dict):
        if is_quick(quiz):
            convert_quick(quiz, problems)
            for c, sec in enumerate(as_list(quiz.get("sections"))):
                for i, q in enumerate(as_list(get(sec, "questions"))):
                    if isinstance(q, dict) and q.pop("_unmatched", None):
                        unmatched.add((c, i))
        if "v" not in quiz:
            quiz["v"] = 1
    # A question whose "answer" matched no option has that problem already, not "no right answer" as well.
    problems += [p for p in validate(quiz) if not (p["code"] == "bad-correct" and (p.get("c"), p.get("i")) in unmatched)]
    if isinstance(quiz, (dict, list)):
        check_lengths(quiz, problems)
        check_languages(quiz, problems)
        make_notes(quiz, notes)

    link, chars = None, None
    if not problems:
        link, chars = encode(quiz, site)
        if chars > LIMITS["maxShareChars"]:
            too_big = {"code": "share-too-big", "chars": chars, "max": LIMITS["maxShareChars"]}
            (notes if to_file else problems).append(too_big)
            link = None
    return {"ok": not problems, "problems": problems, "notes": notes, "set": quiz, "link": link, "chars": chars}


def process_text(text, **options):
    try:
        data = parse(text)
    except NotJson as err:
        return {"ok": False, "problems": [{"code": "not-json", "detail": str(err)}], "notes": [], "set": None, "link": None, "chars": None}
    return process(data, **options)


# ----- words -----


def where(p, quick):
    if "c" not in p:
        return ""
    out = "Section %d" % (p["c"] + 1) if quick else ("Round 2, category %d" if p.get("r") == 2 else "Category %d") % (p["c"] + 1)
    if "i" in p:
        out += ", question %d" % (p["i"] + 1)
    return out + ": "


FIELDS = {
    "title": "the title",
    "name": "the name",
    "question": "the question",
    "answer": "the answer",
    "option": "an option",
    "final-category": "the final's category",
    "final-question": "the final's question",
    "final-answer": "the final's answer",
}


def sentence(p, quick=False):
    L = LIMITS
    code = p["code"]
    words = {
        "not-json": "The file is not valid JSON (%s)" % p.get("detail", ""),
        "bad-text": "A text has a broken character (half an emoji, or a number that is not a real number). Write that text again",
        "not-a-set": "This is not a quiz. Write one JSON object with a title and categories (or sections)",
        "no-title": 'The quiz needs a "title"',
        "bad-description": '"description" must be a text of at most %d characters' % L["maxDescription"],
        "bad-end-link": '"endLink" must be { "url": a web address that starts with https:// or http:// (at most %d characters, no spaces), "text": optional, at most %d characters }, or left out' % (L["maxLinkUrl"], L["maxLinkText"]),
        "no-categories": 'A board quiz needs "categories" with at least one category. (For a Quick quiz, write "kind": "quick" and "sections")',
        "too-many-categories": "a board has at most %d categories" % L["maxCategories"],
        "no-category-name": 'the category needs a "name"',
        "no-questions": 'it needs "questions" with at least one question',
        "too-many-questions": "a category has at most %d questions" % L["maxQuestions"],
        "bad-value": '"value" must be a whole number above 0 (100, 200, …)',
        "no-question": 'the "question" text is missing',
        "no-answer": 'the "answer" text is missing' + (" (the word to spell, as a text in quotes)" if quick else ""),
        "bad-special": '"special" must be one of %s, or left out' % ", ".join(L["specials"]),
        "no-final-category": 'The final needs a "category"',
        "no-final-question": 'The final needs a "question"',
        "no-final-answer": 'The final needs an "answer"',
        "no-sections": 'A Quick quiz needs "sections" with at least one section',
        "too-many-sections": "A Quick quiz has at most %d sections" % L["maxSections"],
        "no-section-name": 'the section needs a "name"',
        "bad-seconds": '"seconds" must be a whole number from %d to %d, or left out' % (L["minSeconds"], L["maxSeconds"]),
        "too-many-section-questions": "a section has at most %d questions" % L["maxSectionQuestions"],
        "bad-options": '"options" must be 2 to %d texts, none of them empty' % L["maxOptions"],
        "bad-type": '"type" must be "choice", "multi", "order" or "any" (or, for a spelling question, "anagram", "gaps" or "spell")',
        "bad-letters": 'the "answer" of a spelling question cannot be used: an "anagram" or "gaps" answer needs %d to %d letters (an anagram at least two different ones), and any spelling answer needs a letter or a digit and is at most %d characters'
        % (L["minLetters"], L["maxLetters"], L["maxSpellAnswer"]),
        "order-options": 'an "order" question needs at least %d options' % L["minOrderOptions"],
        "bad-correct": 'no right option is marked. Give "answer": the right option, copied exactly from "options" (a list of them for "multi" and "any")',
        "all-correct": 'every option is marked right, so nobody could be wrong. Use "multi", or make some options wrong',
        "bad-points": '"points" must be 2000 (double), 0 (none) or left out',
        "too-long": "%s is longer than %s characters" % (FIELDS.get(p.get("field"), "a text"), p.get("max")),
        "unknown-language": {
            "lang": '"lang" is %s, which is not one of ProQuiz\'s language codes (see format.md)' % json.dumps(p.get("lang"), ensure_ascii=False),
            "languages": '"languages" has %s, which is not one of ProQuiz\'s language codes (see format.md)' % json.dumps(p.get("lang"), ensure_ascii=False),
            "translations": '"translations" has %s, which is not listed in the quiz\'s "languages"' % json.dumps(p.get("lang"), ensure_ascii=False),
        }.get(p.get("field"), "unknown language"),
        "answer-not-option": 'the answer %s is not one of the options. Copy it exactly from "options"' % json.dumps(p.get("answer"), ensure_ascii=False),
        "share-too-big": "The quiz is too big for a link (%s characters, and a link holds %s). Cut some questions or translations, or run again with --file OUT.proquiz.json and hand over that file"
        % (p.get("chars"), L["maxShareChars"]),
        # notes
        "media-removed": "Removed %s picture, sound or credit field(s): a link is text only. Pictures and sound are added in the ProQuiz editor" % p.get("count"),
        "long-option": "an option is longer than %s characters. It works, but shorter reads better on a phone" % p.get("max"),
        "long-question": "the question is longer than %s characters. It works, but players get little time to read it" % p.get("max"),
        "same-answer": "The answer %s is used %s times" % (json.dumps(p.get("answer"), ensure_ascii=False), p.get("times")),
    }
    text = words.get(code, code)
    lead = where(p, quick)
    return lead + text if lead else text[:1].upper() + text[1:]


def summary_lines(quiz):
    """A short summary, and the right answer of every Quick question (to catch a wrong mark)."""
    count = lambda cats: sum(len(as_list(get(c, "questions"))) for c in cats)
    lang = get(quiz, "lang") or "not set"
    extra = [c for c in as_list(get(quiz, "languages")) if isinstance(c, str)]
    langs = "language %s" % lang + (", also in %s" % ", ".join(extra) if extra else "")
    if is_quick(quiz):
        sections = as_list(quiz.get("sections"))
        lines = ['"%s": a Quick quiz with %d section(s) and %d question(s), %s' % (quiz.get("title"), len(sections), count(sections), langs), "", "Right answers (check each one):"]
        for c, sec in enumerate(sections):
            for i, q in enumerate(as_list(get(sec, "questions"))):
                options = as_list(get(q, "options"))
                kind = get(q, "type")
                if is_spelling(q):
                    how = {"anagram": "anagram: the letters mixed up", "gaps": "missing letters", "spell": "typed"}.get(kind, kind)
                    also = [a for a in as_list(get(q, "accept")) if is_text(a)]
                    answer = "%s (%s, %d letters)" % (get(q, "answer"), how, len(letters_of(get(q, "answer"))))
                    if also:
                        answer += ", also counts: " + " / ".join(also)
                elif same(kind, "order"):
                    answer = "in this order: " + " > ".join(str(o) for o in options)
                else:
                    right = [str(options[n]) for n in right_indices(q) if n < len(options)]
                    joiner = " + " if same(kind, "multi") else " / "
                    answer = joiner.join(right) + (" (all of them)" if same(kind, "multi") else " (any one counts)" if len(right) > 1 else "")
                lines.append("  %d.%d %s -> %s" % (c + 1, i + 1, get(q, "question"), answer))
        return lines
    cats = as_list(quiz.get("categories"))
    cats2 = as_list(get(quiz.get("round2"), "categories"))
    parts = ["%d categories and %d questions" % (len(cats), count(cats))]
    if cats2:
        parts.append("a round 2 with %d categories and %d questions" % (len(cats2), count(cats2)))
    if quiz.get("final") is not None:
        parts.append("a final")
    return ['"%s": a board quiz with %s, %s' % (quiz.get("title"), ", ".join(parts), langs)]


def report(result, out=sys.stdout):
    quiz = result["set"]
    quick = is_quick(quiz)
    if not result["ok"]:
        print("The quiz has %d problem(s). Fix the JSON and run again:" % len(result["problems"]), file=out)
        for p in result["problems"]:
            print("- " + sentence(p, quick), file=out)
        return
    for line in summary_lines(quiz):
        print(line, file=out)
    if result["notes"]:
        print("", file=out)
        print("Worth a look:", file=out)
        for n in result["notes"]:
            print("- " + sentence(n, quick), file=out)
    print("", file=out)
    if result.get("file"):
        print("Wrote the quiz to %s (in ProQuiz: Make a quiz > Import)" % result["file"], file=out)
    if result["link"]:
        print("The link (%d characters). Copy it exactly, character for character:" % len(result["link"]), file=out)
        print("", file=out)
        print(result["link"], file=out)
    elif not result.get("file"):
        print("No link was made.", file=out)


def dump(x):
    try:
        return json.dumps(x, ensure_ascii=True, allow_nan=False)
    except ValueError:
        return json.dumps({**x, "set": None}, ensure_ascii=True, allow_nan=False)


def run_cases(path):
    """The test's batch mode: a JSON list of { name, quiz } or { name, text } in, a JSON list of results out."""
    cases = json.loads(Path(path).read_text(encoding="utf-8"))
    out = []
    for case in cases:
        try:
            options = {"site": case.get("site"), "to_file": bool(case.get("file"))}
            result = process_text(case["text"], **options) if "text" in case else process(case.get("quiz"), **options)
            if case.get("brief"):
                result = {"ok": result["ok"], "problems": result["problems"]}
        except Exception:  # the test fails on any of these
            result = {"crash": traceback.format_exc()}
        result["name"] = case.get("name")
        out.append(json.loads(dump(result)))
    sys.stdout.write(json.dumps(out, ensure_ascii=True))


def main(argv=None):
    ap = argparse.ArgumentParser(description="Checks a ProQuiz quiz (JSON) and prints the link that opens it.")
    ap.add_argument("quiz", nargs="?", help="the quiz as a JSON file, or - to read it from stdin")
    ap.add_argument("--site", help="the ProQuiz website the link opens on (default: %s)" % LIMITS["website"])
    ap.add_argument("--file", metavar="OUT.proquiz.json", help="also write the quiz as a file for the editor's Import (for a quiz too big for a link)")
    ap.add_argument("--open", action="store_true", help="open the link in the browser")
    ap.add_argument("--json", action="store_true", help="print the result as JSON")
    ap.add_argument("--cases", metavar="FILE", help=argparse.SUPPRESS)
    args = ap.parse_args(argv)
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="backslashreplace")
        except (AttributeError, ValueError):
            pass

    if args.cases:
        run_cases(args.cases)
        return 0
    if not args.quiz:
        ap.error("give the quiz file (or - for stdin)")
    try:
        raw = sys.stdin.buffer.read() if args.quiz == "-" else Path(args.quiz).read_bytes()
    except OSError as err:
        print("Can't read %s: %s" % (args.quiz, err), file=sys.stderr)
        return 2
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError as err:
        result = {"ok": False, "problems": [{"code": "not-json", "detail": "not UTF-8 text: %s" % err}], "notes": [], "set": None, "link": None, "chars": None}
    else:
        result = process_text(text, site=args.site, to_file=bool(args.file))

    if result["ok"] and args.file:
        package = {"proquiz": LIMITS["formatVersion"], "app": None, "exported": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z"), "set": result["set"]}
        try:
            Path(args.file).write_text(json.dumps(package, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        except OSError as err:
            print("Can't write %s: %s" % (args.file, err), file=sys.stderr)
            return 2
        result["file"] = args.file
    if args.json:
        print(dump(result))
    else:
        report(result)
    if result["ok"] and args.open and result["link"]:
        webbrowser.open(result["link"])
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
