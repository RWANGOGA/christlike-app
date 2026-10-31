"""Cloudinary-backed media storage for sermons, testimonies and worship music.

The app server never stores or proxies media bytes: files are streamed
straight from Cloudinary's CDN URLs. When the CLOUDINARY_* settings are not
configured, every entry point raises HTTP 503 so the UI can fall back to
link-pasting instead of crashing.
"""
from fastapi import HTTPException, UploadFile
from config import settings

# extension -> (resource_type, media kind)
ALLOWED_MEDIA = {
    # video
    "mp4": ("video", "video"), "mov": ("video", "video"), "webm": ("video", "video"),
    "avi": ("video", "video"), "mkv": ("video", "video"),
    # audio
    "mp3": ("audio", "audio"), "m4a": ("audio", "audio"), "wav": ("audio", "audio"),
    "ogg": ("audio", "audio"), "aac": ("audio", "audio"), "flac": ("audio", "audio"),
    # images (album artwork / thumbnails)
    "jpg": ("image", "image"), "jpeg": ("image", "image"), "png": ("image", "image"),
    "webp": ("image", "image"),
}

MAX_BYTES_BY_KIND = {
    "video": lambda: settings.MEDIA_MAX_VIDEO_MB * 1024 * 1024,
    "audio": lambda: settings.MEDIA_MAX_AUDIO_MB * 1024 * 1024,
    "image": lambda: settings.MEDIA_MAX_IMAGE_MB * 1024 * 1024,
}


def cloudinary_configured() -> bool:
    return bool(
        settings.CLOUDINARY_CLOUD_NAME
        and settings.CLOUDINARY_API_KEY
        and settings.CLOUDINARY_API_SECRET
    )


def _require_cloudinary():
    if not cloudinary_configured():
        raise HTTPException(
            status_code=503,
            detail="Media storage not configured. Ask an admin to set the CLOUDINARY_* variables.",
        )


def _validate(filename: str, size_hint: int | None, kind: str) -> str:
    ext = (filename or "").rsplit(".", 1)[-1].lower()
    if ext not in ALLOWED_MEDIA or ALLOWED_MEDIA[ext][1] != kind:
        allowed = sorted(e for e, (_, k) in ALLOWED_MEDIA.items() if k == kind)
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported {kind} file '.{ext}'. Allowed: {', '.join(allowed)}",
        )
    if size_hint is not None and size_hint > MAX_BYTES_BY_KIND[kind]():
        raise HTTPException(
            status_code=413,
            detail=f"File too large (max {MAX_BYTES_BY_KIND[kind]() // (1024 * 1024)} MB).",
        )
    return ext


def configure_sdk():
    """Lazily configure the SDK so importing this module never needs env vars."""
    import cloudinary
    cloudinary.config(
        cloud_name=settings.CLOUDINARY_CLOUD_NAME,
        api_key=settings.CLOUDINARY_API_KEY,
        api_secret=settings.CLOUDINARY_API_SECRET,
        secure=True,
    )


async def upload_media(file: UploadFile, kind: str, prefix: str) -> dict:
    """Chunked upload of an FastAPI UploadFile to Cloudinary.

    Returns {public_id, secure_url, bytes, duration, format, kind}.
    `kind` is one of: video | audio | image.
    """
    _require_cloudinary()
    ext = _validate(file.filename, file.size, kind)
    resource_type = ALLOWED_MEDIA[ext][0]

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Empty file.")
    if len(data) > MAX_BYTES_BY_KIND[kind]():
        raise HTTPException(
            status_code=413,
            detail=f"File too large (max {MAX_BYTES_BY_KIND[kind]() // (1024 * 1024)} MB).",
        )

    configure_sdk()
    from cloudinary.uploader import upload_large

    try:
        result = upload_large(
            data,
            resource_type=resource_type,
            folder=settings.CLOUDINARY_MEDIA_FOLDER,
            public_id=f"{prefix}-{ext}",
            chunk_size=20 * 1024 * 1024,
            timeout=600,
        )
    except Exception as exc:  # cloudinary raises broad Error types
        raise HTTPException(status_code=502, detail=f"Media upload failed: {exc}")

    return {
        "public_id": result.get("public_id"),
        "secure_url": result.get("secure_url"),
        "bytes": result.get("bytes", len(data)),
        "duration": result.get("duration"),  # seconds, present for audio/video
        "format": result.get("format", ext),
        "kind": kind,
    }
