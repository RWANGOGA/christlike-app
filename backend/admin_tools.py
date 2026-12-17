# backend/admin_tools.py
"""Admin: platform overview + health, edit/delete content, chat moderation,
user search and admin role changes. Mounted from main.py."""
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func as sql_func, or_
from sqlalchemy.orm import Session, selectinload

from auth import get_current_user
from database import get_db
from models import (
    ActivityDay, BibleLesson, ChatMessage, ContentCompletion, Devotion, FactForFaith,
    PrayerRequest, PushSubscription, ReadingPlanEnrollment, Sermon, SermonSeries, Song,
    Testimony, User, UserVoice,
)

router = APIRouter(prefix="/api/admin")


def require_admin(current_user: User = Depends(get_current_user)) -> User:
    if not current_user.is_admin:
        raise HTTPException(status_code=403, detail="Admins only")
    return current_user


def _count(db: Session, col, *filters) -> int:
    return db.query(sql_func.count(col)).filter(*filters).scalar() or 0


@router.get("/overview")
def overview(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    import migrate
    from chat import active_connections
    now = datetime.now(timezone.utc)
    week, day = now - timedelta(days=7), now - timedelta(days=1)
    from engagement import local_today
    today = local_today(admin)  # activity days are stored as local dates
    activity = []
    for i in range(13, -1, -1):
        d = today - timedelta(days=i)
        activity.append({"date": d.isoformat(), "active_users": _count(db, ActivityDay.id, ActivityDay.day == d)})
    recent = db.query(User).order_by(User.created_at.desc()).limit(6).all()
    return {
        "health": {"database": migrate.status, "online_now": len(active_connections)},
        "users": {
            "total": _count(db, User.id),
            "new_7d": _count(db, User.id, User.created_at >= week),
            "active_today": _count(db, ActivityDay.id, ActivityDay.day == today),
            "admins": _count(db, User.id, User.is_admin == True),
            "with_push": db.query(sql_func.count(sql_func.distinct(PushSubscription.user_id))).scalar() or 0,
            "with_voice": _count(db, UserVoice.id),
        },
        "pending": {
            "testimonies": _count(db, Testimony.id, Testimony.is_approved == False),
            "songs": _count(db, Song.id, Song.is_approved == False),
        },
        "content": {
            "devotions": _count(db, Devotion.id),
            "sermon_series": _count(db, SermonSeries.id),
            "sermons": _count(db, Sermon.id),
            "facts": _count(db, FactForFaith.id),
            "songs": _count(db, Song.id, Song.is_approved == True),
            "testimonies": _count(db, Testimony.id, Testimony.is_approved == True),
        },
        "engagement": {
            "prayers_open": _count(db, PrayerRequest.id, PrayerRequest.is_resolved == False),
            "prayers_answered": _count(db, PrayerRequest.id, PrayerRequest.is_resolved == True),
            "prayers_24h": _count(db, PrayerRequest.id, PrayerRequest.created_at >= day),
            "chat_messages_7d": _count(db, ChatMessage.id, ChatMessage.created_at >= week.replace(tzinfo=None)),
            "lessons_kept": _count(db, BibleLesson.id, BibleLesson.status == "accepted"),
            "plan_followers": _count(db, ReadingPlanEnrollment.id, ReadingPlanEnrollment.completed_at == None),
            "devotions_read_7d": _count(db, ContentCompletion.id, ContentCompletion.content_type == "devotion", ContentCompletion.completed_at >= week),
        },
        "activity_14d": activity,
        "recent_users": [
            {"id": u.id, "username": u.username, "email": u.email, "created_at": u.created_at.isoformat() if u.created_at else None}
            for u in recent
        ],
    }


# ---------- content edit / delete ----------
class DevotionPatch(BaseModel):
    title: Optional[str] = None
    date: Optional[str] = None
    bible_reference: Optional[str] = None
    content: Optional[str] = None
    author: Optional[str] = None
    is_published: Optional[bool] = None


@router.patch("/devotions/{devotion_id}")
def edit_devotion(devotion_id: int, data: DevotionPatch, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    d = db.query(Devotion).filter(Devotion.id == devotion_id).first()
    if not d:
        raise HTTPException(status_code=404, detail="Devotion not found")
    values = data.model_dump(exclude_none=True)
    if "date" in values:
        try:
            values["date"] = datetime.fromisoformat(values["date"][:10])
        except ValueError:
            raise HTTPException(status_code=400, detail="Date must be YYYY-MM-DD")
    for k, v in values.items():
        setattr(d, k, v)
    db.commit()
    db.refresh(d)
    return d


@router.delete("/devotions/{devotion_id}")
def delete_devotion(devotion_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    d = db.query(Devotion).filter(Devotion.id == devotion_id).first()
    if not d:
        raise HTTPException(status_code=404, detail="Devotion not found")
    db.query(ContentCompletion).filter(ContentCompletion.content_type == "devotion", ContentCompletion.content_id == devotion_id).delete(synchronize_session=False)
    db.delete(d)
    db.commit()
    return {"message": "Deleted"}


class FactPatch(BaseModel):
    title: Optional[str] = None
    category: Optional[str] = None
    content: Optional[str] = None
    bible_reference: Optional[str] = None
    difficulty_level: Optional[str] = None


@router.patch("/facts/{fact_id}")
def edit_fact(fact_id: int, data: FactPatch, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    f = db.query(FactForFaith).filter(FactForFaith.id == fact_id).first()
    if not f:
        raise HTTPException(status_code=404, detail="Fact not found")
    for k, v in data.model_dump(exclude_none=True).items():
        setattr(f, k, v)
    db.commit()
    db.refresh(f)
    return f


@router.delete("/facts/{fact_id}")
def delete_fact(fact_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    f = db.query(FactForFaith).filter(FactForFaith.id == fact_id).first()
    if not f:
        raise HTTPException(status_code=404, detail="Fact not found")
    db.delete(f)
    db.commit()
    return {"message": "Deleted"}


class SeriesPatch(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    speaker_name: Optional[str] = None
    thumbnail_url: Optional[str] = None
    is_active: Optional[bool] = None


@router.patch("/sermon-series/{series_id}")
def edit_series(series_id: int, data: SeriesPatch, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    s = db.query(SermonSeries).filter(SermonSeries.id == series_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Series not found")
    for k, v in data.model_dump(exclude_none=True).items():
        setattr(s, k, v)
    db.commit()
    db.refresh(s)
    return s


@router.delete("/sermon-series/{series_id}")
def delete_series(series_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    s = db.query(SermonSeries).filter(SermonSeries.id == series_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Series not found")
    db.query(Sermon).filter(Sermon.series_id == series_id).delete(synchronize_session=False)
    db.delete(s)
    db.commit()
    return {"message": "Deleted"}


@router.delete("/sermons/{sermon_id}")
def delete_sermon(sermon_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    s = db.query(Sermon).filter(Sermon.id == sermon_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Sermon not found")
    db.delete(s)
    db.commit()
    return {"message": "Deleted"}


@router.get("/sermon-series/{series_id}/sermons")
def list_series_sermons(series_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return db.query(Sermon).filter(Sermon.series_id == series_id).order_by(Sermon.order_index, Sermon.id).all()


# ---------- chat moderation ----------
@router.get("/chat/messages")
def recent_chat(q: str = "", limit: int = 100, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    query = db.query(ChatMessage).options(selectinload(ChatMessage.sender))
    if q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(or_(ChatMessage.content.ilike(like), ChatMessage.file_name.ilike(like)))
    rows = query.order_by(ChatMessage.created_at.desc()).limit(min(max(limit, 1), 300)).all()
    out = []
    for m in rows:
        created = m.created_at
        if created is not None and created.tzinfo is None:
            created = created.replace(tzinfo=timezone.utc)
        out.append({
            "id": m.id, "sender_id": m.sender_id, "sender_name": m.sender.username if m.sender else None,
            "content": m.content, "file_name": m.file_name, "timestamp": created.isoformat() if created else None,
        })
    return {"items": out}


# ---------- users ----------
@router.get("/users/search")
def search_users(q: str = "", page: int = 1, page_size: int = 25, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    page, page_size = max(1, page), min(max(1, page_size), 100)
    query = db.query(User)
    if q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(or_(User.username.ilike(like), User.email.ilike(like)))
    total = query.count()
    users = query.order_by(User.created_at.desc()).offset((page - 1) * page_size).limit(page_size).all()
    return {
        "total": total,
        "items": [
            {"id": u.id, "username": u.username, "email": u.email, "is_admin": bool(u.is_admin),
             "streak_count": u.streak_count or 0, "created_at": u.created_at.isoformat() if u.created_at else None,
             "last_active": u.last_active_date.isoformat() if u.last_active_date else None}
            for u in users
        ],
    }


class RolePatch(BaseModel):
    is_admin: bool


@router.patch("/users/{user_id}/role")
def set_role(user_id: int, data: RolePatch, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    if user_id == admin.id and not data.is_admin:
        raise HTTPException(status_code=400, detail="You can't remove your own admin rights.")
    u = db.query(User).filter(User.id == user_id).first()
    if not u:
        raise HTTPException(status_code=404, detail="User not found")
    u.is_admin = data.is_admin
    db.commit()
    return {"id": u.id, "is_admin": u.is_admin}
