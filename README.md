# PulseChat

PulseChat is a mobile-first app for private, real-time messaging. It combines a responsive chat workspace, installable app shell and durable PostgreSQL history.

## Features

- Username-only guest access, optional account registration, profile settings and session restoration.
- One-to-one conversations, contact search, unread counts and cursor-paged history.
- Native WebSocket delivery, typing, presence, read receipts and reconnect catch-up.
- Searchable emoji picker and message replies by swipe or a reply button.
- Optimistic sending with safe retry. Unsaved drafts stay in memory while the tab is open.
- Installable PWA, offline app shell and user-controlled updates.

## Architecture and prerequisites

React, TypeScript, Vite, Tailwind CSS, Zustand and TanStack Query form the frontend. Nginx serves its build and proxies REST and WebSocket traffic to FastAPI. SQLAlchemy Async uses PostgreSQL 17, and Alembic manages the schema. The MVP runs one Uvicorn worker with an in-memory connection manager. See [Architecture](docs/ARCHITECTURE.md).

Use Docker Engine with Compose supporting `!reset` and `!override` (2.24.4 or later). Local frontend/backend development additionally needs Node 22, npm, Python 3.12 and access to PostgreSQL 17.

## Start with Docker

Copy `.env.example` to `.env`. Set a PostgreSQL password and a signing key of at least 32 bytes. For a new volume, generate values with `python -c "import secrets; print(secrets.token_urlsafe(48))"`. Keep the existing PostgreSQL credentials when reusing an initialized volume.

```sh
docker compose config --quiet
docker compose up --build --wait
docker compose ps
docker compose exec backend alembic current --check-heads
```

Open http://localhost:8080. The health endpoint is `/api/v1/health`. FastAPI's development docs are available directly at http://127.0.0.1:8000/docs. The backend runs Alembic after PostgreSQL becomes healthy and before starting Uvicorn. Use `docker compose stop` to stop the stack and keep the data volume.

## Local development

Start PostgreSQL with `docker compose up -d --wait db` or use an existing instance. In `backend`, set `DATABASE_URL`, `JWT_SECRET_KEY` and `FRONTEND_ORIGIN=http://localhost:5173` in a local `.env`. Install the pinned dependencies in a Python virtual environment. Ensure the local ports are available.

```sh
python -m pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --host 127.0.0.1 --port 8000 --ws websockets --ws-max-size 65536 --ws-max-queue 16
```

In `frontend`, run `npm ci` and `npm run dev`. Open http://localhost:5173. The production build enables service worker registration. Use the Docker build for same-origin PWA validation.

## Environment

| Variable | Purpose |
| --- | --- |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Compose database credentials |
| `DATABASE_URL` | Optional backend asyncpg URL for local or standalone use |
| `JWT_SECRET_KEY` | Runtime HS256 signing key |
| `ENVIRONMENT`, `FRONTEND_ORIGIN` | Base configuration and exact browser origin |
| `PULSECHAT_DOMAIN`, `PULSECHAT_ORIGIN`, `PULSECHAT_TLS_DIR` | Required settings for the HTTPS production overlay. See [Deployment](docs/DEPLOYMENT.md). |

## Verify and install

- In `frontend`, run `npm run build`, `npm run lint` and `npm test`.
- In `backend`, run `ruff check app alembic tests` and `python -m pytest`. Point `TEST_DATABASE_URL` to an isolated migrated database for integration tests. See [Testing](docs/TESTING.md).
- On supported browsers, sign in and use **Profile → Install** when available. Safari on iOS uses **Share → Add to Home Screen**. Safari on macOS uses **File → Add to Dock** on supported versions.
- After the first successful load, the shell can open offline. Signing in, reading private history and sending require a connection. Private responses never enter the service worker cache.

## Join with a username

Choose a unique public username on the sign-in screen and save the PulseRecovery key shown during onboarding. A pseudonymous identity keeps its profile and history across visits in the same browser. You can recover it on another device with the key. Keep the replacement key shown after recovery, which signs out your previous devices. Losing the key and every active session can make the identity unrecoverable.

Find people in Contacts by username or exact PulseID. Copy, share or renew your PulseID from Profile. Existing password sign-in remains available and registration does not currently verify email ownership.

## Deploy and operate

Use the production Compose overlay with a real domain, externally provisioned certificate and protected database backups. See [Deployment](docs/DEPLOYMENT.md) for TLS, migrations, backup and restore and [Progress](PROGRESS.md) for validation results.

One worker owns presence, typing and pending tickets. PostgreSQL retains messages and read cursors across restarts.

## PulseChat 1.1 staff and safety

The `/admin` route uses a separate staff sign-in with a password and an authenticator code. Create the first staff identity using an existing password account and the interactive backend CLI. See [staff setup and deployment](docs/DEPLOYMENT.md#staff-enrollment-and-beta-configuration).

The beta includes consent-based contact requests, private reporting, reversible moderation sanctions and a personal data request workflow. The public policy drafts are at `/privacy`, `/terms`, `/community` and `/support`. Messaging uses TLS in production and stored message history. See [security and residual risks](docs/SECURITY.md) and [local testing](docs/TESTING.md).

## PulseChat 1.2 first contact

Start with a username or open someone’s PulseLink. From **Contacts** or **Profile**, share a reusable contact link, create a single-use invitation or export a PulseQR image. The recipient reviews the request or invitation before opening a chat. PulseTemp supports a shared deadline when the conversation is temporary.

In **Profile → PulsePush**, enable notifications for the current browser and choose which categories you want. Install PulseChat from your browser when supported. On iPhone or iPad, use Safari’s **Add to Home Screen**, then launch PulseChat from its icon and enable notifications there. Delivery depends on the browser, device settings and connectivity. [Configure PulsePush](docs/DEPLOYMENT.md#configure-pulsepush) · [Test matrix](docs/TESTING.md#pulsechat-12-block-3)
