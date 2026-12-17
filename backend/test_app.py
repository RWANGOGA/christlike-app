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
    import engagement as _engagement
    with patch.object(main_module, "db_session", TestingSessionLocal), patch.object(_engagement, "session_factory", TestingSessionLocal):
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


# ==================== CHAPTER LESSONS ====================
import lessons as lessons_module
from models import BibleLesson


def _fake_helloao():
    """Minimal helloao: books, chapters (with headings) and cross references."""
    def verses(n, word):
        return [{"type": "verse", "number": i, "content": [f"{word} verse {i}."]} for i in range(1, n + 1)]

    jhn3 = [{"type": "heading", "content": ["Jesus and Nicodemus"]}] + verses(8, "John3")[:8]
    jhn3.insert(7, {"type": "heading", "content": ["For God So Loved the World"]})  # before v7
    chapters = {
        "/BSB/JHN/3.json": jhn3,
        "/BSB/ROM/5.json": verses(10, "Romans5"),
        "/BSB/ROM/6.json": verses(10, "Romans6"),
        "/BSB/ROM/8.json": verses(10, "Romans8"),
        "/BSB/EPH/2.json": verses(10, "Ephesians2"),
        "/BSB/NUM/21.json": verses(10, "Numbers21"),
    }
    xref = {"dataset": "open-cross-ref", "book": "JHN", "chapter": {"number": 3, "content": [
        {"verse": 3, "references": [
            {"book": "JHN", "chapter": 3, "verse": 5, "score": 90},          # same chapter: excluded
            {"book": "ROM", "chapter": 6, "verse": 4, "score": 40},
            {"book": "ROM", "chapter": 8, "verse": 1, "score": 30},
            {"book": "ROM", "chapter": 5, "verse": 1, "score": 20},           # 3rd Romans: over book limit
        ]},
        {"verse": 7, "references": [
            {"book": "ROM", "chapter": 5, "verse": 8, "endVerse": 9, "score": 80},
            {"book": "EPH", "chapter": 2, "verse": 4, "endVerse": 9, "score": 50},  # capped to 3 verses
            {"book": "NUM", "chapter": 21, "verse": 9, "score": 10},
        ]},
    ]}}
    books = {"books": [
        {"id": b, "commonName": n, "numberOfChapters": c}
        for b, n, c in [("NUM", "Numbers", 36), ("JHN", "John", 21), ("ROM", "Romans", 16), ("EPH", "Ephesians", 6)]
    ]}

    async def fetch(path):
        if path.endswith("books.json"):
            return books
        if path.startswith("/d/open-cross-ref/"):
            return xref
        if path in chapters:
            return {"chapter": {"content": chapters[path]}}
        raise HTTPException(status_code=404, detail="Not found")
    return fetch


def test_lessons_study_mode_are_grounded_and_reviewable():
    bible_module.cache.clear()
    ha = _hdr(_make_user("les1@example.com", "les1"))
    hb = _hdr(_make_user("les2@example.com", "les2"))
    with patch.object(bible_module, "_fetch_json", _fake_helloao()), patch.object(settings, "GROQ_API_KEY", ""):
        resp = client.post("/api/bible/lessons/generate", json={"book_id": "jhn", "chapter": 3}, headers=ha)
        assert resp.status_code == 200, resp.text
        body = resp.json()
        items = body["items"]
        assert body["ai"] is False
        assert [l["title"] for l in items] == ["Jesus and Nicodemus", "For God So Loved the World"]
        assert all(l["status"] == "draft" and l["source"] == "study" for l in items)
        first, second = items
        assert (first["verse_start"], first["verse_end"], second["verse_start"]) == (1, 6, 7)
        refs1 = [c["reference"] for c in first["connections"]]
        assert refs1 == ["Romans 6:4", "Romans 8:1"]            # same chapter dropped, max 2 per book
        assert first["key_verse"] == 3
        eph = next(c for c in second["connections"] if c["book_id"] == "EPH")
        assert eph["reference"] == "Ephesians 2:4\u20136" and eph["text"].count("verse") == 3
        assert second["connections"][0]["text"] == "Romans5 verse 8. Romans5 verse 9."
        assert all(l["reflection_question"] for l in items)

        # accept one, discard the other
        acc = client.patch(f"/api/bible/lessons/{first['id']}", json={"status": "accepted", "note": "Born again"}, headers=ha)
        assert acc.status_code == 200 and acc.json()["status"] == "accepted" and acc.json()["accepted_at"]
        assert client.patch(f"/api/bible/lessons/{first['id']}", json={"status": "bogus"}, headers=ha).status_code == 422
        assert client.delete(f"/api/bible/lessons/{second['id']}", headers=ha).status_code == 200

        # other users can't see or touch them
        assert client.patch(f"/api/bible/lessons/{first['id']}", json={"status": "draft"}, headers=hb).status_code == 404
        assert client.get("/api/bible/lessons/mine", headers=hb).json()["total"] == 0

        # regenerating replaces drafts but keeps accepted lessons
        again = client.post("/api/bible/lessons/generate", json={"book_id": "JHN", "chapter": 3}, headers=ha).json()["items"]
        assert sum(l["status"] == "accepted" for l in again) == 1 and sum(l["status"] == "draft" for l in again) == 2
        again = client.post("/api/bible/lessons/generate", json={"book_id": "JHN", "chapter": 3}, headers=ha).json()["items"]
        assert len(again) == 3

        mine = client.get("/api/bible/lessons/mine", headers=ha).json()
        assert mine["total"] == 1 and mine["items"][0]["note"] == "Born again"
        chapter_list = client.get("/api/bible/lessons?book=JHN&chapter=3", headers=ha).json()["items"]
        assert len(chapter_list) == 3

        assert client.post("/api/bible/lessons/generate", json={"book_id": "JHN", "chapter": 3}).status_code == 401
        assert client.post("/api/bible/lessons/generate", json={"book_id": "XX!", "chapter": 3}, headers=ha).status_code == 400
    bible_module.cache.clear()


