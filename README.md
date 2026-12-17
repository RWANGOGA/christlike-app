# CHRIST-LIKE

A discipleship and spiritual-growth platform: read and listen to the Bible, highlight verses, follow daily devotions and sermons, share prayer requests and testimonies, listen to worship music and talk with the community.

**Stack:** FastAPI · SQLAlchemy + Alembic · PostgreSQL · Next.js 16 (React 19, Tailwind 4) · Docker Compose · Cloudinary (media) · Brevo (email)

---

## Features

| Area | What it does |
|---|---|
| **Home** (`/dashboard`) | Your day at a glance: verse of the day, a "Today" checklist (devotion, plan reading, prayer list), streak with a 7-day strip, continue reading where you stopped, plan progress, prayer and community stats |
| **Reading plans** (`/plans`) | Gospels in 30 days, Proverbs in a month, Psalms in 30 days, Acts & the Letters in 40 days, New Testament in 90 days, Bible in a year. Each day opens in the reader with a plan banner and "Mark day done" |
| **Bible reader** (`/bible`) | BSB and KJV text, chapter navigation across books, deep links (`/bible?book=JHN&chapter=3&verse=16&translation=KJV`) |
| **Listening** | KJV narrator recordings, or browser text-to-speech for any translation; speed, sleep timer, lock-screen controls. Playback stays in the chapter you chose and asks before moving on (auto-continue is an opt-in setting) |
| **Fellowship notes** | Pastor-style notes for the chapter you're reading: big idea, "we learn" points with the key words highlighted, tappable links to where Scripture says more (open in place), living it out, discussion questions, prayer and memory verse. Review, save, share |
| **Read in your own voice** | Record yourself once (about a minute) and the Bible is read to you in an AI clone of your voice (ElevenLabs). Consent-gated, live recording only, delete any time |
| **Highlights & notes** | Six marker colours over any verse range, with a note; one highlight per verse (a new one replaces what it overlaps). `/highlights` shows the verse text, filters by colour, searches, and lets you edit notes and colours in place |
| **Devotions, sermons, facts** | Admin-published content (future-dated devotions stay hidden until their day); devotions can be marked read; facts are searchable by text and category |
| **Prayer wall** | Named or anonymous requests with categories; pray again on later days; a personal **prayer list** (anything you pray for is added); answered requests notify everyone who prayed and can become a testimony; new requests show up while you read |
| **Notifications** | Bell with unread count and `/notifications` page: someone prayed for you, a prayer you prayed for was answered, chat replies, testimony/song approved, plan finished. Optional phone/browser push and a daily reading reminder at your chosen local time (Settings) |
| **Testimonies & music** | User uploads (text, audio, video) go through admin approval; edits go back to review. A mini player keeps worship music playing across pages |
| **Community chat** | One live room: replies, reactions (🙏 ❤️ 🙌 👍 😊 🔥), "is typing", live online list, delete your own messages (admins: any), date dividers, older history on demand, Bible references such as John 3:16 open the reader, works in several tabs/devices at once. File sharing (files expire after 30 days) |
| **Progress** | Streaks count any real activity (reading a chapter, a devotion, a plan day, praying) on your local calendar day; opt-in leaderboard with your rank |
| **Admin** (`/admin`) | Overview (members, daily activity, pending reviews, database/chat health), publish **and edit/delete** devotions, series, sermons and facts, chat moderation with search, testimony/song approval, user search, grant/remove admin, "view as user" with a one-click way back |

## How the Bible works

