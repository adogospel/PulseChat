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

## Phase 3 – Messaging workspace

**Status: COMPLETE.**

- The protected workspace provides `/chat`, `/chat/:id`, `/contacts` and `/settings`. Desktop uses a compact navigation rail, conversation sidebar and main chat. Mobile uses full-width screens with bottom navigation and a safe-area-aware composer.
- The sidebar merges real-time summaries, sorts recent activity, shows presence and unread counts, and filters conversations as pages load. Contacts uses debounced search and opens or creates the direct pair.
- `ChatWindow` shows grouped message bubbles, dates, safe HTTP links, status and retry. Scroll preserves the visible anchor on older history loads, follows live messages near the end and exposes a new-message jump when detached. The cursor advances through viewed unread messages while the document is active.
- Profile edits reuse `PATCH /api/v1/users/me`. Only the internal alert preference is written to local storage. The Vite diagnostics route remains development-only.
- Main implementation is in `frontend/src/layouts/ChatLayout.tsx`, `frontend/src/components/chat`, `frontend/src/components/layout/Sidebar.tsx`, `frontend/src/pages/{ContactsPage,SettingsPage}.tsx` and `frontend/src/hooks/useMessageVisibility.ts`.

### Verification

| Check | Result |
| --- | --- |
| TypeScript, Vite and ESLint | Passed |
| Vitest | 16 passed |
| Backend Ruff and FastAPI imports/OpenAPI | Passed |
| Docker Compose and Nginx | Production frontend rebuilt and all three services healthy |
| Edge through Nginx with real test accounts | Contact search, creation, live sidebar updates, alerts, exchange, presence, typing and read receipts passed |
| History and delivery | Older-page request, preserved scroll anchor, new-message jump, retry after a lost ACK with one persisted message, and reconnect catch-up passed |
| Account and access | Profile edit, alert preferences across reload, muted alerts, logout and third-account denial passed |
| Responsive layout | 320, 375, 768, 1024 and 1440 CSS pixels checked. Desktop and mobile captures inspected. A 375×470 viewport kept the focused composer and latest message in view. |

### Known limits

- The frontend progressively reads the UUID-paged directory to sort and search the full set by activity. Loaded message pages are retained in the current timeline without virtualization.
- Mobile verification used Edge emulation. Physical-device keyboard and installation checks belong to Phase 4.

## Phase 4 – PWA and production readiness

**Status: PARTIAL.** Implementation and automated verification are complete. The Windows computer-use session stopped before the native installation could be completed because it could not verify the browser URL.

- Vite and Workbox generate the installable manifest, four PNG icons and a static offline shell. REST and WebSocket traffic use the network. The update prompt protects drafts and unconfirmed sends from reloads.
- The production overlay serves HTTPS and WSS, restricts service exposure, protects cookies, sets security headers and limits requests. The backend still uses one Uvicorn worker. The deployment guide includes database backup and restore.
- Nginx compresses static responses and caches versioned assets in the browser. Route chunks load on demand. Typing uses a membership-only query, and duplicate sends and unchanged read cursors skip redundant summaries.

### Verification

| Check | Result |
| --- | --- |
| Frontend | TypeScript, Vite and ESLint passed. 19 Vitest tests passed. |
| Backend | 30 Pytest tests passed on isolated PostgreSQL locally and in Docker. Ruff and formatting passed. |
| Dependencies | npm audit found zero vulnerabilities including development dependencies. pip-audit reported no advisories for the resolved Python dependencies it checked. |
| Docker, Nginx and Alembic | Development and production Compose configuration, image builds and all three health checks passed. Local TLS verified HTTP redirect, HTTPS/WSS, Secure cookies, HSTS, CSP, request-size enforcement, private no-store and third-account denial. Nginx syntax passed. Alembic is at `0002_messaging` with no schema drift. |
| Chromium through local Nginx | Manifest, four icon dimensions, installability criteria, active worker, offline shell, reconnect catch-up, update and obsolete-cache cleanup passed. Cache Storage held no private API or conversation data. |
| Messaging through local Nginx | Two accounts verified session rotation, contact search, realtime exchange, unread and read indicators, typing, history pagination, retry without duplication, profile changes and logout. A third account was denied. |
| Layout | Desktop and emulated 375 × 470 CSS-pixel view, including standalone display-mode emulation, passed. |
| Lighthouse | Desktop local login measured performance 99, accessibility 100 and best practices 92. FCP was 0.3 s, LCP 0.9 s and CLS 0. The entry JS bundle measured 159.91 kB gzip. |

