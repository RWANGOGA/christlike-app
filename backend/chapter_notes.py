# backend/chapter_notes.py
"""Chapter notes: fellowship / preaching notes drawn from one chapter.

One organized set of notes per chapter, written in the voice of a small group
("we learn…"):

    title, big_idea, background,
    points: [{heading, verse_start, verse_end, highlight, teaching,
              more: [{reference, book_id, chapter, verse_start, verse_end, text, why}]}],
    living_it_out: [str], questions: [str], prayer, memory_verse {verse, text}

Grounding rules (the notes never invent Scripture):
* "More on this" links come only from real cross references (OpenBible.info via
  helloao) whose verse text was fetched, so every link opens a real passage.
* The highlighted phrase must appear word-for-word in the chapter; otherwise the
  point's key verse is highlighted instead.
* With GROQ_API_KEY an AI writes the teaching text from the chapter and those
  references; a sentence citing any other passage is dropped. Without a key, or
  if the call fails, a study outline is built from the same data.
"""
import json
import logging
import re
from typing import Optional

import httpx

from config import settings
from lessons import build_plan, _ref_label

logger = logging.getLogger("christlike.notes")

MAX_POINTS = 6
MAX_MORE_PER_POINT = 3


def _clip(value, limit: int) -> Optional[str]:
    if not isinstance(value, str):
        return None
    value = " ".join(value.split())
    return value[:limit].rstrip() if value else None


def _short(text: str, words: int = 18) -> str:
    parts = text.split()
    return " ".join(parts[:words]) + ("…" if len(parts) > words else "")


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9 ]+", "", s.lower().replace("’", "'")).strip()


def _connection(c: dict, why: Optional[str] = None) -> dict:
    return {
        "reference": c["reference"], "book_id": c["book_id"], "book_name": c["book_name"],
        "chapter": c["chapter"], "verse_start": c["verse_start"], "verse_end": c["verse_end"],
        "text": c["text"], "why": why,
    }


# ---------------------------------------------------------------- outline
OPENERS = [
    "We learn from {what}",
    "In {what}, we see",
    "{what} teaches us",
    "We notice in {what}",
    "From {what}, we take away",
    "{what} reminds us",
]


def _outline(book_name: str, chapter: int, plan: dict) -> dict:
    """Notes built only from the chapter's own structure and references."""
    verses = plan["verses"]
    sections = plan["sections"][:MAX_POINTS]
    headings = [h for s in sections for h in s["headings"]]
    best = max(sections, key=lambda s: len(s["candidates"]))
    points = []
    for i, s in enumerate(sections):
        span = f"verses {s['verse_start']}–{s['verse_end']}" if s["verse_end"] > s["verse_start"] else f"verse {s['verse_start']}"
        what = f"“{' / '.join(s['headings'])}” ({span})" if s["headings"] else span
        more = [_connection(c) for c in s["candidates"][:MAX_MORE_PER_POINT]]
        teaching = f"Verse {s['key_verse']} is at the heart of this passage. Read it slowly with the group and ask what it shows us about God and what it asks of us."
        if more:
            others = " and ".join(m["reference"] for m in more[:2])
            teaching += f" The same truth is echoed in {others}, so we read them side by side."
        points.append({
            "heading": ((lambda h: h[0].upper() + h[1:])(OPENERS[i % len(OPENERS)].format(what=what)) + (":" if not OPENERS[i % len(OPENERS)].startswith("We learn") else "")
                        if s["headings"] else f"What we learn from {span}"),
            "verse_start": s["verse_start"], "verse_end": s["verse_end"],
            "highlight": _short(s["key_verse_text"]),
            "highlight_verse": s["key_verse"],
            "teaching": teaching,
            "more": more,
        })
    title = f"{book_name} {chapter}" + (f": {headings[0]}" if headings else "")
    return {
        "title": title,
        "big_idea": f"The chapter turns on verse {best['key_verse']}: “{_short(best['key_verse_text'], 30)}”",
        "background": None,
        "points": points,
        "living_it_out": [
            f"We read {book_name} {chapter} again this week, a section a day.",
            f"We write verse {best['key_verse']} on a card and carry it with us.",
            "We share one thing we learned with someone in our fellowship.",
        ],
        "questions": [
            f"What does {book_name} {chapter} show us about who God is?",
            "Which verse stood out to you, and why?",
            "How do the connected passages help us understand this chapter?",
            "What is one way we can live this out together this week?",
        ],
        "prayer": f"Father, thank You for Your word in {book_name} {chapter}. Open our hearts to what You are saying to us, and help us to live it out together. In Jesus' name, amen.",
        "memory_verse": {"verse": best["key_verse"], "text": best["key_verse_text"]},
        "_verses": len(verses),
    }