- **Text** comes from the free [bible.helloao.org](https://bible.helloao.org) API through the backend (`backend/bible.py`). Verse text is never stored in the database.
- The backend keeps an **in-memory cache** of books and chapters (default 7 days, 2,000 chapters), so popular chapters load instantly and the reader survives short outages of the upstream API.
- **Translations:** `BSB` (Berean Standard Bible, default) and `KJV`. The choice is remembered per browser.
- **Narrator audio is KJV.** Choosing *Narrator* switches the text to KJV so what you hear matches what you read. *Speech* (text-to-speech) reads whichever translation is on screen.
- The narrator host is set by `NEXT_PUBLIC_BIBLE_AUDIO_BASE_URL`. If a recording is missing or the host is down, playback falls back to text-to-speech.
- **End of chapter:** listening stops at the end of the chapter you picked and shows *"You finished John 3. Continue to John 4?"*. Turn on *Continue to the next chapter automatically* in playback settings to skip the question.
- **Highlights** are stored by reference (translation + book + chapter + verse range), so BSB and KJV highlights are kept separately.

## Read the Bible in your own voice

In the reader's player, choose **Use my voice** (`backend/voice.py`, `frontend/src/components/VoiceStudio.tsx`):

1. **Consent.** The user confirms it is their own voice and agrees to the AI voice. Recording happens live in the browser (no file uploads), so people can only clone themselves.
2. **Record about a minute.** They read the consent statement plus Psalm 23 aloud (minimum 45 seconds). The recording goes straight to ElevenLabs (`POST /v1/voices/add`) and is **not stored** by CHRIST-LIKE; only the voice id is kept, with the consent text and time.
3. **Listen.** With **My voice** selected, each chapter is generated on first play (`POST /v1/text-to-speech/{voice_id}`, in chunks with surrounding text for smooth joins), then cached in Cloudinary (or on disk without Cloudinary). Replays are free and instant. It reads whichever translation is on screen.
4. **Manage.** Re-record or **Delete my voice** removes the clone at ElevenLabs and all cached chapter audio.

Costs are controlled by `VOICE_CLONE_ALLOWED` (default `admins`; set `all` to offer it to everyone), `VOICE_CHAPTERS_PER_DAY` (new chapters per user per 24 hours, default 15) and at most 3 voice creations per user per day.

## Fellowship notes (chapter notes)

Open a chapter, scroll below the text and tap **Make notes** (`backend/chapter_notes.py`). You get notes like a pastor's or a fellowship leader's, written as "we learn…":

* **Title** and **the big idea** of the chapter, plus **setting the scene** (who, to whom, what is happening).
* **4–6 teaching points.** Each has a "We learn / We see…" heading, a verse chip (taps to the verse), the key words **highlighted** (always copied word for word from the chapter), a short teaching paragraph, and **More on this in Scripture**: real cross references with a line on what more you find there. Tap one and the passage opens right in the reader, scrolled to the verse; a **Back to … notes** button returns you to where you were. References written inside the text (e.g. *Romans 6:4*) are tappable too.
* **Living it out**, **questions for fellowship discussion**, **a prayer** and **a memory verse**.
* **Review, then save.** Notes start as a draft: take out any point you don't want (×), add **My reflection**, then **Save notes**. Saved notes are listed on **My Lessons** (`/lessons`). **Copy** puts the notes on the clipboard as plain text to share with your group (e.g. WhatsApp); **refresh** writes a new version.

How they're grounded: "More on this" links come only from [OpenBible.info cross references](https://www.openbible.info/labs/cross-references/) whose verse text was fetched, and any sentence citing a passage outside the chapter and those references is removed. The writing needs **`GROQ_API_KEY`** (Groq has a free tier). Without it, or if the call fails, you get a study outline built from the chapter's sections, key verses and cross references. Notes another reader already got for the same chapter are reused (instant, no AI call); refresh asks for new ones.

The older per-section **lessons** (`backend/lessons.py`) still work, and lessons you kept still show on My Lessons.

Each user can generate lessons 10 times per hour (`LESSONS_PER_HOUR`).

---

## Community chat notes

- The backend needs the `websockets` package (in `requirements.txt`); without it uvicorn refuses every websocket and the chat stays on "Reconnecting…".
- Chat runs in one process (connections are kept in memory). Keep one backend instance/worker; scaling out would need a shared pub/sub such as Redis.
- Message times are sent in UTC with an explicit offset and shown in each reader's local time.

## Running locally (Docker)

```bash
cp .env.example .env                    # then fill in SECRET_KEY and POSTGRES_PASSWORD
cp frontend/.env.example frontend/.env.local
docker compose up --build
```

Database migrations run automatically when the backend starts (`RUN_MIGRATIONS_ON_STARTUP=true`, the default). To run them by hand: `python migrate.py` inside `backend/`.

If the database was created outside Alembic (no migration history, or history from another copy of the app), startup **adopts** it instead of failing: it creates the missing tables and columns (existing rows get the column defaults), never drops anything, and records the current version. `GET /health` shows the result under `database.state` (`ok`, `adopted` or `failed` with the reason).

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
| `GROQ_API_KEY` | Optional. Enables AI-written chapter lessons (get one at console.groq.com). |
| `GROQ_MODEL` | Groq model for lessons (default `llama-3.3-70b-versatile`). |
| `LESSONS_PER_HOUR` | Lesson generations per user per hour (default 10). |
| `ELEVENLABS_API_KEY` | Enables "Read in your own voice". Empty hides the feature. |
| `ELEVENLABS_MODEL` | Voice model (default `eleven_multilingual_v2`). |
| `VOICE_CLONE_ALLOWED` | `admins` (default) or `all`: who may create a voice. |
| `VOICE_CHAPTERS_PER_DAY` | New chapters each user can generate per 24 hours (default 15). |
| `VOICE_CACHE_DIR` | Where chapter audio is cached when Cloudinary isn't set (default `/tmp/voice_cache`). |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Enable phone/browser push and daily reminders. Generate a pair with `python backend/make_vapid.py`; `VAPID_SUBJECT` is a `mailto:` address. Without them, notifications still appear under the bell. |
| `DEFAULT_TIMEZONE` | Used for streaks and reminders until a member's browser reports their time zone (default `Africa/Kampala`). |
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
  bible.py           Bible text, headings + cross references proxy and cache (helloao)
  lessons.py         chapter lesson engine (cross references + optional Groq)
  voice.py           AI voice clone + chapter audio (ElevenLabs)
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

The suite uses a throw-away SQLite database and mocks the Bible API, Groq and ElevenLabs, so it needs no network, API keys or Postgres.

## Credits

Bible text: Berean Standard Bible (public domain) and King James Version, via [bible.helloao.org](https://bible.helloao.org). Cross references: [OpenBible.info](https://www.openbible.info/labs/cross-references/) (CC BY 4.0). Narrator audio: public-domain KJV recordings.
