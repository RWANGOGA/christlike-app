# backend/models.py
import uuid as _uuid
from sqlalchemy import Column, Integer, String, Text, DateTime, Date, ForeignKey, Boolean, Float, UniqueConstraint, JSON
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from database import Base

# ==================== USER MODELS ====================
class User(Base):
    __tablename__ = "users"
    
    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, index=True, nullable=False)
    username = Column(String(100), unique=True, index=True, nullable=False)
    hashed_password = Column(String(255), nullable=False)
    full_name = Column(String(255))
    faith_journey_stage = Column(String(50))  # 'Seeker', 'New Believer', 'Growing', 'Mature'
    is_admin = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())
    streak_count = Column(Integer, default=0)
    last_active_date = Column(DateTime(timezone=True), nullable=True)
    show_on_leaderboard = Column(Boolean, default=False)  # 👈 opt-in leaderboard visibility
    longest_streak = Column(Integer, default=0)
    timezone = Column(String(64), nullable=True)           # IANA name from the browser, e.g. Africa/Kampala

    # Notification preferences
    notify_prayer = Column(Boolean, default=True)    # someone prayed / a prayer you prayed for was answered
    notify_chat = Column(Boolean, default=True)      # replies to your chat messages
    notify_content = Column(Boolean, default=True)   # your testimony/song was approved, plan finished
    daily_reminder_time = Column(String(5), nullable=True)  # "07:00" local time, or NULL = off
    last_reminder_on = Column(Date, nullable=True)

    # Where you stopped reading (for "Continue reading")
    last_read_translation = Column(String(20), nullable=True)
    last_read_book = Column(String(10), nullable=True)
    last_read_chapter = Column(Integer, nullable=True)
    last_read_at = Column(DateTime(timezone=True), nullable=True)
    
    # NEW: Password Reset Fields
    reset_token = Column(String(255), nullable=True)
    reset_token_expires = Column(DateTime(timezone=True), nullable=True)
    
    # Relationships
    progress = relationship("UserProgress", back_populates="user")
    notes = relationship("UserNote", back_populates="user")
    prayer_requests = relationship("PrayerRequest", back_populates="user")
    highlights = relationship("VerseHighlight", back_populates="user")
    bible_lessons = relationship("BibleLesson", back_populates="user", cascade="all, delete-orphan")
    voice = relationship("UserVoice", back_populates="user", uselist=False, cascade="all, delete-orphan")
    chat_messages = relationship("ChatMessage", back_populates="sender")
    testimonies = relationship("Testimony", back_populates="user")
    uploaded_songs = relationship("Song", back_populates="uploader")
    favorite_songs = relationship("SongFavorite", back_populates="user")
    intercessions = relationship("PrayerIntercession", back_populates="user")

# Bible text is proxied from bible.helloao.org (see bible.py) and never
# stored here. Highlights reference verses by translation/book/chapter/verse.

# ==================== CONTENT CATEGORIES ====================
class Category(Base):
    __tablename__ = "categories"
    
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False)  # e.g., "Time with God", "Personal Growth"
    description = Column(Text)
    icon_url = Column(String(500))
    color = Column(String(20))  # Hex color for UI
    order_index = Column(Integer)
    
    lessons = relationship("Lesson", back_populates="category")

# ==================== LESSONS ====================
class Lesson(Base):
    __tablename__ = "lessons"
    
    id = Column(Integer, primary_key=True, index=True)
    category_id = Column(Integer, ForeignKey("categories.id"))
    title = Column(String(255), nullable=False)
    content = Column(Text)
    bible_reference = Column(String(100))  # e.g., "John 3:16"
    order_index = Column(Integer)
    estimated_duration = Column(Integer)  # in minutes
    is_premium = Column(Boolean, default=False)
    
    category = relationship("Category", back_populates="lessons")