def test_lessons_ai_text_cannot_invent_references():
    bible_module.cache.clear()
    h = _hdr(_make_user("les3@example.com", "les3"))
    seen = {}

    async def fake_ai(translation, chapter, plan):
        seen["ids"] = [c["id"] for s in plan["sections"] for c in s["candidates"]]
        first_id = plan["sections"][0]["candidates"][0]["id"]
        return [
            {"section": 0, "title": "Born from above", "summary": "Jesus teaches Nicodemus.",
             "explanation": "New birth is God's work.", "application": "Trust him.",
             "reflection_question": "What does new birth mean?", "prayer": "Lord, renew me.",
             "connections": [{"id": first_id, "why": "Both describe new life."},
                             {"id": "C999", "why": "invented"}, {"id": first_id, "why": "duplicate"}]},
            {"section": 7, "title": "out of range"},
            "garbage",
        ]

    with patch.object(bible_module, "_fetch_json", _fake_helloao()), patch.object(lessons_module, "_ai_lessons", fake_ai):
        body = client.post("/api/bible/lessons/generate", json={"book_id": "JHN", "chapter": 3}, headers=h).json()
    first, second = body["items"]
    assert body["ai"] is True
    assert first["source"] == "ai" and first["title"] == "Born from above" and first["prayer"] == "Lord, renew me."
    assert [c["why"] for c in first["connections"]] == ["Both describe new life."]
    assert second["source"] == "study"   # the AI skipped it, so the grounded version stays
    bible_module.cache.clear()


def test_lessons_without_headings_split_into_passages():
    sections = [{"heading": None, "verse_start": 1, "verse_end": 31}]
    verses = [{"verse": i} for i in range(1, 32)]
    plan = lessons_module._plan_sections(sections, verses)
    assert len(plan) == 4 and plan[0]["verse_start"] == 1 and plan[-1]["verse_end"] == 31
    many = [{"heading": f"H{i}", "verse_start": i * 3 + 1, "verse_end": i * 3 + 3} for i in range(9)]
    merged = lessons_module._plan_sections(many, [{"verse": 27}])
    assert len(merged) == 5 and merged[0]["verse_start"] == 1 and merged[-1]["verse_end"] == 27


def test_groq_request_and_parsing():
    import httpx as _httpx, json as _json
    captured = {}

    def handler(request):
        captured["url"] = str(request.url)
        captured["auth"] = request.headers["authorization"]
        captured["body"] = _json.loads(request.content)
        content = _json.dumps({"lessons": [{"section": 0, "title": "T"}]})
        return _httpx.Response(200, json={"choices": [{"message": {"content": content}}]})

    real_client = _httpx.AsyncClient
    plan = {"book_name": "John", "verses": [{"verse": 1, "text": "In the beginning"}],
            "sections": [{"verse_start": 1, "verse_end": 1, "headings": [], "key_verse": 1,
                          "candidates": [{"id": "C1", "reference": "Genesis 1:1", "text": "In the beginning God"}]}]}
    with patch.object(settings, "GROQ_API_KEY", "gsk_test"), \
         patch.object(lessons_module.httpx, "AsyncClient", lambda **kw: real_client(transport=_httpx.MockTransport(handler), **kw)):
        result = asyncio.run(lessons_module._ai_lessons("BSB", 1, plan))
    assert result == [{"section": 0, "title": "T"}]
    assert captured["url"].endswith("/openai/v1/chat/completions")
    assert captured["auth"] == "Bearer gsk_test"
    assert captured["body"]["response_format"] == {"type": "json_object"}
    assert "Genesis 1:1" in captured["body"]["messages"][1]["content"]

    def failing(request):
        return _httpx.Response(500)
    with patch.object(settings, "GROQ_API_KEY", "gsk_test"), \
         patch.object(lessons_module.httpx, "AsyncClient", lambda **kw: real_client(transport=_httpx.MockTransport(failing), **kw)):
        assert asyncio.run(lessons_module._ai_lessons("BSB", 1, plan)) is None


# ==================== AI VOICE ====================
import voice as voice_module
from models import UserVoice, VoiceChapter


def test_voice_chunking_respects_limit_and_sentences():
    text = " ".join(f"Sentence number {i} is here." for i in range(400))
    chunks = voice_module.split_chunks(text, limit=500)
    assert all(len(c) <= 500 for c in chunks)
    assert all(c.endswith(".") for c in chunks[:-1])
    assert " ".join(chunks) == text


