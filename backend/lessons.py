# backend/lessons.py
"""Chapter lessons: study lessons drawn from one chapter, connected to the rest
of Scripture.

How a lesson is built (always grounded in real data, never invented):
1. The chapter is split into its sections (the translation's own headings;
   chapters without headings are split into even passages).
2. For each section, the most-voted cross references (OpenBible.info, via
   helloao) that point *outside* the chapter are chosen, spread across books,
   and their actual verse text is fetched.
3. With GROQ_API_KEY set, an AI writes the lesson text (summary, explanation,
   application, question, prayer). It may only cite the cross references it
   was given: any other reference is dropped. Without a key, or if the AI call
   fails, a "study" lesson is built from the same headings and references.

Lessons are saved as drafts; the reader reviews them and accepts or discards.
"""
import asyncio
import json
import logging
from typing import Optional

import httpx

import bible
from config import settings

logger = logging.getLogger("christlike.lessons")

MAX_SECTIONS = 5
REFS_PER_SECTION = 4
MAX_REFS_PER_BOOK = 2      # spread connections across different books
MAX_REF_VERSES = 3         # quote at most 3 verses of a connected passage
PASSAGE_SIZE = 8           # verses per passage when a chapter has no headings

QUESTION_TEMPLATES = [
    "What does {ref} show you about who God is?",
    "How do {conn} and {ref} help explain each other?",
    "What is one way you can live out {ref} this week?",
    "Which word or phrase in {ref} stands out to you, and why?",
    "Where in your life do you need the truth of {ref} right now?",
]


def _ref_label(book_name: str, chapter: int, start: int, end: int) -> str:
    return f"{book_name} {chapter}:{start}" + (f"\u2013{end}" if end > start else "")


