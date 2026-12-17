# backend/bible.py
"""Bible text proxy for bible.helloao.org.

Verse text is never stored in our DB. Instead this module fetches it from
helloao and keeps a bounded in-memory cache, because Scripture text does not
change: after the first reader opens a chapter, everyone else gets it
instantly and the app keeps working through short helloao outages.
"""
import asyncio
import logging
import re
import time
from collections import OrderedDict
from typing import Any, Optional

import httpx
from fastapi import HTTPException

from config import settings

logger = logging.getLogger("christlike.bible")

# Public name used by the app/DB -> helloao translation id.
# Highlights are stored with the public name, so never rename these keys.
TRANSLATIONS = {
    "BSB": "BSB",        # Berean Standard Bible (public domain, modern English)
    "KJV": "eng_kjv",    # King James Version (matches the narrator audio)
}
DEFAULT_TRANSLATION = "BSB"

BOOK_ID_RE = re.compile(r"^[1-4]?[A-Z]{2,3}$")  # USFX ids: GEN, JHN, 1CO, 2KI...
MAX_CHAPTER = 150  # Psalms


def normalize_translation(value: Optional[str]) -> str:
    t = (value or DEFAULT_TRANSLATION).strip().upper()
    if t not in TRANSLATIONS:
        raise HTTPException(status_code=400, detail=f"translation must be one of {sorted(TRANSLATIONS)}")
    return t


def normalize_book(value: str) -> str:
    b = (value or "").strip().upper()
    if not BOOK_ID_RE.match(b):
        raise HTTPException(status_code=400, detail="Invalid book id.")
    return b


def validate_chapter(chapter: int) -> int:
    if chapter < 1 or chapter > MAX_CHAPTER:
        raise HTTPException(status_code=400, detail="Invalid chapter.")
    return chapter


class _TTLCache:
    """Small LRU + TTL cache. Single-process; good enough for one Render dyno."""

    def __init__(self, max_items: int, ttl_seconds: int):
        self.max_items = max_items
        self.ttl = ttl_seconds
        self._data: "OrderedDict[str, tuple[float, Any]]" = OrderedDict()

    def get(self, key: str) -> Any:
        item = self._data.get(key)
        if item is None:
            return None
        stored_at, value = item
        if time.monotonic() - stored_at > self.ttl:
            self._data.pop(key, None)
            return None
        self._data.move_to_end(key)
        return value

    def set(self, key: str, value: Any) -> None:
        self._data[key] = (time.monotonic(), value)
        self._data.move_to_end(key)
        while len(self._data) > self.max_items:
            self._data.popitem(last=False)

    def clear(self) -> None:
        self._data.clear()


cache = _TTLCache(settings.BIBLE_CACHE_MAX_CHAPTERS, settings.BIBLE_CACHE_TTL_SECONDS)
_client: Optional[httpx.AsyncClient] = None
_client_lock = asyncio.Lock()


async def _get_client() -> httpx.AsyncClient:
    """One shared client (connection pooling) instead of one per request."""
    global _client
    if _client is None or _client.is_closed:
        async with _client_lock:
            if _client is None or _client.is_closed:
                _client = httpx.AsyncClient(timeout=10.0, base_url=settings.BIBLE_API_BASE_URL)
    return _client


async def close_client() -> None:
    global _client
    if _client is not None and not _client.is_closed:
        await _client.aclose()
    _client = None


async def _fetch_json(path: str) -> dict:
    client = await _get_client()
    try:
        response = await client.get(path)
    except httpx.HTTPError as e:
        logger.warning("bible_upstream_error", extra={"path": path, "error": str(e)})
        raise HTTPException(status_code=502, detail="Failed to reach Bible API")
    if response.status_code == 404:
        raise HTTPException(status_code=404, detail="Not found")
    if response.status_code >= 400:
        logger.warning("bible_upstream_status", extra={"path": path, "status": response.status_code})
        raise HTTPException(status_code=502, detail="Failed to reach Bible API")
    return response.json()


async def get_books(translation: str) -> list:
    key = f"books:{translation}"
    cached = cache.get(key)
    if cached is not None:
        return cached
    data = await _fetch_json(f"/{TRANSLATIONS[translation]}/books.json")
    books = [
        {
            "bookid": b["id"],
            "name": b.get("commonName") or b.get("name"),
            "chapters": b["numberOfChapters"],
        }
        for b in data.get("books", [])
    ]
    if books:
        cache.set(key, books)
    return books


def _verse_text(item: dict) -> str:
    parts = []
    for part in item.get("content", []):
        if isinstance(part, str):
            parts.append(part)
        elif isinstance(part, dict) and "text" in part:
            parts.append(part["text"])
    return " ".join(parts).strip()


async def get_chapter(translation: str, book_id: str, chapter: int) -> list:
    key = f"chapter:{translation}:{book_id}:{chapter}"
    cached = cache.get(key)
    if cached is not None:
        return cached
    data = await _fetch_json(f"/{TRANSLATIONS[translation]}/{book_id}/{chapter}.json")
    verses = [
        {
            "pk": f"{translation}-{book_id}-{chapter}-{item['number']}",
            "verse": item["number"],
            "text": _verse_text(item),
        }
        for item in data.get("chapter", {}).get("content", [])
        if item.get("type") == "verse"
    ]
    if not verses:
        raise HTTPException(status_code=404, detail="Chapter not found")
    cache.set(key, verses)
    return verses