The first switch back from local production to development hit a Docker backend probe timeout. The backend answered HTTP 200 and all three services became healthy on retry.

The native Windows install and launch remain unverified. Physical Android and iOS installation, keyboard and safe-area checks require devices. The MVP uses PostgreSQL for durable messages and does not provide end-to-end encryption, background Push, calls, groups or attachments. Existing timeline pages stay in memory for the open conversation.

## Guest access

- Guest onboarding asks for a public username. Alembic revision `0003_guest_accounts` supports guest rows without an email or password hash and preserves existing accounts.
- Guest and regular usernames share a unique namespace. A guest uses a rotating browser session, appears in directory search while the session is valid and keeps the same conversation membership controls.
- Verification passed with 32 Pytest tests, 20 Vitest tests, Ruff, ESLint, Vite and local Docker. Three local guests exercised directory search, message send, acknowledgement, persistence, session refresh and denial of history to a non-member through Nginx.

## Composer and guest-session update

- The composer provides a searchable catalog of 1,870 emojis and touch replies with an accessible reply button.
- Revision `0004_replies_guest_sessions` adds optional conversation-scoped reply links without updating existing rows. Active guest sessions lose their fixed server deadline the next time they successfully refresh. The browser refresh cookie renews for up to 365 days. Password sessions retain their configured deadlines.
- Ruff, Alembic schema validation, 33 Pytest tests, Vite, ESLint and 22 Vitest tests passed. An isolated PostgreSQL upgrade preserved existing account IDs, a guest token and the original message.
- Backend and frontend deployed successfully on Railway. Two pre-release guest sessions retained their user IDs and original history, rotated their cookies and exchanged a quoted reply over WSS. Chromium mobile emulation verified the right swipe, emoji search and a reply that remained after reload.

## PulseChat 1.1 – Block 1 – Identity and session security

- The sign-in screen starts with a pseudonymous username. Existing password accounts retain their sign-in flow. Profiles retain the display name and generated avatar.
- PulseID provides an exact contact lookup and can be copied, shared or renewed. Conversations continue to use immutable user UUIDs. Existing identities receive distinct PulseIDs from Alembic revision `0005_identity_sessions`.
- Refresh cookies retain their behavior. Access tokens and WebSocket tickets now carry a device-session UUID. Sign-out, revocation, replay detection and recovery end the affected WebSockets and invalidate their REST access. Existing access tokens renew through their original cookies.
- PulseRecovery stores only a digest. New pseudonymous users see the key once during onboarding. Existing pseudonymous users can generate it from an authenticated session. Recovery renews the key and signs out all older devices.
- Validated locally with 37 Pytest tests, 22 Vitest tests, Vite, ESLint and Ruff. All Compose services became healthy, Nginx syntax passed and Alembic reached `0005_identity_sessions` with no schema drift in the isolated database. The isolated upgrade preserved legacy user and message IDs and backfilled distinct PulseIDs.
- A REST and WebSocket smoke test through local Nginx recovered a pseudonymous identity from a separate client. The former access and refresh tokens were rejected and its open WebSocket closed with code 4401. The block has no Railway deployment.
- Block 2 starts with the directory search and profile visibility policies. Use `search_users` and preserve exact PulseID lookup without using the public identifier for authentication.

## Session handoff

The Railway trial deployment is live at https://web-production-947f8446.up.railway.app. PostgreSQL 17 uses a private persistent volume, the backend runs one Uvicorn worker, and Nginx is the sole public ingress.

The public smoke test verified HTTPS, the manifest and service worker, private database connectivity, independent guest cookies, directory search, message delivery and acknowledgements in both directions over WSS, durable history, Origin rejection and refresh rotation. Alembic applied revisions through `0003_guest_accounts`. Railway refused the GitHub source connection because the account lacks access to the repository. The running services were deployed from the committed source with the CLI.

