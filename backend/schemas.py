from pydantic import BaseModel, EmailStr, field_serializer, field_validator
from typing import Optional, List, Any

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
    id: int
    email: EmailStr
    username: str
    faith_journey_stage: Optional[str] = None
    is_admin: bool = False

    class Config:
        from_attributes = True

class PaginatedResponse(BaseModel):
    items: List[Any]
    total: int
    page: int
    page_size: int
    pages: int

    @field_serializer('items')
    def serialize_items(self, items: List[Any]) -> List[dict]:
        result = []
        for item in items:
            if hasattr(item, '__dict__') and not isinstance(item, dict):
                result.append({k: v for k, v in item.__dict__.items() if not k.startswith('_')})
            else:
                result.append(item)
        return result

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

class PrayerRequestCreate(BaseModel):
    content: str
    is_anonymous: bool = False

class UserUpdate(BaseModel):
    email: Optional[EmailStr] = None
    faith_journey_stage: Optional[str] = None
    current_password: Optional[str] = None
    new_password: Optional[str] = None
    show_on_leaderboard: bool | None = None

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
    (text vs file), so clients only send content or a file_id."""
    content: Optional[str] = ""
    file_id: Optional[str] = None

    @field_validator("content")
    @classmethod
    def strip_content(cls, v: Optional[str]) -> str:
        return (v or "").strip()

# ==================== BIBLE HIGHLIGHTS ====================
HIGHLIGHT_COLORS = {"yellow", "green", "blue", "pink", "orange", "purple"}

class VerseHighlightCreate(BaseModel):
    translation: str = "BSB"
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

    @field_validator("book_id")
    @classmethod
    def normalize_book(cls, v: str) -> str:
        v = v.strip().upper()
        if not (2 <= len(v) <= 3):
            raise ValueError("book_id must be a 2-3 letter USFX code")
        return v

class VerseHighlightUpdate(BaseModel):
    color: Optional[str] = None
    note: Optional[str] = None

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

class TestimonyUpdate(BaseModel):
    title: Optional[str] = None
    story: Optional[str] = None
    category: Optional[str] = None
    is_anonymous: Optional[bool] = None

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

class SongUpdate(BaseModel):
    title: Optional[str] = None
    artist: Optional[str] = None
    album: Optional[str] = None
    genre: Optional[str] = None
    lyrics: Optional[str] = None
    artwork_url: Optional[str] = None

    @field_validator("genre")
    @classmethod
    def genre_allowed(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in SONG_GENRES:
            raise ValueError(f"genre must be one of {sorted(SONG_GENRES)}")
        return v
