# backend/main.py
from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException, Depends, status, WebSocket, WebSocketDisconnect, UploadFile, File, Form, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import OAuth2PasswordRequestForm
from fastapi.responses import JSONResponse, FileResponse
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from sqlalchemy import func as sql_func, desc, inspect as sa_inspect
from starlette.status import HTTP_404_NOT_FOUND
from datetime import datetime, timedelta, timezone
from pathlib import Path
import os
import hashlib
import secrets
import logging
import uuid
from typing import List, Optional, Dict
from sqlalchemy.orm import joinedload, selectinload, object_session
from database import engine, get_db, Base, SessionLocal
from models import (
    Category, Lesson, SermonSeries, Sermon,
    Devotion, FactForFaith, PrayerRequest,
    User, UserProgress, ContentCompletion,
    UserNote, VerseHighlight, ChatMessage as ChatMessageModel, ChatFile, ChatReaction,
    PrayerIntercession, Testimony, Song, SongFavorite, BibleLesson, PrayerFollow, ChapterNote,
    UserVoice, VoiceChapter,
)
from schemas import (
    UserCreate, UserLogin, Token, UserResponse,
    ForgotPasswordRequest, ResetPasswordRequest,
    DevotionCreate, SermonSeriesCreate, SermonCreate,
    FactCreate, PrayerRequestCreate, UserUpdate,
    PaginatedResponse, PaginationParams, ProgressUpdate,
    UserNoteCreate, UserNoteUpdate, ChatMessageIn,
    VerseHighlightCreate, VerseHighlightUpdate, PrayerAnswerUpdate,
    TestimonyCreate, TestimonyUpdate, SongCreate, SongUpdate,
    LessonGenerateRequest, LessonUpdate, NotesGenerateRequest, NotesUpdate, VoiceChapterRequest, ChatReactionIn, PRAYER_CATEGORIES,
)
from auth import (
    verify_password,
    get_password_hash,
    create_access_token,
    get_current_user,
)
from jose import JWTError, jwt
from email_utils import send_password_reset_email
from config import settings
from logging_middleware import RequestLoggingMiddleware
from rate_limit import RateLimitMiddleware, rate_limiter, parse_rate
import bible
import lessons as lesson_engine
import chapter_notes as notes_engine
import voice as voice_engine
import engagement
import admin_tools
from engagement import notify, record_activity
from chat import manager, UPLOAD_DIR, ALLOWED_EXTENSIONS, active_connections, cleanup_expired_files, is_expired

logger = logging.getLogger("christlike.api")

# Chat routes are written in async style, so they cannot use the sync
# `Depends(get_db)` generator for the *websocket* handler. They go through
# this indirection instead, which lets tests redirect them to the SQLite
# session (dependency_overrides only affect `Depends`, not direct calls).
def db_session() -> Session:
    return SessionLocal()

@asynccontextmanager
async def lifespan(app: FastAPI):
    import asyncio
    if settings.RUN_MIGRATIONS_ON_STARTUP:
        from migrate import run_migrations
        await asyncio.to_thread(run_migrations)
    stop_event = asyncio.Event()
    task = asyncio.create_task(cleanup_expired_files(db_session, stop_event))
    reminders = asyncio.create_task(engagement.reminder_loop(stop_event))
    try:
        yield
    finally:
        stop_event.set()
        task.cancel()
        for t in (task, reminders):
            try:
                await t
            except asyncio.CancelledError:
                pass
        await bible.close_client()

app = FastAPI(title="JOAPP Clone API", lifespan=lifespan)

class CatchUnhandledErrors:
    """Innermost middleware: turns an unhandled crash into a JSON 500 that
    still passes through CORSMiddleware. Without it the browser only reports
    a misleading "blocked by CORS policy" and hides the real error."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        started = False

        async def tracking_send(message):
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        try:
            await self.app(scope, receive, tracking_send)
        except Exception as exc:
            logger.exception("unhandled_error", extra={"error": f"{scope.get('path')}: {exc}"})
            if started:
                raise
            response = JSONResponse(status_code=500, content={"detail": "Something went wrong on the server. Please try again."})
            await response(scope, receive, send)

app.add_middleware(CatchUnhandledErrors)
app.include_router(engagement.router)
app.include_router(admin_tools.router)
app.add_middleware(RequestLoggingMiddleware)
app.add_middleware(RateLimitMiddleware)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
    max_age=600,
)

# ==================== AUTH ENDPOINTS ====================

@app.post("/auth/register", response_model=UserResponse)
def register(user_in: UserCreate, db: Session = Depends(get_db)):
    """Create a new user account"""
    existing_email = db.query(User).filter(User.email == user_in.email).first()
    if existing_email:
        raise HTTPException(status_code=400, detail="Email already registered")

    existing_username = db.query(User).filter(User.username == user_in.username).first()
    if existing_username:
        raise HTTPException(status_code=400, detail="Username already taken")

    new_user = User(
        email=user_in.email,
        username=user_in.username,
        hashed_password=get_password_hash(user_in.password),
        # Never grant admin from the email address: emails aren't verified, so
        # anyone could register an "admin" address first. Use make_admin.py.
        is_admin=False,
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)
    
    return new_user

@app.post("/auth/login", response_model=Token)
def login(form_data: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    """
    Log in and receive a JWT access token.
    Note: the frontend sends the user's email in the 'username' field,
    matching FastAPI's standard OAuth2PasswordRequestForm shape.
    """
    user = db.query(User).filter(User.email == form_data.username).first()
    if not user or not verify_password(form_data.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    access_token = create_access_token(data={"sub": user.email})
    return {"access_token": access_token, "token_type": "bearer"}

# ==================== USER NOTES ====================
@app.get("/api/notes")
def get_user_notes(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Get all notes for the current user"""
    notes = db.query(UserNote).filter(UserNote.user_id == current_user.id).order_by(UserNote.created_at.desc()).all()
    return notes