def _plan_sections(sections: list, verses: list) -> list:
    """Normalise to 1..MAX_SECTIONS passages."""
    last_verse = verses[-1]["verse"]
    if len(sections) <= 1:
        # No headings: split into roughly even passages.
        count = min(MAX_SECTIONS, max(1, round(last_verse / PASSAGE_SIZE)))
        size = -(-last_verse // count)  # ceil
        return [
            {"headings": [], "verse_start": s, "verse_end": min(last_verse, s + size - 1)}
            for s in range(1, last_verse + 1, size)
        ]
    planned = [{"headings": [s["heading"]] if s["heading"] else [], "verse_start": s["verse_start"], "verse_end": s["verse_end"]} for s in sections]
    # Too many headings: merge the two smallest neighbours until it fits.
    while len(planned) > MAX_SECTIONS:
        sizes = [
            (planned[i]["verse_end"] - planned[i]["verse_start"]) + (planned[i + 1]["verse_end"] - planned[i + 1]["verse_start"])
            for i in range(len(planned) - 1)
        ]
        i = sizes.index(min(sizes))
        a, b = planned[i], planned.pop(i + 1)
        a["verse_end"] = b["verse_end"]
        a["headings"] += b["headings"]
    return planned


async def _passage_text(translation: str, book_id: str, chapter: int, start: int, end: int) -> Optional[str]:
    try:
        verses = await bible.get_chapter(translation, book_id, chapter)
    except Exception:
        return None
    end = min(end, start + MAX_REF_VERSES - 1)
    parts = [v["text"] for v in verses if start <= v["verse"] <= end]
    return " ".join(parts) if parts else None


async def build_plan(translation: str, book_id: str, chapter: int) -> dict:
    """Gather everything a lesson may use: passages, key verses, connections."""
    books = await bible.get_books(translation)
    names = {b["bookid"]: b["name"] for b in books}
    book_name = names.get(book_id, book_id)
    data = await bible.get_chapter_data(translation, book_id, chapter)
    verses = data["verses"]
    text_by_verse = {v["verse"]: v["text"] for v in verses}
    try:
        xrefs = await bible.get_cross_references(book_id, chapter)
    except Exception as exc:  # lessons still work without connections
        logger.warning("xref_unavailable", extra={"error": str(exc)})
        xrefs = {}

    plan = []
    for sec in _plan_sections(data["sections"], verses):
        start, end = sec["verse_start"], sec["verse_end"]
        # key verse = the verse the rest of Scripture points back to most
        scored = {v: sum(r["score"] for r in xrefs.get(v, [])) for v in range(start, end + 1)}
        key_verse = max(scored, key=lambda v: (scored[v], -v)) if any(scored.values()) else start

        candidates, seen, per_book = [], set(), {}
        pool = sorted(
            ((v, r) for v in range(start, end + 1) for r in xrefs.get(v, [])),
            key=lambda vr: vr[1]["score"], reverse=True,
        )
        for from_verse, r in pool:
            if r["book"] == book_id and r["chapter"] == chapter:
                continue  # we want connections to the *rest* of the Bible
            ident = (r["book"], r["chapter"], r["verse"])
            if ident in seen or per_book.get(r["book"], 0) >= MAX_REFS_PER_BOOK:
                continue
            if r["book"] not in names:
                continue
            seen.add(ident)
            per_book[r["book"]] = per_book.get(r["book"], 0) + 1
            candidates.append({**r, "from_verse": from_verse})
            if len(candidates) >= REFS_PER_SECTION:
                break

        plan.append({
            "headings": sec["headings"],
            "verse_start": start,
            "verse_end": end,
            "key_verse": key_verse,
            "key_verse_text": text_by_verse.get(key_verse, ""),
            "candidates": candidates,
        })

    # Fetch the text of every connected passage (chapters are cached).
    flat = [c for sec in plan for c in sec["candidates"]]
    texts = await asyncio.gather(*[
        _passage_text(translation, c["book"], c["chapter"], c["verse"], c["end_verse"]) for c in flat
    ])
    n = 0
    for sec in plan:
        kept = []
        for c in sec["candidates"]:
            text = texts[n]
            n += 1
            if not text:
                continue
            shown_end = min(c["end_verse"], c["verse"] + MAX_REF_VERSES - 1)
            kept.append({
                "id": f"C{n}",
                "book_id": c["book"],
                "book_name": names[c["book"]],
                "chapter": c["chapter"],
                "verse_start": c["verse"],
                "verse_end": shown_end,
                "reference": _ref_label(names[c["book"]], c["chapter"], c["verse"], shown_end),
                "text": text,
                "score": c["score"],
                "from_verse": c["from_verse"],
                "why": None,
            })
        sec["candidates"] = kept

    return {"book_name": book_name, "verses": verses, "sections": plan}


def _study_lesson(book_name: str, chapter: int, sec: dict, index: int) -> dict:
    ref = _ref_label(book_name, chapter, sec["verse_start"], sec["verse_end"])
    key_ref = f"{book_name} {chapter}:{sec['key_verse']}"
    conns = [dict(c) for c in sec["candidates"]]  # the card already shows "from v. N"
    question = QUESTION_TEMPLATES[index % len(QUESTION_TEMPLATES)].format(
        ref=key_ref if index % 2 == 0 else ref,
        conn=conns[0]["reference"] if conns else "the rest of Scripture",
    )
    explanation = (
        f"Read {ref} slowly, then read the connected passages below. They are the places "
        f"Bible readers most often link to this passage, so they show how the rest of "
        f"Scripture echoes, explains or fulfils it."
        if conns else f"Read {ref} slowly and note what it says about God, about people, and about how to respond."
    )
    return {
        "title": " \u00b7 ".join(sec["headings"]) or ref,
        "verse_start": sec["verse_start"],
        "verse_end": sec["verse_end"],
        "key_verse": sec["key_verse"],
        "key_verse_text": sec["key_verse_text"],
        "summary": None,
        "explanation": explanation,
        "application": None,
        "reflection_question": question,
        "prayer": None,
        "connections": conns,
        "source": "study",
    }


def _clip(value, limit: int) -> Optional[str]:
    if not isinstance(value, str):
        return None
    value = value.strip()
    return value[:limit] if value else None


async def _ai_lessons(translation: str, chapter: int, plan: dict) -> Optional[list]:
    """Ask Groq to write the lesson text. Returns None on any failure."""
    if not settings.GROQ_API_KEY:
        return None
    book_name = plan["book_name"]
    chapter_text = "\n".join(f"{v['verse']} {v['text']}" for v in plan["verses"])[:14000]
    sections_payload = [
        {
            "section": i,
            "passage": _ref_label(book_name, chapter, s["verse_start"], s["verse_end"]),
            "heading": " / ".join(s["headings"]) or None,
            "key_verse": s["key_verse"],
            "allowed_connections": [{"id": c["id"], "reference": c["reference"], "text": c["text"]} for c in s["candidates"]],
        }
        for i, s in enumerate(plan["sections"])
    ]
    system = (
        "You are a careful, warm Bible teacher writing short study lessons for a Christian "
        "discipleship app. Stay close to what the text says, explain context plainly, and avoid "
        "denominational disputes. Never quote or cite any Bible reference that is not in the "
        "chapter or in that section's allowed_connections. Reply with JSON only."
    )
    user = (
        f"Chapter: {book_name} {chapter} ({translation})\n\n{chapter_text}\n\n"
        f"Sections:\n{json.dumps(sections_payload, ensure_ascii=False)}\n\n"
        "Write one lesson per section. Return {\"lessons\": [{\"section\": int, \"title\": string (max 70 chars), "
        "\"summary\": string (1-2 sentences), \"explanation\": string (one paragraph, 80-140 words, about this passage "
        "and how the connections relate to it), \"connections\": [{\"id\": string from allowed_connections, \"why\": "
        "string (one sentence on how it relates)}] (2-4 items, may be empty if none allowed), \"application\": string "
        "(1-2 sentences, practical), \"reflection_question\": string, \"prayer\": string (1-2 sentences)}]}"
    )
    try:
        async with httpx.AsyncClient(base_url=settings.GROQ_BASE_URL, timeout=45.0) as client:
            resp = await client.post(
                "/chat/completions",
                headers={"Authorization": f"Bearer {settings.GROQ_API_KEY}"},
                json={
                    "model": settings.GROQ_MODEL,
                    "temperature": 0.4,
                    "response_format": {"type": "json_object"},
                    "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
                },
            )
        resp.raise_for_status()
        content = resp.json()["choices"][0]["message"]["content"]
        return json.loads(content).get("lessons") or None
    except Exception as exc:
        logger.warning("lesson_ai_failed", extra={"error": str(exc)[:300]})
        return None


async def generate_lessons(translation: str, book_id: str, chapter: int) -> list:
    plan = await build_plan(translation, book_id, chapter)
    book_name = plan["book_name"]
    lessons = [_study_lesson(book_name, chapter, sec, i) for i, sec in enumerate(plan["sections"])]

    ai = await _ai_lessons(translation, chapter, plan)
    if not ai:
        return lessons

    for item in ai:
        if not isinstance(item, dict) or not isinstance(item.get("section"), int):
            continue
        i = item["section"]
        if not 0 <= i < len(lessons):
            continue
        sec, lesson = plan["sections"][i], lessons[i]
        allowed = {c["id"]: c for c in sec["candidates"]}
        conns = []
        for c in item.get("connections") or []:
            if isinstance(c, dict) and c.get("id") in allowed and all(x["id"] != c["id"] for x in conns):
                conns.append({**allowed[c["id"]], "why": _clip(c.get("why"), 300) or allowed[c["id"]]["why"]})
        lesson.update({
            "title": _clip(item.get("title"), 120) or lesson["title"],
            "summary": _clip(item.get("summary"), 500),
            "explanation": _clip(item.get("explanation"), 2000) or lesson["explanation"],
            "application": _clip(item.get("application"), 600),
            "reflection_question": _clip(item.get("reflection_question"), 400) or lesson["reflection_question"],
            "prayer": _clip(item.get("prayer"), 600),
            "connections": conns or lesson["connections"],
            "source": "ai",
        })
    return lessons