Run the local stack with `docker compose up --build --wait` and open http://localhost:8080. Validate a native desktop install and launch before tagging a release. See [Testing](docs/TESTING.md) and [Deployment](docs/DEPLOYMENT.md).

## PulseChat 1.1 — Block 2 — Privacy and anti-abuse

**Status: COMPLETE locally.**

- Directory privacy defaults to private. Public profiles support partial search, private profiles use exact usernames and PulseIDs, and invisible profiles can initiate contact. Presence and last-seen sharing are independent settings.
- New conversations require accepted requests. Request state, unread status, blocks, confidential reports and temporary send suspensions are stored in PostgreSQL. A block stops both directions while preserving member access to history.
- Nginx and the backend support live Turnstile for protected actions. The UI includes contact requests, reporting, privacy settings, blocked profiles and cooldown feedback. The API and WebSocket contracts describe the server enforcement.
- Block 3 starts from the confidential report service and the `reports` table in `0006_privacy_safety`. See [security](docs/SECURITY.md) and [deployment](docs/DEPLOYMENT.md) for moderation and rollout constraints.

### Verification

- PostgreSQL 17 migrated from `0005_identity_sessions` to `0006_privacy_safety`. Two pre-existing user IDs and the existing message ID matched before and after. Alembic found no schema drift.
- Backend tests passed (42) in Docker against an isolated PostgreSQL database. Frontend tests passed (22), along with TypeScript/Vite, ESLint and Ruff.
- Docker Compose and Nginx served the healthy local stack. Two independent guest sessions exchanged persisted messages through Nginx after consent. Blocking rejected sends in both directions on open sockets and preserved history.
- Turnstile tests exercised the server with controlled Siteverify responses. The live integration still requires production keys and a test on the intended HTTPS hostname.

## PulseChat 1.1 — Block 3 — Administration and security hardening

**Status: COMPLETE for the local validation scope.**

- Staff administration uses an independent Argon2id and TOTP login, 20-minute revocable sessions and `user`, `moderator` and `admin` roles. The trusted CLI bootstraps the first administrator. Guests cannot hold staff roles.
- The console shows real PostgreSQL and process data, report review, scoped and audited evidence, sanctions, security and audit events, and data requests. Suspensions and bans close affected WebSockets and prevent ordinary session restoration. Public policy drafts and support pages are available.
- Revision `0007_staff_moderation` preserved two existing user IDs and the pre-existing message IDs in the migrated PostgreSQL test database. Alembic found no schema drift. A separate restoration matched the source inventory of 36 users, 11 conversations and 266 messages, as well as the report and audit counts and schema revision. CLI bootstrap, sign-in and CLI revocation were exercised separately on the restored database with temporary credentials.
- 45 backend tests passed in Docker against isolated PostgreSQL and 24 frontend tests passed. TypeScript, Vite, ESLint, Ruff, Python imports, OpenAPI, Nginx, Compose health and the production Compose configuration passed. Bandit reported no findings after replacing two runtime assertions with explicit guards and removing an empty CLI placeholder. npm audit and pip-audit reported no known vulnerabilities. Gitleaks, Trivy and OWASP ZAP were unavailable locally.
- The local HTTP and WebSocket probe verified the manifest, network-only API handling in the service worker, and protected staff API denial. Four concurrent HTTP streams completed 48 requests with 48 HTTP 200 responses at 17.03 requests/s and 155.39 ms p95. Two independent guests delivered and persisted all 20 messages at 12.99 messages/s and 156.34 ms p95 through Nginx. These measurements describe the test workload.
- Before beta invitation, configure the HTTPS origin, staff TOTP encryption key, live Turnstile keys and support inbox. Verify Turnstile on the intended domain, browser-native PWA installation and target-device behavior. The local browser automation runtime failed to initialize, so native app launch was not rechecked. Review the policy drafts before commercial use. See [deployment](docs/DEPLOYMENT.md), [security](docs/SECURITY.md) and [testing](docs/TESTING.md).
- The next entry point is a separately authorized controlled beta rollout. Changes for 1.2 require their own scope.