# ==================== SERMON SERIES ====================
class SermonSeries(Base):
    __tablename__ = "sermon_series"
    
    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(255), nullable=False)
    description = Column(Text)
    speaker_name = Column(String(255))
    thumbnail_url = Column(String(500))
    start_date = Column(DateTime)
    is_active = Column(Boolean, default=True)
    
    sermons = relationship("Sermon", back_populates="series")

class Sermon(Base):
    __tablename__ = "sermons"
    
    id = Column(Integer, primary_key=True, index=True)
    series_id = Column(Integer, ForeignKey("sermon_series.id"))
    title = Column(String(255), nullable=False)
    description = Column(Text)
    speaker_name = Column(String(255))
    sermon_date = Column(DateTime)
    bible_passage = Column(String(255))
    video_url = Column(String(500))  # YouTube, Vimeo, or Cloudinary stream URL
    video_source = Column(String(20), default="url")  # 'url' (link paste) | 'cloudinary' (uploaded)
    video_public_id = Column(String(255), nullable=True)  # Cloudinary public_id, enables later replace/delete
    duration_seconds = Column(Integer, nullable=True)  # reported by Cloudinary on upload
    duration_minutes = Column(Integer)
    order_index = Column(Integer)
    
    series = relationship("SermonSeries", back_populates="sermons")

# ==================== DEVOTIONS ====================
class Devotion(Base):
    __tablename__ = "devotions"
    
    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(255), nullable=False)
    date = Column(DateTime, index=True)  # Date for daily devotion
    bible_reference = Column(String(100))
    content = Column(Text, nullable=False)
    reflection_questions = Column(Text)  # JSON array of questions
    prayer = Column(Text)
    author = Column(String(255))
    is_published = Column(Boolean, default=False)

# ==================== FACTS FOR FAITH ====================
class FactForFaith(Base):
    __tablename__ = "facts_for_faith"
    
    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(255), nullable=False)
    category = Column(String(100))  # e.g., "Apologetics", "Bible Facts", "History"
    content = Column(Text, nullable=False)
    bible_reference = Column(String(100))
    difficulty_level = Column(String(20))  # "Beginner", "Intermediate", "Advanced"
    order_index = Column(Integer)

# ==================== PRAYER WALL ====================
class PrayerRequest(Base):
    __tablename__ = "prayer_requests"
    
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"))
    content = Column(Text, nullable=False)
    is_anonymous = Column(Boolean, default=False)
    prayed_count = Column(Integer, default=0)
    is_resolved = Column(Boolean, default=False)
    answered_at = Column(DateTime(timezone=True), nullable=True)
    answered_note = Column(Text, nullable=True)  # short praise report when the owner marks it answered
    category = Column(String(30), nullable=True)  # Health, Family, ... (see PRAYER_CATEGORIES)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    
    user = relationship("User", back_populates="prayer_requests")
    intercessions = relationship("PrayerIntercession", back_populates="prayer", cascade="all, delete-orphan")

class PrayerIntercession(Base):
    """One row per user per prayer request: makes 'I prayed' counts
    per-person and idempotent instead of a freely-incrementable counter."""
    __tablename__ = "prayer_intercessions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    prayer_id = Column(Integer, ForeignKey("prayer_requests.id"), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    last_prayed_at = Column(DateTime(timezone=True), nullable=True)
    times_prayed = Column(Integer, default=1)  # people can pray again on later days

    __table_args__ = (
        UniqueConstraint('user_id', 'prayer_id', name='_user_prayer_uc'),
    )

    user = relationship("User", back_populates="intercessions")
    prayer = relationship("PrayerRequest", back_populates="intercessions")

# ==================== USER PROGRESS & ACTIVITY ====================
class UserProgress(Base):
    __tablename__ = "user_progress"
    
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"))
    lesson_id = Column(Integer, ForeignKey("lessons.id"))
    status = Column(String(20))  # "not_started", "in_progress", "completed"
    completed_at = Column(DateTime(timezone=True))
    progress_percentage = Column(Integer, default=0)
    
    user = relationship("User", back_populates="progress")

