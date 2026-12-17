from datetime import datetime
from pydantic import Field, BaseModel, ConfigDict, EmailStr, field_serializer, field_validator
from sqlalchemy import inspect as sa_inspect
from typing import Optional, List, Any

# Never serialize these, even if a model object slips into a response.
SENSITIVE_FIELDS = {"hashed_password", "reset_token", "reset_token_expires"}

class UserCreate(BaseModel):
    email: EmailStr
    username: str
    password: str

class UserLogin(BaseModel):
    email: EmailStr
    password: str

class Token(BaseModel):
    access_token: str
    token_type: str

class UserResponse(BaseModel):
    """The only shape a User is ever returned in. No password hash, no reset token."""
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: EmailStr
    username: str
    faith_journey_stage: Optional[str] = None
    is_admin: bool = False
    streak_count: Optional[int] = 0
    longest_streak: Optional[int] = 0
    show_on_leaderboard: Optional[bool] = False
    created_at: Optional[datetime] = None

class ForgotPasswordRequest(BaseModel):
    email: EmailStr

class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str

    @field_validator("new_password")
    @classmethod
    def password_length(cls, v: str) -> str:
        if len(v) < 8:
            raise ValueError("Password must be at least 8 characters.")
        return v

def _http_url(v: Optional[str]) -> Optional[str]:
    """Media links must be plain http(s) URLs (no javascript:, data:, etc.)."""
    if v is None:
        return None
    v = v.strip()
    if not v:
        return None
    if not (v.startswith("https://") or v.startswith("http://")) or len(v) > 500:
        raise ValueError("must be an http(s) link (max 500 characters)")
    return v

def model_to_dict(obj: Any) -> Any:
    """Column values only: relationships (e.g. prayer.user -> User) are never
    followed, so a password hash can't leak through a nested object."""
    if isinstance(obj, dict):
        return {k: v for k, v in obj.items() if k not in SENSITIVE_FIELDS}
    try:
        mapper = sa_inspect(obj).mapper
    except Exception:  # not a SQLAlchemy model (e.g. a plain dict or Row)
        return obj
    return {
        attr.key: getattr(obj, attr.key)
        for attr in mapper.column_attrs
        if attr.key not in SENSITIVE_FIELDS
    }

class PaginatedResponse(BaseModel):
    items: List[Any]
    total: int
    page: int
    page_size: int
    pages: int

    @field_serializer('items')
    def serialize_items(self, items: List[Any]) -> List[dict]:
        return [model_to_dict(item) for item in items]

class PaginationParams(BaseModel):
    page: int = 1
    page_size: int = 20

class DevotionCreate(BaseModel):
    title: str
    date: str
    bible_reference: str
    content: str
    author: str
    is_published: bool = True

class SermonSeriesCreate(BaseModel):
    title: str
    description: str
    speaker_name: str
    thumbnail_url: str | None = None

class SermonCreate(BaseModel):
    title: str
    description: str
    speaker_name: str
    video_url: str
    bible_passage: str | None = None
    video_source: Optional[str] = None      # 'url' | 'cloudinary'
    video_public_id: Optional[str] = None
    duration_seconds: Optional[int] = None

class FactCreate(BaseModel):
    title: str
    category: str
    content: str
    bible_reference: Optional[str] = None
    difficulty_level: Optional[str] = "Beginner"

PRAYER_CATEGORIES = ["Health", "Family", "Studies & Work", "Provision", "Guidance", "Salvation", "Relationships", "Other"]

class PrayerRequestCreate(BaseModel):
    content: str
    is_anonymous: bool = False
    category: Optional[str] = None

    @field_validator("content")
    @classmethod
    def content_ok(cls, v: str) -> str:
        v = (v or "").strip()
        if not v:
            raise ValueError("Please write your prayer request.")
        if len(v) > 2000:
            raise ValueError("Please keep prayer requests under 2000 characters.")
        return v

    @field_validator("category")
    @classmethod
    def category_ok(cls, v: Optional[str]) -> Optional[str]:
        if v in (None, ""):
            return None
        if v not in PRAYER_CATEGORIES:
            raise ValueError(f"category must be one of {PRAYER_CATEGORIES}")
        return v