## PulseChat 1.2 — Initial PulseTemp and conversation control implementation

**Status: COMPLETE for local validation.**

- PulseLink introduces revocable, single-use invitations with preview and explicit acceptance by an authenticated recipient. Links expire within 24 hours and use the existing contact safeguards.
- PulseTemp supports permanent chat, scheduled closing with history and ephemeral purge. Explicit consent applies to retention changes and reopening. The app supports personal archives, hiding past history on the caller’s devices and declining new contact requests.
- PostgreSQL timestamps authorize reads and writes independently of the sweep worker. The 0008 migration preserves legacy permanent histories. The sweeper removes ephemeral content in bounded batches. Report evidence remains access-controlled and its text has a 90-day lifetime.
- A live local WebSocket exchange and Uvicorn restart verified expiry and physical purge. The restore smoke verified that applying the authoritative policy to an older permanent copy purges its already expired message. Alembic reached 0008 with no model drift and confirmed conservation of the pre-migration record.
- 49 backend tests and 26 frontend tests passed. Coverage includes concurrent expiry and sends, two independent login sessions, report evidence, reopening, and single-use invitations. Vite, ESLint, Ruff and OpenAPI checks passed.
- Docker Desktop returned an engine error. Runtime tests used an isolated PostgreSQL 17.12 instance and local Uvicorn. The Compose configuration passed static validation.
- A restore requires a trustworthy current retention checkpoint before the restored database can serve application traffic. The application cannot remove copies outside PulseChat or erase backups before their scheduled expiry.
- The next entry point is Block 3 once its requirements are supplied. See [API](docs/API.md), [WebSocket](docs/WEBSOCKET_PROTOCOL.md), [database](docs/DATABASE.md), and [security and restore procedure](docs/SECURITY.md#pulsetemp-retention-and-restores).

## PulseChat 1.2 — Block 1 — PulseLink and PulseQR

**Status: COMPLETE for local validation.**

- The Contact Sharing Center is available from Settings and Contacts. It supports a reusable contact link, revocable single-use invitations, PulseID copy, clipboard and Web Share actions, PNG download, image import and camera scanning. New guests and people recovering an identity return to the same link before confirming.
- Contact links create standard pending requests. Individual invitations enforce expiry, consent and one-time consumption in PostgreSQL. Both respect privacy, blocks and suspensions. Generated links and QR codes use URL fragments, and private profiles have generic previews.
- Revision `0009_contact_sharing` preserved an identity and an invitation seeded at revision 0008. Alembic reported no schema drift. Existing conversation and message tables are untouched by this migration.
- 53 backend and 35 frontend tests passed. TypeScript, Vite, the PWA build, ESLint, Ruff, OpenAPI and the Compose configuration passed. Docker's engine returned HTTP 500, so runtime checks used local Uvicorn and isolated PostgreSQL 17.12 databases.
- Edge verified desktop clipboard fallback and PNG download, guest onboarding through an invitation in a mobile viewport, a two-way message exchange, the consumed-link screen, recovery back to the original contact link, a sent request, PNG import and rejection of an external URL. The camera check used a synthetic video stream. Web Share was exercised with a test handler, and Turnstile used its local development mode.
- Block 2 handoff uses the existing `Terms` payload for invitation consent, the standard request workflow, and the existing `conversation.lifecycle` and `requests.updated` events after commit. The next entry point is review of this handoff against the PulseTemp flows already in the repository. See the [API](docs/API.md), [database](docs/DATABASE.md), [WebSocket protocol](docs/WEBSOCKET_PROTOCOL.md), [security](docs/SECURITY.md#pulselink-and-pulseqr), and [test matrix](docs/TESTING.md#pulsechat-12-block-1).

## PulseChat 1.2 — Block 3 — PulsePush and product experience

**Status: PARTIAL.** Release validation still requires a live provider receipt.

- PulsePush uses VAPID, a session-bound subscription, a PostgreSQL outbox and generic alerts. The settings expose device activation, category preferences and separate opt-in adoption measurement. Delivery rechecks current access, blocks, read state and deadlines.
- The public landing presents first contact in English and French with a working guest entry and an interactive demo. The staff console shows aggregate adoption, D1/D7/D30 and provider acceptance. See [metric definitions](docs/API.md#pulsepush-and-adoption) and [VAPID setup](docs/DEPLOYMENT.md#configure-pulsepush).
- Migration `0010_pulse_push` preserved an existing test identity and invitation from revision 0009. Alembic found no schema drift. The backend passed 64 tests and the frontend passed 42. TypeScript/Vite, the PWA build, ESLint, service worker syntax, Ruff, OpenAPI, dependency consistency and both Compose configurations passed. Docker Desktop's engine returned HTTP 500, so the runtime checks used local Uvicorn and isolated PostgreSQL 17.12.
- Chrome exercised the production frontend with a temporary invitation. It displayed a real QR, created a new guest, and delivered a chat message between independent sessions. The automated suite covers VAPID signature validation and actual encryption/decryption with a controlled provider, bounded retries, stale subscriptions, safe links, read suppression, revocation and retention.
- In Edge, the production service worker displayed a generic notification from a DevTools diagnostic event. The seven dedicated worker tests passed again and covered notification destination validation and workspace-window reuse.
- Edge's live subscription returned `Registration failed - could not connect to push server` with permission granted. In a fresh Chrome profile, the service worker registered but did not reach the active state within the 15-second diagnostic window. Live receipt after closing the PWA and testing on physical Android and iOS devices remain open.
- The next entry point is an end-to-end check with a reachable Web Push provider and stable VAPID configuration. Run the [Block 3 test matrix](docs/TESTING.md#pulsechat-12-block-3) before creating the `v1.2.0` tag.

## PulseChat 1.2 — Interface and visual identity

**Status: COMPLETE for local validation.**

- Reworked the welcome, pseudonymous onboarding, conversations, contacts, profile, sharing, notification settings, legal and staff screens. The shared design uses a warm light canvas, petrol and copper accents, self-hosted Manrope and DM Sans, new PWA artwork, and light, dark and system appearances.
- The conversation list has search and All, Unread and Archived filters. The timeline has grouped bubbles and unread markers. Secondary actions use menus and mobile dialogs. PulseQR exports a rounded, high-resolution PNG with four quiet modules and Q error correction.
- No backend migration or API, WebSocket, membership or retention contract change was needed.
- Vite production build, ESLint and Ruff passed. All 42 frontend tests and 64 backend tests passed. The backend suite ran against an isolated PostgreSQL database migrated through `0010_pulse_push`.
- Edge Playwright exercised the production build at 320, 375, 390, 768, 1024 and 1440 CSS pixels. Two independent test guests created a request using an actual decoded PNG and exchanged messages over WebSockets. Coverage included identity recovery, a long URL, a short composer viewport, light, dark and system appearance, keyboard navigation to sign-in at 250 ms latency and 100 KiB/s download, secondary routes, retention of history after closing a chat, and an MFA-authenticated staff operator reviewing and resolving a real report. Axe reported zero violations in the audited screens under the WCAG 2.0 and 2.1 AA rulesets.
- A 59-message conversation verified history pagination against PostgreSQL, position preservation when earlier messages load, and the return to the latest message. Edge reported no PWA installability errors in a fresh persistent browser profile with the service worker active.
- The language preference applies to the bilingual welcome page. Existing workspace and staff copy remains in English. The sharing center uses the current active-invitation API. The recipient routes show expired, used and revoked states.
- The next entry point is QA on physical Android and iOS devices, including native installation, sharing, camera scanning and closed-app push receipt. See the [design system](docs/DESIGN_SYSTEM.md) for tokens, responsive rules and the local screenshot location.

## Mobile keyboard and status-bar corrections

- The mobile workspace follows both the height and top offset of the visual viewport. The composer sits directly above the keyboard, the tab bar hides while the keyboard is open, and the profile scrolls its focused field into view.
- Toasts and the update prompt leave room for the status bar. The existing service worker scopes and installed app identity are preserved.
- Production build, ESLint, Ruff and 42 frontend tests passed. Edge verified simulated keyboard resize and offset, draft retention, profile focus, tab bar restoration, toast position and desktop layout. The native iOS keyboard still needs an on-device check.
