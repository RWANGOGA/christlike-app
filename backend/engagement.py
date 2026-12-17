# backend/engagement.py
"""Daily-life features: activity & streaks, notifications (in-app + Web Push),
daily reminders, reading plans and the dashboard summary.

Mounted from main.py with `app.include_router(engagement.router)`.
"""
import asyncio
import json
import logging
import threading
from datetime import date, datetime, timedelta, timezone
from typing import Iterable, List, Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Request
from jose import JWTError, jwt
from pydantic import BaseModel, field_validator
from sqlalchemy import func as sql_func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

import bible
import plans as plan_data
from auth import get_current_user
from config import settings
from database import SessionLocal, get_db
from models import (
    ActivityDay, BibleLesson, ContentCompletion, Devotion, Notification, PrayerFollow,
    PrayerIntercession, PrayerRequest, PushSubscription, ReadingPlanDay,
    ReadingPlanEnrollment, User, VerseHighlight,
)

logger = logging.getLogger("christlike.engagement")
router = APIRouter()

# Tests swap this for their own session factory.
session_factory = SessionLocal

# ==================== TIME & ACTIVITY ====================

def user_tz(user: Optional[User]) -> ZoneInfo:
    for name in ((user.timezone if user else None), settings.DEFAULT_TIMEZONE, "UTC"):
        if not name:
            continue
        try:
            return ZoneInfo(name)
        except (ZoneInfoNotFoundError, ValueError):
            continue
    return ZoneInfo("UTC")


def local_today(user: Optional[User]) -> date:
    return datetime.now(user_tz(user)).date()


def _streak_from_days(days: Iterable[date], today: date) -> int:
    """Consecutive active days ending today (or yesterday, so a streak isn't
    shown as broken before the user has had a chance to act today)."""
    active = set(days)
    cursor = today if today in active else today - timedelta(days=1)
    streak = 0
    while cursor in active:
        streak += 1
        cursor -= timedelta(days=1)
    return streak


def record_activity(db: Session, user: User) -> int:
    """Count today as active (idempotent) and refresh the streak. Called by
    reading, devotions, plan days and prayer, not just by opening the
    dashboard (which used to be the only thing that counted)."""
    today = local_today(user)
    exists = db.query(ActivityDay.id).filter(ActivityDay.user_id == user.id, ActivityDay.day == today).first()
    if not exists:
        db.add(ActivityDay(user_id=user.id, day=today))
        try:
            db.flush()
        except IntegrityError:  # two requests at once
            db.rollback()
    since = today - timedelta(days=400)
    days = [d for (d,) in db.query(ActivityDay.day).filter(ActivityDay.user_id == user.id, ActivityDay.day >= since).all()]
    streak = _streak_from_days(days, today)
    user.streak_count = streak
    user.longest_streak = max(user.longest_streak or 0, streak)
    user.last_active_date = datetime.now(timezone.utc)
    db.commit()
    return streak


def week_strip(db: Session, user: User) -> list:
    today = local_today(user)
    start = today - timedelta(days=6)
    active = {d for (d,) in db.query(ActivityDay.day).filter(ActivityDay.user_id == user.id, ActivityDay.day >= start).all()}
    return [{"date": (start + timedelta(days=i)).isoformat(), "active": (start + timedelta(days=i)) in active} for i in range(7)]


class ActivityIn(BaseModel):
    timezone: Optional[str] = None


def _set_timezone(user: User, name: Optional[str]) -> None:
    if not name or name == user.timezone or len(name) > 64:
        return
    try:
        ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        return
    user.timezone = name


