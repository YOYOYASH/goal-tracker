# SPARK Goal & Time-Blocking Web App

An evidence-based 12-week Season goal-setting and time-blocking system built with **FastAPI + SQLAlchemy** (Python) and **React + TypeScript + Tailwind CSS + PWA** (Vite).

## Core Features

- **12-Week Seasons & SPARK Goal Wizard (S + P + R)**: Pin 3–5 goals with an Approach Framing Engine (detecting avoidance phrasing and suggesting positive rewrites), target weekly blocks, accent colors, and mandatory WOOP If-Then roadblock plans.
- **3-Pane Workspace & 15-Minute Calendar Grid (A)**: Left Strategic Horizon (Goals, Support Areas, Draggable Backlog), Center 1/3/7-day calendar with 15-minute pointer drag/resize and live horizon marker, and Right Reflection & Coaching Engine. Mobile adapts to bottom-tab navigation.
- **Dynamic WOOP Fallback & Consistency Score (K)**: Skipping or flagging a block opens the goal's saved If-Then contingency to resize into a fallback action or reschedule. Consistency Score rewards `(Completed + Fallback Completed) / Elapsed & Actioned Goal Blocks` (Target 80%) while isolating Support Area operational work.
- **Guided 5-Step Sunday Review**: Goal Health Audit, Friction Diagnostic, Schedule Audit, Forward Adjustments, and Calendar Cleanse (clearing stale blocks and materializing next week's recurring series).
- **Read-Only AI Coach**: Executes read-only telemetry audit tools without modifying your calendar; supports multi-provider BYOK keys (Gemini, OpenAI, Anthropic, Ollama) encrypted at rest with AES-256-GCM plus a deterministic telemetry fallback.
- **Two-Way Google Calendar Sync**: Syncs SPARK blocks to a dedicated `"SPARK Time Blocks"` secondary Google Calendar via OAuth 2.0 while overlaying selected calendars as read-only busy slots (plus ICS feed URL fallback).
- **Unauthenticated Buddy Accountability (`/share/{token}`)**: Shares goal progress and consistency percentage (with tasks/notes redacted) and streams live emoji reactions over WebSockets.
- **Data Sovereignty**: Full JSON & CSV exports, HMAC-SHA256 outbound webhooks, and automated 24-hour rolling database backups.

## Local Development

### 1. Backend (FastAPI)

```powershell
cd backend
copy .env.example .env
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```

> Defaults to zero-config SQLite (`backend/data/spark.db`). To run with PostgreSQL, start `docker compose up -d` from the repo root and set `DATABASE_URL=postgresql+psycopg://spark:spark@localhost:5432/spark` in `backend/.env`.

### 2. Frontend (React + Vite PWA)

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. You can register a fresh account or click **Explore seeded Demo Season (Week 4 of 12)** on the login screen.

## Production Deployment (Vercel + Render)

- **Frontend (Vercel)**: `https://goal-tracker-xi-eight.vercel.app`
  - Root Directory: `frontend`
  - SPA rewrites and `/sw.js` headers configured in `frontend/vercel.json`.
  - Optional env var: `VITE_API_BASE=https://goal-tracker-5qvy.onrender.com/api` (also auto-detected on `*.vercel.app`).
- **Backend (Render)**: `https://goal-tracker-5qvy.onrender.com`
  - Root Directory: `backend` (see `render.yaml`)
  - Build Command: `pip install -r requirements.txt && alembic upgrade head`
  - Start Command: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
  - Recommended env vars: `FRONTEND_URL=https://goal-tracker-xi-eight.vercel.app`, `CORS_ORIGINS=https://goal-tracker-xi-eight.vercel.app`, `DATABASE_URL` (Supabase Postgres Pooler URL — `postgres://`/`postgresql://` is automatically normalized to `postgresql+psycopg://` with `sslmode=require` and `prepare_threshold=None` for PgBouncer transaction mode `:6543`), `REDIS_URL` (Upstash Redis `rediss://...` URL, or `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` for Redis read-through caching & rate limiting), `JWT_SECRET_KEY`, `ENCRYPTION_KEY`, and for Google Calendar OAuth: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI=https://goal-tracker-5qvy.onrender.com/api/integrations/gcal/callback`.

## Verification

```powershell
# Backend tests
cd backend
.\.venv\Scripts\pytest.exe -v

# Frontend typecheck, unit tests & production PWA build
cd frontend
npm test
npm run build
```