@app.post("/api/notes")
def create_note(data: UserNoteCreate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Create a new note"""
    new_note = UserNote(
        user_id=current_user.id,
        title=data.title,
        note_text=data.note_text,
        lesson_id=data.lesson_id,
        verse_ref=data.verse_ref
    )
    db.add(new_note)
    db.commit()
    db.refresh(new_note)
    return new_note

@app.patch("/api/notes/{note_id}")
def update_note(note_id: int, data: UserNoteUpdate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Update an existing note"""
    note = db.query(UserNote).filter(UserNote.id == note_id, UserNote.user_id == current_user.id).first()
    if not note:
        raise HTTPException(status_code=404, detail="Note not found")
    
    if data.title is not None:
        note.title = data.title
    if data.note_text is not None:
        note.note_text = data.note_text
    
    db.commit()
    db.refresh(note)
    return note

@app.delete("/api/notes/{note_id}")
def delete_note(note_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Delete a note"""
    note = db.query(UserNote).filter(UserNote.id == note_id, UserNote.user_id == current_user.id).first()
    if not note:
        raise HTTPException(status_code=404, detail="Note not found")
    
    db.delete(note)
    db.commit()
    return {"message": "Note deleted"}

# ==================== CURRENT USER ENDPOINTS ====================

@app.get("/users/me", response_model=UserResponse)
def read_current_user(current_user: User = Depends(get_current_user)):
    """Get the currently authenticated user's profile"""
    return current_user

@app.get("/users/me/progress")
def read_current_user_progress(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    params: PaginationParams = Depends(),
):
    """Get the currently authenticated user's lesson progress"""
    query = db.query(UserProgress).filter(UserProgress.user_id == current_user.id)
    total = query.count()
    items = query.offset((params.page - 1) * params.page_size).limit(params.page_size).all()
    return PaginatedResponse(
        items=items,
        total=total,
        page=params.page,
        page_size=params.page_size,
        pages=(total + params.page_size - 1) // params.page_size,
    )

# ==================== BIBLE API ENDPOINTS ====================
# Text is proxied (and cached in memory) from bible.helloao.org; see bible.py.
BIBLE_TRANSLATION = bible.DEFAULT_TRANSLATION

@app.get("/api/bible/translations")
def get_bible_translations():
    return [{"id": "BSB", "name": "Berean Standard Bible"}, {"id": "KJV", "name": "King James Version"}]

@app.get("/api/bible/books")
async def get_bible_books(translation: str = BIBLE_TRANSLATION):
    """List of Bible books with chapter counts."""
    return await bible.get_books(bible.normalize_translation(translation))

@app.get("/api/bible/chapter/{book_id}/{chapter}")
async def get_bible_chapter(book_id: str, chapter: int, translation: str = BIBLE_TRANSLATION):
    """All verses for one chapter. translation: BSB (default) or KJV."""
    return await bible.get_chapter(
        bible.normalize_translation(translation),
        bible.normalize_book(book_id),
        bible.validate_chapter(chapter),
    )

# ==================== BIBLE HIGHLIGHTS ====================
# Verse text lives at bible.helloao.org, never in our DB, so highlights are
# keyed by reference (translation + book + chapter + verse range).

@app.get("/api/bible/highlights")
def get_chapter_highlights(
    book: str, chapter: int, translation: str = BIBLE_TRANSLATION,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    """All of the user's highlights for one chapter, grouped by start verse."""
    rows = (
        db.query(VerseHighlight)
        .filter(
            VerseHighlight.user_id == current_user.id,
            VerseHighlight.translation == bible.normalize_translation(translation),
            VerseHighlight.book_id == book.upper(),
            VerseHighlight.chapter == chapter,
        )
        .order_by(VerseHighlight.verse_start)
        .all()
    )
    return [
        {
            "id": h.id, "color": h.color, "note": h.note,
            "verse_start": h.verse_start, "verse_end": h.verse_end,
        }
        for h in rows
    ]

def _remove_overlapping_highlights(
    db: Session, user_id: int, translation: str, book_id: str, chapter: int,
    verse_start: int, verse_end: int, keep_id: Optional[int] = None,
) -> None:
    """A verse carries at most one highlight per user: a new or resized
    highlight replaces any it overlaps (newest colour wins)."""
    query = db.query(VerseHighlight).filter(
        VerseHighlight.user_id == user_id,
        VerseHighlight.translation == translation,
        VerseHighlight.book_id == book_id,
        VerseHighlight.chapter == chapter,
        VerseHighlight.verse_start <= verse_end,
        VerseHighlight.verse_end >= verse_start,
    )
    if keep_id is not None:
        query = query.filter(VerseHighlight.id != keep_id)
    for row in query.all():
        db.delete(row)

def _validate_range(verse_start: int, verse_end: int) -> None:
    if verse_start < 1 or verse_end < verse_start:
        raise HTTPException(status_code=400, detail="Invalid verse range.")
    if verse_end - verse_start > 200:
        raise HTTPException(status_code=400, detail="Highlight range too large (max 200 verses).")

@app.post("/api/bible/highlights")
def create_highlight(
    data: VerseHighlightCreate,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    verse_end = data.verse_end if data.verse_end is not None else data.verse_start
    if data.chapter < 1:
        raise HTTPException(status_code=400, detail="Invalid verse range.")
    _validate_range(data.verse_start, verse_end)
    _remove_overlapping_highlights(
        db, current_user.id, data.translation, data.book_id, data.chapter,
        data.verse_start, verse_end,
    )

    highlight = VerseHighlight(
        user_id=current_user.id,
        translation=data.translation,
        book_id=data.book_id,
        chapter=data.chapter,
        verse_start=data.verse_start,
        verse_end=verse_end,
        color=data.color,
        note=(data.note or "").strip() or None,
    )
    db.add(highlight)
    db.commit()
    db.refresh(highlight)
    return {
        "id": highlight.id, "color": highlight.color, "note": highlight.note,
        "verse_start": highlight.verse_start, "verse_end": highlight.verse_end,
    }

@app.patch("/api/bible/highlights/{highlight_id}")
def update_highlight(
    highlight_id: int, data: VerseHighlightUpdate,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    highlight = db.query(VerseHighlight).filter(
        VerseHighlight.id == highlight_id, VerseHighlight.user_id == current_user.id
    ).first()
    if not highlight:
        raise HTTPException(status_code=404, detail="Highlight not found")
    if data.verse_start is not None or data.verse_end is not None:
        new_start = data.verse_start if data.verse_start is not None else highlight.verse_start
        new_end = data.verse_end if data.verse_end is not None else highlight.verse_end
        _validate_range(new_start, new_end)
        _remove_overlapping_highlights(
            db, current_user.id, highlight.translation, highlight.book_id, highlight.chapter,
            new_start, new_end, keep_id=highlight.id,
        )
        highlight.verse_start, highlight.verse_end = new_start, new_end
    if data.color is not None:
        highlight.color = data.color
    if data.note is not None:
        highlight.note = data.note.strip() or None
    db.commit()
    db.refresh(highlight)
    return {
        "id": highlight.id, "color": highlight.color, "note": highlight.note,
        "verse_start": highlight.verse_start, "verse_end": highlight.verse_end,
    }

@app.delete("/api/bible/highlights/{highlight_id}")
def delete_highlight(
    highlight_id: int,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    highlight = db.query(VerseHighlight).filter(
        VerseHighlight.id == highlight_id, VerseHighlight.user_id == current_user.id
    ).first()
    if not highlight:
        raise HTTPException(status_code=404, detail="Highlight not found")
    db.delete(highlight)
    db.commit()
    return {"message": "Highlight removed"}

@app.get("/api/bible/highlights/mine")
def list_my_highlights(
    page: int = 1, page_size: int = 50,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    """Paged browser of every highlight the user has made (for /highlights)."""
    page = max(1, page)
    page_size = min(max(1, page_size), 100)
    query = db.query(VerseHighlight).filter(VerseHighlight.user_id == current_user.id)
    total = query.count()
    rows = query.order_by(VerseHighlight.created_at.desc()).offset((page - 1) * page_size).limit(page_size).all()
    return {
        "items": [
            {
                "id": h.id, "translation": h.translation, "book_id": h.book_id,
                "chapter": h.chapter, "verse_start": h.verse_start, "verse_end": h.verse_end,
                "color": h.color, "note": h.note,
                "created_at": h.created_at.isoformat() if h.created_at else None,
            }
            for h in rows
        ],
        "total": total,
        "page": page,
        "page_size": page_size,
    }

# ==================== BIBLE LESSONS ====================
# Lessons drawn from one chapter, connected to other books via real cross
# references (see lessons.py). Generated as drafts; the reader reviews them
# and accepts (keeps) or discards each one.
LESSON_FIELDS = (
    "id", "translation", "book_id", "chapter", "verse_start", "verse_end", "key_verse",
    "key_verse_text", "title", "summary", "explanation", "application",
    "reflection_question", "prayer", "connections", "source", "status", "note",
)

def _lesson_dict(lesson: BibleLesson) -> dict:
    out = {f: getattr(lesson, f) for f in LESSON_FIELDS}
    out["created_at"] = lesson.created_at.isoformat() if lesson.created_at else None
    out["accepted_at"] = lesson.accepted_at.isoformat() if lesson.accepted_at else None
    return out

def _own_lesson(lesson_id: int, user: User, db: Session) -> BibleLesson:
    lesson = db.query(BibleLesson).filter(BibleLesson.id == lesson_id, BibleLesson.user_id == user.id).first()
    if not lesson:
        raise HTTPException(status_code=404, detail="Lesson not found")
    return lesson

@app.post("/api/bible/lessons/generate")
async def generate_chapter_lessons(
    data: LessonGenerateRequest,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    """Build fresh draft lessons for a chapter. Replaces this chapter's old
    drafts; lessons you already accepted are kept."""
    book_id = bible.normalize_book(data.book_id)
    chapter = bible.validate_chapter(data.chapter)
    if not rate_limiter.is_allowed(f"lessons:{current_user.id}", settings.LESSONS_PER_HOUR, 3600):
        raise HTTPException(status_code=429, detail="You've generated a lot of lessons this hour. Please try again later.")

    drafts = await lesson_engine.generate_lessons(data.translation, book_id, chapter)

    chapter_filter = (
        BibleLesson.user_id == current_user.id,
        BibleLesson.translation == data.translation,
        BibleLesson.book_id == book_id,
        BibleLesson.chapter == chapter,
    )
    db.query(BibleLesson).filter(*chapter_filter, BibleLesson.status == "draft").delete(synchronize_session=False)
    for d in drafts:
        db.add(BibleLesson(
            user_id=current_user.id, translation=data.translation, book_id=book_id, chapter=chapter,
            verse_start=d["verse_start"], verse_end=d["verse_end"], key_verse=d["key_verse"],
            key_verse_text=d["key_verse_text"], title=d["title"][:255], summary=d["summary"],
            explanation=d["explanation"], application=d["application"],
            reflection_question=d["reflection_question"], prayer=d["prayer"],
            connections=d["connections"], source=d["source"], status="draft",
        ))
    db.commit()
    rows = db.query(BibleLesson).filter(*chapter_filter).order_by(BibleLesson.verse_start, BibleLesson.id).all()
    return {"items": [_lesson_dict(r) for r in rows], "ai": any(d["source"] == "ai" for d in drafts)}

@app.get("/api/bible/lessons")
def get_chapter_lessons(
    book: str, chapter: int, translation: str = BIBLE_TRANSLATION,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    """Your lessons (drafts and accepted) for one chapter."""
    rows = db.query(BibleLesson).filter(
        BibleLesson.user_id == current_user.id,
        BibleLesson.translation == bible.normalize_translation(translation),
        BibleLesson.book_id == bible.normalize_book(book),
        BibleLesson.chapter == chapter,
    ).order_by(BibleLesson.verse_start, BibleLesson.id).all()
    return {"items": [_lesson_dict(r) for r in rows]}

@app.get("/api/bible/lessons/mine")
def list_my_lessons(
    status: str = "accepted", page: int = 1, page_size: int = 20,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    """Your saved lesson library (accepted lessons by default), newest first."""
    page = max(1, page)
    page_size = min(max(1, page_size), 100)
    query = db.query(BibleLesson).filter(BibleLesson.user_id == current_user.id)
    if status in ("accepted", "draft"):
        query = query.filter(BibleLesson.status == status)
    total = query.count()
    rows = (
        query.order_by(sql_func.coalesce(BibleLesson.accepted_at, BibleLesson.created_at).desc(), BibleLesson.id.desc())
        .offset((page - 1) * page_size).limit(page_size).all()
    )
    return {"items": [_lesson_dict(r) for r in rows], "total": total, "page": page, "page_size": page_size}

@app.patch("/api/bible/lessons/{lesson_id}")
def update_lesson(
    lesson_id: int, data: LessonUpdate,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    """Accept a draft (keep it), move it back to drafts, rename it, or add your note."""
    lesson = _own_lesson(lesson_id, current_user, db)
    if data.status is not None and data.status != lesson.status:
        lesson.status = data.status
        lesson.accepted_at = datetime.now(timezone.utc) if data.status == "accepted" else None
    if data.title is not None and data.title.strip():
        lesson.title = data.title.strip()[:255]
    if data.note is not None:
        lesson.note = data.note.strip() or None
    db.commit()
    db.refresh(lesson)
    return _lesson_dict(lesson)

@app.delete("/api/bible/lessons/{lesson_id}")
def discard_lesson(
    lesson_id: int,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    lesson = _own_lesson(lesson_id, current_user, db)
    db.delete(lesson)
    db.commit()
    return {"message": "Lesson discarded"}

# ==================== CHAPTER NOTES ====================
# Fellowship / preaching notes for one chapter (see chapter_notes.py): a draft
# the reader reviews (removing points they don't want) and saves.

def _note_dict(n: ChapterNote) -> dict:
    iso = lambda d: d.isoformat() if d else None  # noqa: E731
    return {
        "id": n.id, "translation": n.translation, "book_id": n.book_id, "chapter": n.chapter,
        "notes": n.notes, "source": n.source, "status": n.status, "personal_note": n.personal_note,
        "created_at": iso(n.created_at), "updated_at": iso(n.updated_at), "saved_at": iso(n.saved_at),
    }

def _own_note(note_id: int, user: User, db: Session) -> ChapterNote:
    n = db.query(ChapterNote).filter(ChapterNote.id == note_id, ChapterNote.user_id == user.id).first()
    if not n:
        raise HTTPException(status_code=404, detail="Notes not found")
    return n

@app.get("/api/bible/notes")
def get_chapter_note(
    book: str, chapter: int, translation: str = BIBLE_TRANSLATION,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    """Your notes for one chapter, or null if you haven't made any."""
    n = db.query(ChapterNote).filter(
        ChapterNote.user_id == current_user.id,
        ChapterNote.translation == bible.normalize_translation(translation),
        ChapterNote.book_id == bible.normalize_book(book),
        ChapterNote.chapter == chapter,
    ).first()
    return {"item": _note_dict(n) if n else None, "ai_enabled": bool(settings.GROQ_API_KEY)}

@app.post("/api/bible/notes/generate")
async def generate_chapter_note(
    data: NotesGenerateRequest,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    """Make (or remake) your notes for a chapter. Unless `fresh` is set, notes
    another reader already got for this chapter are reused, which is instant and
    saves AI calls. Saved notes stay saved; regenerating replaces their content."""
    book_id = bible.normalize_book(data.book_id)
    chapter = bible.validate_chapter(data.chapter)
    where = (ChapterNote.translation == data.translation, ChapterNote.book_id == book_id, ChapterNote.chapter == chapter)
    mine = db.query(ChapterNote).filter(ChapterNote.user_id == current_user.id, *where).first()

    content, source = None, None
    if not data.fresh:
        shared = (
            db.query(ChapterNote).filter(*where, ChapterNote.source == "ai", ChapterNote.user_id != current_user.id)
            .order_by(ChapterNote.created_at.desc()).first()
        )
        if shared:
            content, source = shared.notes, "ai"
    if content is None:
        if not rate_limiter.is_allowed(f"lessons:{current_user.id}", settings.LESSONS_PER_HOUR, 3600):
            raise HTTPException(status_code=429, detail="You've made a lot of notes this hour. Please try again later.")
        result = await notes_engine.generate_notes(data.translation, book_id, chapter)
        content, source = result["notes"], result["source"]

    if mine:
        mine.notes, mine.source = content, source
        mine.updated_at = datetime.now(timezone.utc)
    else:
        mine = ChapterNote(user_id=current_user.id, translation=data.translation, book_id=book_id,
                           chapter=chapter, notes=content, source=source, status="draft")
        db.add(mine)
    db.commit()
    db.refresh(mine)
    return {"item": _note_dict(mine), "ai_enabled": bool(settings.GROQ_API_KEY)}

@app.patch("/api/bible/notes/{note_id}")
def update_chapter_note(
    note_id: int, data: NotesUpdate,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    """Save notes to your library (or move back to draft), add your own
    reflection, or take out a point you don't want."""
    n = _own_note(note_id, current_user, db)
    if data.status is not None and data.status != n.status:
        n.status = data.status
        n.saved_at = datetime.now(timezone.utc) if data.status == "saved" else None
    if data.personal_note is not None:
        n.personal_note = data.personal_note.strip() or None
    if data.remove_point is not None:
        points = list((n.notes or {}).get("points") or [])
        if not 0 <= data.remove_point < len(points):
            raise HTTPException(status_code=400, detail="No such point")
        if len(points) <= 1:
            raise HTTPException(status_code=400, detail="Notes need at least one point.")
        points.pop(data.remove_point)
        n.notes = {**n.notes, "points": points}   # new object so the JSON change is saved
    n.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(n)
    return _note_dict(n)

@app.delete("/api/bible/notes/{note_id}")
def delete_chapter_note(note_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.delete(_own_note(note_id, current_user, db))
    db.commit()
    return {"message": "Deleted"}

@app.get("/api/bible/notes/mine")
def list_my_chapter_notes(
    page: int = 1, page_size: int = 20,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    """Your saved chapter notes, newest first."""
    page, page_size = max(1, page), min(max(1, page_size), 50)
    q = db.query(ChapterNote).filter(ChapterNote.user_id == current_user.id, ChapterNote.status == "saved")
    total = q.count()
    rows = q.order_by(ChapterNote.saved_at.desc(), ChapterNote.id.desc()).offset((page - 1) * page_size).limit(page_size).all()
    return {"items": [_note_dict(r) for r in rows], "total": total, "page": page}

# ==================== AI VOICE (read the Bible in your own voice) ====================
# See voice.py. The user's recording goes straight to ElevenLabs and is never
# stored here; only the provider's voice id is kept.

def _voice_status(user: User, db: Session) -> dict:
    v = db.query(UserVoice).filter(UserVoice.user_id == user.id).first()
    since = datetime.now(timezone.utc) - timedelta(days=1)
    used = db.query(VoiceChapter).filter(VoiceChapter.user_id == user.id, VoiceChapter.created_at >= since).count()
    return {
        "enabled": voice_engine.enabled(),
        "allowed": voice_engine.user_may_clone(user),
        "has_voice": v is not None,
        "voice": {"name": v.name, "created_at": v.created_at.isoformat() if v.created_at else None} if v else None,
        "chapters_last_24h": used,
        "daily_limit": settings.VOICE_CHAPTERS_PER_DAY,
        "consent_statement": voice_engine.CONSENT_STATEMENT,
    }

@app.get("/api/voice/status")
def get_voice_status(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _voice_status(current_user, db)

@app.post("/api/voice/clone")
async def create_my_voice(
    file: UploadFile = File(...),
    consent: bool = Form(False),
    own_voice: bool = Form(False),
    name: str = Form(""),
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    """Create (or replace) the signed-in user's voice clone from a recording
    of *their own* voice made in the browser."""
    if not voice_engine.enabled():
        raise HTTPException(status_code=503, detail="Voice cloning is not set up on this server.")
    if not voice_engine.user_may_clone(current_user):
        raise HTTPException(status_code=403, detail="Voice cloning is not available for your account yet.")
    if not (consent and own_voice):
        raise HTTPException(status_code=400, detail="Please confirm this is your own voice and that you agree to the AI voice.")
    content_type = (file.content_type or "").split(";")[0].strip().lower()
    if content_type not in voice_engine.ALLOWED_SAMPLE_TYPES:
        raise HTTPException(status_code=400, detail="Please record with the built-in recorder (audio format not supported).")
    sample = await file.read()
    if len(sample) < 20 * 1024:
        raise HTTPException(status_code=400, detail="That recording is too short. Read the whole passage (about a minute).")
    if len(sample) > settings.VOICE_SAMPLE_MAX_MB * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"Recording too large (max {settings.VOICE_SAMPLE_MAX_MB} MB).")
    if not rate_limiter.is_allowed(f"voice-clone:{current_user.id}", 3, 24 * 3600):
        raise HTTPException(status_code=429, detail="You can create a new voice 3 times a day. Please try again tomorrow.")

    display = (name.strip() or current_user.username)[:80]
    new_id = await voice_engine.create_voice(f"{display} (CHRIST-LIKE #{current_user.id})", sample, file.filename or "sample.webm", content_type)

    old = db.query(UserVoice).filter(UserVoice.user_id == current_user.id).first()
    if old:
        old_id = old.provider_voice_id
        await _clear_voice_audio(db, current_user.id)
        db.delete(old)
        db.flush()
        await voice_engine.delete_voice(old_id)
    db.add(UserVoice(
        user_id=current_user.id, provider_voice_id=new_id, name=display,
        consent_text=voice_engine.CONSENT_STATEMENT, consented_at=datetime.now(timezone.utc),
    ))
    db.commit()
    return _voice_status(current_user, db)

async def _clear_voice_audio(db: Session, user_id: int) -> None:
    for row in db.query(VoiceChapter).filter(VoiceChapter.user_id == user_id).all():
        await voice_engine.remove_audio(row.storage, row.storage_key)
        db.delete(row)

@app.delete("/api/voice")
async def delete_my_voice(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Delete the voice clone everywhere: provider, cached audio and our record."""
    v = db.query(UserVoice).filter(UserVoice.user_id == current_user.id).first()
    if not v:
        raise HTTPException(status_code=404, detail="You have no saved voice.")
    voice_id = v.provider_voice_id
    await _clear_voice_audio(db, current_user.id)
    db.delete(v)
    db.commit()
    await voice_engine.delete_voice(voice_id)
    return {"message": "Your voice was deleted."}

@app.post("/api/voice/chapter")
async def voice_chapter(
    data: VoiceChapterRequest,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    """Audio URL for a chapter in the user's voice. Rendered on first play,
    cached afterwards (cached chapters don't count toward the daily limit)."""
    if not voice_engine.enabled():
        raise HTTPException(status_code=503, detail="Voice reading is not set up on this server.")
    v = db.query(UserVoice).filter(UserVoice.user_id == current_user.id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Set up your voice first.")
    book_id = bible.normalize_book(data.book_id)
    chapter = bible.validate_chapter(data.chapter)
    where = (
        VoiceChapter.provider_voice_id == v.provider_voice_id,
        VoiceChapter.translation == data.translation,
        VoiceChapter.book_id == book_id,
        VoiceChapter.chapter == chapter,
    )

    async with voice_engine.chapter_lock(f"{v.provider_voice_id}:{data.translation}:{book_id}:{chapter}"):
        cached = db.query(VoiceChapter).filter(*where).first()
        if cached and (cached.storage != "disk" or voice_engine.disk_path(cached.storage_key)):
            return {"url": cached.audio_url, "cached": True}
        if cached:  # disk cache was wiped (e.g. server restart): render again
            db.delete(cached)
            db.commit()

        since = datetime.now(timezone.utc) - timedelta(days=1)
        used = db.query(VoiceChapter).filter(VoiceChapter.user_id == current_user.id, VoiceChapter.created_at >= since).count()
        if used >= settings.VOICE_CHAPTERS_PER_DAY:
            raise HTTPException(status_code=429, detail=f"You've reached today's limit of {settings.VOICE_CHAPTERS_PER_DAY} new chapters in your voice. Chapters you've already played still work.")

        audio, chars = await voice_engine.render_chapter(v.provider_voice_id, data.translation, book_id, chapter)
        url, storage, key = await voice_engine.store_audio(audio, f"u{current_user.id}-{data.translation}-{book_id}-{chapter}-{uuid.uuid4().hex[:6]}")
        db.add(VoiceChapter(
            user_id=current_user.id, provider_voice_id=v.provider_voice_id, translation=data.translation,
            book_id=book_id, chapter=chapter, audio_url=url, storage=storage, storage_key=key, characters=chars,
        ))
        db.commit()
        return {"url": url, "cached": False}

@app.get("/api/voice/audio/{filename}")
def voice_audio_file(filename: str):
    """Disk-cached chapter audio (only used when Cloudinary isn't configured).
    Filenames are random UUIDs, so they can't be guessed."""
    path = voice_engine.disk_path(filename)
    if not path:
        raise HTTPException(status_code=404, detail="Audio not found")
    return FileResponse(str(path), media_type="audio/mpeg")

# ==================== CONTENT ENDPOINTS ====================
@app.get("/api/categories")
def get_categories(db: Session = Depends(get_db), params: PaginationParams = Depends()):
    """Get all discipleship categories"""
    query = db.query(Category).order_by(Category.order_index)
    total = query.count()
    items = query.offset((params.page - 1) * params.page_size).limit(params.page_size).all()
    return PaginatedResponse(
        items=items,
        total=total,
        page=params.page,
        page_size=params.page_size,
        pages=(total + params.page_size - 1) // params.page_size,
    )

@app.get("/api/categories/{category_id}/lessons")
def get_lessons(category_id: int, db: Session = Depends(get_db), params: PaginationParams = Depends()):
    """Get all lessons in a category"""
    query = db.query(Lesson).filter(Lesson.category_id == category_id)
    total = query.count()
    items = query.offset((params.page - 1) * params.page_size).limit(params.page_size).all()
    return PaginatedResponse(
        items=items,
        total=total,
        page=params.page,
        page_size=params.page_size,
        pages=(total + params.page_size - 1) // params.page_size,
    )

@app.get("/api/sermon-series")
def get_sermon_series(db: Session = Depends(get_db), params: PaginationParams = Depends()):
    """Get all sermon series"""
    query = db.query(SermonSeries).filter(SermonSeries.is_active == True)
    total = query.count()
    items = query.order_by(SermonSeries.start_date.desc()).offset((params.page - 1) * params.page_size).limit(params.page_size).all()
    return PaginatedResponse(
        items=items,
        total=total,
        page=params.page,
        page_size=params.page_size,
        pages=(total + params.page_size - 1) // params.page_size,
    )

@app.get("/api/sermon-series/{series_id}/sermons")
def get_sermons(series_id: int, db: Session = Depends(get_db)):
    """Get all sermons in a series"""
    sermons = db.query(Sermon).filter(Sermon.series_id == series_id).order_by(Sermon.order_index).all()
    return sermons

@app.get("/api/devotions")
def get_devotions(db: Session = Depends(get_db), params: PaginationParams = Depends()):
    """Get published devotions"""
    # never list devotions dated in the future (they used to appear under "Recent")
    tomorrow = datetime.combine(datetime.now().date() + timedelta(days=1), datetime.min.time())
    query = db.query(Devotion).filter(Devotion.is_published == True, Devotion.date < tomorrow)
    total = query.count()
    items = query.order_by(Devotion.date.desc()).offset((params.page - 1) * params.page_size).limit(params.page_size).all()
    return PaginatedResponse(
        items=items,
        total=total,
        page=params.page,
        page_size=params.page_size,
        pages=(total + params.page_size - 1) // params.page_size,
    )

@app.get("/api/devotions/today")
def get_today_devotion(db: Session = Depends(get_db)):
    """Get today's devotion"""
    """Today's published devotion; if none is dated today, the most recent
    earlier one. Never a future-dated devotion."""
    today_start = datetime.combine(datetime.now().date(), datetime.min.time())
    tomorrow_start = today_start + timedelta(days=1)
    devotion = (
        db.query(Devotion)
        .filter(Devotion.is_published == True, Devotion.date < tomorrow_start)
        .order_by(Devotion.date.desc())
        .first()
    )
    return devotion

@app.get("/api/facts-for-faith")
def get_facts_for_faith(db: Session = Depends(get_db), params: PaginationParams = Depends()):
    """Get all facts for faith"""
    query = db.query(FactForFaith)
    total = query.count()
    items = query.order_by(FactForFaith.order_index).offset((params.page - 1) * params.page_size).limit(params.page_size).all()
    return PaginatedResponse(
        items=items,
        total=total,
        page=params.page,
        page_size=params.page_size,
        pages=(total + params.page_size - 1) // params.page_size,
    )

# ==================== USER PROGRESS ENDPOINTS ====================
@app.get("/api/users/{user_id}/progress")
def get_user_progress(user_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Get a user's progress across all lessons (yourself, or any user if admin)."""
    if user_id != current_user.id and not current_user.is_admin:
        raise HTTPException(status_code=403, detail="Not authorized")
    progress = db.query(UserProgress).filter(UserProgress.user_id == user_id).all()
    return progress

@app.post("/api/users/{user_id}/progress")
def update_progress(user_id: int, progress_data: ProgressUpdate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Update user progress for a lesson"""
    if user_id != current_user.id and not current_user.is_admin:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    existing = db.query(UserProgress).filter(
        UserProgress.user_id == user_id,
        UserProgress.lesson_id == progress_data.lesson_id
    ).first()
    
    if existing:
        existing.status = progress_data.status
        existing.progress_percentage = progress_data.progress_percentage
        if progress_data.status == "completed":
            existing.completed_at = datetime.now(timezone.utc)
        db.commit()
        return existing
    else:
        new_progress = UserProgress(
            user_id=user_id,
            lesson_id=progress_data.lesson_id,
            status=progress_data.status,
            progress_percentage=progress_data.progress_percentage,
            completed_at=datetime.now(timezone.utc) if progress_data.status == "completed" else None,
        )
        db.add(new_progress)
        db.commit()
        db.refresh(new_progress)
        return new_progress

# ==================== ADMIN LOGIC & CONTENT CREATION ====================

ADMIN_BOOTSTRAP_SECRET = settings.ADMIN_BOOTSTRAP_SECRET

def require_admin(current_user: User = Depends(get_current_user)):
    """Blocks non-admins from accessing admin-only routes"""
    if not current_user.is_admin:
        raise HTTPException(status_code=403, detail="Not authorized. Admin privileges required.")
    return current_user

@app.post("/admin/bootstrap/{user_id}")
def bootstrap_admin(user_id: int, secret: str, db: Session = Depends(get_db)):
    # Disabled unless ADMIN_BOOTSTRAP_SECRET is set in the environment.
    if not ADMIN_BOOTSTRAP_SECRET:
        raise HTTPException(status_code=404, detail="Not found")
    if db.query(User).filter(User.is_admin == True).count() > 0:
        raise HTTPException(
            status_code=403,
            detail="An admin already exists. Ask an existing admin to promote you instead.",
        )
    if not secrets.compare_digest(secret.encode(), ADMIN_BOOTSTRAP_SECRET.encode()):
        raise HTTPException(status_code=403, detail="Invalid bootstrap secret.")

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    user.is_admin = True
    db.commit()
    return {"message": f"User {user.username} is now an Admin!"}

@app.post("/admin/promote-user/{user_id}")
def promote_user(user_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    user.is_admin = True
    db.commit()
    return {"message": f"User {user.username} is now an Admin!"}

@app.get("/admin/users", response_model=List[UserResponse])
def list_users(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return db.query(User).order_by(User.username).all()

@app.get("/api/admin/devotions")
def list_all_devotions(admin: User = Depends(require_admin), db: Session = Depends(get_db), params: PaginationParams = Depends()):
    query = db.query(Devotion)
    total = query.count()
    items = query.order_by(Devotion.date.desc()).offset((params.page - 1) * params.page_size).limit(params.page_size).all()
    return PaginatedResponse(
        items=items,
        total=total,
        page=params.page,
        page_size=params.page_size,
        pages=(total + params.page_size - 1) // params.page_size,
    )

@app.post("/api/admin/devotions")
def create_devotion(data: DevotionCreate, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    try:
        devotion_date = datetime.strptime(data.date, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date format. Use YYYY-MM-DD.")
    
    new_devotion = Devotion(
        title=data.title,
        date=devotion_date,
        bible_reference=data.bible_reference,
        content=data.content,
        author=data.author,
        is_published=data.is_published
    )
    db.add(new_devotion)
    db.commit()
    db.refresh(new_devotion)
    return new_devotion

@app.get("/api/admin/sermon-series")
def list_all_sermon_series(admin: User = Depends(require_admin), db: Session = Depends(get_db), params: PaginationParams = Depends()):
    query = db.query(SermonSeries)
    total = query.count()
    items = query.order_by(SermonSeries.start_date.desc()).offset((params.page - 1) * params.page_size).limit(params.page_size).all()
    return PaginatedResponse(
        items=items,
        total=total,
        page=params.page,
        page_size=params.page_size,
        pages=(total + params.page_size - 1) // params.page_size,
    )

@app.post("/api/admin/sermon-series")
def create_sermon_series(data: SermonSeriesCreate, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    new_series = SermonSeries(
        title=data.title,
        description=data.description,
        speaker_name=data.speaker_name,
        thumbnail_url=data.thumbnail_url,
        start_date=datetime.now(timezone.utc)
    )
    db.add(new_series)
    db.commit()
    db.refresh(new_series)
    return new_series

@app.post("/api/admin/sermon-series/{series_id}/sermons")
def create_sermon(series_id: int, data: SermonCreate, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    series = db.query(SermonSeries).filter(SermonSeries.id == series_id).first()
    if not series:
        raise HTTPException(status_code=404, detail="Sermon series not found.")
        
    new_sermon = Sermon(
        series_id=series_id,
        title=data.title,
        description=data.description,
        speaker_name=data.speaker_name,
        video_url=data.video_url,
        bible_passage=data.bible_passage,
        video_source=data.video_source or "url",
        video_public_id=data.video_public_id,
        duration_seconds=int(data.duration_seconds) if data.duration_seconds else None,
        sermon_date=datetime.now(timezone.utc)
    )
    db.add(new_sermon)
    db.commit()
    db.refresh(new_sermon)
    return new_sermon

@app.api_route("/", methods=["GET", "HEAD"])  # Render health checks use HEAD
def read_root():
    return {"message": "CHRIST-LIKE Backend API is running!", "docs": "/docs"}

@app.api_route("/health", methods=["GET", "HEAD"])
def health_check():
    import migrate
    return {
        "status": "ok" if migrate.status["state"] != "failed" else "degraded",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "database": migrate.status,  # state: ok | adopted | failed | not run
    }

# ==================== FACTS FOR FAITH ====================
@app.get("/api/facts")
def get_facts(db: Session = Depends(get_db), params: PaginationParams = Depends()):
    query = db.query(FactForFaith)
    total = query.count()
    items = query.order_by(FactForFaith.order_index).offset((params.page - 1) * params.page_size).limit(params.page_size).all()
    return PaginatedResponse(
        items=items,
        total=total,
        page=params.page,
        page_size=params.page_size,
        pages=(total + params.page_size - 1) // params.page_size,
    )

@app.post("/api/admin/facts")
def create_fact(data: FactCreate, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    new_fact = FactForFaith(
        title=data.title,
        category=data.category,
        content=data.content,
        bible_reference=data.bible_reference,
        difficulty_level=data.difficulty_level
    )
    db.add(new_fact)
    db.commit()
    db.refresh(new_fact)
    return new_fact

# ==================== PRAYER WALL (SECURE) ====================
def _optional_user(request: Request, db: Session) -> Optional[User]:
    """Best-effort auth for public feeds: decodes the bearer token when
    present but never rejects the request when it isn't."""
    header = request.headers.get("Authorization") or ""
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token:
        return None
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        email = payload.get("sub")
        if not email:
            return None
    except JWTError:
        return None
    return db.query(User).filter(User.email == email).first()

def _start_of_local_day(user: Optional[User]) -> datetime:
    tz = engagement.user_tz(user)
    today = datetime.now(tz).date()
    return datetime.combine(today, datetime.min.time()).replace(tzinfo=tz).astimezone(timezone.utc)

def _aware(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)

def _prayer_dicts(prayers: List[PrayerRequest], viewer: Optional[User], db: Session) -> List[dict]:
    """Serialize prayers for the wall: hides the author of anonymous posts
    (never leaks user_id for them) and annotates per-viewer state."""
    ids = [p.id for p in prayers]
    mine: Dict[int, PrayerIntercession] = {}
    listed: set = set()
    if viewer and ids:
        mine = {
            r.prayer_id: r for r in db.query(PrayerIntercession).filter(
                PrayerIntercession.user_id == viewer.id, PrayerIntercession.prayer_id.in_(ids),
            ).all()
        }
        listed = {pid for (pid,) in db.query(PrayerFollow.prayer_id).filter(
            PrayerFollow.user_id == viewer.id, PrayerFollow.prayer_id.in_(ids),
        ).all()}
    day_start = _start_of_local_day(viewer) if viewer else None
    out = []
    for p in prayers:
        is_mine = bool(viewer and p.user_id == viewer.id)
        author = "Anonymous" if p.is_anonymous and not is_mine else (p.user.username if p.user else "Unknown")
        inter = mine.get(p.id)
        last = _aware(inter.last_prayed_at or inter.created_at) if inter else None
        out.append({
            "id": p.id,
            "content": p.content,
            "category": p.category,
            "is_anonymous": p.is_anonymous,
            "prayed_count": p.prayed_count or 0,
            "is_resolved": p.is_resolved,
            "answered_at": _aware(p.answered_at).isoformat() if p.answered_at else None,
            "answered_note": p.answered_note,
            "created_at": _aware(p.created_at).isoformat() if p.created_at else None,
            "author": author,
            "is_mine": is_mine,
            "you_prayed": inter is not None,
            "prayed_today": bool(last and day_start and last >= day_start),
            "times_you_prayed": (inter.times_prayed or 1) if inter else 0,
            "in_my_list": p.id in listed,
        })
    return out

def _paged_prayers(query, viewer, db, params: PaginationParams):
    total = query.count()
    items = (
        query.options(selectinload(PrayerRequest.user))
        .order_by(PrayerRequest.created_at.desc())
        .offset((params.page - 1) * params.page_size).limit(params.page_size).all()
    )
    return PaginatedResponse(
        items=_prayer_dicts(items, viewer, db), total=total, page=params.page,
        page_size=params.page_size, pages=(total + params.page_size - 1) // params.page_size,
    )

@app.get("/api/prayer-requests/categories")
def prayer_categories():
    return {"categories": PRAYER_CATEGORIES}

@app.get("/api/prayer-requests")
def get_prayer_requests(
    request: Request,
    status_filter: str = "active",
    category: Optional[str] = None,
    db: Session = Depends(get_db),
    params: PaginationParams = Depends(),
):
    """Wall feed. status_filter: active | answered | all. Optional category."""
    query = db.query(PrayerRequest)
    if status_filter == "active":
        query = query.filter(PrayerRequest.is_resolved == False)
    elif status_filter == "answered":
        query = query.filter(PrayerRequest.is_resolved == True)
    if category:
        query = query.filter(PrayerRequest.category == category)
    return _paged_prayers(query, _optional_user(request, db), db, params)

@app.get("/api/prayer-requests/mine")
def get_my_prayers(
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
    params: PaginationParams = Depends(),
):
    query = db.query(PrayerRequest).filter(PrayerRequest.user_id == current_user.id)
    return _paged_prayers(query, current_user, db, params)

@app.get("/api/prayer-requests/list")
def get_my_prayer_list(
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
    params: PaginationParams = Depends(),
):
    """'My prayer list': requests you committed to keep praying for (open first)."""
    query = (
        db.query(PrayerRequest)
        .join(PrayerFollow, PrayerFollow.prayer_id == PrayerRequest.id)
        .filter(PrayerFollow.user_id == current_user.id)
    )
    total = query.count()
    items = (
        query.options(selectinload(PrayerRequest.user))
        .order_by(PrayerRequest.is_resolved.asc(), PrayerFollow.created_at.desc())
        .offset((params.page - 1) * params.page_size).limit(params.page_size).all()
    )
    return PaginatedResponse(
        items=_prayer_dicts(items, current_user, db), total=total, page=params.page,
        page_size=params.page_size, pages=(total + params.page_size - 1) // params.page_size,
    )

@app.post("/api/prayer-requests")
def create_prayer(data: PrayerRequestCreate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    new_prayer = PrayerRequest(
        user_id=current_user.id,
        content=data.content,
        is_anonymous=data.is_anonymous,
        category=data.category,
    )
    db.add(new_prayer)
    db.commit()
    db.refresh(new_prayer)
    record_activity(db, current_user)
    return _prayer_dicts([new_prayer], current_user, db)[0]

@app.post("/api/prayer-requests/{prayer_id}/pray")
def pray_for_request(
    prayer_id: int,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    """The count is unique people (so repeated taps can't inflate it), but you
    can pray again on a later day; that is tracked per person. Praying adds the
    request to your prayer list and lets the author know."""
    prayer = db.query(PrayerRequest).filter(PrayerRequest.id == prayer_id).first()
    if not prayer:
        raise HTTPException(status_code=404, detail="Prayer not found")
    now = datetime.now(timezone.utc)
    existing = db.query(PrayerIntercession).filter(
        PrayerIntercession.user_id == current_user.id,
        PrayerIntercession.prayer_id == prayer_id,
    ).first()
    is_new_today = False
    if not existing:
        db.add(PrayerIntercession(user_id=current_user.id, prayer_id=prayer_id, last_prayed_at=now, times_prayed=1))
        is_new_today = True
    else:
        last = _aware(existing.last_prayed_at or existing.created_at)
        if not last or last < _start_of_local_day(current_user):
            existing.times_prayed = (existing.times_prayed or 1) + 1
            existing.last_prayed_at = now
            is_new_today = True
    if prayer.user_id != current_user.id and not prayer.is_resolved and not db.query(PrayerFollow.id).filter(
        PrayerFollow.user_id == current_user.id, PrayerFollow.prayer_id == prayer_id
    ).first():
        db.add(PrayerFollow(user_id=current_user.id, prayer_id=prayer_id))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
    count = db.query(sql_func.count(PrayerIntercession.id)).filter(
        PrayerIntercession.prayer_id == prayer_id
    ).scalar() or 0
    prayer.prayed_count = count
    db.commit()
    if is_new_today:
        record_activity(db, current_user)
        if prayer.user_id and prayer.user_id != current_user.id:
            people = "1 person has" if count == 1 else f"{count} people have"
            notify(db, prayer.user_id, "prayed", "Someone is praying for you 🙏",
                   f"{people} prayed for your request: “{prayer.content[:80]}”",
                   "/prayer?tab=mine", group_key=f"prayed:{prayer.id}")
    return {"prayed_count": count, "you_prayed": True, "prayed_today": True, "in_my_list": prayer.user_id != current_user.id or None}

@app.post("/api/prayer-requests/{prayer_id}/list")
def add_to_prayer_list(prayer_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not db.query(PrayerRequest.id).filter(PrayerRequest.id == prayer_id).first():
        raise HTTPException(status_code=404, detail="Prayer not found")
    if not db.query(PrayerFollow.id).filter(PrayerFollow.user_id == current_user.id, PrayerFollow.prayer_id == prayer_id).first():
        db.add(PrayerFollow(user_id=current_user.id, prayer_id=prayer_id))
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
    return {"in_my_list": True}

@app.delete("/api/prayer-requests/{prayer_id}/list")
def remove_from_prayer_list(prayer_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.query(PrayerFollow).filter(PrayerFollow.user_id == current_user.id, PrayerFollow.prayer_id == prayer_id).delete(synchronize_session=False)
    db.commit()
    return {"in_my_list": False}

@app.patch("/api/prayer-requests/{prayer_id}/answer")
def mark_prayer_answered(
    prayer_id: int, data: PrayerAnswerUpdate,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    """Owner-only: mark your own request answered (with a short praise note)
    or un-mark it again. Everyone who prayed for it is told."""
    prayer = db.query(PrayerRequest).filter(PrayerRequest.id == prayer_id).first()
    if not prayer:
        raise HTTPException(status_code=404, detail="Prayer not found")
    if prayer.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the author can mark this request answered.")
    newly_answered = data.answered and not prayer.is_resolved
    if data.answered:
        prayer.is_resolved = True
        prayer.answered_at = datetime.now(timezone.utc)
        prayer.answered_note = (data.note or "").strip() or None
    else:
        prayer.is_resolved = False
        prayer.answered_at = None
        prayer.answered_note = None
    db.commit()
    if newly_answered:
        supporters = {uid for (uid,) in db.query(PrayerIntercession.user_id).filter(PrayerIntercession.prayer_id == prayer.id).all()}
        supporters |= {uid for (uid,) in db.query(PrayerFollow.user_id).filter(PrayerFollow.prayer_id == prayer.id).all()}
        supporters.discard(current_user.id)
        if supporters:
            body = prayer.answered_note or prayer.content
            notify(db, list(supporters), "prayer_answered", "A prayer you prayed for was answered 🙌",
                   body[:160], "/prayer?tab=answered", group_key=f"answered:{prayer.id}")
    return {"message": "Marked as answered" if data.answered else "Moved back to the wall", "is_resolved": prayer.is_resolved}

def _detach_testimonies(db: Session, prayer_id: int) -> None:
    """Testimonies keep their story when the prayer they grew from is deleted."""
    db.query(Testimony).filter(Testimony.prayer_id == prayer_id).update(
        {Testimony.prayer_id: None}, synchronize_session=False
    )

@app.delete("/api/prayer-requests/{prayer_id}")
def delete_own_prayer(
    prayer_id: int,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    prayer = db.query(PrayerRequest).filter(PrayerRequest.id == prayer_id).first()
    if not prayer:
        raise HTTPException(status_code=404, detail="Prayer not found")
    if prayer.user_id != current_user.id and not current_user.is_admin:
        raise HTTPException(status_code=403, detail="Only the author or an admin can delete this request.")
    _detach_testimonies(db, prayer.id)
    db.query(PrayerFollow).filter(PrayerFollow.prayer_id == prayer.id).delete(synchronize_session=False)
    db.delete(prayer)
    db.commit()
    return {"message": "Deleted"}

# ==================== ADMIN PRAYER MODERATION ====================
@app.get("/api/admin/prayer-requests")
def get_all_prayers(admin: User = Depends(require_admin), db: Session = Depends(get_db), params: PaginationParams = Depends()):
    query = db.query(PrayerRequest)
    total = query.count()
    items = query.order_by(PrayerRequest.created_at.desc()).offset((params.page - 1) * params.page_size).limit(params.page_size).all()
    return PaginatedResponse(
        items=items,
        total=total,
        page=params.page,
        page_size=params.page_size,
        pages=(total + params.page_size - 1) // params.page_size,
    )

@app.patch("/api/admin/prayer-requests/{prayer_id}/resolve")
def resolve_prayer(prayer_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    prayer = db.query(PrayerRequest).filter(PrayerRequest.id == prayer_id).first()
    if not prayer: raise HTTPException(status_code=404, detail="Not found")
    prayer.is_resolved = True
    prayer.answered_at = datetime.now(timezone.utc)
    db.commit()
    return {"message": "Marked as answered"}

@app.delete("/api/admin/prayer-requests/{prayer_id}")
def delete_prayer(prayer_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    prayer = db.query(PrayerRequest).filter(PrayerRequest.id == prayer_id).first()
    if not prayer: raise HTTPException(status_code=404, detail="Not found")
    _detach_testimonies(db, prayer.id)
    db.query(PrayerFollow).filter(PrayerFollow.prayer_id == prayer.id).delete(synchronize_session=False)
    db.delete(prayer)
    db.commit()
    return {"message": "Deleted"}

# ==================== MEDIA UPLOADS (CLOUDINARY) ====================
from media import upload_media, cloudinary_configured

@app.get("/api/media/status")
def media_status():
    """ Lets the UI decide between 'upload' and 'paste a link' affordances."""
    return {"configured": cloudinary_configured()}

@app.post("/api/media/upload")
async def media_upload(
    file: UploadFile = File(...), kind: str = "audio",
    current_user: User = Depends(get_current_user),
):
    """Shared chunked upload used by sermons (admin), testimonies and music.
    Returns Cloudinary metadata; the calling feature stores the secure_url."""
    if kind not in ("video", "audio", "image"):
        raise HTTPException(status_code=400, detail="kind must be video, audio or image.")
    prefix = f"{kind}-u{current_user.id}-{uuid.uuid4().hex[:8]}"
    return await upload_media(file, kind, prefix)

# ==================== TESTIMONIES ====================
def _testimony_dict(t: Testimony, viewer: Optional[User] = None) -> dict:
    is_mine = bool(viewer and t.user_id == viewer.id)
    return {
        "id": t.id,
        "title": t.title,
        "story": t.story,
        "category": t.category,
        "is_anonymous": t.is_anonymous,
        "author": "Anonymous" if t.is_anonymous and not is_mine else (t.user.username if t.user else "Unknown"),
        "media_url": t.media_url,
        "media_type": t.media_type,
        "is_approved": t.is_approved,
        "prayer_id": t.prayer_id,
        "created_at": t.created_at.isoformat() if t.created_at else None,
        "is_mine": is_mine,
    }

@app.get("/api/testimonies")
def get_testimonies(
    category: Optional[str] = None,
    db: Session = Depends(get_db),
    params: PaginationParams = Depends(),
):
    query = db.query(Testimony).filter(Testimony.is_approved == True)
    if category:
        query = query.filter(Testimony.category == category)
    total = query.count()
    items = query.order_by(Testimony.created_at.desc()).offset((params.page - 1) * params.page_size).limit(params.page_size).all()
    return PaginatedResponse(
        items=[_testimony_dict(t) for t in items],
        total=total, page=params.page, page_size=params.page_size,
        pages=(total + params.page_size - 1) // params.page_size,
    )

@app.get("/api/testimonies/mine")
def get_my_testimonies(
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
    params: PaginationParams = Depends(),
):
    query = db.query(Testimony).filter(Testimony.user_id == current_user.id)
    total = query.count()
    items = query.order_by(Testimony.created_at.desc()).offset((params.page - 1) * params.page_size).limit(params.page_size).all()
    return PaginatedResponse(
        items=[_testimony_dict(t, current_user) for t in items],
        total=total, page=params.page, page_size=params.page_size,
        pages=(total + params.page_size - 1) // params.page_size,
    )

@app.post("/api/testimonies")
def create_testimony(
    data: TestimonyCreate,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    if data.prayer_id is not None:
        prayer = db.query(PrayerRequest).filter(
            PrayerRequest.id == data.prayer_id, PrayerRequest.user_id == current_user.id
        ).first()
        if not prayer:
            raise HTTPException(status_code=400, detail="prayer_id must be one of your own requests.")
    testimony = Testimony(
        user_id=current_user.id,
        title=data.title.strip(),
        story=data.story,
        category=data.category,
        is_anonymous=data.is_anonymous,
        media_url=data.media_url,
        media_public_id=data.media_public_id,
        media_type=data.media_type,
        prayer_id=data.prayer_id,
        is_approved=current_user.is_admin,  # admin posts skip the queue
    )
    db.add(testimony)
    db.commit()
    db.refresh(testimony)
    return _testimony_dict(testimony, current_user)

@app.patch("/api/testimonies/{testimony_id}")
def update_testimony(
    testimony_id: int, data: TestimonyUpdate,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    testimony = db.query(Testimony).filter(Testimony.id == testimony_id).first()
    if not testimony:
        raise HTTPException(status_code=404, detail="Testimony not found")
    if testimony.user_id != current_user.id and not current_user.is_admin:
        raise HTTPException(status_code=403, detail="Not your testimony.")
    if data.title is not None:
        testimony.title = data.title.strip()
    if data.story is not None:
        testimony.story = data.story
    if data.category is not None:
        testimony.category = data.category
    if data.is_anonymous is not None:
        testimony.is_anonymous = data.is_anonymous
    if data.media_url is not None:  # "" removes the media
        if data.media_url:
            if data.media_type not in ("audio", "video"):
                raise HTTPException(status_code=400, detail="media_type must be audio or video when adding media.")
            testimony.media_url = data.media_url
            testimony.media_type = data.media_type
            testimony.media_public_id = data.media_public_id
        else:
            testimony.media_url = testimony.media_type = testimony.media_public_id = None
    # Content edits by non-admins go back through moderation.
    if not current_user.is_admin:
        testimony.is_approved = False
    db.commit()
    db.refresh(testimony)
    return _testimony_dict(testimony, current_user)

@app.delete("/api/testimonies/{testimony_id}")
def delete_testimony(
    testimony_id: int,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    testimony = db.query(Testimony).filter(Testimony.id == testimony_id).first()
    if not testimony:
        raise HTTPException(status_code=404, detail="Testimony not found")
    if testimony.user_id != current_user.id and not current_user.is_admin:
        raise HTTPException(status_code=403, detail="Not your testimony.")
    db.delete(testimony)
    db.commit()
    return {"message": "Deleted"}

@app.get("/api/admin/testimonies")
def admin_list_testimonies(
    only_pending: bool = False,
    admin: User = Depends(require_admin), db: Session = Depends(get_db),
    params: PaginationParams = Depends(),
):
    query = db.query(Testimony)
    if only_pending:
        query = query.filter(Testimony.is_approved == False)
    total = query.count()
    items = query.order_by(Testimony.created_at.desc()).offset((params.page - 1) * params.page_size).limit(params.page_size).all()
    return PaginatedResponse(
        items=[_testimony_dict(t, admin) for t in items],
        total=total, page=params.page, page_size=params.page_size,
        pages=(total + params.page_size - 1) // params.page_size,
    )

@app.patch("/api/admin/testimonies/{testimony_id}/moderate")
def admin_moderate_testimony(
    testimony_id: int, approved: bool,
    admin: User = Depends(require_admin), db: Session = Depends(get_db),
):
    testimony = db.query(Testimony).filter(Testimony.id == testimony_id).first()
    if not testimony:
        raise HTTPException(status_code=404, detail="Testimony not found")
    was = testimony.is_approved
    testimony.is_approved = approved
    db.commit()
    if approved and not was and testimony.user_id:
        notify(db, testimony.user_id, "approved", "Your testimony is live 🙌",
               f"“{testimony.title}” is now on the Testimonies page for everyone to read.", "/testimonies")
    return {"message": "Approved" if approved else "Unapproved", "is_approved": testimony.is_approved}

# ==================== WORSHIP MUSIC ====================
def _song_dict(s: Song, viewer: Optional[User] = None, favorited_ids: Optional[set] = None) -> dict:
    return {
        "id": s.id,
        "title": s.title,
        "artist": s.artist,
        "album": s.album,
        "genre": s.genre,
        "lyrics": s.lyrics,
        "artwork_url": s.artwork_url,
        "audio_url": s.audio_url,
        "duration_seconds": s.duration_seconds,
        "play_count": s.play_count,
        "is_approved": s.is_approved,
        "uploader": s.uploader.username if s.uploader else "Unknown",
        "uploader_id": s.uploader_id,
        "is_mine": bool(viewer and s.uploader_id == viewer.id),
        "is_favorite": bool(favorited_ids and s.id in favorited_ids),
        "created_at": s.created_at.isoformat() if s.created_at else None,
    }

def _favorited_song_ids(user: Optional[User], song_ids: List[int], db: Session) -> set:
    if not user or not song_ids:
        return set()
    return {
        row[0]
        for row in db.query(SongFavorite.song_id).filter(
            SongFavorite.user_id == user.id, SongFavorite.song_id.in_(song_ids)
        ).all()
    }

@app.get("/api/music")
def get_songs(
    request: Request,
    genre: Optional[str] = None, q: Optional[str] = None,
    db: Session = Depends(get_db), params: PaginationParams = Depends(),
):
    query = db.query(Song).filter(Song.is_approved == True)
    if genre:
        query = query.filter(Song.genre == genre)
    if q:
        like = f"%{q.strip()}%"
        query = query.filter(Song.title.ilike(like) | Song.artist.ilike(like))
    total = query.count()
    items = query.order_by(Song.created_at.desc()).offset((params.page - 1) * params.page_size).limit(params.page_size).all()
    viewer = _optional_user(request, db)
    favs = _favorited_song_ids(viewer, [s.id for s in items], db)
    return PaginatedResponse(
        items=[_song_dict(s, viewer, favs) for s in items],
        total=total, page=params.page, page_size=params.page_size,
        pages=(total + params.page_size - 1) // params.page_size,
    )

@app.get("/api/music/mine")
def get_my_songs(
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
    params: PaginationParams = Depends(),
):
    query = db.query(Song).filter(Song.uploader_id == current_user.id)
    total = query.count()
    items = query.order_by(Song.created_at.desc()).offset((params.page - 1) * params.page_size).limit(params.page_size).all()
    favs = _favorited_song_ids(current_user, [s.id for s in items], db)
    return PaginatedResponse(
        items=[_song_dict(s, current_user, favs) for s in items],
        total=total, page=params.page, page_size=params.page_size,
        pages=(total + params.page_size - 1) // params.page_size,
    )

@app.get("/api/music/favorites")
def get_favorite_songs(
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    rows = (
        db.query(Song)
        .join(SongFavorite, SongFavorite.song_id == Song.id)
        .filter(SongFavorite.user_id == current_user.id)
        .order_by(SongFavorite.created_at.desc())
        .all()
    )
    favs = {s.id for s in rows}
    return {"items": [_song_dict(s, current_user, favs) for s in rows]}

@app.post("/api/music")
def create_song(
    data: SongCreate,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    song = Song(
        uploader_id=current_user.id,
        title=data.title.strip(),
        artist=data.artist.strip(),
        album=(data.album or "").strip() or None,
        genre=data.genre,
        lyrics=data.lyrics,
        artwork_url=data.artwork_url,
        audio_url=data.audio_url,
        audio_public_id=data.audio_public_id,
        duration_seconds=data.duration_seconds,
        is_approved=current_user.is_admin,
    )
    db.add(song)
    db.commit()
    db.refresh(song)
    return _song_dict(song, current_user)

@app.post("/api/music/{song_id}/play")
def tick_song_play(song_id: int, db: Session = Depends(get_db)):
    song = db.query(Song).filter(Song.id == song_id, Song.is_approved == True).first()
    if not song:
        raise HTTPException(status_code=404, detail="Song not found")
    song.play_count = (song.play_count or 0) + 1
    db.commit()
    return {"play_count": song.play_count}

@app.post("/api/music/{song_id}/favorite")
def toggle_song_favorite(
    song_id: int,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    song = db.query(Song).filter(Song.id == song_id).first()
    if not song:
        raise HTTPException(status_code=404, detail="Song not found")
    existing = db.query(SongFavorite).filter(
        SongFavorite.user_id == current_user.id, SongFavorite.song_id == song_id
    ).first()
    if existing:
        db.delete(existing)
        db.commit()
        return {"favorited": False}
    db.add(SongFavorite(user_id=current_user.id, song_id=song_id))
    db.commit()
    return {"favorited": True}

@app.patch("/api/music/{song_id}")
def update_song(
    song_id: int, data: SongUpdate,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    song = db.query(Song).filter(Song.id == song_id).first()
    if not song:
        raise HTTPException(status_code=404, detail="Song not found")
    if song.uploader_id != current_user.id and not current_user.is_admin:
        raise HTTPException(status_code=403, detail="Not your song.")
    for field in ("title", "artist", "album", "genre", "lyrics"):
        value = getattr(data, field)
        if value is not None:
            setattr(song, field, value.strip() if field in ("title", "artist", "album") else value)
    if data.album is not None and not data.album.strip():
        song.album = None
    if data.artwork_url is not None:
        song.artwork_url = data.artwork_url or None
    if data.audio_url is not None and data.audio_url != song.audio_url:
        # A new track was uploaded or linked (edits used to drop this silently).
        song.audio_url = data.audio_url
        song.audio_public_id = data.audio_public_id
        song.duration_seconds = data.duration_seconds
    if not current_user.is_admin:
        song.is_approved = False  # metadata edits re-enter moderation
    db.commit()
    db.refresh(song)
    return _song_dict(song, current_user)

@app.delete("/api/music/{song_id}")
def delete_song(
    song_id: int,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    song = db.query(Song).filter(Song.id == song_id).first()
    if not song:
        raise HTTPException(status_code=404, detail="Song not found")
    if song.uploader_id != current_user.id and not current_user.is_admin:
        raise HTTPException(status_code=403, detail="Not your song.")
    db.delete(song)  # the Cloudinary asset stays behind; public_id kept if cleanup is ever added
    db.commit()
    return {"message": "Deleted"}

@app.get("/api/admin/songs")
def admin_list_songs(
    only_pending: bool = False,
    admin: User = Depends(require_admin), db: Session = Depends(get_db),
    params: PaginationParams = Depends(),
):
    query = db.query(Song)
    if only_pending:
        query = query.filter(Song.is_approved == False)
    total = query.count()
    items = query.order_by(Song.created_at.desc()).offset((params.page - 1) * params.page_size).limit(params.page_size).all()
    favs = _favorited_song_ids(admin, [s.id for s in items], db)
    return PaginatedResponse(
        items=[_song_dict(s, admin, favs) for s in items],
        total=total, page=params.page, page_size=params.page_size,
        pages=(total + params.page_size - 1) // params.page_size,
    )

@app.patch("/api/admin/songs/{song_id}/moderate")
def admin_moderate_song(
    song_id: int, approved: bool,
    admin: User = Depends(require_admin), db: Session = Depends(get_db),
):
    song = db.query(Song).filter(Song.id == song_id).first()
    if not song:
        raise HTTPException(status_code=404, detail="Song not found")
    was = song.is_approved
    song.is_approved = approved
    db.commit()
    if approved and not was and song.uploader_id:
        notify(db, song.uploader_id, "approved", "Your song was approved 🎶",
               f"“{song.title}” is now in the Worship Music library.", "/music")
    return {"message": "Approved" if approved else "Unapproved", "is_approved": song.is_approved}

@app.get("/api/stats")
def get_platform_stats(db: Session = Depends(get_db)):
    return {
        "total_lessons": db.query(Lesson).count(),
        "total_categories": db.query(Category).count(),
        "total_sermons": db.query(Sermon).count(),
        "total_devotions": db.query(Devotion).filter(Devotion.is_published == True).count(),
    }

# ==================== USER SETTINGS & STREAKS ====================
@app.patch("/users/me", response_model=UserResponse)
def update_user_profile(
    data: UserUpdate, 
    current_user: User = Depends(get_current_user), 
    db: Session = Depends(get_db)
):
    if data.email and data.email != current_user.email:
        exists = db.query(User).filter(User.email == data.email).first()
        if exists: raise HTTPException(status_code=400, detail="Email already taken")
        current_user.email = data.email
        
    if data.username and data.username != current_user.username:
        if db.query(User.id).filter(sql_func.lower(User.username) == data.username.lower(), User.id != current_user.id).first():
            raise HTTPException(status_code=400, detail="That username is taken.")
        current_user.username = data.username

    if data.faith_journey_stage:
        current_user.faith_journey_stage = data.faith_journey_stage

    if data.show_on_leaderboard is not None:
        current_user.show_on_leaderboard = data.show_on_leaderboard

    if data.new_password:
        if not data.current_password or not verify_password(data.current_password, current_user.hashed_password):
            raise HTTPException(status_code=400, detail="Current password is incorrect")
        current_user.hashed_password = get_password_hash(data.new_password)
        
    db.commit()
    db.refresh(current_user)
    return current_user

# ==================== ADMIN USER MANAGEMENT & IMPERSONATION ====================
@app.get("/api/admin/users")
def admin_list_users(admin: User = Depends(require_admin), db: Session = Depends(get_db), params: PaginationParams = Depends()):
    query = db.query(User)
    total = query.count()
    users = query.order_by(User.created_at.desc()).offset((params.page - 1) * params.page_size).limit(params.page_size).all()
    safe_users = [UserResponse.model_validate(u).model_dump(mode="json") for u in users]
    return {"total_count": total, "users": safe_users, "page": params.page, "page_size": params.page_size}

@app.post("/api/admin/impersonate/{user_id}")
def impersonate_user(user_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    target_user = db.query(User).filter(User.id == user_id).first()
    if not target_user: raise HTTPException(status_code=404, detail="User not found")
    
    token = create_access_token(data={"sub": target_user.email})
    return {"access_token": token, "token_type": "bearer"}

# ==================== CONTENT COMPLETION TRACKING ====================
@app.post("/api/devotions/{devotion_id}/complete")
def mark_devotion_complete(devotion_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    devotion = db.query(Devotion).filter(Devotion.id == devotion_id).first()
    if not devotion:
        raise HTTPException(status_code=404, detail="Devotion not found")

    completion = ContentCompletion(
        user_id=current_user.id,
        content_type="devotion",
        content_id=devotion_id,
    )
    db.add(completion)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
    streak = record_activity(db, current_user)
    return {"message": "Marked as read", "streak": streak}

@app.get("/api/devotions/{devotion_id}/stats")
def get_devotion_stats(devotion_id: int, db: Session = Depends(get_db)):
    count = db.query(ContentCompletion).filter(
        ContentCompletion.content_type == "devotion",
        ContentCompletion.content_id == devotion_id
    ).count()
    return {"completed_count": count}

@app.get("/users/me/completed-devotions")
def get_my_completed_devotions(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(ContentCompletion.content_id).filter(
        ContentCompletion.user_id == current_user.id,
        ContentCompletion.content_type == "devotion"
    ).all()
    return {"completed_ids": [r[0] for r in rows]}

# ==================== LEADERBOARD (OPT-IN) ====================
@app.get("/api/leaderboard")
def get_leaderboard(request: Request, db: Session = Depends(get_db), params: PaginationParams = Depends()):
    """Everyone who opted in (not only people with a completed devotion), ranked
    by completed devotions + plan days, then by their *current* streak (a
    streak that ended days ago no longer counts)."""
    viewer = _optional_user(request, db)
    completions = sql_func.count(ContentCompletion.id)
    base = (
        db.query(User.id, User.username, User.streak_count, User.last_active_date, completions.label("total_completions"))
        .outerjoin(ContentCompletion, ContentCompletion.user_id == User.id)
        .filter(User.show_on_leaderboard == True)
        .group_by(User.id)
    )
    rows = base.order_by(completions.desc(), User.streak_count.desc(), User.id).all()
    cutoff = datetime.now(timezone.utc) - timedelta(hours=48)

    def live_streak(r):
        last = _aware(r.last_active_date)
        return (r.streak_count or 0) if last and last >= cutoff else 0

    ranked = sorted(rows, key=lambda r: (-(r.total_completions or 0), -live_streak(r), r.id))
    total = len(ranked)
    start = (params.page - 1) * params.page_size
    items = [
        {"rank": start + i + 1, "username": r.username, "streak_count": live_streak(r),
         "total_completions": r.total_completions or 0, "is_me": bool(viewer and r.id == viewer.id)}
        for i, r in enumerate(ranked[start:start + params.page_size])
    ]
    me = None
    if viewer:
        for i, r in enumerate(ranked):
            if r.id == viewer.id:
                me = {"rank": i + 1, "total_completions": r.total_completions or 0, "streak_count": live_streak(r)}
        if me is None:
            me = {"rank": None, "opted_in": bool(viewer.show_on_leaderboard)}
    return {"items": items, "total": total, "page": params.page, "page_size": params.page_size,
            "pages": (total + params.page_size - 1) // params.page_size, "me": me}

# ==================== PASSWORD RESET ENDPOINTS ====================

def _hash_reset_token(token: str) -> str:
    """Only a hash of the reset token is stored, so a DB leak can't be used
    to reset anyone's password."""
    return hashlib.sha256(token.encode()).hexdigest()

@app.post("/auth/forgot-password")
async def forgot_password(data: ForgotPasswordRequest, db: Session = Depends(get_db)):
    """Generate a reset token and email it to the user (email sent in the JSON body)."""
    generic = {"message": "If an account with that email exists, a reset link has been sent."}
    user = db.query(User).filter(User.email == data.email).first()
    # Always the same answer, so the endpoint can't be used to find accounts.
    if not user:
        return generic

    token = secrets.token_urlsafe(32)
    user.reset_token = _hash_reset_token(token)
    user.reset_token_expires = datetime.now(timezone.utc) + timedelta(minutes=settings.PASSWORD_RESET_TTL_MINUTES)
    db.commit()

    try:
        await send_password_reset_email(user.email, token, user.username)
    except Exception as e:
        logger.error("reset_email_failed", extra={"error": str(e)})
    return generic


@app.post("/auth/reset-password")
async def reset_password(data: ResetPasswordRequest, db: Session = Depends(get_db)):
    """Validate the token and set the new password. Token and password come
    in the JSON body, never the URL, so they don't end up in server logs."""
    user = db.query(User).filter(
        User.reset_token == _hash_reset_token(data.token),
        User.reset_token_expires > datetime.now(timezone.utc),
    ).first()
    if not user:
        raise HTTPException(status_code=400, detail="Invalid or expired reset token.")

    user.hashed_password = get_password_hash(data.new_password)
    user.reset_token = None  # single use
    user.reset_token_expires = None
    db.commit()
    return {"message": "Password successfully reset. You can now log in."}

# ==================== COMMUNITY CHAT ====================
from chat import CHAT_CONTENT_TYPES, CHAT_REACTIONS, utcnow_naive

def _iso_utc(dt: Optional[datetime]) -> str:
    """Chat times are stored as naive UTC; always send them with an explicit
    offset. Without it browsers read them as local time (3h off in Kampala)."""
    if dt is None:
        return ""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).isoformat()


def _chat_extras(db: Session, msgs: List[ChatMessageModel]) -> Dict[str, dict]:
    """Reply previews and reactions for a batch of messages (2 queries)."""
    ids = [m.id for m in msgs]
    extras: Dict[str, dict] = {i: {"reply_to": None, "reactions": {}} for i in ids}
    if not ids:
        return extras
    for r in db.query(ChatReaction).filter(ChatReaction.message_id.in_(ids)).order_by(ChatReaction.id).all():
        extras[r.message_id]["reactions"].setdefault(r.emoji, []).append(r.user_id)
    parent_ids = {m.reply_to_id for m in msgs if m.reply_to_id}
    if parent_ids:
        parents = {
            p.id: p for p in db.query(ChatMessageModel).options(selectinload(ChatMessageModel.sender))
            .filter(ChatMessageModel.id.in_(parent_ids)).all()
        }
        for m in msgs:
            if m.reply_to_id:
                parent = parents.get(m.reply_to_id)
                extras[m.id]["reply_to"] = {
                    "id": m.reply_to_id,
                    "sender_name": parent.sender.username if parent and parent.sender else None,
                    "snippet": (parent.content or parent.file_name or "Attachment")[:140] if parent else None,
                }
    return extras


def _serialize_chat_message(msg: ChatMessageModel, check_availability: bool = False, sender_name: Optional[str] = None, extras: Optional[dict] = None) -> dict:
    """Shared serializer for live websocket frames and REST history,
    so both always agree on message id (client-side dedupe relies on it).

    `sender_name` avoids touching the lazy-loaded `sender` relationship on a
    detached instance (which raises DetachedInstanceError after expunge)."""
    if sender_name is None:
        state = sa_inspect(msg)
        # Only touch the relationship when it is already loaded or still bound
        # to a live session; a detached unloaded 'sender' would raise.
        if "sender" not in state.unloaded or object_session(msg) is not None:
            sender_name = msg.sender.username if msg.sender else None
    payload = {
        "type": "chat_message",
        "id": msg.id,
        "sender_id": msg.sender_id,
        "sender_name": sender_name,
        "content": msg.content,
        "content_type": msg.content_type,
        "file_id": msg.file_id,
        "file_url": f"/api/chat/files/{msg.file_id}" if msg.file_id else None,
        "file_name": msg.file_name,
        "file_size": msg.file_size,
        "file_content_type": msg.file_content_type,
        "timestamp": _iso_utc(msg.created_at),
        "reply_to": (extras or {}).get("reply_to"),
        "reactions": (extras or {}).get("reactions", {}),
    }
    if msg.file_id:
        payload["file_available"] = (
            (UPLOAD_DIR / msg.file_id).exists() if check_availability else True
        )
    else:
        payload["file_available"] = False
    return payload

@app.websocket("/ws/chat/{user_id}")
async def websocket_chat(websocket: WebSocket, user_id: int):
    token = websocket.query_params.get("token")
    if not token:
        await websocket.close(code=4001)
        return
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        email: str = payload.get("sub")
        if email is None:
            await websocket.close(code=4001)
            return
    except JWTError:
        await websocket.close(code=4001)
        return

    db = db_session()
    try:
        user = db.query(User).filter(User.email == email).first()
        if not user or user.id != user_id:
            await websocket.close(code=4003)
            return
        sender_name = user.username
        sender_is_admin = bool(user.is_admin)
    finally:
        db.close()

    ws_max, ws_window = parse_rate(settings.RATE_LIMIT_WS_MESSAGE)
    came_online = await manager.connect(user_id, websocket, sender_name, sender_is_admin)
    try:
        await websocket.send_json({
            "type": "system",
            "content": "Connected to Community Chat",
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "online": manager.online_list(),
        })
        if came_online:
            await manager.broadcast_presence()
        while True:
            data = await websocket.receive_json()

            try:
                incoming = ChatMessageIn(**data)
            except Exception:
                await websocket.send_json({
                    "type": "error",
                    "code": "invalid_payload",
                    "content": "Malformed message.",
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                })
                continue

            if incoming.type == "typing":
                # Transient, never stored; quietly capped so it can't flood.
                if rate_limiter.is_allowed(f"ws:{user_id}:typing", 30, 60):
                    await manager.broadcast({"type": "typing", "user_id": user_id, "username": sender_name}, exclude=user_id)
                continue

            # Per-user flood control: the HTTP rate-limit middleware cannot
            # see messages once the socket is open.
            if not rate_limiter.is_allowed(
                f"ws:{user_id}:message", ws_max, ws_window
            ):
                await websocket.send_json({
                    "type": "error",
                    "code": "rate_limited",
                    "content": "You are sending too quickly. Please slow down.",
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                })
                continue

            content = incoming.content
            if len(content) > settings.CHAT_MAX_MESSAGE_LENGTH:
                await websocket.send_json({
                    "type": "error",
                    "code": "message_too_long",
                    "content": f"Message too long (max {settings.CHAT_MAX_MESSAGE_LENGTH} characters).",
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                })
                continue

            content_type = "file" if incoming.file_id else "text"
            if content_type not in CHAT_CONTENT_TYPES:
                continue
            if not content and content_type == "text":
                continue

            db = db_session()
            try:
                chat_file = None
                if content_type == "file":
                    chat_file = db.query(ChatFile).filter(
                        ChatFile.file_id == incoming.file_id
                    ).first()
                    if not chat_file or not (UPLOAD_DIR / chat_file.file_id).exists():
                        await websocket.send_json({
                            "type": "error",
                            "code": "file_unavailable",
                            "content": "That upload has expired. Please send the file again.",
                            "timestamp": datetime.now(timezone.utc).isoformat(),
                        })
                        continue
                    content = content[: settings.CHAT_MAX_MESSAGE_LENGTH]

                reply_to_id = None
                reply_to_author = None
                if incoming.reply_to:
                    parent_row = db.query(ChatMessageModel.id, ChatMessageModel.sender_id).filter(ChatMessageModel.id == incoming.reply_to).first()
                    if parent_row:
                        reply_to_id, reply_to_author = parent_row

                record = ChatMessageModel(
                    sender_id=user_id,
                    content=content,
                    content_type=content_type,
                    file_id=chat_file.file_id if chat_file else None,
                    file_name=chat_file.filename if chat_file else None,
                    file_size=chat_file.size if chat_file else None,
                    file_content_type=chat_file.content_type if chat_file else None,
                    reply_to_id=reply_to_id,
                    created_at=utcnow_naive(),
                )
                db.add(record)
                db.commit()
                db.refresh(record, attribute_names=["sender"])  # eager, safe after expunge
                extras = _chat_extras(db, [record])[record.id]
                db.expunge(record)
                if reply_to_author and reply_to_author != user_id:
                    try:
                        notify(db, reply_to_author, "chat_reply", f"{sender_name} replied to you",
                               (content or record.file_name or "Attachment")[:140], "/chat",
                               group_key="chat_reply", push=not manager.is_online(reply_to_author))
                    except Exception as exc:
                        logger.warning("chat_reply_notify_failed", extra={"error": str(exc)})
            except Exception as exc:
                db.rollback()
                logger.error("chat_persist_failed", extra={"error": str(exc)})
                await websocket.send_json({
                    "type": "error",
                    "code": "storage_error",
                    "content": "Message could not be saved. Please try again.",
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                })
                continue
            finally:
                db.close()

            message = _serialize_chat_message(record, sender_name=sender_name, extras=extras)
            # Everyone else, then every tab/device of the sender (once each).
            await manager.broadcast(dict(message), exclude=user_id)
            await manager.send_to_user(user_id, dict(message))
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.warning("chat_socket_error", extra={"user_id": user_id, "error": str(exc)})
    finally:
        # Runs on *every* exit path, so no ghost "online" entries survive
        # an unexpected exception.
        went_offline = await manager.disconnect(user_id, websocket)
        if went_offline:
            try:
                await manager.broadcast_presence()
            except Exception:
                pass

@app.post("/api/chat/upload")
async def upload_chat_file(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
):
    filename = file.filename or "upload"
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=400, detail="File type not allowed")

    client = current_user.id  # per-user, not per-IP: NATs share IPs
    max_req, window = parse_rate(settings.RATE_LIMIT_CHAT_UPLOAD)
    if not rate_limiter.is_allowed(f"{client}:/api/chat/upload", max_req, window):
        raise HTTPException(status_code=429, detail="Too many uploads. Please try again later.")

    file_id = f"{uuid.uuid4().hex}{ext}"
    file_path = UPLOAD_DIR / file_id
    written = 0
    # Stream to disk in chunks so concurrent uploads can't exhaust memory.
    try:
        with open(file_path, "wb") as f:
            while chunk := await file.read(1024 * 1024):
                written += len(chunk)
                if written > settings.CHAT_MAX_FILE_SIZE:
                    raise HTTPException(status_code=400, detail="File too large")
                f.write(chunk)
    except HTTPException:
        file_path.unlink(missing_ok=True)
        raise
    except OSError:
        file_path.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail="Storage error")

    if written == 0:
        file_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="File is empty")

    expires_at = utcnow_naive() + timedelta(seconds=settings.CHAT_TTL_SECONDS)
    db = db_session()
    try:
        db.add(ChatFile(
            file_id=file_id,
            owner_id=current_user.id,
            filename=filename[:255],
            size=written,
            content_type=file.content_type or "application/octet-stream",
            expires_at=expires_at,
        ))
        db.commit()
    except Exception:
        db.rollback()
        file_path.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail="Could not register file")
    finally:
        db.close()

    return {
        "file_id": file_id,
        "file_url": f"/api/chat/files/{file_id}",
        "filename": filename,
        "size": written,
        "content_type": file.content_type,
        "expires_at": expires_at.isoformat(),
    }

@app.get("/api/chat/files/{file_id}")
async def download_chat_file(file_id: str, current_user: User = Depends(get_current_user)):
    # file_id is generated server-side (uuid + whitelisted extension), so it
    # can never escape UPLOAD_DIR. Never trust a client-supplied name here.
    db = db_session()
    try:
        meta = db.query(ChatFile).filter(ChatFile.file_id == file_id).first()
    finally:
        db.close()

    if not meta or is_expired(meta.expires_at):
        raise HTTPException(status_code=HTTP_404_NOT_FOUND, detail="File not found or expired")

    file_path = UPLOAD_DIR / file_id
    if not file_path.exists():
        raise HTTPException(status_code=410, detail="This file is no longer available")

    # A public group room means every member may open shared files; ownership
    # is recorded for audit/moderation rather than used as a read gate.
    # FileResponse(filename=...) already sets Content-Disposition -- do not
    # also pass a manual header, which would send the header twice.
    return FileResponse(
        path=str(file_path),
        filename=meta.filename,
        media_type=meta.content_type,
    )

@app.get("/api/chat/history")
async def get_chat_history(
    limit: int = settings.CHAT_HISTORY_LIMIT,
    before: Optional[str] = None,
    current_user: User = Depends(get_current_user),
):
    """Most recent messages, newest-first query returned chronologically.
    `before` is a created_at isoformat cursor for scrolling back."""
    limit = max(1, min(limit, 200))
    db = db_session()
    try:
        query = db.query(ChatMessageModel).options(
            selectinload(ChatMessageModel.sender)
        )
        if before:
            try:
                cursor = datetime.fromisoformat(before.replace("Z", "+00:00"))
                if cursor.tzinfo is not None:  # stored as naive UTC
                    cursor = cursor.astimezone(timezone.utc).replace(tzinfo=None)
            except ValueError:
                raise HTTPException(status_code=400, detail="Invalid 'before' cursor")
            query = query.filter(ChatMessageModel.created_at < cursor)
        rows = query.order_by(desc(ChatMessageModel.created_at)).limit(limit).all()

        extras = _chat_extras(db, rows)
    finally:
        db.close()

    items = [_serialize_chat_message(r, check_availability=True, extras=extras.get(r.id)) for r in reversed(rows)]
    return {
        "messages": items,
        "has_more": len(rows) == limit,
        "next_cursor": _iso_utc(rows[-1].created_at) if rows else None,
    }

@app.get("/api/chat/online")
async def get_online_users(current_user: User = Depends(get_current_user)):
    return {"online": manager.online_list()}

# ---- reactions & deletion (REST, broadcast live) ----
@app.get("/api/chat/reactions")
def list_chat_reactions():
    return {"reactions": CHAT_REACTIONS}

@app.post("/api/chat/messages/{message_id}/reactions")
async def toggle_chat_reaction(
    message_id: str, data: ChatReactionIn,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    """Add the reaction, or remove it if you already reacted with it."""
    if data.emoji not in CHAT_REACTIONS:
        raise HTTPException(status_code=400, detail="Unsupported reaction.")
    if not db.query(ChatMessageModel.id).filter(ChatMessageModel.id == message_id).first():
        raise HTTPException(status_code=404, detail="Message not found")
    existing = db.query(ChatReaction).filter(
        ChatReaction.message_id == message_id, ChatReaction.user_id == current_user.id, ChatReaction.emoji == data.emoji,
    ).first()
    if existing:
        db.delete(existing)
    else:
        db.add(ChatReaction(message_id=message_id, user_id=current_user.id, emoji=data.emoji))
    try:
        db.commit()
    except IntegrityError:  # double tap raced itself
        db.rollback()
    reactions: Dict[str, list] = {}
    for r in db.query(ChatReaction).filter(ChatReaction.message_id == message_id).order_by(ChatReaction.id).all():
        reactions.setdefault(r.emoji, []).append(r.user_id)
    frame = {"type": "reactions", "id": message_id, "reactions": reactions}
    await manager.broadcast(frame)
    return frame

@app.delete("/api/chat/messages/{message_id}")
async def delete_chat_message(
    message_id: str,
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    """Delete your own message (admins can delete any, for moderation)."""
    msg = db.query(ChatMessageModel).filter(ChatMessageModel.id == message_id).first()
    if not msg:
        raise HTTPException(status_code=404, detail="Message not found")
    if msg.sender_id != current_user.id and not current_user.is_admin:
        raise HTTPException(status_code=403, detail="You can only delete your own messages.")
    db.query(ChatReaction).filter(ChatReaction.message_id == message_id).delete(synchronize_session=False)
    db.query(ChatMessageModel).filter(ChatMessageModel.reply_to_id == message_id).update(
        {ChatMessageModel.reply_to_id: None}, synchronize_session=False
    )
    db.delete(msg)
    db.commit()
    await manager.broadcast({"type": "deleted", "id": message_id})
    return {"message": "Deleted"}