class VerseHighlight(Base):
    """Marker-pen highlight over a verse range in the (proxied) Bible text.
    Verse text is never stored in our DB, so highlights key on the reference
    (translation + USFX book id + chapter + verse range), not bible_verses.id."""
    __tablename__ = "verse_highlights"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    translation = Column(String(20), nullable=False, default="BSB")
    book_id = Column(String(10), nullable=False)   # USFX id, e.g. "JHN"
    chapter = Column(Integer, nullable=False)
    verse_start = Column(Integer, nullable=False)
    verse_end = Column(Integer, nullable=False)    # == verse_start for a single verse
    color = Column(String(20), nullable=False)     # allowlisted key: yellow|green|blue|pink|orange|purple
    note = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    user = relationship("User", back_populates="highlights")

class ChapterNote(Base):
    """Fellowship notes for one chapter (see chapter_notes.py). One row per
    reader, translation and chapter: a draft until the reader saves it."""
    __tablename__ = "chapter_notes"
    __table_args__ = (UniqueConstraint("user_id", "translation", "book_id", "chapter", name="uq_chapter_note"),)

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    translation = Column(String(20), nullable=False, default="BSB")
    book_id = Column(String(10), nullable=False)
    chapter = Column(Integer, nullable=False)
    notes = Column(JSON, nullable=False)            # title, big_idea, background, points[], living_it_out[], questions[], prayer, memory_verse
    source = Column(String(10), nullable=False, default="outline")  # 'ai' | 'outline'
    status = Column(String(10), nullable=False, default="draft", index=True)  # 'draft' | 'saved'
    personal_note = Column(Text, nullable=True)     # the reader's own reflection
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    saved_at = Column(DateTime(timezone=True), nullable=True)


class BibleLesson(Base):
    """A lesson drawn from one chapter section, with connections to other
    books. Created as a draft; the reader accepts (keeps) or discards it."""
    __tablename__ = "bible_lessons"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    translation = Column(String(20), nullable=False, default="BSB")
    book_id = Column(String(10), nullable=False)
    chapter = Column(Integer, nullable=False)
    verse_start = Column(Integer, nullable=False)
    verse_end = Column(Integer, nullable=False)
    key_verse = Column(Integer, nullable=True)
    key_verse_text = Column(Text, nullable=True)
    title = Column(String(255), nullable=False)
    summary = Column(Text, nullable=True)
    explanation = Column(Text, nullable=True)
    application = Column(Text, nullable=True)
    reflection_question = Column(Text, nullable=True)
    prayer = Column(Text, nullable=True)
    connections = Column(JSON, nullable=False, default=list)  # [{reference, book_id, chapter, verse_start, verse_end, text, why, score}]
    source = Column(String(10), nullable=False, default="study")   # 'ai' | 'study'
    status = Column(String(10), nullable=False, default="draft", index=True)  # 'draft' | 'accepted'
    note = Column(Text, nullable=True)   # the reader's own reflection
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    accepted_at = Column(DateTime(timezone=True), nullable=True)

    user = relationship("User", back_populates="bible_lessons")

class UserVoice(Base):
    """A user's AI clone of their *own* voice (ElevenLabs). One per user.
    The recording itself is never stored here: it goes straight to the
    provider, and only the provider's voice id is kept."""
    __tablename__ = "user_voices"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, unique=True)
    provider = Column(String(20), nullable=False, default="elevenlabs")
    provider_voice_id = Column(String(100), nullable=False)
    name = Column(String(120), nullable=False)
    consent_text = Column(Text, nullable=False)          # what the user agreed to
    consented_at = Column(DateTime(timezone=True), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    user = relationship("User", back_populates="voice")


class VoiceChapter(Base):
    """One Bible chapter rendered in a user's cloned voice (cached audio)."""
    __tablename__ = "voice_chapters"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    provider_voice_id = Column(String(100), nullable=False)
    translation = Column(String(20), nullable=False)
    book_id = Column(String(10), nullable=False)
    chapter = Column(Integer, nullable=False)
    audio_url = Column(String(500), nullable=False)
    storage = Column(String(20), nullable=False)          # 'cloudinary' | 'disk'
    storage_key = Column(String(255), nullable=False)     # Cloudinary public_id or disk filename
    characters = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), index=True)

    __table_args__ = (
        UniqueConstraint('provider_voice_id', 'translation', 'book_id', 'chapter', name='_voice_chapter_uc'),
    )