def test_voice_clone_consent_permissions_and_chapter_cache(tmp_path):
    admin = _hdr(_make_admin("va@example.com", "va"))
    user = _hdr(_make_user("vu@example.com", "vu"))
    calls = {"create": 0, "synth": 0, "delete": []}

    async def fake_create(name, sample, filename, content_type):
        calls["create"] += 1
        return f"voice{calls['create']}"

    async def fake_synth(voice_id, text):
        calls["synth"] += 1
        assert text.startswith("John, chapter 3.")
        return b"ID3fake-mp3"

    async def fake_delete(voice_id):
        calls["delete"].append(voice_id)

    sample = ("me.webm", b"x" * 30000, "audio/webm")
    form = {"consent": "true", "own_voice": "true", "name": "Jonan"}
    bible_module.cache.clear()
    with patch.object(settings, "ELEVENLABS_API_KEY", ""):
        assert client.get("/api/voice/status", headers=admin).json()["enabled"] is False
        assert client.post("/api/voice/clone", files={"file": sample}, data=form, headers=admin).status_code == 503

    with patch.object(settings, "ELEVENLABS_API_KEY", "xi_test"), patch.object(settings, "VOICE_CLONE_ALLOWED", "admins"), \
         patch.object(settings, "VOICE_CACHE_DIR", str(tmp_path)), patch.object(settings, "VOICE_CHAPTERS_PER_DAY", 2), \
         patch.object(settings, "CLOUDINARY_CLOUD_NAME", ""), \
         patch.object(voice_module, "create_voice", fake_create), patch.object(voice_module, "synthesize", fake_synth), \
         patch.object(voice_module, "delete_voice", fake_delete), patch.object(bible_module, "_fetch_json", _fake_helloao()):
        st = client.get("/api/voice/status", headers=user).json()
        assert st["enabled"] and not st["allowed"] and not st["has_voice"]
        assert client.post("/api/voice/clone", files={"file": sample}, data=form, headers=user).status_code == 403

        # consent required, real audio required
        assert client.post("/api/voice/clone", files={"file": sample}, data={**form, "own_voice": "false"}, headers=admin).status_code == 400
        assert client.post("/api/voice/clone", files={"file": ("a.txt", b"x" * 30000, "text/plain")}, data=form, headers=admin).status_code == 400
        assert client.post("/api/voice/clone", files={"file": ("a.webm", b"x" * 100, "audio/webm")}, data=form, headers=admin).status_code == 400

        made = client.post("/api/voice/clone", files={"file": sample}, data=form, headers=admin)
        assert made.status_code == 200 and made.json()["has_voice"] and made.json()["voice"]["name"] == "Jonan"

        # chapter not played before -> rendered; second time -> cached, no new synthesis
        first = client.post("/api/voice/chapter", json={"book_id": "JHN", "chapter": 3}, headers=admin).json()
        assert first["cached"] is False and first["url"].startswith("/api/voice/audio/")
        again = client.post("/api/voice/chapter", json={"book_id": "jhn", "chapter": 3}, headers=admin).json()
        assert again == {"url": first["url"], "cached": True} and calls["synth"] == 1
        audio = client.get(first["url"])
        assert audio.status_code == 200 and audio.content == b"ID3fake-mp3" and audio.headers["content-type"] == "audio/mpeg"
        assert client.get("/api/voice/audio/..%2Fsecret.mp3").status_code == 404

        # wiped disk cache is re-rendered instead of returning a dead link
        for f in tmp_path.iterdir():
            f.unlink()
        regen = client.post("/api/voice/chapter", json={"book_id": "JHN", "chapter": 3}, headers=admin).json()
        assert regen["cached"] is False and calls["synth"] == 2
        assert client.get(regen["url"]).status_code == 200

        # daily limit (2) counts new renders only
        db = TestingSessionLocal()
        uid = db.query(User).filter(User.email == "va@example.com").first().id
        db.add(VoiceChapter(user_id=uid, provider_voice_id="voice1", translation="BSB", book_id="ROM", chapter=5,
                            audio_url="https://x/y.mp3", storage="cloudinary", storage_key="k", characters=1))
        db.commit(); db.close()
        limited = client.post("/api/voice/chapter", json={"book_id": "ROM", "chapter": 8}, headers=admin)
        assert limited.status_code == 429

        # replacing the voice deletes the old clone and its cached audio
        client.post("/api/voice/clone", files={"file": sample}, data=form, headers=admin)
        assert calls["delete"] == ["voice1"]
        db = TestingSessionLocal()
        assert db.query(VoiceChapter).filter(VoiceChapter.user_id == uid).count() == 0
        db.close()

        assert client.delete("/api/voice", headers=admin).status_code == 200
        assert calls["delete"] == ["voice1", "voice2"]
        assert client.get("/api/voice/status", headers=admin).json()["has_voice"] is False
        assert client.post("/api/voice/chapter", json={"book_id": "JHN", "chapter": 3}, headers=admin).status_code == 404
    bible_module.cache.clear()


def test_elevenlabs_requests_are_well_formed():
    import httpx as _httpx
    seen = []

    def handler(request):
        seen.append(request)
        if request.url.path == "/v1/voices/add":
            return _httpx.Response(200, json={"voice_id": "abc123", "requires_verification": False})
        return _httpx.Response(200, content=b"MP3" + str(len(seen)).encode())

    real = _httpx.AsyncClient
    with patch.object(settings, "ELEVENLABS_API_KEY", "xi_test"), \
         patch.object(voice_module.httpx, "AsyncClient", lambda **kw: real(transport=_httpx.MockTransport(handler), **kw)):
        vid = asyncio.run(voice_module.create_voice("Jonan", b"RIFF", "s.webm", "audio/webm"))
        long_text = "In the beginning. " * 400
        audio = asyncio.run(voice_module.synthesize(vid, long_text))
    add = seen[0]
    assert vid == "abc123" and add.headers["xi-api-key"] == "xi_test"
    assert b'name="files"; filename="s.webm"' in add.content and b"remove_background_noise" in add.content
    tts = seen[1:]
    assert len(tts) >= 3 and all(r.url.path == "/v1/text-to-speech/abc123" for r in tts)
    import json as _json
    bodies = [_json.loads(r.content) for r in tts]
    assert "previous_text" not in bodies[0] and "next_text" in bodies[0] and "previous_text" in bodies[-1]
    assert all(b["model_id"] == settings.ELEVENLABS_MODEL for b in bodies)
    assert audio.startswith(b"MP3") and audio.count(b"MP3") == len(tts)

    def unauthorized(request):
        return _httpx.Response(401, json={"detail": {"message": "invalid api key"}})
    with patch.object(settings, "ELEVENLABS_API_KEY", "bad"), \
         patch.object(voice_module.httpx, "AsyncClient", lambda **kw: real(transport=_httpx.MockTransport(unauthorized), **kw)):
        try:
            asyncio.run(voice_module.create_voice("x", b"x", "s.webm", "audio/webm"))
            assert False, "should raise"
        except HTTPException as exc:
            assert exc.status_code == 502 and "ELEVENLABS_API_KEY" in exc.detail


# ==================== PAGE BUG FIXES ====================
def test_testimony_edit_keeps_media_changes_and_validates():
    h = _hdr(_make_user("tm@example.com", "tm"))
    t = client.post("/api/testimonies", json={"title": "Healed", "story": "Story", "category": "Healing"}, headers=h).json()
    upd = client.patch(f"/api/testimonies/{t['id']}", json={"media_url": "https://cdn.example.com/a.mp3", "media_type": "audio"}, headers=h).json()
    assert upd["media_url"] == "https://cdn.example.com/a.mp3" and upd["media_type"] == "audio"
    assert upd["is_approved"] is False
    gone = client.patch(f"/api/testimonies/{t['id']}", json={"media_url": ""}, headers=h).json()
    assert gone["media_url"] is None and gone["media_type"] is None
    assert client.patch(f"/api/testimonies/{t['id']}", json={"category": "Bogus"}, headers=h).status_code == 422
    assert client.patch(f"/api/testimonies/{t['id']}", json={"title": "  "}, headers=h).status_code == 422
    assert client.post("/api/testimonies", json={"title": "x", "story": "y", "media_url": "javascript:alert(1)", "media_type": "audio"}, headers=h).status_code == 422
    assert client.post("/api/testimonies", json={"title": "x", "story": "y", "media_url": "https://a/b.mp4", "media_type": "gif"}, headers=h).status_code == 422


