# backend/voice.py
"""Read the Bible in your own (AI-cloned) voice, via ElevenLabs.

Flow:
1. The user records themselves in the browser, reading a consent statement
   and a short passage, and confirms it is their own voice.
2. The recording is passed straight to ElevenLabs (POST /v1/voices/add) and
   only the returned voice id is stored. We never keep the recording.
3. When they press play, a chapter is rendered once (POST
   /v1/text-to-speech/{voice_id}), split into verse-aligned chunks with
   previous/next text for smooth joins, then cached (Cloudinary, or local
   disk when Cloudinary isn't configured). Replays cost nothing.
"""
import asyncio
import logging
import uuid
from pathlib import Path
from typing import Optional

import httpx
from fastapi import HTTPException

import bible
from config import settings

logger = logging.getLogger("christlike.voice")

CHUNK_CHARS = 2500          # well under the model limit; keeps each request quick
CONTEXT_CHARS = 300         # previous/next text sent for continuity
ALLOWED_SAMPLE_TYPES = {
    "audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav", "audio/x-wav",
    "audio/aac", "audio/x-m4a", "video/webm",  # some browsers label mic recordings video/webm
}
CONSENT_STATEMENT = (
    "I am recording my own voice for CHRIST-LIKE, and I agree to it being used "
    "to create an AI voice that reads the Bible aloud for me."
)

_chapter_locks: dict = {}


def enabled() -> bool:
    return bool(settings.ELEVENLABS_API_KEY)


def user_may_clone(user) -> bool:
    if not enabled():
        return False
    return settings.VOICE_CLONE_ALLOWED.strip().lower() == "all" or bool(user.is_admin)


def _headers() -> dict:
    return {"xi-api-key": settings.ELEVENLABS_API_KEY}


def _provider_error(resp: httpx.Response, action: str) -> HTTPException:
    try:
        detail = resp.json().get("detail")
        message = detail.get("message") if isinstance(detail, dict) else detail
    except Exception:
        message = None
    logger.warning("elevenlabs_error", extra={"error": f"{action}: {resp.status_code} {message or resp.text[:200]}"})
    if resp.status_code in (401, 403):
        return HTTPException(status_code=502, detail="The voice service rejected our key. Ask an admin to check ELEVENLABS_API_KEY.")
    if resp.status_code == 429:
        return HTTPException(status_code=503, detail="The voice service is busy or out of credits. Please try again later.")
    return HTTPException(status_code=502, detail=f"Could not {action}: {message or 'voice service error'}")


async def create_voice(name: str, sample: bytes, filename: str, content_type: str) -> str:
    """Send the user's recording to ElevenLabs; returns the new voice id."""
    async with httpx.AsyncClient(base_url=settings.ELEVENLABS_BASE_URL, timeout=120.0) as client:
        resp = await client.post(
            "/v1/voices/add",
            headers=_headers(),
            data={
                "name": name[:100],
                "description": "Personal voice clone created by the user in CHRIST-LIKE for Bible reading.",
                "remove_background_noise": "true",
            },
            files={"files": (filename, sample, content_type)},
        )
    if resp.status_code >= 400:
        raise _provider_error(resp, "create your voice")
    voice_id = resp.json().get("voice_id")
    if not voice_id:
        raise HTTPException(status_code=502, detail="The voice service did not return a voice id.")
    return voice_id


async def delete_voice(voice_id: str) -> None:
    """Best effort: remove the clone at the provider too."""
    try:
        async with httpx.AsyncClient(base_url=settings.ELEVENLABS_BASE_URL, timeout=30.0) as client:
            resp = await client.delete(f"/v1/voices/{voice_id}", headers=_headers())
        if resp.status_code >= 400 and resp.status_code != 404:
            logger.warning("elevenlabs_delete_failed", extra={"error": f"{resp.status_code}"})
    except httpx.HTTPError as exc:
        logger.warning("elevenlabs_delete_failed", extra={"error": str(exc)})


def chapter_script(book_name: str, chapter: int, verses: list) -> str:
    return f"{book_name}, chapter {chapter}.\n\n" + " ".join(v["text"].strip() for v in verses if v["text"].strip())


