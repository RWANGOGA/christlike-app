import logging
import secrets
from pydantic_settings import BaseSettings, SettingsConfigDict
from typing import List

logger = logging.getLogger("christlike.config")

# Placeholder values that must never be used as real secrets.
_INSECURE_SECRET_KEYS = {"", "change-me-in-production", "your-local-secret-key"}

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # "development" or "production". Production refuses to start without real secrets.
    ENVIRONMENT: str = "development"

    # Apply pending Alembic migrations when the server starts (safe to repeat).
    RUN_MIGRATIONS_ON_STARTUP: bool = True

    DATABASE_URL: str = "postgresql+psycopg://joapp_user:secure_password@db:5432/joapp_db"
    SECRET_KEY: str = ""  # REQUIRED in production: `python -c "import secrets; print(secrets.token_urlsafe(64))"`
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30

    # One-time admin bootstrap. Empty = the /admin/bootstrap endpoint is disabled.
    # Prefer `python make_admin.py you@example.com` on the server instead.
    ADMIN_BOOTSTRAP_SECRET: str = ""

    CORS_ORIGINS: str = "http://localhost:3000,http://localhost:3001,https://christlike-app-1.onrender.com"

    RATE_LIMIT_LOGIN: str = "5/minute"
    RATE_LIMIT_REGISTER: str = "3/minute"
    RATE_LIMIT_API: str = "100/minute"
    RATE_LIMIT_CHAT_UPLOAD: str = "20/minute"
    RATE_LIMIT_WS_MESSAGE: str = "30/minute"

    MAIL_USERNAME: str = ""
    MAIL_PASSWORD: str = ""
    MAIL_FROM: str = ""
    MAIL_PORT: int = 587
    MAIL_SERVER: str = ""
    MAIL_STARTTLS: bool = True
    MAIL_SSL_TLS: bool = False
    FRONTEND_URL: str = "http://localhost:3001"

    BREVO_API_KEY: str = ""

    CLOUDINARY_CLOUD_NAME: str = ""
    CLOUDINARY_API_KEY: str = ""
    CLOUDINARY_API_SECRET: str = ""
    CLOUDINARY_MEDIA_FOLDER: str = "christlike"
    MEDIA_MAX_VIDEO_MB: int = 100
    MEDIA_MAX_AUDIO_MB: int = 40
    MEDIA_MAX_IMAGE_MB: int = 8

    # Bible text proxy (bible.helloao.org) + in-memory chapter cache
    BIBLE_API_BASE_URL: str = "https://bible.helloao.org/api"
    BIBLE_CACHE_MAX_CHAPTERS: int = 2000
    BIBLE_CACHE_TTL_SECONDS: int = 7 * 24 * 3600

    # Chapter lessons. Without GROQ_API_KEY, lessons are built from section
    # headings + cross references only (no AI text).
    GROQ_API_KEY: str = ""
    GROQ_MODEL: str = "llama-3.3-70b-versatile"
    GROQ_BASE_URL: str = "https://api.groq.com/openai/v1"
    LESSONS_PER_HOUR: int = 10  # generations per user per hour

    # AI voice cloning (ElevenLabs). Empty key = feature hidden.
    ELEVENLABS_API_KEY: str = ""
    ELEVENLABS_BASE_URL: str = "https://api.elevenlabs.io"
    ELEVENLABS_MODEL: str = "eleven_multilingual_v2"
    VOICE_CLONE_ALLOWED: str = "admins"     # "admins" or "all": who may create a voice (it costs money)
    VOICE_CHAPTERS_PER_DAY: int = 15         # new chapters generated per user per day (cached ones are free)
    VOICE_SAMPLE_MAX_MB: int = 15
    VOICE_CACHE_DIR: str = "/tmp/voice_cache"  # used when Cloudinary isn't configured

    # Web Push (phone/browser notifications). Generate keys once with
    # `python make_vapid.py`; empty = push hidden, in-app notifications still work.
    VAPID_PUBLIC_KEY: str = ""
    VAPID_PRIVATE_KEY: str = ""
    VAPID_SUBJECT: str = ""                 # mailto:you@example.com (defaults to MAIL_FROM)
    DEFAULT_TIMEZONE: str = "Africa/Kampala"  # for streaks/reminders until a user's browser reports theirs

    PASSWORD_RESET_TTL_MINUTES: int = 60

    CHAT_UPLOAD_DIR: str = "/tmp/chat_uploads"
    CHAT_MAX_FILE_SIZE: int = 50 * 1024 * 1024  # 50MB
    CHAT_TTL_SECONDS: int = 30 * 24 * 3600  # keep uploaded files 30 days
    CHAT_CLEANUP_INTERVAL_SECONDS: int = 3600  # sweep expired files hourly
    CHAT_MAX_MESSAGE_LENGTH: int = 4000
    CHAT_HISTORY_LIMIT: int = 100

    @property
    def cors_origins_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT.strip().lower() == "production"


def _check_secrets(s: Settings) -> Settings:
    if s.SECRET_KEY in _INSECURE_SECRET_KEYS:
        if s.is_production:
            raise RuntimeError(
                "SECRET_KEY is missing or a placeholder. Set a long random SECRET_KEY "
                "in the environment before starting in production."
            )
        # Dev only: random per-process key, so logins reset on every restart.
        s.SECRET_KEY = secrets.token_urlsafe(64)
        logger.warning("SECRET_KEY not set: using a random development key (tokens reset on restart).")
    return s


settings = _check_secrets(Settings())