class UserNote(Base):
    __tablename__ = "user_notes"
    
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"))
    title = Column(String(255), default="Untitled Note")
    lesson_id = Column(Integer, ForeignKey("lessons.id"), nullable=True)
    verse_ref = Column(String(40), nullable=True)  # "BSB:JHN:3:16" — notes now anchor to proxied verses
    note_text = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())
    
    user = relationship("User", back_populates="notes")

# ==================== TESTIMONIES ====================
class Testimony(Base):
    __tablename__ = "testimonies"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    story = Column(Text, nullable=False)
    category = Column(String(50), default="Encouragement")  # Encouragement|Healing|Provision|Salvation|Other
    is_anonymous = Column(Boolean, default=False)
    media_url = Column(String(500), nullable=True)        # Cloudinary secure_url (optional video/audio)
    media_public_id = Column(String(255), nullable=True)
    media_type = Column(String(10), nullable=True)        # 'video' | 'audio'
    is_approved = Column(Boolean, default=False, index=True)  # admin-curated wall; admin uploads auto-approve
    prayer_id = Column(Integer, ForeignKey("prayer_requests.id"), nullable=True)  # link to an answered request
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    user = relationship("User", back_populates="testimonies")

# ==================== WORSHIP MUSIC ====================
class Song(Base):
    __tablename__ = "songs"

    id = Column(Integer, primary_key=True, index=True)
    uploader_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    artist = Column(String(255), nullable=False)
    album = Column(String(255), nullable=True)
    genre = Column(String(50), default="Worship")  # Worship|Hymn|Psalm|Gospel|Prayer
    lyrics = Column(Text, nullable=True)
    artwork_url = Column(String(500), nullable=True)
    audio_url = Column(String(500), nullable=False)          # Cloudinary secure_url
    audio_public_id = Column(String(255), nullable=True)
    duration_seconds = Column(Integer, nullable=True)
    play_count = Column(Integer, default=0)
    is_approved = Column(Boolean, default=False, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    uploader = relationship("User", back_populates="uploaded_songs")
    favorited_by = relationship("SongFavorite", back_populates="song", cascade="all, delete-orphan")

class SongFavorite(Base):
    __tablename__ = "song_favorites"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    song_id = Column(Integer, ForeignKey("songs.id"), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        UniqueConstraint('user_id', 'song_id', name='_user_song_uc'),
    )

    user = relationship("User", back_populates="favorite_songs")
    song = relationship("Song", back_populates="favorited_by")

# ==================== COMMUNITY CHAT ====================
class ChatFile(Base):
    """Metadata for a file uploaded through the community chat.
    The bytes live on disk under CHAT_UPLOAD_DIR keyed by file_id;
    this row outlives the payload so persisted messages can report
    'file expired' instead of silently 404ing."""
    __tablename__ = "chat_files"

    file_id = Column(String(120), primary_key=True)  # uuid + extension, doubles as the disk filename
    owner_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    filename = Column(String(255), nullable=False)
    size = Column(Integer, nullable=False)
    content_type = Column(String(100), default="application/octet-stream")
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    expires_at = Column(DateTime(timezone=True), nullable=True, index=True)

    owner = relationship("User", backref="chat_files")

class ChatMessage(Base):
    """Persisted community chat message. id is a server-assigned uuid string
    so clients can dedupe live websocket echoes against restored history."""
    __tablename__ = "chat_messages"

    id = Column(String(36), primary_key=True, default=lambda: str(_uuid.uuid4()))
    sender_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    content = Column(Text, nullable=False, default="")
    content_type = Column(String(20), nullable=False, default="text")  # text | file
    file_id = Column(String(120), ForeignKey("chat_files.file_id"), nullable=True)
    file_name = Column(String(255), nullable=True)
    file_size = Column(Integer, nullable=True)
    file_content_type = Column(String(100), nullable=True)
    reply_to_id = Column(String(36), ForeignKey("chat_messages.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), index=True)

    sender = relationship("User", back_populates="chat_messages")


class ChatReaction(Base):
    """One emoji reaction by one user on one chat message."""
    __tablename__ = "chat_reactions"

    id = Column(Integer, primary_key=True, index=True)
    message_id = Column(String(36), ForeignKey("chat_messages.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    emoji = Column(String(16), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        UniqueConstraint('message_id', 'user_id', 'emoji', name='_chat_reaction_uc'),
    )

# ==================== CONTENT COMPLETION TRACKING ====================
class ContentCompletion(Base):
    """Tracks when a user marks a piece of content (devotion, sermon, fact)
    as read/watched/completed. content_type + content_id lets this cover
    multiple content kinds without needing a separate table for each."""
    __tablename__ = "content_completions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    content_type = Column(String(50), nullable=False)  # "devotion", "sermon", "fact"
    content_id = Column(Integer, nullable=False)
    completed_at = Column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        UniqueConstraint('user_id', 'content_type', 'content_id', name='_user_content_uc'),
    )

# ==================== ENGAGEMENT: ACTIVITY, PLANS, PRAYER LIST, NOTIFICATIONS ====================
class ActivityDay(Base):
    """One row per user per local day with any real activity (reading,
    devotion, plan day, prayer). Drives streaks and the weekly strip."""
    __tablename__ = "activity_days"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    day = Column(Date, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (UniqueConstraint('user_id', 'day', name='_user_activity_day_uc'),)


class ReadingPlanEnrollment(Base):
    """A user following one of the built-in reading plans (see plans.py)."""
    __tablename__ = "reading_plan_enrollments"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    plan_id = Column(String(50), nullable=False)
    started_at = Column(DateTime(timezone=True), server_default=func.now())
    completed_at = Column(DateTime(timezone=True), nullable=True)

    days = relationship("ReadingPlanDay", back_populates="enrollment", cascade="all, delete-orphan")
    __table_args__ = (UniqueConstraint('user_id', 'plan_id', name='_user_plan_uc'),)


class ReadingPlanDay(Base):
    __tablename__ = "reading_plan_days"

    id = Column(Integer, primary_key=True, index=True)
    enrollment_id = Column(Integer, ForeignKey("reading_plan_enrollments.id", ondelete="CASCADE"), nullable=False, index=True)
    day = Column(Integer, nullable=False)
    completed_at = Column(DateTime(timezone=True), server_default=func.now())

    enrollment = relationship("ReadingPlanEnrollment", back_populates="days")
    __table_args__ = (UniqueConstraint('enrollment_id', 'day', name='_plan_day_uc'),)


class PrayerFollow(Base):
    """'My prayer list': requests someone has committed to keep praying for."""
    __tablename__ = "prayer_follows"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    prayer_id = Column(Integer, ForeignKey("prayer_requests.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (UniqueConstraint('user_id', 'prayer_id', name='_user_prayer_follow_uc'),)


class Notification(Base):
    """In-app notification (also sent as a phone/browser push when enabled)."""
    __tablename__ = "notifications"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    kind = Column(String(30), nullable=False)          # prayed | prayer_answered | chat_reply | approved | plan_done
    title = Column(String(200), nullable=False)
    body = Column(Text, nullable=True)
    link = Column(String(300), nullable=True)
    group_key = Column(String(100), nullable=True, index=True)  # unread notices with the same key are merged
    is_read = Column(Boolean, default=False, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), index=True)


class PushSubscription(Base):
    """A browser/phone Web Push subscription for one device."""
    __tablename__ = "push_subscriptions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    endpoint = Column(String(600), nullable=False, unique=True)
    p256dh = Column(String(200), nullable=False)
    auth = Column(String(100), nullable=False)
    user_agent = Column(String(300), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