def test_song_edit_can_replace_audio_and_validates_links():
    h = _hdr(_make_user("sg@example.com", "sg"))
    song = client.post("/api/music", json={"title": "Hymn", "artist": "Choir", "audio_url": "https://cdn/a.mp3", "duration_seconds": 100}, headers=h).json()
    upd = client.patch(f"/api/music/{song['id']}", json={"audio_url": "https://cdn/b.mp3", "duration_seconds": 200, "artwork_url": ""}, headers=h).json()
    assert upd["audio_url"] == "https://cdn/b.mp3" and upd["duration_seconds"] == 200 and upd["artwork_url"] is None
    assert client.post("/api/music", json={"title": "x", "artist": "y", "audio_url": "javascript:x"}, headers=h).status_code == 422
    assert client.post("/api/music", json={"title": " ", "artist": "y", "audio_url": "https://a/b.mp3"}, headers=h).status_code == 422
    assert client.patch(f"/api/music/{song['id']}", json={"artwork_url": "data:image/png;base64,xx"}, headers=h).status_code == 422


def test_deleting_prayer_linked_to_testimony_keeps_testimony():
    h = _hdr(_make_user("pl@example.com", "pl"))
    prayer = client.post("/api/prayer-requests", json={"content": "Need a job"}, headers=h).json()
    t = client.post("/api/testimonies", json={"title": "Got the job", "story": "Thank God", "prayer_id": prayer["id"]}, headers=h).json()
    assert t["prayer_id"] == prayer["id"]
    assert client.delete(f"/api/prayer-requests/{prayer['id']}", headers=h).status_code == 200
    mine = client.get("/api/testimonies/mine", headers=h).json()["items"]
    assert mine[0]["id"] == t["id"] and mine[0]["prayer_id"] is None


def test_server_errors_keep_cors_headers_and_json():
    @app.get("/__boom_for_test")
    def _boom():
        raise RuntimeError("relation does not exist")
    origin = settings.cors_origins_list[0]
    resp = client.get("/__boom_for_test", headers={"Origin": origin})
    assert resp.status_code == 500
    assert resp.headers.get("access-control-allow-origin") == origin
    assert resp.json()["detail"].startswith("Something went wrong")
    health = client.get("/health").json()
    assert "database" in health and "state" in health["database"]


# ==================== CHAT: MULTI-TAB, PRESENCE, REPLIES, REACTIONS ====================
def _uid(email):
    db = TestingSessionLocal()
    uid = db.query(User).filter(User.email == email).first().id
    db.close()
    return uid


def test_chat_two_tabs_stay_connected_and_both_get_messages():
    token = _make_user("tabs@example.com", "tabs")
    uid = _uid("tabs@example.com")
    with client.websocket_connect(f"/ws/chat/{uid}?token={token}") as tab1:
        _drain_until(tab1, lambda f: f.get("type") == "system")
        with client.websocket_connect(f"/ws/chat/{uid}?token={token}") as tab2:
            hello = _drain_until(tab2, lambda f: f.get("type") == "system")
            assert any(u["user_id"] == uid for u in hello["online"])
            tab2.send_json({"content": "from tab two"})
            got2 = _drain_until(tab2, lambda f: f.get("type") == "chat_message")
            got1 = _drain_until(tab1, lambda f: f.get("type") == "chat_message")
            assert got1["id"] == got2["id"] and got1["content"] == "from tab two"
        # closing one tab keeps the user online
        assert uid in active_connections
    assert uid not in active_connections


@pytest.fixture
def live_server():
    """The real app on a real uvicorn server (one event loop, like production).
    TestClient gives every websocket its own loop, which can't model
    several users talking to each other."""
    import socket as _socket
    import uvicorn
    with _socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning", lifespan="off", ws="websockets"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    for _ in range(100):
        if server.started:
            break
        time.sleep(0.05)
    yield f"127.0.0.1:{port}"
    server.should_exit = True
    thread.join(timeout=5)


def test_chat_presence_typing_reply_and_timestamp_offset(live_server):
    import json as _json
    from websockets.sync.client import connect as ws_connect
    ta = _make_user("pa1@example.com", "alice")
    tb = _make_user("pb1@example.com", "bob")
    a, b = _uid("pa1@example.com"), _uid("pb1@example.com")

    def until(ws, pred):
        while True:
            f = _json.loads(ws.recv(timeout=5))
            if pred(f):
                return f

    with ws_connect(f"ws://{live_server}/ws/chat/{a}?token={ta}") as sa:
        until(sa, lambda f: f["type"] == "system")
        with ws_connect(f"ws://{live_server}/ws/chat/{b}?token={tb}") as sb:
            pres = until(sa, lambda f: f["type"] == "presence" and len(f["online"]) == 2)
            assert {u["username"] for u in pres["online"]} == {"alice", "bob"}
            sb.send(_json.dumps({"type": "typing"}))
            assert until(sa, lambda f: f["type"] == "typing")["username"] == "bob"

            sa.send(_json.dumps({"content": "Read John 3:16 today"}))
            first = until(sb, lambda f: f["type"] == "chat_message")
            assert first["timestamp"].endswith("+00:00")   # explicit UTC offset
            sb.send(_json.dumps({"content": "Amen!", "reply_to": first["id"]}))
            reply = until(sa, lambda f: f["type"] == "chat_message" and f["content"] == "Amen!")
            assert reply["reply_to"]["id"] == first["id"]
            assert reply["reply_to"]["sender_name"] == "alice" and "John 3:16" in reply["reply_to"]["snippet"]
            sb.send(_json.dumps({"content": "bad reply", "reply_to": "does-not-exist"}))
            assert until(sa, lambda f: f["type"] == "chat_message" and f["content"] == "bad reply")["reply_to"] is None

            # a second tab for alice: both tabs receive, neither is kicked
            with ws_connect(f"ws://{live_server}/ws/chat/{a}?token={ta}") as sa2:
                sb.send(_json.dumps({"content": "to both tabs"}))
                x1 = until(sa, lambda f: f["type"] == "chat_message" and f["content"] == "to both tabs")
                x2 = until(sa2, lambda f: f["type"] == "chat_message" and f["content"] == "to both tabs")
                assert x1["id"] == x2["id"]
            sa.send(_json.dumps({"content": "tab one still works"}))
            assert until(sb, lambda f: f["type"] == "chat_message" and f["content"] == "tab one still works")
        gone = until(sa, lambda f: f["type"] == "presence" and len(f["online"]) == 1)
        assert [u["username"] for u in gone["online"]] == ["alice"]

    hist = client.get("/api/chat/history", headers=_hdr(ta)).json()["messages"]
    assert hist[1]["reply_to"]["id"] == hist[0]["id"] and hist[0]["timestamp"].endswith("+00:00")


