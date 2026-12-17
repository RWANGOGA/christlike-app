import pytest
import os
import sys
import time
import asyncio
import uuid
import threading
from datetime import datetime, timedelta, timezone
from unittest.mock import patch, AsyncMock
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault("RUN_MIGRATIONS_ON_STARTUP", "false")

from database import Base, get_db
from main import app
import main as main_module
from chat import UPLOAD_DIR, active_connections, cleanup_expired_files
from models import User, Devotion, Category, ChatFile
from config import settings
from auth import get_password_hash
from rate_limit import rate_limiter

TEST_DATABASE_URL = "sqlite:///./test_christlike.db"
engine = create_engine(TEST_DATABASE_URL, connect_args={"check_same_thread": False}, poolclass=StaticPool)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()

app.dependency_overrides[get_db] = override_get_db
Base.metadata.create_all(bind=engine)

client = TestClient(app)

@pytest.fixture(autouse=True)
def setup_db():
    Base.metadata.create_all(bind=engine)
    # A previously interrupted run can leave rows behind (file-based SQLite
    # survives the process), which shows up as UNIQUE failures.
    db = TestingSessionLocal()
    for table in reversed(Base.metadata.sorted_tables):
        db.execute(table.delete())
    db.commit()
    db.close()
    rate_limiter._store.clear()
    # The async chat routes open sessions directly (no Depends), so point
    # them at the test engine as well.
    with patch.object(main_module, "db_session", TestingSessionLocal):
        yield
    Base.metadata.drop_all(bind=engine)
    rate_limiter._store.clear()