# ---------------------------------------------------------------- AI notes
SYSTEM = (
    "You are a warm, faithful Bible teacher preparing fellowship and preaching notes for a "
    "small group in a Christian discipleship app. Write like a real pastor's notes: clear, "
    "personal, encouraging, practical, in the first person plural (\"we learn\", \"we see\", "
    "\"God shows us\"). Stay close to what the text actually says, explain context plainly, "
    "avoid denominational disputes, and do not invent facts. Never mention or cite any Bible "
    "passage except verses of this chapter and the allowed_references you are given. Reply with JSON only."
)


def _prompt(book_name: str, chapter: int, translation: str, plan: dict, allowed: list) -> str:
    chapter_text = "\n".join(f"{v['verse']} {v['text']}" for v in plan["verses"])[:14000]
    outline = [
        {"passage": _ref_label(book_name, chapter, s["verse_start"], s["verse_end"]),
         "heading": " / ".join(s["headings"]) or None, "key_verse": s["key_verse"]}
        for s in plan["sections"]
    ]
    refs = [{"id": c["id"], "reference": c["reference"], "linked_from_verse": c["from_verse"], "text": c["text"]} for c in allowed]
    return (
        f"Chapter: {book_name} {chapter} ({translation})\n\n{chapter_text}\n\n"
        f"Sections of the chapter: {json.dumps(outline, ensure_ascii=False)}\n\n"
        f"allowed_references (other passages readers link to this chapter): {json.dumps(refs, ensure_ascii=False)}\n\n"
        "Write the notes. Return JSON:\n"
        "{\"title\": string (a sermon-style title, max 60 chars),\n"
        " \"big_idea\": string (one memorable sentence: the main message of the chapter),\n"
        " \"background\": string (2-3 sentences: who is speaking/writing, to whom, what is happening),\n"
        f" \"points\": [ 4 to {MAX_POINTS} items in chapter order: {{\n"
        "    \"heading\": string (a full teaching statement starting \"We learn\", \"We see\" or similar, max 90 chars),\n"
        "    \"verse_start\": int, \"verse_end\": int (the verses of THIS chapter the point comes from),\n"
        "    \"highlight\": string (an exact phrase copied word for word from those verses, 4-14 words),\n"
        "    \"teaching\": string (3-5 sentences of real teaching in \"we\" voice: what it means, why it matters, an illustration or application),\n"
        "    \"more\": [{\"id\": string from allowed_references, \"why\": string (one sentence: what more we find there)}] (0-3 items, only when truly related)\n"
        " }],\n"
        " \"living_it_out\": [3-4 short practical steps, each starting \"We\"],\n"
        " \"questions\": [3-4 open questions for group discussion],\n"
        " \"prayer\": string (2-3 sentences, \"we\" voice, ending \"amen\"),\n"
        " \"memory_verse\": int (the verse number in this chapter to memorize)}"
    )


async def _ai(book_name: str, chapter: int, translation: str, plan: dict, allowed: list) -> Optional[dict]:
    if not settings.GROQ_API_KEY:
        return None
    try:
        async with httpx.AsyncClient(base_url=settings.GROQ_BASE_URL, timeout=60.0) as client:
            resp = await client.post(
                "/chat/completions",
                headers={"Authorization": f"Bearer {settings.GROQ_API_KEY}"},
                json={
                    "model": settings.GROQ_MODEL,
                    "temperature": 0.5,
                    "response_format": {"type": "json_object"},
                    "messages": [{"role": "system", "content": SYSTEM},
                                 {"role": "user", "content": _prompt(book_name, chapter, translation, plan, allowed)}],
                },
            )
        resp.raise_for_status()
        data = json.loads(resp.json()["choices"][0]["message"]["content"])
        return data if isinstance(data, dict) else None
    except Exception as exc:
        logger.warning("notes_ai_failed", extra={"error": str(exc)[:300]})
        return None


def _ref_pattern(book_names: list) -> re.Pattern:
    names = sorted({n for n in book_names if n}, key=len, reverse=True)
    alt = "|".join(re.escape(n) for n in names) + "|Psalm"
    return re.compile(rf"\b({alt})\.?\s+(\d{{1,3}})(?::(\d{{1,3}}))?", re.IGNORECASE)


def _drop_foreign_refs(text: Optional[str], pattern: re.Pattern, ok: set) -> Optional[str]:
    """Remove sentences that cite a passage we can't vouch for."""
    if not text:
        return text
    sentences = re.split(r"(?<=[.!?])\s+", text)
    kept = []
    for s in sentences:
        bad = False
        for m in pattern.finditer(s):
            key = (m.group(1).lower().rstrip("s") if m.group(1).lower() == "psalms" else m.group(1).lower(), int(m.group(2)))
            if key not in ok:
                bad = True
                break
        if not bad:
            kept.append(s)
    return " ".join(kept).strip() or None