def split_chunks(text: str, limit: int = CHUNK_CHARS) -> list:
    """Split on sentence ends (falling back to spaces) so no chunk exceeds limit."""
    chunks, rest = [], text.strip()
    while len(rest) > limit:
        window = rest[:limit]
        cut = max(window.rfind(". "), window.rfind("? "), window.rfind("! "), window.rfind("; "), window.rfind("\n"))
        if cut < limit // 2:
            cut = window.rfind(" ")
        if cut <= 0:
            cut = limit - 1
        chunks.append(rest[: cut + 1].strip())
        rest = rest[cut + 1:].strip()
    if rest:
        chunks.append(rest)
    return chunks


async def synthesize(voice_id: str, text: str) -> bytes:
    """Render text in the voice; long text is chunked and the MP3s joined."""
    chunks = split_chunks(text)
    audio = bytearray()
    async with httpx.AsyncClient(base_url=settings.ELEVENLABS_BASE_URL, timeout=180.0) as client:
        for i, chunk in enumerate(chunks):
            body = {"text": chunk, "model_id": settings.ELEVENLABS_MODEL}
            if i > 0:
                body["previous_text"] = chunks[i - 1][-CONTEXT_CHARS:]
            if i + 1 < len(chunks):
                body["next_text"] = chunks[i + 1][:CONTEXT_CHARS]
            resp = await client.post(
                f"/v1/text-to-speech/{voice_id}",
                params={"output_format": "mp3_44100_128"},
                headers={**_headers(), "Accept": "audio/mpeg"},
                json=body,
            )
            if resp.status_code >= 400:
                raise _provider_error(resp, "read this chapter in your voice")
            audio.extend(resp.content)  # MP3 frames concatenate cleanly
    return bytes(audio)


def _cloudinary_ready() -> bool:
    from media import cloudinary_configured
    return cloudinary_configured()


async def store_audio(data: bytes, name: str) -> tuple:
    """Returns (url, storage, storage_key). Disk URLs are served by the API."""
    if _cloudinary_ready():
        from media import configure_sdk
        configure_sdk()
        from cloudinary.uploader import upload

        def _upload():
            return upload(
                data,
                resource_type="video",  # Cloudinary stores audio under "video"
                folder=f"{settings.CLOUDINARY_MEDIA_FOLDER}/voice",
                public_id=name,
                overwrite=True,
            )
        try:
            result = await asyncio.to_thread(_upload)
            return result["secure_url"], "cloudinary", result["public_id"]
        except Exception as exc:
            logger.warning("voice_cloudinary_failed", extra={"error": str(exc)})
    folder = Path(settings.VOICE_CACHE_DIR)
    folder.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid.uuid4().hex}.mp3"  # unguessable; the audio element can't send auth headers
    (folder / filename).write_bytes(data)
    return f"/api/voice/audio/{filename}", "disk", filename


async def remove_audio(storage: str, key: str) -> None:
    try:
        if storage == "disk":
            (Path(settings.VOICE_CACHE_DIR) / Path(key).name).unlink(missing_ok=True)
        elif storage == "cloudinary" and _cloudinary_ready():
            from media import configure_sdk
            configure_sdk()
            from cloudinary.uploader import destroy
            await asyncio.to_thread(destroy, key, resource_type="video")
    except Exception as exc:
        logger.warning("voice_audio_cleanup_failed", extra={"error": str(exc)})


def disk_path(filename: str) -> Optional[Path]:
    safe = Path(filename).name
    if safe != filename or not safe.endswith(".mp3"):
        return None
    path = Path(settings.VOICE_CACHE_DIR) / safe
    return path if path.exists() else None


def chapter_lock(key: str) -> asyncio.Lock:
    """One render per chapter at a time, so a double-tap can't pay twice."""
    lock = _chapter_locks.get(key)
    if lock is None:
        lock = _chapter_locks[key] = asyncio.Lock()
    return lock


async def render_chapter(voice_id: str, translation: str, book_id: str, chapter: int) -> tuple:
    """Returns (mp3 bytes, character count)."""
    books = await bible.get_books(translation)
    book_name = next((b["name"] for b in books if b["bookid"] == book_id), book_id)
    verses = await bible.get_chapter(translation, book_id, chapter)
    script = chapter_script(book_name, chapter, verses)
    return await synthesize(voice_id, script), len(script)
