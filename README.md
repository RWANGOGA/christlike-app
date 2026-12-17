# CHRIST-LIKE

A discipleship and spiritual-growth platform: read and listen to the Bible, highlight verses, follow daily devotions and sermons, share prayer requests and testimonies, listen to worship music and talk with the community.

**Stack:** FastAPI · SQLAlchemy + Alembic · PostgreSQL · Next.js 16 (React 19, Tailwind 4) · Docker Compose · Cloudinary (media) · Brevo (email)

---

## Features

| Area | What it does |
|---|---|
| **Bible reader** (`/bible`) | BSB and KJV text, chapter navigation across books, deep links (`/bible?book=JHN&chapter=3&verse=16&translation=KJV`) |
| **Listening** | KJV narrator recordings, or browser text-to-speech for any translation; speed, sleep timer, auto-advance, lock-screen controls |
| **Highlights & notes** | Six marker colours over any verse range, with a note; one highlight per verse (a new one replaces what it overlaps); browse them all at `/highlights` |
| **Devotions, sermons, facts** | Admin-published content; devotions can be marked read |
| **Prayer wall** | Anonymous or named requests, one "I prayed" per person, mark answered with a praise note |
| **Testimonies & music** | User uploads (text, audio, video) go through admin approval |
| **Community chat** | WebSocket chat with history and file sharing (files expire after 30 days) |
| **Progress** | Daily streaks and an opt-in leaderboard |
| **Admin** (`/admin`) | Content publishing, moderation, users, "view as user" |

## How the Bible works

- **Text** comes from the free [bible.helloao.org](https://bible.helloao.org) API through the backend (`backend/bible.py`). Verse text is never stored in the database.
- The backend keeps an **in-memory cache** of books and chapters (default 7 days, 2,000 chapters), so popular chapters load instantly and the reader survives short outages of the upstream API.
- **Translations:** `BSB` (Berean Standard Bible, default) and `KJV`. The choice is remembered per browser.
- **Narrator audio is KJV.** Choosing *Narrator* switches the text to KJV so what you hear matches what you read. *Speech* (text-to-speech) reads whichever translation is on screen.
- The narrator host is set by `NEXT_PUBLIC_BIBLE_AUDIO_BASE_URL`. If a recording is missing or the host is down, playback falls back to text-to-speech.
- **Highlights** are stored by reference (translation + book + chapter + verse range), so BSB and KJV highlights are kept separately.

---

## Running locally (Docker)

```bash
cp .env.example .env                    # then fill in SECRET_KEY and POSTGRES_PASSWORD
cp frontend/.env.example frontend/.env.local
docker compose up --build
```

Database migrations run automatically when the backend starts (`RUN_MIGRATIONS_ON_STARTUP=true`, the default). To run them by hand: `python migrate.py` (or `alembic upgrade head`) inside `backend/`.

- Frontend: http://localhost:3001
- API + interactive docs: http://localhost:8002/docs

Generate a secret key with:

```bash
python -c "import secrets; print(secrets.token_urlsafe(64))"
```

### Without Docker

```bash
# backend
cd backend
pip install -r requirements.txt
export DATABASE_URL=postgresql://user:pass@localhost:5432/joapp_db SECRET_KEY=...   # or put them in backend/.env
uvicorn main:app --reload --port 8002   # applies pending migrations on startup

# frontend
cd frontend
npm install
npm run dev
```

### Making yourself an admin

Register normally, then on the server:

```bash
python make_admin.py you@example.com            # inside backend/ (or: docker compose exec backend python make_admin.py ...)
python make_admin.py you@example.com --revoke   # remove admin rights
```

Admin rights are **never** granted from an email address at sign-up, because emails aren't verified and anyone could register an "admin" address first. `POST /admin/bootstrap/{user_id}` exists for a first admin on hosts without shell access; it's disabled unless `ADMIN_BOOTSTRAP_SECRET` is set, and only works while there are no admins.

---

## Configuration

All secrets live in `.env` (git-ignored). See [`.env.example`](.env.example) and [`frontend/.env.example`](frontend/.env.example).

| Variable | Purpose |
|---|---|
| `ENVIRONMENT` | `development` or `production`. **Production refuses to start without a real `SECRET_KEY`.** In development a missing key is replaced by a random one, so logins reset on every restart. |
| `SECRET_KEY` | Signs login tokens. Long and random. |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | Database credentials (Docker builds `DATABASE_URL` from these). |
| `DATABASE_URL` | Only needed outside Docker Compose (e.g. Render/Neon). |
| `CORS_ORIGINS`, `FRONTEND_URL` | Allowed frontend origins; base URL used in reset emails. |
| `ADMIN_BOOTSTRAP_SECRET` | Optional. Empty disables the bootstrap endpoint. |
| `BIBLE_API_BASE_URL`, `BIBLE_CACHE_TTL_SECONDS`, `BIBLE_CACHE_MAX_CHAPTERS` | Bible proxy and cache. |
| `RUN_MIGRATIONS_ON_STARTUP` | Apply pending database migrations when the server starts (default `true`). |
| `PASSWORD_RESET_TTL_MINUTES` | Reset-link lifetime (default 60). |
| `BREVO_API_KEY`, `MAIL_FROM` | Password-reset emails. |
| `CLOUDINARY_*` | Media uploads. Without them the UI falls back to pasting links. |
| `NEXT_PUBLIC_API_URL` | Where the frontend finds the backend. |
| `NEXT_PUBLIC_BIBLE_AUDIO_BASE_URL` | Narrator MP3 host; files at `{base}/{BOOK}/{BOOK}_{NNN}.MP3`. |

### Deploying (Render or similar)

1. Set `ENVIRONMENT=production`, a fresh `SECRET_KEY`, `DATABASE_URL`, `CORS_ORIGINS` and `FRONTEND_URL`.
2. Migrations apply themselves on startup; check the logs for `migrations_up_to_date` (or `migrations_failed` with the reason).
3. Leave `ADMIN_BOOTSTRAP_SECRET` empty once you have an admin.

---

## Security notes

- Passwords are hashed with bcrypt. API responses only ever return the public user fields: never the password hash or reset token.
- Password reset: the email and the new password travel in the **request body**, not the URL. Only a SHA-256 **hash** of the reset token is stored, and each token works once, for 60 minutes.
- Users can only read their own lesson progress (admins can read anyone's).
- Rate limits apply to login, registration, the API, chat uploads and chat messages.
- Anonymous prayer requests and testimonies never expose the author to other users.

---

## Project layout

```
backend/
  main.py            all API routes
  bible.py           Bible text proxy + cache (helloao)
  models.py          SQLAlchemy models
  schemas.py         request/response models
  auth.py            JWT login, password hashing
  config.py          settings from environment
  chat.py            websocket chat manager + file cleanup
  media.py           Cloudinary uploads
  make_admin.py      grant/revoke admin from the shell
  migrate.py         apply pending migrations (also runs at startup)
  alembic/           database migrations
  test_app.py        test suite
frontend/src/
  app/               one folder per page (bible, highlights, prayer, chat, admin, …)
  components/        Sidebar, Header, AuthModal, MusicPlayer, …
  lib/api.ts         API client
```

## Tests

```bash
cd backend
pip install -r requirements.txt pytest
python -m pytest -q test_app.py
```

The suite uses a throw-away SQLite database and mocks the Bible API, so it needs no network or Postgres.

## Credits

Bible text: Berean Standard Bible (public domain) and King James Version, via [bible.helloao.org](https://bible.helloao.org). Narrator audio: public-domain KJV recordings.
