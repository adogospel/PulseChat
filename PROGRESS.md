# PulseChat – Development Progress

## Phase 1 – Infrastructure and authentication

**Status: COMPLETE.** Phase 1 implementation and runtime validation are complete.

- PostgreSQL models use UUIDs and timezone-aware timestamps. `users` has unique indexes on normalized usernames and emails. `refresh_tokens` stores indexed SHA-256 digests, session IDs, expiration and replacement references. Alembic revision `0001_auth` creates both tables.
- `POST /api/v1/auth/register` returns the public user (201). Login by email or username returns a 15-minute JWT and a seven-day refresh cookie. Refresh rotates the cookie and preserves the original expiry. Replay revokes the session family. Logout revokes that family and deletes the cookie (204). `GET /api/v1/auth/me` and `PATCH /api/v1/users/me` require an active user and a valid bearer token. Profile changes are limited to display name and bio.
- The React app provides responsive login and registration, session restoration, protected `/chat` and 404. Access tokens stay in memory. The client shares a refresh promise and retries an authenticated request at most once. It clears private query data on logout or failed refresh.
- Main implementation files are under `backend/app/{models,repositories,services,dependencies,api/v1}`, `backend/alembic/versions/0001_auth_create_auth_tables.py`, `frontend/src/{app,features/auth,services,stores}`, and `docker-compose.yml`. See [API](docs/API.md), [database](docs/DATABASE.md), [security](docs/SECURITY.md) and [testing](docs/TESTING.md).

### Verification

| Check | Result |
| --- | --- |
| TypeScript / Vite / ESLint | Build and lint passed |
| Vitest / Testing Library | 8 passed |
| Ruff checks, formatting, FastAPI import and OpenAPI | Passed |
| Pytest with isolated PostgreSQL 17 | 24 passed locally and 24 passed in the Python 3.12.16 container |
| Alembic on PostgreSQL 17 | Development and test databases at `0001_auth (head)`, with no pending upgrade operations |
| Compose configuration | Passed |
| Local Edge smoke test | Sign-up, login by both identifiers, profile update, reload, logout, route guards and 360 px layout passed |
| Docker Compose and Nginx | PostgreSQL, FastAPI and Nginx healthy. Nginx config and proxied API health passed. |
| Edge through Nginx | Desktop and 360 px layouts, registration, both login identifiers, profile persistence, session rotation and restore, logout and 404 passed. |

Docker's cached backend image had empty account and SQLAlchemy files. Rebuilding the backend without cache recovered startup, with the existing PostgreSQL volume preserved. The earlier read-only metadata error did not recur.

### Known limits

- The default proxy configuration shares the auth attempt limit across browsers behind the same Nginx peer. See [Security](docs/SECURITY.md) for refresh replay handling and JWT lifetime after logout.
- The npm production dependency audit reported zero advisories. The full audit reported four moderate entries in the disabled PWA development toolchain.
- The PWA service worker is disabled until Phase 4. The HTTPS cookie flag is covered by tests. End-to-end testing used local HTTP and did not exercise an external TLS terminator.

## Later phases

- Phase 2 – Conversation and message models, conversation membership checks and native WebSockets.
- Phase 3 – Complete frontend integration, conversations, message states and unread counts.
- Phase 4 – PWA manifest and service worker, full security review and deployment readiness.

## Session Handoff

From the repository root run `docker compose up --build --wait`, then open `http://localhost:8080`. Use [Testing](docs/TESTING.md) to reproduce the isolation and integration checks. To begin Phase 2, extend the models and create an Alembic revision based on `0001_auth`. Implement membership checks in conversation and message services before wiring REST routes, then reuse `access_token_subject` and active-user lookup for WebSocket authentication. Persist messages before broadcasting and use a database uniqueness constraint for client idempotency identifiers.