def test_chat_reactions_and_delete_permissions():
    ta = _make_user("ra@example.com", "ra")
    tb = _make_user("rb@example.com", "rb")
    admin = _make_admin("radm@example.com", "radm")
    a = _uid("ra@example.com")
    with client.websocket_connect(f"/ws/chat/{a}?token={ta}") as sa:
        sa.send_json({"content": "Pray for exams"})
        msg = _drain_until(sa, lambda f: f.get("type") == "chat_message")
        sa.send_json({"content": "a reply", "reply_to": msg["id"]})
        reply = _drain_until(sa, lambda f: f.get("type") == "chat_message" and f["content"] == "a reply")

        r = client.post(f"/api/chat/messages/{msg['id']}/reactions", json={"emoji": "🙏"}, headers=_hdr(tb)).json()
        assert list(r["reactions"].keys()) == ["🙏"] and len(r["reactions"]["🙏"]) == 1
        live = _drain_until(sa, lambda f: f.get("type") == "reactions")
        assert live["id"] == msg["id"]
        r = client.post(f"/api/chat/messages/{msg['id']}/reactions", json={"emoji": "🙏"}, headers=_hdr(tb)).json()
        assert r["reactions"] == {}   # toggled off
        assert client.post(f"/api/chat/messages/{msg['id']}/reactions", json={"emoji": "💀"}, headers=_hdr(tb)).status_code == 400
        client.post(f"/api/chat/messages/{msg['id']}/reactions", json={"emoji": "❤️"}, headers=_hdr(tb))

        # only the author or an admin can delete
        assert client.delete(f"/api/chat/messages/{msg['id']}", headers=_hdr(tb)).status_code == 403
        assert client.delete(f"/api/chat/messages/{msg['id']}", headers=_hdr(ta)).status_code == 200
        deleted = _drain_until(sa, lambda f: f.get("type") == "deleted")
        assert deleted["id"] == msg["id"]
        assert client.delete(f"/api/chat/messages/{reply['id']}", headers=_hdr(admin)).status_code == 200
    assert client.get("/api/chat/history", headers=_hdr(ta)).json()["messages"] == []


def test_chat_history_pages_backwards():
    token = _make_user("page@example.com", "pager")
    uid = _uid("page@example.com")
    with client.websocket_connect(f"/ws/chat/{uid}?token={token}") as s:
        for i in range(5):
            s.send_json({"content": f"m{i}"})
            _drain_until(s, lambda f, i=i: f.get("type") == "chat_message" and f["content"] == f"m{i}")
            time.sleep(0.01)
    first = client.get("/api/chat/history?limit=2", headers=_hdr(token)).json()
    assert [m["content"] for m in first["messages"]] == ["m3", "m4"] and first["has_more"]
    from urllib.parse import quote
    older = client.get(f"/api/chat/history?limit=10&before={quote(first['next_cursor'])}", headers=_hdr(token)).json()
    assert [m["content"] for m in older["messages"]] == ["m0", "m1", "m2"] and not older["has_more"]



# ==================== ENGAGEMENT: STREAKS, PLANS, PRAYER LIST, NOTIFICATIONS, ADMIN ====================
import engagement as engagement_module
from engagement import notify
import plans as plans_module
from datetime import date as _date
from models import ActivityDay, Notification, PrayerFollow, Devotion as DevotionModel


def _me(token):
    return client.get("/users/me", headers=_hdr(token)).json()


def test_streak_counts_any_activity_and_week_strip():
    tok = _make_user("st@example.com", "streaky")
    uid = _me(tok)["id"]
    today = engagement_module.local_today(None)
    db = TestingSessionLocal()
    for back in (1, 2):
        db.add(ActivityDay(user_id=uid, day=today - timedelta(days=back)))
    db.commit(); db.close()
    # reading a chapter counts (not only opening the dashboard)
    r = client.post("/users/me/reading", json={"book_id": "jhn", "chapter": 3, "timezone": "Africa/Kampala"}, headers=_hdr(tok)).json()
    assert r["streak"] == 3
    assert client.post("/users/me/activity", json={}, headers=_hdr(tok)).json() == {"streak": 3, "longest_streak": 3}
    me = _me(tok)
    assert me["streak_count"] == 3 and me["longest_streak"] == 3
    assert engagement_module._streak_from_days([today - timedelta(days=1)], today) == 1   # not broken yet today
    assert engagement_module._streak_from_days([today - timedelta(days=2)], today) == 0


def test_dashboard_summary():
    tok = _make_user("dash@example.com", "dash")
    db = TestingSessionLocal()
    db.add(DevotionModel(title="Rooted", date=datetime.now() - timedelta(hours=1), content="Abide in me.", is_published=True, author="Pastor"))
    db.commit(); db.close()
    client.post("/users/me/reading", json={"book_id": "ROM", "chapter": 8}, headers=_hdr(tok))
    client.post("/api/plans/gospels-30/start", json={}, headers=_hdr(tok))

    async def fake_chapter(translation, book, chapter):
        return [{"verse": v, "text": f"{book} {chapter}:{v} text"} for v in range(1, 200)]
    with patch.object(bible_module, "get_chapter", fake_chapter):
        d = client.get("/api/dashboard", headers=_hdr(tok)).json()
    assert d["user"]["username"] == "dash" and d["user"]["streak"] == 1 and d["user"]["active_today"]
    assert len(d["week"]) == 7 and d["week"][-1]["active"]
    assert d["devotion"]["title"] == "Rooted" and d["devotion"]["read"] is False
    assert d["continue_reading"] == {"translation": "BSB", "book_id": "ROM", "book_name": "Romans", "chapter": 8}
    assert d["plans"][0]["plan_id"] == "gospels-30" and d["plans"][0]["next_day"]["label"] == "Matthew 1\u20133"
    assert d["verse_of_the_day"]["text"].endswith("text")
    assert set(d["prayer"]) == {"my_open", "my_answered", "list_count", "list_due_today"}
    assert client.get("/api/dashboard").status_code == 401