class UserUpdate(BaseModel):
    email: Optional[EmailStr] = None
    username: Optional[str] = None
    faith_journey_stage: Optional[str] = None
    current_password: Optional[str] = None
    new_password: Optional[str] = None
    show_on_leaderboard: bool | None = None

    @field_validator("username")
    @classmethod
    def username_ok(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return v
        v = v.strip()
        if not 2 <= len(v) <= 40:
            raise ValueError("Username must be 2-40 characters.")
        return v

    @field_validator("new_password")
    @classmethod
    def password_length(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and len(v) < 8:
            raise ValueError("Password must be at least 8 characters.")
        return v

class UserNoteCreate(BaseModel):
    title: str = "Untitled Note"
    note_text: str
    lesson_id: Optional[int] = None
    verse_ref: Optional[str] = None  # e.g. "BSB:JHN:3:16"

class UserNoteUpdate(BaseModel):
    title: Optional[str] = None
    note_text: Optional[str] = None

class ProgressUpdate(BaseModel):
    lesson_id: int
    status: str = "in_progress"
    progress_percentage: int = 0

class ChatMessageIn(BaseModel):
    """Inbound websocket payload. `content_type` is assigned by the server
    (text vs file), so clients only send content or a file_id.
    type "typing" is a transient "is typing…" signal (nothing is stored)."""
    type: str = "message"
    content: Optional[str] = ""
    file_id: Optional[str] = None
    reply_to: Optional[str] = None

    @field_validator("type")
    @classmethod
    def type_allowed(cls, v: str) -> str:
        if v not in {"message", "typing"}:
            raise ValueError("type must be message or typing")
        return v

    @field_validator("content")
    @classmethod
    def strip_content(cls, v: Optional[str]) -> str:
        return (v or "").strip()

# ==================== BIBLE HIGHLIGHTS ====================
HIGHLIGHT_COLORS = {"yellow", "green", "blue", "pink", "orange", "purple"}

class VerseHighlightCreate(BaseModel):
    translation: str = "BSB"  # BSB | KJV
    book_id: str
    chapter: int
    verse_start: int
    verse_end: Optional[int] = None  # defaults to verse_start
    color: str
    note: Optional[str] = None

    @field_validator("color")
    @classmethod
    def color_allowed(cls, v: str) -> str:
        if v not in HIGHLIGHT_COLORS:
            raise ValueError(f"color must be one of {sorted(HIGHLIGHT_COLORS)}")
        return v

    @field_validator("translation")
    @classmethod
    def translation_allowed(cls, v: str) -> str:
        v = (v or "BSB").strip().upper()
        if v not in {"BSB", "KJV"}:
            raise ValueError("translation must be BSB or KJV")
        return v

    @field_validator("book_id")
    @classmethod
    def normalize_book(cls, v: str) -> str:
        v = v.strip().upper()
        if not (2 <= len(v) <= 4):
            raise ValueError("book_id must be a USFX code like GEN, JHN or 1CO")
        return v

class VerseHighlightUpdate(BaseModel):
    color: Optional[str] = None
    note: Optional[str] = None
    # Optional new range: lets the reader extend/shrink an existing highlight.
    verse_start: Optional[int] = None
    verse_end: Optional[int] = None

    @field_validator("color")
    @classmethod
    def color_allowed(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in HIGHLIGHT_COLORS:
            raise ValueError(f"color must be one of {sorted(HIGHLIGHT_COLORS)}")
        return v

# ==================== PRAYER LIFECYCLE ====================
class PrayerAnswerUpdate(BaseModel):
    answered: bool
    note: Optional[str] = None

# ==================== TESTIMONIES ====================
TESTIMONY_CATEGORIES = {"Encouragement", "Healing", "Provision", "Salvation", "Other"}

class TestimonyCreate(BaseModel):
    title: str
    story: str
    category: str = "Encouragement"
    is_anonymous: bool = False
    media_url: Optional[str] = None
    media_public_id: Optional[str] = None
    media_type: Optional[str] = None  # 'video' | 'audio'
    prayer_id: Optional[int] = None

    @field_validator("category")
    @classmethod
    def category_allowed(cls, v: str) -> str:
        if v not in TESTIMONY_CATEGORIES:
            raise ValueError(f"category must be one of {sorted(TESTIMONY_CATEGORIES)}")
        return v

    @field_validator("title", "story")
    @classmethod
    def not_blank(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("is required")
        return v

    @field_validator("media_url")
    @classmethod
    def media_url_ok(cls, v: Optional[str]) -> Optional[str]:
        return _http_url(v)

    @field_validator("media_type")
    @classmethod
    def media_type_ok(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in {"audio", "video"}:
            raise ValueError("media_type must be audio or video")
        return v

class TestimonyUpdate(BaseModel):
    """Every field optional. Send media_url "" (empty) to remove media."""
    title: Optional[str] = None
    story: Optional[str] = None
    category: Optional[str] = None
    is_anonymous: Optional[bool] = None
    media_url: Optional[str] = None
    media_public_id: Optional[str] = None
    media_type: Optional[str] = None

    @field_validator("category")
    @classmethod
    def category_allowed(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in TESTIMONY_CATEGORIES:
            raise ValueError(f"category must be one of {sorted(TESTIMONY_CATEGORIES)}")
        return v

    @field_validator("title", "story")
    @classmethod
    def not_blank(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and not v.strip():
            raise ValueError("cannot be empty")
        return v

    @field_validator("media_url")
    @classmethod
    def media_url_ok(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and not v.strip():
            return ""  # explicit removal
        return _http_url(v)

    @field_validator("media_type")
    @classmethod
    def media_type_ok(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in {"audio", "video"}:
            raise ValueError("media_type must be audio or video")
        return v

# ==================== WORSHIP MUSIC ====================
SONG_GENRES = {"Worship", "Hymn", "Psalm", "Gospel", "Prayer"}

class SongCreate(BaseModel):
    title: str
    artist: str
    album: Optional[str] = None
    genre: str = "Worship"
    lyrics: Optional[str] = None
    artwork_url: Optional[str] = None
    audio_url: str
    audio_public_id: Optional[str] = None
    duration_seconds: Optional[int] = None

    @field_validator("genre")
    @classmethod
    def genre_allowed(cls, v: str) -> str:
        if v not in SONG_GENRES:
            raise ValueError(f"genre must be one of {sorted(SONG_GENRES)}")
        return v

    @field_validator("title", "artist")
    @classmethod
    def not_blank(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("is required")
        return v

    @field_validator("audio_url")
    @classmethod
    def audio_url_ok(cls, v: str) -> str:
        url = _http_url(v)
        if not url:
            raise ValueError("an audio track is required")
        return url

    @field_validator("artwork_url")
    @classmethod
    def artwork_url_ok(cls, v: Optional[str]) -> Optional[str]:
        return _http_url(v)

class SongUpdate(BaseModel):
    title: Optional[str] = None
    artist: Optional[str] = None
    album: Optional[str] = None
    genre: Optional[str] = None
    lyrics: Optional[str] = None
    artwork_url: Optional[str] = None
    # replacing the track (previously ignored on edit)
    audio_url: Optional[str] = None
    audio_public_id: Optional[str] = None
    duration_seconds: Optional[int] = None

    @field_validator("title", "artist")
    @classmethod
    def not_blank(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and not v.strip():
            raise ValueError("cannot be empty")
        return v

    @field_validator("audio_url")
    @classmethod
    def audio_url_ok(cls, v: Optional[str]) -> Optional[str]:
        return _http_url(v) if v is not None else None

    @field_validator("artwork_url")
    @classmethod
    def artwork_url_ok(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and not v.strip():
            return ""  # explicit removal
        return _http_url(v)

    @field_validator("genre")
    @classmethod
    def genre_allowed(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in SONG_GENRES:
            raise ValueError(f"genre must be one of {sorted(SONG_GENRES)}")
        return v


# ==================== BIBLE LESSONS ====================
class LessonGenerateRequest(BaseModel):
    translation: str = "BSB"
    book_id: str
    chapter: int

    @field_validator("translation")
    @classmethod
    def translation_allowed(cls, v: str) -> str:
        v = (v or "BSB").strip().upper()
        if v not in {"BSB", "KJV"}:
            raise ValueError("translation must be BSB or KJV")
        return v

class LessonUpdate(BaseModel):
    status: Optional[str] = None   # 'accepted' | 'draft'
    title: Optional[str] = None
    note: Optional[str] = None

    @field_validator("status")
    @classmethod
    def status_allowed(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in {"accepted", "draft"}:
            raise ValueError("status must be 'accepted' or 'draft'")
        return v


# ==================== AI VOICE ====================
class VoiceChapterRequest(BaseModel):
    translation: str = "BSB"
    book_id: str
    chapter: int

    @field_validator("translation")
    @classmethod
    def translation_allowed(cls, v: str) -> str:
        v = (v or "BSB").strip().upper()
        if v not in {"BSB", "KJV"}:
            raise ValueError("translation must be BSB or KJV")
        return v


class ChatReactionIn(BaseModel):
    emoji: str


class NotesGenerateRequest(LessonGenerateRequest):
    fresh: bool = False   # True: write new notes instead of reusing this chapter's existing ones


class NotesUpdate(BaseModel):
    status: Optional[str] = None          # 'draft' | 'saved'
    personal_note: Optional[str] = Field(default=None, max_length=5000)
    remove_point: Optional[int] = None    # index of a point to take out of your notes

    @field_validator("status")
    @classmethod
    def status_ok(cls, v):
        if v is not None and v not in {"draft", "saved"}:
            raise ValueError("status must be draft or saved")
        return v