def test_health_check():
    resp = client.get("/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert "timestamp" in data

def test_register_and_login():
    resp = client.post("/auth/register", json={
        "email": "test@example.com",
        "username": "testuser",
        "password": "password123"
    })
    assert resp.status_code == 200
    data = resp.json()
    assert data["email"] == "test@example.com"
    assert data["username"] == "testuser"

    resp = client.post("/auth/login", data={
        "username": "test@example.com",
        "password": "password123"
    }, headers={"Content-Type": "application/x-www-form-urlencoded"})
    assert resp.status_code == 200
    data = resp.json()
    assert "access_token" in data
    assert data["token_type"] == "bearer"

def test_rate_limiting():
    rate_limiter._store.clear()
    for i in range(6):
        resp = client.post("/auth/login", data={
            "username": "rate@example.com",
            "password": "password123"
        }, headers={"Content-Type": "application/x-www-form-urlencoded"})
    assert resp.status_code == 429

def test_pagination_categories():
    db = TestingSessionLocal()
    for i in range(25):
        cat = Category(name=f"Cat {i}", description="Test", order_index=i)
        db.add(cat)
    db.commit()
    db.close()

    resp = client.get("/api/categories?page=1&page_size=10")
    assert resp.status_code == 200
    data = resp.json()
    assert data["page"] == 1
    assert data["page_size"] == 10
    assert data["total"] == 25
    assert data["pages"] == 3
    assert len(data["items"]) == 10

def test_pagination_devotions():
    db = TestingSessionLocal()
    for i in range(15):
        dev = Devotion(
            title=f"Devotion {i}",
            date=datetime(2024, 1, 1),
            bible_reference="John 3:16",
            content="Test content",
            author="Test",
            is_published=True
        )
        db.add(dev)
    db.commit()
    db.close()

    resp = client.get("/api/devotions?page=2&page_size=5")
    assert resp.status_code == 200
    data = resp.json()
    assert data["page"] == 2
    assert len(data["items"]) == 5

def test_notes_schema_validation():
    db = TestingSessionLocal()
    user = User(email="note@example.com", username="noteuser", hashed_password=get_password_hash("password123"))
    db.add(user)
    db.commit()
    db.refresh(user)
    db.close()

    token_resp = client.post("/auth/login", data={
        "username": "note@example.com",
        "password": "password123"
    }, headers={"Content-Type": "application/x-www-form-urlencoded"})
    token = token_resp.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    resp = client.post("/api/notes", json={
        "title": "My Note",
        "note_text": "This is a test note"
    }, headers=headers)
    assert resp.status_code == 200
    assert resp.json()["title"] == "My Note"

    note_id = resp.json()["id"]
    resp = client.patch(f"/api/notes/{note_id}", json={
        "note_text": "Updated note"
    }, headers=headers)
    assert resp.status_code == 200
    assert resp.json()["note_text"] == "Updated note"

def test_progress_schema_validation():
    db = TestingSessionLocal()
    user = User(email="prog@example.com", username="proguser", hashed_password=get_password_hash("password123"))
    db.add(user)
    db.commit()
    db.refresh(user)
    db.close()

    token_resp = client.post("/auth/login", data={
        "username": "prog@example.com",
        "password": "password123"
    }, headers={"Content-Type": "application/x-www-form-urlencoded"})
    token = token_resp.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    resp = client.post("/api/users/1/progress", json={
        "lesson_id": 1,
        "status": "completed",
        "progress_percentage": 100
    }, headers=headers)
    assert resp.status_code == 200
    assert resp.json()["status"] == "completed"

def test_chat_file_upload():
    db = TestingSessionLocal()
    user = User(email="chat@example.com", username="chatuser", hashed_password=get_password_hash("password123"))
    db.add(user)
    db.commit()
    db.refresh(user)
    db.close()

    token_resp = client.post("/auth/login", data={
        "username": "chat@example.com",
        "password": "password123"
    }, headers={"Content-Type": "application/x-www-form-urlencoded"})
    token = token_resp.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    resp = client.post(
        "/api/chat/upload",
        files={"file": ("test.txt", b"hello world", "text/plain")},
        headers=headers
    )
    assert resp.status_code == 200
    data = resp.json()
    assert "file_id" in data
    assert "file_url" in data
    assert data["filename"] == "test.txt"

def test_chat_online_users():
    db = TestingSessionLocal()
    user = User(email="online@example.com", username="onlineuser", hashed_password=get_password_hash("password123"))
    db.add(user)
    db.commit()
    db.refresh(user)
    db.close()

    token_resp = client.post("/auth/login", data={
        "username": "online@example.com",
        "password": "password123"
    }, headers={"Content-Type": "application/x-www-form-urlencoded"})
    token = token_resp.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    resp = client.get("/api/chat/online", headers=headers)
    assert resp.status_code == 200
    data = resp.json()
    assert "online" in data


# ==================== CHAT: PERSISTENCE / WEBSOCKET ====================
def _make_user(email: str, username: str):
    """Create a user and return (id, auth headers)."""
    db = TestingSessionLocal()
    db.add(User(email=email, username=username, hashed_password=get_password_hash("password123")))
    db.commit()
    db.close()

    token_resp = client.post("/auth/login", data={
        "username": email,
        "password": "password123"
    }, headers={"Content-Type": "application/x-www-form-urlencoded"})
    return token_resp.json()["access_token"]

def _drain_until(sock, predicate, limit=10, timeout=10.0):
    """Read frames until one matches, skipping the 'system' notice sent on
    connect. Runs the blocking receive in a daemon thread with a timeout so a
    dropped frame fails the test in seconds instead of hanging the suite."""
    import queue

    for _ in range(limit):
        results: "queue.Queue" = queue.Queue(maxsize=1)

        def _receive():
            try:
                results.put(("ok", sock.receive_json()))
            except BaseException as exc:  # socket closed / protocol error
                results.put(("error", exc))

        threading.Thread(target=_receive, daemon=True).start()
        try:
            status, frame = results.get(timeout=timeout)
        except queue.Empty:
            raise AssertionError("timed out waiting for a websocket frame")
        if status == "error":
            raise frame
        if predicate(frame):
            return frame
    raise AssertionError("no matching frame received")

def test_chat_upload_rejects_empty_file():
    token = _make_user("empty@example.com", "emptyuser")
    headers = {"Authorization": f"Bearer {token}"}
    resp = client.post(
        "/api/chat/upload",
        files={"file": ("empty.txt", b"", "text/plain")},
        headers=headers,
    )
    assert resp.status_code == 400
    assert "empty" in resp.json()["detail"].lower()

def test_chat_history_requires_auth():
    assert client.get("/api/chat/history").status_code in (401, 403)

def test_chat_websocket_rejects_impersonation():
    """A valid token for user A must not open a socket as user B."""
    token = _make_user("imp1@example.com", "imp1")
    with pytest.raises(Exception):
        with client.websocket_connect(f"/ws/chat/999999?token={token}"):
            pass

def test_chat_websocket_receives_own_message_once():
    token = _make_user("wsdedupe@example.com", "wsdedupe")
    db = TestingSessionLocal()
    uid = db.query(User).filter(User.email == "wsdedupe@example.com").first().id
    db.close()
    headers = {"Authorization": f"Bearer {token}"}

    with client.websocket_connect(f"/ws/chat/{uid}?token={token}") as sock:
        sock.send_json({"content": "hello world"})
        frame = _drain_until(sock, lambda f: f.get("type") == "chat_message")

    assert frame["content"] == "hello world"
    assert frame["content_type"] == "text"
    assert frame["sender_id"] == uid
    assert frame["sender_name"] == "wsdedupe"
    assert frame["id"]

    history = client.get("/api/chat/history", headers=headers).json()["messages"]
    assert [m["id"] for m in history] == [frame["id"]]

def test_chat_websocket_rejects_bad_types_and_empty_then_survives():
    token = _make_user("wsvalid@example.com", "wsvalid")
    db = TestingSessionLocal()
    uid = db.query(User).filter(User.email == "wsvalid@example.com").first().id
    db.close()
    headers = {"Authorization": f"Bearer {token}"}

    with client.websocket_connect(f"/ws/chat/{uid}?token={token}") as sock:
        # Wrong type for `content` -> rejected, socket stays open.
        sock.send_json({"content": 12345})
        err = _drain_until(sock, lambda f: f.get("type") == "error")
        assert err["code"] == "invalid_payload"

        # Empty text and unknown extra keys are dropped without a reply.
        sock.send_json({"content": "   "})
        sock.send_json({"nonsense": True})
        sock.send_json({"content": "still alive"})
        frame = _drain_until(sock, lambda f: f.get("type") == "chat_message")
        assert frame["content"] == "still alive"

    history = client.get("/api/chat/history", headers=headers).json()["messages"]
    assert [m["content"] for m in history] == ["still alive"]

def test_chat_file_message_carries_real_mime_type():
    token = _make_user("wsfile@example.com", "wsfile")
    db = TestingSessionLocal()
    uid = db.query(User).filter(User.email == "wsfile@example.com").first().id
    db.close()
    headers = {"Authorization": f"Bearer {token}"}

    upload = client.post(
        "/api/chat/upload",
        files={"file": ("note.txt", b"persist me", "text/plain")},
        headers=headers,
    )
    assert upload.status_code == 200
    file_id = upload.json()["file_id"]

    with client.websocket_connect(f"/ws/chat/{uid}?token={token}") as sock:
        sock.send_json({"content": "", "file_id": file_id})
        frame = _drain_until(sock, lambda f: f.get("type") == "chat_message")

    assert frame["content_type"] == "file"
    assert frame["file_name"] == "note.txt"
    assert frame["file_content_type"] == "text/plain"
    assert frame["file_size"] == len(b"persist me")

    # Unknown file ids must not create a message with a dangling FK.
    with client.websocket_connect(f"/ws/chat/{uid}?token={token}") as sock:
        sock.send_json({"file_id": "does-not-exist.txt"})
        err = _drain_until(sock, lambda f: f.get("type") == "error")
        assert err["code"] == "file_unavailable"

def test_chat_expired_file_rejected_on_download_and_send():
    token = _make_user("expired@example.com", "expireduser")
    headers = {"Authorization": f"Bearer {token}"}

    upload = client.post(
        "/api/chat/upload",
        files={"file": ("old.txt", b"perished", "text/plain")},
        headers=headers,
    )
    file_id = upload.json()["file_id"]

    db = TestingSessionLocal()
    record = db.query(ChatFile).filter(ChatFile.file_id == file_id).first()
    # Stored exactly as the upload path stores it: aware UTC -> naive UTC on SQLite.
    record.expires_at = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(seconds=5)
    db.commit()
    db.close()

    assert client.get(f"/api/chat/files/{file_id}", headers=headers).status_code == 404

    stop = asyncio.Event()
    stop.set()  # single pass, then return
    asyncio.run(cleanup_expired_files(TestingSessionLocal, stop))

    assert not (UPLOAD_DIR / file_id).exists()
    assert file_id not in [f.file_id for f in TestingSessionLocal().query(ChatFile).all()]

def test_chat_socket_exception_does_not_leave_ghost_online_entry():
    token = _make_user("ghost@example.com", "ghostuser")
    db = TestingSessionLocal()
    uid = db.query(User).filter(User.email == "ghost@example.com").first().id
    db.close()

    with client.websocket_connect(f"/ws/chat/{uid}?token={token}") as sock:
        assert uid in active_connections
        sock.send_json({"content": "raw bytes", "file_id": 12345})

    # Client disconnected -> the handler's finally block must clean up.
    assert uid not in active_connections
    assert client.get("/api/chat/online", headers={"Authorization": f"Bearer {token}"}).json()["online"] == []


# ==================== HIGHLIGHTS / PRAYERS / TESTIMONIES / MUSIC / MEDIA ====================
def _make_admin(email: str, username: str):
    db = TestingSessionLocal()
    db.add(User(email=email, username=username, hashed_password=get_password_hash("password123"), is_admin=True))
    db.commit()
    db.close()
    token_resp = client.post("/auth/login", data={
        "username": email,
        "password": "password123"
    }, headers={"Content-Type": "application/x-www-form-urlencoded"})
    return token_resp.json()["access_token"]

def _hdr(token: str):
    return {"Authorization": f"Bearer {token}"}

def test_highlight_crud_and_ownership():
    ha = _hdr(_make_user("hl1@example.com", "hl1"))
    hb = _hdr(_make_user("hl2@example.com", "hl2"))

    create = client.post("/api/bible/highlights", json={
        "book_id": "jhn", "chapter": 3, "verse_start": 16, "color": "blue", "note": "For God so loved"
    }, headers=ha)
    assert create.status_code == 200
    hid = create.json()["id"]
    assert create.json()["verse_end"] == 16  # range defaults to single verse

    listed = client.get("/api/bible/highlights?book=JHN&chapter=3", headers=ha).json()
    assert len(listed) == 1 and listed[0]["id"] == hid and listed[0]["color"] == "blue"

    patched = client.patch(f"/api/bible/highlights/{hid}", json={"color": "green", "note": "updated"}, headers=ha)
    assert patched.status_code == 200 and patched.json()["color"] == "green"

    # Non-owners cannot touch it (404: the row is invisible outside its owner).
    assert client.patch(f"/api/bible/highlights/{hid}", json={"color": "pink"}, headers=hb).status_code == 404
    assert client.delete(f"/api/bible/highlights/{hid}", headers=hb).status_code == 404

    mine = client.get("/api/bible/highlights/mine", headers=ha).json()
    assert mine["total"] == 1 and mine["items"][0]["book_id"] == "JHN"

    assert client.delete(f"/api/bible/highlights/{hid}", headers=ha).status_code == 200
    assert client.get("/api/bible/highlights?book=JHN&chapter=3", headers=ha).json() == []

def test_highlight_rejects_bad_input():
    h = _hdr(_make_user("hl3@example.com", "hl3"))
    base = {"book_id": "JHN", "chapter": 1, "verse_start": 1}
    assert client.post("/api/bible/highlights", json={**base, "color": "neon"}, headers=h).status_code == 422
    assert client.post("/api/bible/highlights", json={**base, "book_id": "NOTABOOK", "color": "pink"}, headers=h).status_code == 422
    assert client.post("/api/bible/highlights", json={**base, "verse_end": 999, "color": "pink"}, headers=h).status_code == 400
    assert client.post("/api/bible/highlights", json={"book_id": "JHN", "chapter": 1, "verse_start": 5, "verse_end": 2, "color": "pink"}, headers=h).status_code == 400
    assert client.post("/api/bible/highlights", json={**base, "color": "yellow"}).status_code in (401, 403)

def test_prayer_wall_lifecycle():
    ha = _hdr(_make_user("pray1@example.com", "pray1"))
    hb = _hdr(_make_user("pray2@example.com", "pray2"))

    p = client.post("/api/prayer-requests", json={"content": "Healing for mom", "is_anonymous": True}, headers=ha).json()
    pid = p["id"]

    # Praying requires auth and is idempotent per user.
    assert client.post(f"/api/prayer-requests/{pid}/pray").status_code in (401, 403)
    r1 = client.post(f"/api/prayer-requests/{pid}/pray", headers=hb).json()
    r2 = client.post(f"/api/prayer-requests/{pid}/pray", headers=hb).json()
    assert r1["prayed_count"] == 1 and r2["prayed_count"] == 1 and r2["you_prayed"] is True

    # Wall annotates the viewer and never leaks the anonymous author's name.
    wall_b = [x for x in client.get("/api/prayer-requests", headers=hb).json()["items"] if x["id"] == pid][0]
    assert wall_b["author"] == "Anonymous" and wall_b["you_prayed"] and not wall_b["is_mine"]
    wall_a = [x for x in client.get("/api/prayer-requests", headers=ha).json()["items"] if x["id"] == pid][0]
    assert wall_a["is_mine"] and wall_a["author"] == "pray1"

    # Only the owner may mark answered.
    assert client.patch(f"/api/prayer-requests/{pid}/answer", json={"answered": True, "note": "Healed!"}, headers=hb).status_code == 403
    assert client.patch(f"/api/prayer-requests/{pid}/answer", json={"answered": True, "note": "Healed!"}, headers=ha).status_code == 200

    active_ids = [x["id"] for x in client.get("/api/prayer-requests?status_filter=active", headers=ha).json()["items"]]
    assert pid not in active_ids
    answered = [x for x in client.get("/api/prayer-requests?status_filter=answered", headers=ha).json()["items"] if x["id"] == pid][0]
    assert answered["answered_note"] == "Healed!" and answered["answered_at"]

    # Un-marking returns it to the wall.
    client.patch(f"/api/prayer-requests/{pid}/answer", json={"answered": False}, headers=ha)
    assert pid in [x["id"] for x in client.get("/api/prayer-requests?status_filter=active", headers=ha).json()["items"]]

    # A testimony may link the owner's answered prayer, but nobody else's.
    t = client.post("/api/testimonies", json={"title": "God healed her", "story": "Mom is back on her feet.", "prayer_id": pid}, headers=ha)
    assert t.status_code == 200
    tid = t.json()["id"]
    assert t.json()["is_approved"] is False and t.json()["prayer_id"] == pid
    assert client.post("/api/testimonies", json={"title": "x", "story": "y", "prayer_id": pid}, headers=hb).status_code == 400

    # Owner edits stay pending-safe: strangers can't delete.
    assert client.delete(f"/api/testimonies/{tid}", headers=hb).status_code == 403

    mine = client.get("/api/prayer-requests/mine", headers=ha).json()
    assert any(x["id"] == pid for x in mine["items"])

def test_moderation_gating_for_testimonies_and_music():
    ha = _hdr(_make_user("mod1@example.com", "mod1"))
    admin = _hdr(_make_admin("modadmin@example.com", "modadmin"))

    t = client.post("/api/testimonies", json={"title": "T", "story": "S", "category": "Provision"}, headers=ha).json()
    # Pending content never reaches the public feed.
    assert all(x["id"] != t["id"] for x in client.get("/api/testimonies").json()["items"])
    # Only admins may approve.
    assert client.patch(f"/api/admin/testimonies/{t['id']}/moderate?approved=true", headers=ha).status_code == 403
    assert client.patch(f"/api/admin/testimonies/{t['id']}/moderate?approved=true", headers=admin).status_code == 200
    assert any(x["id"] == t["id"] for x in client.get("/api/testimonies").json()["items"])

    s = client.post("/api/music", json={
        "title": "Great Is Thy Faithfulness", "artist": "Test Choir",
        "audio_url": "https://cdn.example.com/song.mp3", "lyrics": "Verse 1…"
    }, headers=ha).json()
    assert s["is_approved"] is False
    assert all(x["id"] != s["id"] for x in client.get("/api/music").json()["items"])
    assert client.patch(f"/api/admin/songs/{s['id']}/moderate?approved=true", headers=ha).status_code == 403
    assert client.patch(f"/api/admin/songs/{s['id']}/moderate?approved=true", headers=admin).status_code == 200
    library = client.get("/api/music").json()["items"]
    played = next(x for x in library if x["id"] == s["id"])
    assert played["is_approved"] and played["play_count"] == 0

    # Play tick + favorite toggle are per-user.
    assert client.post(f"/api/music/{s['id']}/play").json()["play_count"] == 1
    assert client.post(f"/api/music/{s['id']}/favorite", headers=ha).json()["favorited"] is True
    assert any(x["id"] == s["id"] for x in client.get("/api/music/favorites", headers=ha).json()["items"])
    assert client.post(f"/api/music/{s['id']}/favorite", headers=ha).json()["favorited"] is False

    # Admin posts skip the review queue.
    ta = client.post("/api/testimonies", json={"title": "Pastor's word", "story": "S"}, headers=admin).json()
    assert ta["is_approved"] is True

def test_media_upload_degrades_and_validates():
    ha = _hdr(_make_user("media1@example.com", "media1"))

    with patch.object(settings, "CLOUDINARY_CLOUD_NAME", ""), \
         patch.object(settings, "CLOUDINARY_API_KEY", ""), \
         patch.object(settings, "CLOUDINARY_API_SECRET", ""):
        assert client.get("/api/media/status").json() == {"configured": False}
        resp = client.post("/api/media/upload?kind=audio",
                           files={"file": ("song.mp3", b"ID3fake", "audio/mpeg")}, headers=ha)
        assert resp.status_code == 503
        assert "not configured" in resp.json()["detail"].lower()

    with patch.object(settings, "CLOUDINARY_CLOUD_NAME", "test"), \
         patch.object(settings, "CLOUDINARY_API_KEY", "key"), \
         patch.object(settings, "CLOUDINARY_API_SECRET", "secret"):
        assert client.get("/api/media/status").json() == {"configured": True}
        # Extension/type validation runs before any SDK network call.
        bad = client.post("/api/media/upload?kind=audio",
                          files={"file": ("virus.exe", b"mz", "application/octet-stream")}, headers=ha)
        assert bad.status_code == 400 and "unsupported" in bad.json()["detail"].lower()
        wrong_kind = client.post("/api/media/upload?kind=video",
                                 files={"file": ("song.mp3", b"ID3", "audio/mpeg")}, headers=ha)
        assert wrong_kind.status_code == 400
        assert client.post("/api/media/upload?kind=bogus",
                           files={"file": ("a.mp3", b"x", "audio/mpeg")}, headers=ha).status_code == 400
    # Uploads require auth.
    unauth = client.post("/api/media/upload?kind=audio",
                         files={"file": ("song.mp3", b"ID3", "audio/mpeg")})
    assert unauth.status_code in (401, 403)


# ==================== FIXES: BIBLE PROXY / SECURITY ====================
import bible as bible_module
from models import VerseHighlight, ContentCompletion


def test_bible_chapter_is_cached_and_validated():
    bible_module.cache.clear()
    upstream = {"chapter": {"content": [
        {"type": "heading", "content": ["ignored"]},
        {"type": "verse", "number": 1, "content": ["In the beginning", {"text": "was the Word"}]},
    ]}}
    with patch.object(bible_module, "_fetch_json", AsyncMock(return_value=upstream)) as fetch:
        first = client.get("/api/bible/chapter/jhn/1")
        second = client.get("/api/bible/chapter/JHN/1")
        assert first.status_code == 200 and second.json() == first.json()
        assert first.json()[0]["text"] == "In the beginning was the Word"
        assert fetch.await_count == 1  # second read served from cache
        fetch.assert_awaited_with("/BSB/JHN/1.json")

        kjv = client.get("/api/bible/chapter/JHN/1?translation=kjv")
        assert kjv.status_code == 200
        fetch.assert_awaited_with("/eng_kjv/JHN/1.json")

        assert client.get("/api/bible/chapter/JHN/1?translation=NIV").status_code == 400
        assert client.get("/api/bible/chapter/..%2Fx/1").status_code in (400, 404)
        assert client.get("/api/bible/chapter/JHN/0").status_code == 400
        assert client.get("/api/bible/chapter/JHN/999").status_code == 400
    bible_module.cache.clear()


def test_overlapping_highlight_replaces_old_one():
    h = _hdr(_make_user("ov@example.com", "ov"))
    a = client.post("/api/bible/highlights", json={"book_id": "PSA", "chapter": 23, "verse_start": 1, "verse_end": 3, "color": "yellow"}, headers=h).json()
    b = client.post("/api/bible/highlights", json={"book_id": "PSA", "chapter": 23, "verse_start": 3, "verse_end": 4, "color": "green"}, headers=h).json()
    rows = client.get("/api/bible/highlights?book=PSA&chapter=23", headers=h).json()
    assert [r["id"] for r in rows] == [b["id"]]

    # resizing an existing highlight also swallows what it now overlaps
    c = client.post("/api/bible/highlights", json={"book_id": "PSA", "chapter": 23, "verse_start": 6, "color": "blue"}, headers=h).json()
    resized = client.patch(f"/api/bible/highlights/{b['id']}", json={"verse_end": 6}, headers=h)
    assert resized.status_code == 200 and resized.json()["verse_end"] == 6
    rows = client.get("/api/bible/highlights?book=PSA&chapter=23", headers=h).json()
    assert [r["id"] for r in rows] == [b["id"]]
    assert c["id"] != a["id"]

    # KJV highlights are kept separately from BSB ones
    k = client.post("/api/bible/highlights", json={"translation": "kjv", "book_id": "PSA", "chapter": 23, "verse_start": 1, "color": "pink"}, headers=h)
    assert k.status_code == 200
    assert len(client.get("/api/bible/highlights?book=PSA&chapter=23&translation=KJV", headers=h).json()) == 1
    assert len(client.get("/api/bible/highlights?book=PSA&chapter=23", headers=h).json()) == 1


def test_registering_any_email_never_grants_admin():
    for email in ("akjonan256@gmail.com", "admin@example.com"):
        resp = client.post("/auth/register", json={"email": email, "username": email.split("@")[0], "password": "password123"})
        assert resp.status_code == 200 and resp.json()["is_admin"] is False


def test_bootstrap_disabled_without_secret():
    uid = client.post("/auth/register", json={"email": "boot@example.com", "username": "boot", "password": "password123"}).json()["id"]
    with patch.object(main_module, "ADMIN_BOOTSTRAP_SECRET", ""):
        assert client.post(f"/admin/bootstrap/{uid}?secret=").status_code == 404
        assert client.post(f"/admin/bootstrap/{uid}?secret=JOAPP-MASTER-KEY-2026").status_code == 404
    with patch.object(main_module, "ADMIN_BOOTSTRAP_SECRET", "a-long-real-secret"):
        assert client.post(f"/admin/bootstrap/{uid}?secret=wrong").status_code == 403
        assert client.post(f"/admin/bootstrap/{uid}?secret=a-long-real-secret").status_code == 200


def test_user_responses_never_leak_password_hash():
    token = _make_user("leak@example.com", "leak")
    resp = client.patch("/users/me", json={"faith_journey_stage": "Growing"}, headers=_hdr(token))
    assert resp.status_code == 200
    assert "hashed_password" not in resp.json() and "reset_token" not in resp.json()

    admin = _make_admin("adm@example.com", "adm")
    users = client.get("/api/admin/users", headers=_hdr(admin)).json()["users"]
    assert users and all("hashed_password" not in u and "reset_token" not in u for u in users)

    # paginated admin lists only emit columns, never a nested User
    client.post("/api/prayer-requests", json={"content": "pray", "is_anonymous": True}, headers=_hdr(token))
    items = client.get("/api/admin/prayer-requests", headers=_hdr(admin)).json()["items"]
    assert items and "user" not in items[0]
    assert "hashed_password" not in str(items)


def test_progress_requires_owner_or_admin():
    a = _make_user("pa@example.com", "pa")
    b = _make_user("pb@example.com", "pb")
    me = client.get("/users/me", headers=_hdr(a)).json()["id"]
    assert client.get(f"/api/users/{me}/progress").status_code == 401
    assert client.get(f"/api/users/{me}/progress", headers=_hdr(b)).status_code == 403
    assert client.get(f"/api/users/{me}/progress", headers=_hdr(a)).status_code == 200


def test_password_reset_uses_body_and_hashed_single_use_token():
    client.post("/auth/register", json={"email": "rs@example.com", "username": "rs", "password": "password123"})
    sent = {}

    async def fake_send(email, token, username):
        sent["token"] = token

    with patch.object(main_module, "send_password_reset_email", fake_send):
        assert client.post("/auth/forgot-password", json={"email": "rs@example.com"}).status_code == 200
        assert client.post("/auth/forgot-password", json={"email": "nobody@example.com"}).status_code == 200

    db = TestingSessionLocal()
    stored = db.query(User).filter(User.email == "rs@example.com").first().reset_token
    db.close()
    assert stored and stored != sent["token"]  # only the hash is stored

    assert client.post("/auth/reset-password", json={"token": sent["token"], "new_password": "short"}).status_code == 422
    ok = client.post("/auth/reset-password", json={"token": sent["token"], "new_password": "newpassword1"})
    assert ok.status_code == 200
    assert client.post("/auth/reset-password", json={"token": sent["token"], "new_password": "another123"}).status_code == 400
    login = client.post("/auth/login", data={"username": "rs@example.com", "password": "newpassword1"},
                        headers={"Content-Type": "application/x-www-form-urlencoded"})
    assert login.status_code == 200


def test_today_devotion_is_never_future_dated():
    db = TestingSessionLocal()
    today = datetime.now().replace(hour=6, minute=0, second=0, microsecond=0)
    db.add_all([
        Devotion(title="Future", date=today + timedelta(days=3), content="x", is_published=True),
        Devotion(title="Yesterday", date=today - timedelta(days=1), content="x", is_published=True),
    ])
    db.commit()
    assert client.get("/api/devotions/today").json()["title"] == "Yesterday"
    db.add(Devotion(title="Today", date=today, content="x", is_published=True))
    db.commit()
    db.close()
    assert client.get("/api/devotions/today").json()["title"] == "Today"


def test_leaderboard_total_counts_all_opted_in_users():
    db = TestingSessionLocal()
    for i in range(3):
        u = User(email=f"lb{i}@example.com", username=f"lb{i}", hashed_password="x", show_on_leaderboard=True)
        db.add(u)
        db.flush()
        db.add(ContentCompletion(user_id=u.id, content_type="devotion", content_id=1))
    db.commit()
    db.close()
    data = client.get("/api/leaderboard?page=1&page_size=2").json()
    assert len(data["items"]) == 2 and data["total"] == 3 and data["pages"] == 2