def test_reading_plans_flow_and_leaderboard():
    assert sum(len(d) for d in plans_module.schedule("bible-in-a-year")) == 1189
    assert plans_module.day_label([("MAT", 1), ("MAT", 2), ("MRK", 1)]) == "Matthew 1\u20132, Mark 1"
    anon = client.get("/api/plans").json()["items"]
    assert {p["id"] for p in anon} >= {"gospels-30", "proverbs-31", "bible-in-a-year"} and all(p["enrollment"] is None for p in anon)

    tok = _make_user("plan@example.com", "planner")
    h = _hdr(tok)
    client.patch("/users/me", json={"show_on_leaderboard": True}, headers=h)
    assert client.post("/api/plans/nope/start", json={}, headers=h).status_code == 404
    client.post("/api/plans/proverbs-31/start", json={}, headers=h)
    r = client.post("/api/plans/proverbs-31/days/1", json={"done": True}, headers=h).json()
    assert r["enrollment"]["days_done"] == 1 and r["enrollment"]["next_day"]["label"] == "Proverbs 2"
    assert client.post("/api/plans/proverbs-31/days/40", json={"done": True}, headers=h).status_code == 400
    lb = client.get("/api/leaderboard", headers=h).json()
    assert lb["me"]["rank"] == 1 and lb["me"]["total_completions"] == 1 and lb["items"][0]["is_me"]
    client.post("/api/plans/proverbs-31/days/1", json={"done": False}, headers=h)
    assert client.get("/api/leaderboard", headers=h).json()["me"]["total_completions"] == 0

    for d in range(1, 32):
        r = client.post(f"/api/plans/proverbs-31/days/{d}", json={"done": True}, headers=h).json()
    assert r["finished"] is True and r["enrollment"]["percent"] == 100 and r["enrollment"]["completed_at"]
    notes = client.get("/api/notifications", headers=h).json()
    assert notes["items"][0]["kind"] == "plan_done"
    detail = client.get("/api/plans/proverbs-31", headers=h).json()
    assert len(detail["schedule"]) == 31 and all(day["done"] for day in detail["schedule"])
    assert client.post("/api/plans/proverbs-31/start", json={"restart": True}, headers=h).json()["enrollment"]["days_done"] == 0
    assert client.delete("/api/plans/proverbs-31", headers=h).status_code == 200
    assert client.delete("/api/plans/proverbs-31", headers=h).status_code == 404


def test_prayer_wall_list_notifications_and_categories():
    owner = _make_user("po@example.com", "owner")
    p1 = _make_user("pp1@example.com", "friend1")
    p2 = _make_user("pp2@example.com", "friend2")
    assert client.post("/api/prayer-requests", json={"content": "   "}, headers=_hdr(owner)).status_code == 422
    assert client.post("/api/prayer-requests", json={"content": "x", "category": "Bogus"}, headers=_hdr(owner)).status_code == 422
    pr = client.post("/api/prayer-requests", json={"content": "Healing for my mother", "category": "Health"}, headers=_hdr(owner)).json()
    assert pr["category"] == "Health" and pr["is_mine"]

    for t in (p1, p2):
        r = client.post(f"/api/prayer-requests/{pr['id']}/pray", headers=_hdr(t)).json()
    assert r["prayed_count"] == 2
    again = client.post(f"/api/prayer-requests/{pr['id']}/pray", headers=_hdr(p1)).json()
    assert again["prayed_count"] == 2   # same person, same day: no inflation
    notes = client.get("/api/notifications", headers=_hdr(owner)).json()
    assert notes["unread"] == 1 and "2 people have prayed" in notes["items"][0]["body"]   # grouped, not 3 rows

    listed = client.get("/api/prayer-requests/list", headers=_hdr(p1)).json()["items"]
    assert [x["id"] for x in listed] == [pr["id"]] and listed[0]["prayed_today"] and listed[0]["in_my_list"]
    health = client.get("/api/prayer-requests?category=Health", headers=_hdr(p1)).json()["items"]
    assert len(health) == 1 and client.get("/api/prayer-requests?category=Family").json()["items"] == []

    client.patch(f"/api/prayer-requests/{pr['id']}/answer", json={"answered": True, "note": "She is home!"}, headers=_hdr(owner))
    for t in (p1, p2):
        n = client.get("/api/notifications", headers=_hdr(t)).json()["items"][0]
        assert n["kind"] == "prayer_answered" and n["body"] == "She is home!"
    assert client.get("/api/notifications", headers=_hdr(owner)).json()["unread"] == 1   # owner not told about own answer

    client.delete(f"/api/prayer-requests/{pr['id']}/list", headers=_hdr(p2))
    assert client.get("/api/prayer-requests/list", headers=_hdr(p2)).json()["total"] == 0
    assert client.delete(f"/api/prayer-requests/{pr['id']}", headers=_hdr(owner)).status_code == 200
    assert client.get("/api/prayer-requests/list", headers=_hdr(p1)).json()["total"] == 0