def _merge_ai(book_name: str, chapter: int, plan: dict, allowed: list, ai: dict, names: dict) -> Optional[dict]:
    verses = plan["verses"]
    last = verses[-1]["verse"]
    text_by_verse = {v["verse"]: v["text"] for v in verses}
    by_id = {c["id"]: c for c in allowed}
    from plans import BOOKS  # full canon, so a cited book the API list lacks is still caught
    pattern = _ref_pattern(list(names.values()) + [b[1] for b in BOOKS])
    ok = {(book_name.lower(), chapter)} | {(c["book_name"].lower(), c["chapter"]) for c in allowed}
    ok |= {(n.lower().replace("psalms", "psalm"), ch) for n, ch in ok}
    clean = lambda t, n: _drop_foreign_refs(_clip(t, n), pattern, ok)  # noqa: E731

    points = []
    for p in ai.get("points") or []:
        if not isinstance(p, dict):
            continue
        try:
            vs, ve = int(p.get("verse_start")), int(p.get("verse_end", p.get("verse_start")))
        except (TypeError, ValueError):
            continue
        vs, ve = max(1, min(vs, last)), max(1, min(max(ve, vs), last))
        heading, teaching = clean(p.get("heading"), 140), clean(p.get("teaching"), 1400)
        if not heading or not teaching:
            continue
        passage = " ".join(text_by_verse.get(v, "") for v in range(vs, ve + 1))
        highlight, highlight_verse = _clip(p.get("highlight"), 160), None
        if highlight:
            h = _norm(highlight)
            highlight_verse = next((v for v in range(vs, ve + 1) if h and h in _norm(text_by_verse.get(v, ""))), None)
            if highlight_verse is None and h and h in _norm(passage):
                highlight_verse = vs
        if highlight_verse is None:  # not really in the text: use the passage's own words
            highlight_verse = vs
            highlight = _short(text_by_verse.get(vs, ""))
        more = []
        for m in p.get("more") or []:
            if isinstance(m, dict) and m.get("id") in by_id and all(x["reference"] != by_id[m["id"]]["reference"] for x in more):
                more.append(_connection(by_id[m["id"]], clean(m.get("why"), 240)))
            if len(more) >= MAX_MORE_PER_POINT:
                break
        points.append({"heading": heading, "verse_start": vs, "verse_end": ve, "highlight": highlight,
                       "highlight_verse": highlight_verse, "teaching": teaching, "more": more})
    if len(points) < 2:
        return None
    points.sort(key=lambda p: p["verse_start"])
    points = points[:MAX_POINTS]

    # make sure the strongest references are reachable even if the AI skipped them
    used = {m["reference"] for p in points for m in p["more"]}
    for c in allowed:
        if c["reference"] in used:
            continue
        target = next((p for p in points if p["verse_start"] <= c["from_verse"] <= p["verse_end"] and len(p["more"]) < 2), None)
        if target:
            target["more"].append(_connection(c))
            used.add(c["reference"])

    try:
        mv = int(ai.get("memory_verse"))
    except (TypeError, ValueError):
        mv = None
    if mv not in text_by_verse:
        mv = max(plan["sections"], key=lambda s: len(s["candidates"]))["key_verse"]

    lists = lambda key, n: [x for x in (clean(v, 300) for v in (ai.get(key) or []) if isinstance(v, str)) if x][:n]  # noqa: E731
    return {
        "title": clean(ai.get("title"), 90) or f"{book_name} {chapter}",
        "big_idea": clean(ai.get("big_idea"), 300),
        "background": clean(ai.get("background"), 700),
        "points": points,
        "living_it_out": lists("living_it_out", 4),
        "questions": lists("questions", 4),
        "prayer": clean(ai.get("prayer"), 600),
        "memory_verse": {"verse": mv, "text": text_by_verse[mv]},
    }


async def generate_notes(translation: str, book_id: str, chapter: int) -> dict:
    """Returns {"notes": {...}, "source": "ai" | "outline"}."""
    import bible
    plan = await build_plan(translation, book_id, chapter)
    book_name = plan["book_name"]
    books = await bible.get_books(translation)
    names = {b["bookid"]: b["name"] for b in books}

    # every fetched cross reference across the chapter, strongest first
    allowed = sorted((c for s in plan["sections"] for c in s["candidates"]), key=lambda c: -c["score"])[:18]

    ai = await _ai(book_name, chapter, translation, plan, allowed)
    notes = _merge_ai(book_name, chapter, plan, allowed, ai, names) if ai else None
    if notes:
        return {"notes": notes, "source": "ai"}
    outline = _outline(book_name, chapter, plan)
    outline.pop("_verses", None)
    return {"notes": outline, "source": "outline"}
