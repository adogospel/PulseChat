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

## Phase 2 – Realtime messaging engine

**Status: COMPLETE.**

- Revision `0002_messaging` adds private conversation pairs, members and BIGINT messages with persistent read cursors. The list and history use cursor pagination. PostgreSQL supplies unread counts.
- REST provides user search, direct conversation creation and summaries, message history and one-time WebSocket tickets. The socket supports send/ACK, fan-out, receipts, presence, typing and heartbeat with membership validation and bounded queues.
- React starts a session-scoped socket and uses Zustand for transient state and TanStack Query for server state. Reconnect acquires a fresh ticket, catches up from the pre-disconnect cursor and merges live and REST messages. The Vite-only `/dev/realtime` route exercises this with real accounts.
- Core changes live in `backend/app/{models,repositories,services,websockets}`, `backend/alembic/versions/0002_messaging_create_messaging_tables.py`, `frontend/src/services/websocket.service.ts` and `frontend/src/pages/RealtimeDevPage.tsx`. Contracts are in [API](docs/API.md) and [WebSocket protocol](docs/WEBSOCKET_PROTOCOL.md).

### Verification

| Check | Result |
| --- | --- |
| Pytest on isolated PostgreSQL 17 | 30 passed locally and in the Python 3.12.16 container |
| Vitest | 11 passed |
| Frontend build and ESLint | Passed |
| Ruff, Python imports and OpenAPI | Passed |
| Alembic | `0002_messaging` is current on development and test databases, with no pending upgrade operations |
| Docker Compose and Nginx configuration | Passed. All three services healthy after a backend restart. |
| WebSocket through Nginx | Real accounts exchanged messages. Ticket authentication, heartbeat, presence, deduplication, typing expiry, read receipts and catch-up passed. |
| Persistence after backend restart | History, read cursor and unread count retained on the existing volume |
| Edge development screen | Two isolated browser profiles on the test database verified search, live exchange, typing, unread count, read status and reconnect. |

### Known limits

- The MVP uses one worker. Tickets, connection state and typing are in memory. Durability and history replay use PostgreSQL. A hard worker stop can prevent the last-disconnect timestamp from being written.
- The development route is excluded from the production bundle. The existing auth rate limit behind Nginx remains shared per observed proxy peer.
- The socket expires with the access JWT. Browser logout tears down its local socket. See [WebSocket protocol](docs/WEBSOCKET_PROTOCOL.md) for session revocation behavior and transport limits.
- The pinned Uvicorn version logs a deprecation warning for its `websockets` implementation. The verified configuration uses it for transport frame and queue limits.

## Later phases

- Phase 3 – Complete frontend integration, conversations, message states and unread counts.
- Phase 4 – PWA manifest and service worker, full security review and deployment readiness.

## Session Handoff

Run `docker compose up --build --wait` from the root. Use [Testing](docs/TESTING.md) to reproduce the integration checks. To begin Phase 3, compose the production chat layout around `useConversations`, `useConversation`, `useTimeline` and the realtime stores. Use the persisted peer read cursor for delivery state and the server summary for unread totals. Reuse the phase 2 Vite screen as a diagnostic harness, and use migration `0002_messaging` as the database baseline.