def test_notification_read_prefs_and_reminders():
    tok = _make_user("nt@example.com", "noti")
    h = _hdr(tok)
    uid = _me(tok)["id"]
    db = TestingSessionLocal()
    assert notify(db, uid, "approved", "One", "b", "/x") == 1
    notify(db, uid, "approved", "Two", "b", "/y")
    db.close()
    c = client.get("/api/notifications/unread-count", headers=h).json()
    assert c["unread"] == 2 and c["latest"]["title"] == "Two"
    first_id = client.get("/api/notifications", headers=h).json()["items"][1]["id"]
    client.post("/api/notifications/read", json={"ids": [first_id]}, headers=h)
    assert client.get("/api/notifications/unread-count", headers=h).json()["unread"] == 1
    client.post("/api/notifications/read", json={}, headers=h)
    assert client.get("/api/notifications/unread-count", headers=h).json()["unread"] == 0
    client.delete("/api/notifications", headers=h)
    assert client.get("/api/notifications", headers=h).json()["total"] == 0

    prefs = client.patch("/api/notifications/preferences", json={"notify_content": False, "daily_reminder_time": "07:00", "timezone": "Africa/Kampala"}, headers=h).json()
    assert prefs["notify_content"] is False and prefs["daily_reminder_time"] == "07:00" and prefs["timezone"] == "Africa/Kampala"
    assert client.patch("/api/notifications/preferences", json={"daily_reminder_time": "7am"}, headers=h).status_code == 422
    db = TestingSessionLocal()
    assert notify(db, uid, "approved", "muted") == 0      # preference respected
    db.close()

    # push: hidden without keys; with keys, subscribe + reminder once per day
    assert client.post("/api/push/subscribe", json={"endpoint": "https://push.example/abc", "keys": {"p256dh": "k", "auth": "a"}}, headers=h).status_code == 503
    sent = []
    with patch.object(settings, "VAPID_PUBLIC_KEY", "pub"), patch.object(settings, "VAPID_PRIVATE_KEY", "priv"), \
         patch.object(engagement_module, "_send_push_now", lambda subs, payload: sent.append((len(subs), payload))), \
         patch.object(engagement_module.threading, "Thread", lambda target, args, daemon: type("T", (), {"start": lambda self: target(*args)})()):
        r = client.post("/api/push/subscribe", json={"endpoint": "https://push.example/abc", "keys": {"p256dh": "k", "auth": "a"}}, headers=h).json()
        assert r["push_devices"] == 1 and r["vapid_public_key"] == "pub"
        assert client.post("/api/push/subscribe", json={"endpoint": "http://insecure", "keys": {"p256dh": "k", "auth": "a"}}, headers=h).status_code == 422
        client.post("/api/push/test", headers=h)
        assert sent[-1][1]["title"].startswith("Notifications are on")
        # 07:10 in Kampala = 04:10 UTC
        at = datetime(2026, 12, 18, 4, 10, tzinfo=timezone.utc)
        assert engagement_module.send_due_reminders(at) == 1
        assert sent[-1][1]["tag"] == "daily-reminder"
        assert engagement_module.send_due_reminders(at + timedelta(minutes=5)) == 0          # once a day
        assert engagement_module.send_due_reminders(datetime(2026, 12, 18, 3, 50, tzinfo=timezone.utc)) == 0  # 06:50 local: not yet
        client.post("/api/push/unsubscribe", json={"endpoint": "https://push.example/abc"}, headers=h)
        assert client.get("/api/notifications/preferences", headers=h).json()["push_devices"] == 0


def test_chat_reply_and_approval_notify():
    ta = _make_user("cra@example.com", "alice")
    tb = _make_user("crb@example.com", "bob")
    admin = _make_admin("cradm@example.com", "cradm")
    a, b = _me(ta)["id"], _me(tb)["id"]
    with client.websocket_connect(f"/ws/chat/{a}?token={ta}") as sa:
        sa.send_json({"content": "Anyone up for prayer?"})
        msg = _drain_until(sa, lambda f: f.get("type") == "chat_message")
    with client.websocket_connect(f"/ws/chat/{b}?token={tb}") as sb:
        sb.send_json({"content": "Count me in", "reply_to": msg["id"]})
        _drain_until(sb, lambda f: f.get("type") == "chat_message" and f["content"] == "Count me in")
    n = client.get("/api/notifications", headers=_hdr(ta)).json()["items"][0]
    assert n["kind"] == "chat_reply" and n["title"] == "bob replied to you" and n["body"] == "Count me in"

    t = client.post("/api/testimonies", json={"title": "Healed", "story": "Praise God"}, headers=_hdr(tb)).json()
    client.patch(f"/api/admin/testimonies/{t['id']}/moderate?approved=true", headers=_hdr(admin))
    assert client.get("/api/notifications", headers=_hdr(tb)).json()["items"][0]["kind"] == "approved"


def test_admin_tools():
    admin = _make_admin("at@example.com", "boss")
    user = _make_user("au@example.com", "member")
    assert client.get("/api/admin/overview", headers=_hdr(user)).status_code == 403
    ov = client.get("/api/admin/overview", headers=_hdr(admin)).json()
    assert ov["users"]["total"] == 2 and len(ov["activity_14d"]) == 14 and "database" in ov["health"]

    d = client.post("/api/admin/devotions", json={"title": "Old", "date": "2026-01-01", "bible_reference": "Ps 1", "content": "x", "author": "A"}, headers=_hdr(admin)).json()
    did = d.get("id") or client.get("/api/admin/devotions", headers=_hdr(admin)).json()["items"][0]["id"]
    assert client.patch(f"/api/admin/devotions/{did}", json={"title": "New", "date": "2026-02-01"}, headers=_hdr(admin)).json()["title"] == "New"
    assert client.patch(f"/api/admin/devotions/{did}", json={"date": "nope"}, headers=_hdr(admin)).status_code == 400
    assert client.delete(f"/api/admin/devotions/{did}", headers=_hdr(admin)).status_code == 200

    uid = _me(user)["id"]
    assert client.patch(f"/api/admin/users/{uid}/role", json={"is_admin": True}, headers=_hdr(admin)).json()["is_admin"] is True
    admin_id = _me(admin)["id"]
    assert client.patch(f"/api/admin/users/{admin_id}/role", json={"is_admin": False}, headers=_hdr(admin)).status_code == 400
    found = client.get("/api/admin/users/search?q=memb", headers=_hdr(admin)).json()
    assert found["total"] == 1 and found["items"][0]["username"] == "member"
    assert client.get("/api/admin/chat/messages", headers=_hdr(admin)).json() == {"items": []}


def test_review_fixes_devotions_profile_password():
    tok = _make_user("rf@example.com", "reviewer")
    _make_user("taken@example.com", "takenname")
    db = TestingSessionLocal()
    db.add_all([
        DevotionModel(title="Past", date=datetime.now() - timedelta(days=2), content="x", is_published=True),
        DevotionModel(title="Future", date=datetime.now() + timedelta(days=5), content="x", is_published=True),
    ])
    db.commit(); db.close()
    titles = [d["title"] for d in client.get("/api/devotions").json()["items"]]
    assert "Past" in titles and "Future" not in titles

    h = _hdr(tok)
    assert client.patch("/users/me", json={"username": "TakenName"}, headers=h).status_code == 400
    assert client.patch("/users/me", json={"username": "new name"}, headers=h).json()["username"] == "new name"
    assert client.patch("/users/me", json={"current_password": "password123", "new_password": "short"}, headers=h).status_code == 422
    assert client.patch("/users/me", json={"current_password": "password123", "new_password": "longenough1"}, headers=h).status_code == 200


