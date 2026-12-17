# backend/plans.py
"""Built-in Bible reading plans.

Plans are pure data computed from the 66-book Protestant canon below, so they
need no database rows and no network. Chapters are split into the plan's
number of days as evenly as possible (in reading order).
"""
from functools import lru_cache
from typing import Optional

# (USFX id, name, chapters) in canonical order: 929 OT + 260 NT = 1,189 chapters
BOOKS = [
    ("GEN", "Genesis", 50), ("EXO", "Exodus", 40), ("LEV", "Leviticus", 27), ("NUM", "Numbers", 36),
    ("DEU", "Deuteronomy", 34), ("JOS", "Joshua", 24), ("JDG", "Judges", 21), ("RUT", "Ruth", 4),
    ("1SA", "1 Samuel", 31), ("2SA", "2 Samuel", 24), ("1KI", "1 Kings", 22), ("2KI", "2 Kings", 25),
    ("1CH", "1 Chronicles", 29), ("2CH", "2 Chronicles", 36), ("EZR", "Ezra", 10), ("NEH", "Nehemiah", 13),
    ("EST", "Esther", 10), ("JOB", "Job", 42), ("PSA", "Psalms", 150), ("PRO", "Proverbs", 31),
    ("ECC", "Ecclesiastes", 12), ("SNG", "Song of Solomon", 8), ("ISA", "Isaiah", 66), ("JER", "Jeremiah", 52),
    ("LAM", "Lamentations", 5), ("EZK", "Ezekiel", 48), ("DAN", "Daniel", 12), ("HOS", "Hosea", 14),
    ("JOL", "Joel", 3), ("AMO", "Amos", 9), ("OBA", "Obadiah", 1), ("JON", "Jonah", 4),
    ("MIC", "Micah", 7), ("NAM", "Nahum", 3), ("HAB", "Habakkuk", 3), ("ZEP", "Zephaniah", 3),
    ("HAG", "Haggai", 2), ("ZEC", "Zechariah", 14), ("MAL", "Malachi", 4),
    ("MAT", "Matthew", 28), ("MRK", "Mark", 16), ("LUK", "Luke", 24), ("JHN", "John", 21),
    ("ACT", "Acts", 28), ("ROM", "Romans", 16), ("1CO", "1 Corinthians", 16), ("2CO", "2 Corinthians", 13),
    ("GAL", "Galatians", 6), ("EPH", "Ephesians", 6), ("PHP", "Philippians", 4), ("COL", "Colossians", 4),
    ("1TH", "1 Thessalonians", 5), ("2TH", "2 Thessalonians", 3), ("1TI", "1 Timothy", 6), ("2TI", "2 Timothy", 4),
    ("TIT", "Titus", 3), ("PHM", "Philemon", 1), ("HEB", "Hebrews", 13), ("JAS", "James", 5),
    ("1PE", "1 Peter", 5), ("2PE", "2 Peter", 3), ("1JN", "1 John", 5), ("2JN", "2 John", 1),
    ("3JN", "3 John", 1), ("JUD", "Jude", 1), ("REV", "Revelation", 22),
]
BOOK_NAMES = {b: n for b, n, _ in BOOKS}
_IDS = [b for b, _, _ in BOOKS]
NT_START = _IDS.index("MAT")

PLANS = {
    "gospels-30": {
        "title": "The Gospels in 30 Days",
        "description": "Walk with Jesus through Matthew, Mark, Luke and John: about three chapters a day.",
        "books": ["MAT", "MRK", "LUK", "JHN"], "days": 30, "tag": "Beginner friendly",
    },
    "proverbs-31": {
        "title": "Proverbs in a Month",
        "description": "One chapter of wisdom for each day of the month.",
        "books": ["PRO"], "days": 31, "tag": "5 minutes a day",
    },
    "psalms-30": {
        "title": "Psalms in 30 Days",
        "description": "Pray through all 150 psalms, five a day: songs for every season of the heart.",
        "books": ["PSA"], "days": 30, "tag": "Prayer & worship",
    },
    "acts-letters-40": {
        "title": "Acts & Paul's Letters in 40 Days",
        "description": "See the early church grow, then read the letters written to it, Romans to Philemon.",
        "books": _IDS[_IDS.index("ACT"):_IDS.index("PHM") + 1], "days": 40, "tag": "Church & mission",
    },
    "new-testament-90": {
        "title": "New Testament in 90 Days",
        "description": "All 260 chapters of the New Testament in three months, about three a day.",
        "books": _IDS[NT_START:], "days": 90, "tag": "3 months",
    },
    "bible-in-a-year": {
        "title": "The Bible in a Year",
        "description": "Genesis to Revelation in 365 days: about three to four chapters a day.",
        "books": _IDS, "days": 365, "tag": "The whole story",
    },
}


def plan_ids() -> list:
    return list(PLANS)


def get_plan(plan_id: str) -> Optional[dict]:
    return PLANS.get(plan_id)


@lru_cache(maxsize=None)
def schedule(plan_id: str) -> tuple:
    """Tuple of days; each day is a tuple of (book_id, chapter)."""
    plan = PLANS[plan_id]
    counts = {b: c for b, _, c in BOOKS}
    chapters = [(b, ch) for b in plan["books"] for ch in range(1, counts[b] + 1)]
    days, n = [], plan["days"]
    for d in range(n):
        start = round(d * len(chapters) / n)
        end = round((d + 1) * len(chapters) / n)
        days.append(tuple(chapters[start:end]))
    return tuple(days)


def day_label(readings) -> str:
    """('MAT',1),('MAT',2),('MRK',1) -> 'Matthew 1–2, Mark 1'"""
    parts, i = [], 0
    readings = list(readings)
    while i < len(readings):
        book, first = readings[i]
        last = first
        while i + 1 < len(readings) and readings[i + 1][0] == book and readings[i + 1][1] == last + 1:
            i += 1
            last = readings[i][1]
        parts.append(f"{BOOK_NAMES[book]} {first}" + (f"\u2013{last}" if last > first else ""))
        i += 1
    return ", ".join(parts)


def day_payload(plan_id: str, day: int) -> dict:
    readings = schedule(plan_id)[day - 1]
    return {
        "day": day,
        "label": day_label(readings),
        "readings": [{"book_id": b, "book_name": BOOK_NAMES[b], "chapter": c} for b, c in readings],
    }


def summary(plan_id: str) -> dict:
    plan = PLANS[plan_id]
    sched = schedule(plan_id)
    return {
        "id": plan_id,
        "title": plan["title"],
        "description": plan["description"],
        "tag": plan["tag"],
        "days": plan["days"],
        "chapters": sum(len(d) for d in sched),
    }