@router.post("/users/me/activity")
def log_activity(data: Optional[ActivityIn] = None, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _set_timezone(current_user, data.timezone if data else None)
    streak = record_activity(db, current_user)
    return {"streak": streak, "longest_streak": current_user.longest_streak or streak}


class ReadingIn(BaseModel):
    translation: str = "BSB"
    book_id: str
    chapter: int
    timezone: Optional[str] = None


@router.post("/users/me/reading")
def save_reading_position(data: ReadingIn, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """The reader calls this when a chapter opens: powers 'Continue reading'
    and counts Bible reading toward the streak."""
    current_user.last_read_translation = bible.normalize_translation(data.translation)
    current_user.last_read_book = bible.normalize_book(data.book_id)
    current_user.last_read_chapter = bible.validate_chapter(data.chapter)
    current_user.last_read_at = datetime.now(timezone.utc)
    _set_timezone(current_user, data.timezone)
    streak = record_activity(db, current_user)
    return {"streak": streak}


# ==================== NOTIFICATIONS ====================
PREF_FOR_KIND = {
    "prayed": "notify_prayer", "prayer_answered": "notify_prayer",
    "chat_reply": "notify_chat",
    "approved": "notify_content", "plan_done": "notify_content",
}


def push_enabled() -> bool:
    return bool(settings.VAPID_PUBLIC_KEY and settings.VAPID_PRIVATE_KEY)


def _vapid_subject() -> str:
    if settings.VAPID_SUBJECT:
        return settings.VAPID_SUBJECT
    if settings.MAIL_FROM:
        return f"mailto:{settings.MAIL_FROM}"
    return settings.FRONTEND_URL if settings.FRONTEND_URL.startswith("https://") else "mailto:admin@example.com"


def _send_push_now(subs: list, payload: dict) -> None:
    """Runs in a background thread. Stale subscriptions (404/410) are removed."""
    try:
        from pywebpush import WebPushException, webpush
    except ImportError:
        return
    dead = []
    for sub in subs:
        try:
            webpush(
                subscription_info={"endpoint": sub["endpoint"], "keys": {"p256dh": sub["p256dh"], "auth": sub["auth"]}},
                data=json.dumps(payload),
                vapid_private_key=settings.VAPID_PRIVATE_KEY,
                vapid_claims={"sub": _vapid_subject()},
                ttl=12 * 3600,
            )
        except WebPushException as exc:
            code = getattr(getattr(exc, "response", None), "status_code", None)
            if code in (404, 410):
                dead.append(sub["endpoint"])
            else:
                logger.warning("push_failed", extra={"error": f"{code} {str(exc)[:200]}"})
        except Exception as exc:
            logger.warning("push_failed", extra={"error": str(exc)[:200]})
    if dead:
        db = session_factory()
        try:
            db.query(PushSubscription).filter(PushSubscription.endpoint.in_(dead)).delete(synchronize_session=False)
            db.commit()
        finally:
            db.close()


def send_push(db: Session, user_ids: list, payload: dict) -> None:
    if not push_enabled() or not user_ids:
        return
    subs = [
        {"endpoint": s.endpoint, "p256dh": s.p256dh, "auth": s.auth}
        for s in db.query(PushSubscription).filter(PushSubscription.user_id.in_(user_ids)).all()
    ]
    if subs:
        threading.Thread(target=_send_push_now, args=(subs, payload), daemon=True).start()


def notify(db: Session, user_ids, kind: str, title: str, body: Optional[str] = None,
           link: Optional[str] = None, group_key: Optional[str] = None, push: bool = True) -> int:
    """Create an in-app notification for each user (respecting their
    preferences) and send it as a push to their devices. An unread notice with
    the same group_key is updated instead of duplicated ("3 people prayed")."""
    if isinstance(user_ids, int):
        user_ids = [user_ids]
    user_ids = list(dict.fromkeys(u for u in user_ids if u))
    if not user_ids:
        return 0
    pref = PREF_FOR_KIND.get(kind)
    users = db.query(User).filter(User.id.in_(user_ids)).all()
    targets = [u.id for u in users if not pref or getattr(u, pref) is not False]
    for uid in targets:
        existing = None
        if group_key:
            existing = db.query(Notification).filter(
                Notification.user_id == uid, Notification.group_key == group_key, Notification.is_read == False,
            ).first()
        if existing:
            existing.title, existing.body, existing.link = title, body, link
            existing.created_at = datetime.now(timezone.utc)
        else:
            db.add(Notification(user_id=uid, kind=kind, title=title[:200], body=body, link=link, group_key=group_key, is_read=False))
    db.commit()
    if push and targets:
        send_push(db, targets, {"title": title, "body": body or "", "url": link or "/dashboard", "tag": group_key or kind})
    return len(targets)


def _notification_dict(n: Notification) -> dict:
    created = n.created_at
    if created is not None and created.tzinfo is None:
        created = created.replace(tzinfo=timezone.utc)
    return {
        "id": n.id, "kind": n.kind, "title": n.title, "body": n.body, "link": n.link,
        "is_read": bool(n.is_read), "created_at": created.isoformat() if created else None,
    }


@router.get("/api/notifications")
def list_notifications(page: int = 1, page_size: int = 20, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    page, page_size = max(1, page), min(max(1, page_size), 50)
    q = db.query(Notification).filter(Notification.user_id == current_user.id)
    total = q.count()
    rows = q.order_by(Notification.created_at.desc(), Notification.id.desc()).offset((page - 1) * page_size).limit(page_size).all()
    unread = db.query(sql_func.count(Notification.id)).filter(Notification.user_id == current_user.id, Notification.is_read == False).scalar() or 0
    return {"items": [_notification_dict(n) for n in rows], "total": total, "unread": unread, "page": page}


@router.get("/api/notifications/unread-count")
def unread_count(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    n = db.query(sql_func.count(Notification.id)).filter(Notification.user_id == current_user.id, Notification.is_read == False).scalar() or 0
    latest = (
        db.query(Notification).filter(Notification.user_id == current_user.id, Notification.is_read == False)
        .order_by(Notification.created_at.desc(), Notification.id.desc()).first()
    )
    return {"unread": n, "latest": _notification_dict(latest) if latest else None, "is_admin": bool(current_user.is_admin)}


class MarkReadIn(BaseModel):
    ids: Optional[List[int]] = None   # omit to mark everything read


@router.post("/api/notifications/read")
def mark_read(data: MarkReadIn, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    q = db.query(Notification).filter(Notification.user_id == current_user.id, Notification.is_read == False)
    if data.ids:
        q = q.filter(Notification.id.in_(data.ids))
    changed = q.update({Notification.is_read: True}, synchronize_session=False)
    db.commit()
    return {"marked": changed}


@router.delete("/api/notifications")
def clear_notifications(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.query(Notification).filter(Notification.user_id == current_user.id, Notification.is_read == True).delete(synchronize_session=False)
    db.commit()
    return {"message": "Cleared"}


# ---- preferences & push subscriptions ----
class NotificationPrefsIn(BaseModel):
    notify_prayer: Optional[bool] = None
    notify_chat: Optional[bool] = None
    notify_content: Optional[bool] = None
    daily_reminder_time: Optional[str] = None   # "07:30", or "" to turn off
    timezone: Optional[str] = None

    @field_validator("daily_reminder_time")
    @classmethod
    def hhmm(cls, v: Optional[str]) -> Optional[str]:
        if v is None or v == "":
            return v
        try:
            hh, mm = v.split(":")
            if not (0 <= int(hh) <= 23 and 0 <= int(mm) <= 59) or len(hh) != 2 or len(mm) != 2:
                raise ValueError
        except ValueError:
            raise ValueError("use HH:MM, e.g. 07:00")
        return v


def _prefs(user: User, db: Session) -> dict:
    devices = db.query(sql_func.count(PushSubscription.id)).filter(PushSubscription.user_id == user.id).scalar() or 0
    return {
        "notify_prayer": user.notify_prayer is not False,
        "notify_chat": user.notify_chat is not False,
        "notify_content": user.notify_content is not False,
        "daily_reminder_time": user.daily_reminder_time,
        "timezone": user.timezone or settings.DEFAULT_TIMEZONE,
        "push_available": push_enabled(),
        "vapid_public_key": settings.VAPID_PUBLIC_KEY or None,
        "push_devices": devices,
    }


@router.get("/api/notifications/preferences")
def get_prefs(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _prefs(current_user, db)


@router.patch("/api/notifications/preferences")
def update_prefs(data: NotificationPrefsIn, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    for field in ("notify_prayer", "notify_chat", "notify_content"):
        value = getattr(data, field)
        if value is not None:
            setattr(current_user, field, value)
    if data.daily_reminder_time is not None:
        current_user.daily_reminder_time = data.daily_reminder_time or None
        current_user.last_reminder_on = None
    _set_timezone(current_user, data.timezone)
    db.commit()
    return _prefs(current_user, db)


class PushSubscriptionIn(BaseModel):
    endpoint: str
    keys: dict

    @field_validator("endpoint")
    @classmethod
    def https_only(cls, v: str) -> str:
        if not v.startswith("https://") or len(v) > 600:
            raise ValueError("invalid push endpoint")
        return v


@router.post("/api/push/subscribe")
def push_subscribe(data: PushSubscriptionIn, request: Request, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not push_enabled():
        raise HTTPException(status_code=503, detail="Push notifications aren't set up on this server yet.")
    p256dh, auth = data.keys.get("p256dh"), data.keys.get("auth")
    if not p256dh or not auth:
        raise HTTPException(status_code=400, detail="Subscription keys missing.")
    sub = db.query(PushSubscription).filter(PushSubscription.endpoint == data.endpoint).first()
    if sub:  # same device, maybe a different account now
        sub.user_id, sub.p256dh, sub.auth = current_user.id, p256dh, auth
    else:
        db.add(PushSubscription(user_id=current_user.id, endpoint=data.endpoint, p256dh=p256dh, auth=auth,
                                user_agent=(request.headers.get("user-agent") or "")[:300]))
    db.commit()
    return _prefs(current_user, db)


class PushUnsubscribeIn(BaseModel):
    endpoint: str


@router.post("/api/push/unsubscribe")
def push_unsubscribe(data: PushUnsubscribeIn, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.query(PushSubscription).filter(PushSubscription.user_id == current_user.id, PushSubscription.endpoint == data.endpoint).delete(synchronize_session=False)
    db.commit()
    return _prefs(current_user, db)


@router.post("/api/push/test")
def push_test(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not push_enabled():
        raise HTTPException(status_code=503, detail="Push notifications aren't set up on this server yet.")
    send_push(db, [current_user.id], {"title": "Notifications are on 🙌", "body": "This is how CHRIST-LIKE will reach you.", "url": "/dashboard", "tag": "test"})
    return {"message": "Test notification sent"}


# ==================== DAILY REMINDERS ====================

def _reminder_text(db: Session, user: User) -> tuple:
    enrollment = (
        db.query(ReadingPlanEnrollment)
        .filter(ReadingPlanEnrollment.user_id == user.id, ReadingPlanEnrollment.completed_at == None)
        .order_by(ReadingPlanEnrollment.started_at.desc()).first()
    )
    if enrollment and enrollment.plan_id in plan_data.PLANS:
        nxt = _next_day(enrollment)
        if nxt:
            return ("Time with God 🌅", f"Today's reading: {plan_data.day_label(plan_data.schedule(enrollment.plan_id)[nxt - 1])}", f"/plans/{enrollment.plan_id}")
    if user.streak_count:
        return ("Time with God 🌅", f"Keep your {user.streak_count}-day streak going: open today's devotion.", "/devotions")
    return ("Time with God 🌅", "A few quiet minutes in the Word will anchor your day.", "/devotions")


def send_due_reminders(now_utc: Optional[datetime] = None) -> int:
    """Send each user's daily reminder once, in the 30 minutes after their
    chosen local time. Runs every minute from the app's background loop."""
    now_utc = now_utc or datetime.now(timezone.utc)
    db = session_factory()
    sent = 0
    try:
        users = db.query(User).filter(User.daily_reminder_time != None).all()
        for user in users:
            local = now_utc.astimezone(user_tz(user))
            try:
                hh, mm = (int(x) for x in user.daily_reminder_time.split(":"))
            except (ValueError, AttributeError):
                continue
            due = local.replace(hour=hh, minute=mm, second=0, microsecond=0)
            if user.last_reminder_on == local.date() or not (due <= local < due + timedelta(minutes=30)):
                continue
            title, body, link = _reminder_text(db, user)
            user.last_reminder_on = local.date()
            db.commit()
            send_push(db, [user.id], {"title": title, "body": body, "url": link, "tag": "daily-reminder"})
            sent += 1
    except Exception as exc:
        logger.warning("reminders_failed", extra={"error": str(exc)[:300]})
        db.rollback()
    finally:
        db.close()
    return sent


async def reminder_loop(stop_event: asyncio.Event):
    while not stop_event.is_set():
        if push_enabled():
            await asyncio.to_thread(send_due_reminders)
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=60)
        except asyncio.TimeoutError:
            pass


# ==================== READING PLANS ====================

def _completed_days(enrollment: ReadingPlanEnrollment) -> set:
    return {d.day for d in enrollment.days}


def _next_day(enrollment: ReadingPlanEnrollment) -> Optional[int]:
    done = _completed_days(enrollment)
    for d in range(1, plan_data.PLANS[enrollment.plan_id]["days"] + 1):
        if d not in done:
            return d
    return None


def _enrollment_dict(e: ReadingPlanEnrollment) -> dict:
    total = plan_data.PLANS[e.plan_id]["days"]
    done = _completed_days(e)
    nxt = _next_day(e)
    return {
        "started_at": e.started_at.isoformat() if e.started_at else None,
        "completed_at": e.completed_at.isoformat() if e.completed_at else None,
        "days_done": len(done),
        "percent": round(100 * len(done) / total),
        "next_day": plan_data.day_payload(e.plan_id, nxt) if nxt else None,
    }


def _viewer(request: Request, db: Session) -> Optional[User]:
    header = request.headers.get("Authorization") or ""
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token:
        return None
    try:
        email = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM]).get("sub")
    except JWTError:
        return None
    return db.query(User).filter(User.email == email).first() if email else None


def _get_plan_or_404(plan_id: str) -> dict:
    plan = plan_data.get_plan(plan_id)
    if not plan:
        raise HTTPException(status_code=404, detail="Plan not found")
    return plan


@router.get("/api/plans")
def list_plans(request: Request, db: Session = Depends(get_db)):
    viewer = _viewer(request, db)
    enrollments = {}
    if viewer:
        enrollments = {e.plan_id: e for e in db.query(ReadingPlanEnrollment).filter(ReadingPlanEnrollment.user_id == viewer.id).all()}
    out = []
    for pid in plan_data.plan_ids():
        item = plan_data.summary(pid)
        item["enrollment"] = _enrollment_dict(enrollments[pid]) if pid in enrollments else None
        out.append(item)
    return {"items": out}


@router.get("/api/plans/{plan_id}")
def plan_detail(plan_id: str, request: Request, db: Session = Depends(get_db)):
    _get_plan_or_404(plan_id)
    viewer = _viewer(request, db)
    enrollment = None
    if viewer:
        enrollment = db.query(ReadingPlanEnrollment).filter(ReadingPlanEnrollment.user_id == viewer.id, ReadingPlanEnrollment.plan_id == plan_id).first()
    done = _completed_days(enrollment) if enrollment else set()
    days = []
    for d in range(1, len(plan_data.schedule(plan_id)) + 1):
        payload = plan_data.day_payload(plan_id, d)
        payload["done"] = d in done
        days.append(payload)
    return {**plan_data.summary(plan_id), "enrollment": _enrollment_dict(enrollment) if enrollment else None, "schedule": days}


class StartPlanIn(BaseModel):
    restart: bool = False


@router.post("/api/plans/{plan_id}/start")
def start_plan(plan_id: str, data: Optional[StartPlanIn] = None, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _get_plan_or_404(plan_id)
    e = db.query(ReadingPlanEnrollment).filter(ReadingPlanEnrollment.user_id == current_user.id, ReadingPlanEnrollment.plan_id == plan_id).first()
    if e and data and data.restart:
        db.delete(e)
        db.flush()
        e = None
    if not e:
        e = ReadingPlanEnrollment(user_id=current_user.id, plan_id=plan_id)
        db.add(e)
        db.commit()
        db.refresh(e)
    return {"plan_id": plan_id, "enrollment": _enrollment_dict(e)}


@router.delete("/api/plans/{plan_id}")
def leave_plan(plan_id: str, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    e = db.query(ReadingPlanEnrollment).filter(ReadingPlanEnrollment.user_id == current_user.id, ReadingPlanEnrollment.plan_id == plan_id).first()
    if not e:
        raise HTTPException(status_code=404, detail="You're not following this plan.")
    db.delete(e)
    db.commit()
    return {"message": "Left plan"}


class PlanDayIn(BaseModel):
    done: bool = True


@router.post("/api/plans/{plan_id}/days/{day}")
def mark_plan_day(plan_id: str, day: int, data: PlanDayIn, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    plan = _get_plan_or_404(plan_id)
    if not 1 <= day <= plan["days"]:
        raise HTTPException(status_code=400, detail="That day isn't part of this plan.")
    e = db.query(ReadingPlanEnrollment).filter(ReadingPlanEnrollment.user_id == current_user.id, ReadingPlanEnrollment.plan_id == plan_id).first()
    if not e:
        e = ReadingPlanEnrollment(user_id=current_user.id, plan_id=plan_id)
        db.add(e)
        db.flush()
    row = db.query(ReadingPlanDay).filter(ReadingPlanDay.enrollment_id == e.id, ReadingPlanDay.day == day).first()
    # Leaderboard counts plan days alongside devotions (unique per plan+day).
    completion_id = e.id * 1000 + day
    if data.done and not row:
        db.add(ReadingPlanDay(enrollment_id=e.id, day=day))
        if not db.query(ContentCompletion.id).filter(ContentCompletion.user_id == current_user.id, ContentCompletion.content_type == "plan_day", ContentCompletion.content_id == completion_id).first():
            db.add(ContentCompletion(user_id=current_user.id, content_type="plan_day", content_id=completion_id))
    elif not data.done and row:
        db.delete(row)
        db.query(ContentCompletion).filter(ContentCompletion.user_id == current_user.id, ContentCompletion.content_type == "plan_day", ContentCompletion.content_id == completion_id).delete(synchronize_session=False)
    db.commit()
    db.refresh(e)

    just_finished = False
    if len(_completed_days(e)) == plan["days"] and not e.completed_at:
        e.completed_at = datetime.now(timezone.utc)
        just_finished = True
    elif len(_completed_days(e)) < plan["days"] and e.completed_at:
        e.completed_at = None
    db.commit()
    if data.done:
        record_activity(db, current_user)
    if just_finished:
        notify(db, current_user.id, "plan_done", f"You finished {plan['title']} 🎉",
               "Well done, good and faithful servant. Pick your next plan when you're ready.", "/plans", push=False)
    db.refresh(e)
    return {"plan_id": plan_id, "day": day, "done": data.done, "enrollment": _enrollment_dict(e), "finished": just_finished}


# ==================== DASHBOARD ====================
# Well-known verses for "Verse of the day" (references only; text comes from the API).
VERSES_OF_THE_DAY = [
    ("JHN", 3, 16), ("PSA", 23, 1), ("PHP", 4, 13), ("ROM", 8, 28), ("JER", 29, 11), ("PRO", 3, 5),
    ("ISA", 40, 31), ("MAT", 11, 28), ("JOS", 1, 9), ("2CO", 5, 17), ("GAL", 2, 20), ("EPH", 2, 8),
    ("HEB", 11, 1), ("PSA", 46, 1), ("ROM", 12, 2), ("MAT", 6, 33), ("PHP", 4, 6), ("ISA", 41, 10),
    ("PSA", 119, 105), ("LAM", 3, 22), ("2TI", 1, 7), ("JHN", 14, 6), ("ROM", 5, 8), ("1PE", 5, 7),
    ("PSA", 37, 4), ("MIC", 6, 8), ("COL", 3, 23), ("JAS", 1, 5), ("PSA", 27, 1), ("ROM", 15, 13),
    ("ZEP", 3, 17), ("MAT", 5, 16), ("JHN", 15, 5), ("PSA", 34, 8), ("EPH", 3, 20), ("ISA", 26, 3),
    ("PRO", 18, 10), ("JHN", 16, 33), ("PSA", 91, 1), ("DEU", 31, 6), ("1TH", 5, 16), ("JHN", 1, 1),
    ("GEN", 1, 1), ("PSA", 121, 1), ("ROM", 10, 9), ("HEB", 13, 8), ("1JN", 1, 9), ("MAT", 28, 20),
]


async def verse_of_the_day(today: date) -> Optional[dict]:
    book, chapter, verse = VERSES_OF_THE_DAY[today.toordinal() % len(VERSES_OF_THE_DAY)]
    try:
        verses = await bible.get_chapter("BSB", book, chapter)
    except Exception:
        return None
    text = next((v["text"] for v in verses if v["verse"] == verse), None)
    if not text:
        return None
    return {
        "reference": f"{plan_data.BOOK_NAMES.get(book, book)} {chapter}:{verse}",
        "text": text, "book_id": book, "chapter": chapter, "verse": verse, "translation": "BSB",
    }


@router.get("/api/dashboard")
async def dashboard(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Everything the home screen needs, in one request."""
    today = local_today(current_user)
    days = [d for (d,) in db.query(ActivityDay.day).filter(ActivityDay.user_id == current_user.id, ActivityDay.day >= today - timedelta(days=400)).all()]
    streak = _streak_from_days(days, today)

    tomorrow = datetime.combine(today + timedelta(days=1), datetime.min.time())
    devotion = (
        db.query(Devotion).filter(Devotion.is_published == True, Devotion.date < tomorrow)
        .order_by(Devotion.date.desc()).first()
    )
    devotion_payload = None
    if devotion:
        read = db.query(ContentCompletion.id).filter(
            ContentCompletion.user_id == current_user.id, ContentCompletion.content_type == "devotion",
            ContentCompletion.content_id == devotion.id,
        ).first() is not None
        devotion_payload = {"id": devotion.id, "title": devotion.title, "bible_reference": devotion.bible_reference,
                            "author": devotion.author, "read": read, "excerpt": (devotion.content or "")[:220]}

    continue_reading = None
    if current_user.last_read_book and current_user.last_read_chapter:
        continue_reading = {
            "translation": current_user.last_read_translation or "BSB",
            "book_id": current_user.last_read_book,
            "book_name": plan_data.BOOK_NAMES.get(current_user.last_read_book, current_user.last_read_book),
            "chapter": current_user.last_read_chapter,
        }

    active_plans = []
    for e in db.query(ReadingPlanEnrollment).filter(ReadingPlanEnrollment.user_id == current_user.id, ReadingPlanEnrollment.completed_at == None).order_by(ReadingPlanEnrollment.started_at.desc()).all():
        if e.plan_id in plan_data.PLANS:
            active_plans.append({"plan_id": e.plan_id, "title": plan_data.PLANS[e.plan_id]["title"], "total_days": plan_data.PLANS[e.plan_id]["days"], **_enrollment_dict(e)})

    my_open = db.query(sql_func.count(PrayerRequest.id)).filter(PrayerRequest.user_id == current_user.id, PrayerRequest.is_resolved == False).scalar() or 0
    my_answered = db.query(sql_func.count(PrayerRequest.id)).filter(PrayerRequest.user_id == current_user.id, PrayerRequest.is_resolved == True).scalar() or 0
    follow_ids = [pid for (pid,) in db.query(PrayerFollow.prayer_id).join(PrayerRequest, PrayerRequest.id == PrayerFollow.prayer_id).filter(PrayerFollow.user_id == current_user.id, PrayerRequest.is_resolved == False).all()]
    start_of_today = datetime.combine(today, datetime.min.time()).replace(tzinfo=user_tz(current_user)).astimezone(timezone.utc)
    prayed_today = set()
    if follow_ids:
        prayed_today = {pid for (pid,) in db.query(PrayerIntercession.prayer_id).filter(
            PrayerIntercession.user_id == current_user.id, PrayerIntercession.prayer_id.in_(follow_ids),
            PrayerIntercession.last_prayed_at >= start_of_today,
        ).all()}

    try:
        from chat import active_connections
        online_now = len(active_connections)
    except Exception:
        online_now = 0
    since_day = datetime.now(timezone.utc) - timedelta(days=1)

    return {
        "user": {"username": current_user.username, "streak": streak, "longest_streak": max(current_user.longest_streak or 0, streak),
                 "active_today": today in set(days), "is_admin": bool(current_user.is_admin)},
        "week": week_strip(db, current_user),
        "verse_of_the_day": await verse_of_the_day(today),
        "devotion": devotion_payload,
        "continue_reading": continue_reading,
        "plans": active_plans,
        "prayer": {"my_open": my_open, "my_answered": my_answered, "list_count": len(follow_ids), "list_due_today": len(follow_ids) - len(prayed_today)},
        "counts": {
            "lessons_kept": db.query(sql_func.count(BibleLesson.id)).filter(BibleLesson.user_id == current_user.id, BibleLesson.status == "accepted").scalar() or 0,
            "highlights": db.query(sql_func.count(VerseHighlight.id)).filter(VerseHighlight.user_id == current_user.id).scalar() or 0,
            "unread_notifications": db.query(sql_func.count(Notification.id)).filter(Notification.user_id == current_user.id, Notification.is_read == False).scalar() or 0,
        },
        "community": {
            "online_now": online_now,
            "new_prayers_today": db.query(sql_func.count(PrayerRequest.id)).filter(PrayerRequest.created_at >= since_day).scalar() or 0,
        },
    }