# ---------------- chapter notes ----------------
import chapter_notes as notes_module


def test_chapter_notes_outline_review_save_and_reuse():
    bible_module.cache.clear()
    ha = _hdr(_make_user("note1@example.com", "note1"))
    hb = _hdr(_make_user("note2@example.com", "note2"))
    with patch.object(bible_module, "_fetch_json", _fake_helloao()), patch.object(settings, "GROQ_API_KEY", ""):
        assert client.get("/api/bible/notes?book=JHN&chapter=3", headers=ha).json()["item"] is None
        r = client.post("/api/bible/notes/generate", json={"book_id": "jhn", "chapter": 3}, headers=ha)
        assert r.status_code == 200, r.text
        item = r.json()["item"]
        notes = item["notes"]
        assert item["source"] == "outline" and item["status"] == "draft"
        assert notes["title"] == "John 3: Jesus and Nicodemus"
        assert len(notes["points"]) == 2
        p0 = notes["points"][0]
        assert p0["heading"].startswith("We learn from") and p0["highlight"] == "John3 verse 3."
        # every "more" link is a real, openable passage
        assert [m["reference"] for m in p0["more"]] == ["Romans 6:4", "Romans 8:1"]
        assert all(m["book_id"] and m["chapter"] and m["text"] for p in notes["points"] for m in p["more"])
        assert notes["questions"] and notes["prayer"] and notes["memory_verse"]["verse"] in (3, 7)

        # review: take one point out, add a reflection, save
        nid = item["id"]
        assert client.patch(f"/api/bible/notes/{nid}", json={"remove_point": 5}, headers=ha).status_code == 400
        upd = client.patch(f"/api/bible/notes/{nid}", json={"remove_point": 1, "personal_note": "New birth!", "status": "saved"}, headers=ha).json()
        assert len(upd["notes"]["points"]) == 1 and upd["status"] == "saved" and upd["saved_at"]
        assert client.patch(f"/api/bible/notes/{nid}", json={"remove_point": 0}, headers=ha).status_code == 400
        assert client.patch(f"/api/bible/notes/{nid}", json={"status": "kept"}, headers=ha).status_code == 422
        # private
        assert client.patch(f"/api/bible/notes/{nid}", json={"status": "draft"}, headers=hb).status_code == 404
        mine = client.get("/api/bible/notes/mine", headers=ha).json()
        assert mine["total"] == 1 and mine["items"][0]["personal_note"] == "New birth!"
        assert client.get("/api/bible/notes/mine", headers=hb).json()["total"] == 0

        # regenerate keeps it saved (one row per chapter)
        again = client.post("/api/bible/notes/generate", json={"book_id": "JHN", "chapter": 3, "fresh": True}, headers=ha).json()["item"]
        assert again["id"] == nid and again["status"] == "saved" and len(again["notes"]["points"]) == 2

    # AI notes written for one reader are reused for the next (no second AI call)
    calls = []

    async def fake_ai(book_name, chapter, translation, plan, allowed):
        calls.append(1)
        rom = next(c for c in allowed if c["reference"] == "Romans 5:8\u20139")
        return {
            "title": "Born Again, Loved Completely", "big_idea": "God gives new life to all who believe.",
            "background": "Nicodemus, a Pharisee, comes to Jesus at night.",
            "points": [
                {"heading": "We learn that new life is God's gift", "verse_start": 3, "verse_end": 3,
                 "highlight": "John3 verse 3", "teaching": "We cannot make ourselves new. Only God can. Romans 6:4 says we walk in new life.",
                 "more": [{"id": "C999", "why": "invented"}]},
                {"heading": "We see the depth of God's love", "verse_start": 7, "verse_end": 8,
                 "highlight": "words that are not in the chapter",
                 "teaching": "His love reaches the whole world. As Genesis 1:1 says, he made it all. We respond in faith.",
                 "more": [{"id": rom["id"], "why": "Christ died for us while we were sinners."}]},
                "garbage",
            ],
            "living_it_out": ["We thank God daily for new life.", 7],
            "questions": ["What does it mean to be born again?"],
            "prayer": "Father, thank you for loving us. Amen.",
            "memory_verse": 99,
        }

    bible_module.cache.clear()
    with patch.object(bible_module, "_fetch_json", _fake_helloao()), patch.object(settings, "GROQ_API_KEY", "k"), \
            patch.object(notes_module, "_ai", fake_ai):
        a = client.post("/api/bible/notes/generate", json={"book_id": "JHN", "chapter": 3}, headers=hb).json()["item"]
        assert a["source"] == "ai" and len(calls) == 1
        n = a["notes"]
        assert n["title"] == "Born Again, Loved Completely"
        p0, p1 = n["points"]
        assert p0["highlight"] == "John3 verse 3" and p0["highlight_verse"] == 3
        assert "Romans 6:4" in p0["teaching"]                 # allowed reference kept
        assert "Genesis" not in p1["teaching"] and p1["teaching"].startswith("His love")   # invented one dropped
        assert p1["highlight"] == "John3 verse 7."            # fake highlight replaced by the real text
        assert p1["more"][0]["reference"] == "Romans 5:8\u20139" and p1["more"][0]["why"].startswith("Christ died")
        assert n["living_it_out"] == ["We thank God daily for new life."]
        assert n["memory_verse"]["verse"] in (3, 7)
        # a third reader gets the same notes instantly
        hc = _hdr(_make_user("note3@example.com", "note3"))
        c = client.post("/api/bible/notes/generate", json={"book_id": "JHN", "chapter": 3}, headers=hc).json()["item"]
        assert c["notes"]["title"] == n["title"] and len(calls) == 1
        # "fresh" asks for new ones
        client.post("/api/bible/notes/generate", json={"book_id": "JHN", "chapter": 3, "fresh": True}, headers=hc)
        assert len(calls) == 2
    bible_module.cache.clear()
