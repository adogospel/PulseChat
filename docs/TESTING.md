# Testing

## Frontend

Run from `frontend`.

```sh
npm run build
npm run lint
npm test
```

Vitest and Testing Library cover form validation, password confirmation, backend errors, route protection, initial session restoration, logout, cache cleanup and the single refresh retry.

## Backend

Run from `backend` in the installed Python environment.

```sh
ruff check app alembic tests
ruff format --check app alembic tests
python -m pytest tests/unit
```

Create a dedicated PostgreSQL database such as `pulsechat_test`. Set `TEST_DATABASE_URL` to its asyncpg URL in your shell. Use the same URL only for the migration command, leaving the application's normal `DATABASE_URL` unchanged for the test run. The following PowerShell commands assume `TEST_DATABASE_URL` is already set.

```powershell
$previousDatabaseUrl = $env:DATABASE_URL
try {
    $env:DATABASE_URL = $env:TEST_DATABASE_URL
    alembic upgrade head
    if ($LASTEXITCODE -ne 0) { throw "Test migration failed" }
} finally {
    $env:DATABASE_URL = $previousDatabaseUrl
}
python -m pytest
```

The fixture requires a distinct database name ending in `_test`. It skips integration tests when `TEST_DATABASE_URL` is absent. Tests use randomized accounts in the test database and never truncate tables. Test coverage includes concurrent registration, refresh rotation and replay, expired JWTs, disabled accounts and restricted profile updates.

## Docker smoke check

Run `docker compose config --quiet`, `docker compose up --build --wait` and `docker compose ps`. Check `/api/v1/health` through Nginx and verify `alembic current --check-heads` in the backend container. Use a disposable account to register and log in, update the profile via the API, reload `/chat` to restore the session, and sign out. Check both desktop and small-screen sign-in and registration.


## Phase 2

Migrate the isolated test database through `0002_messaging` before running Pytest. The suite exercises direct-pair uniqueness, directory privacy, paging, WebSocket ticket replay, outsider permissions, idempotency, ordered writes, read cursors, presence and typing. Vitest exercises BIGINT handling, optimistic retries, duplicate frames, heartbeat and REST catch-up.

In Vite development, sign in separately in two browser profiles and open `/dev/realtime`. Search for the second account, open a conversation, send a message and mark it read from the other profile. The production bundle serves 404 on this route. Test the same protocol through Nginx using the ticket endpoint and an ordinary WebSocket client. To verify durability, read message history and cursors again after `docker compose restart backend`.

## Phase 3

Use two browser profiles and sign in to the main workspace. Search Contacts, open a direct chat and send from both sides. Leave one profile on the conversation list to check the unread preview and internal alert. Open the conversation in a focused document to observe the read receipt. Scroll back through a conversation containing more than 50 messages to verify cursor pagination, stable position and the jump to new messages. Disconnect and reconnect one socket. To exercise idempotent retry, suppress an acknowledgement after persistence and retry the same draft.

Verify the navigation and composer at 320, 375, 768, 1024 and 1440 CSS pixels. Save profile changes, reload to check the account's alert setting and sign out. Use a separate account to confirm a direct link to a third-party conversation returns the unavailable state without history. Vitest covers ordering, safe links, the read cursor prefix, input shortcuts and account-scoped alert preferences.

## Phase 4

Validate the production build through Nginx on localhost or HTTPS. In Chromium DevTools, check the manifest, icon dimensions and controlling service worker. After a successful online visit, reload a workspace route offline to verify that the shell opens. Inspect Cache Storage for static files and confirm that API requests and private conversation data are absent. Reconnect one browser after sending from a second profile and verify that the missed message appears once.

Serve a second build to exercise the service worker update. With a draft or unconfirmed send, verify that the action stays disabled. Resolve it and apply the update. Check that the initiating tab reloads, another tab retains its draft and obsolete PulseChat caches disappear.

Use the browser's install command or **Profile → Install** and open the installed app. Check standalone display mode, navigation and sign-out. On physical Android and iOS devices, open a conversation from the installed app and exercise the safe areas and keyboard with the composer and latest message visible.

Use a local TLS certificate with the [production overlay](DEPLOYMENT.md). Verify HTTP redirect, HTTPS responses, Secure refresh cookies, a WebSocket message through WSS, denial for a third account and 404 for development routes. Confirm Nginx configuration and Alembic head with `nginx -t`, `alembic current --check-heads` and `alembic check` in their respective containers.

## Block 3 checks

- Use an isolated PostgreSQL `*_test` database migrated to `0007_staff_moderation`. The staff tests exercise role boundaries, TOTP and its replay control, audit access, report evidence isolation, connected suspension and erasure.
- With the local Compose stack running in development, run `python -m tests.local_load` from `backend` using its virtual environment. The loopback-only probe creates two QA identities, checks the PWA endpoints, performs four concurrent HTTP request streams, verifies each WebSocket acknowledgement and peer receipt, and checks persisted history. Results describe local observations within configured limits.
- Use the existing backup and restore commands in [deployment](DEPLOYMENT.md#back-up-and-restore-postgresql). Restore to a fresh database and compare users, messages, report and audit counts plus the Alembic revision.

## PulseChat 1.2 Block 1

- Run the backend suite against an isolated PostgreSQL database migrated to `0009_contact_sharing`. The contact tests cover public preview, Origin checks, rate limits, revocation, reusable requests, PulseID renewal, blocks, invisibility, suspension and concurrent acceptance by two independent guests. To verify upgrade compatibility, seed an invitation before applying revision 0009 and confirm its owner, digest and status remain intact.
- In a signed-in profile, open the Contact Sharing Center. Copy a reusable link and download its QR as PNG. In a separate mobile browser, open an invitation, create a username, save the recovery key and explicitly accept. Reopen the same invitation and verify the consumed screen. Recover an existing identity from a contact-link landing page and verify that sending a request opens the Sent panel.
- Import the downloaded PNG in Contacts and check the decoded destination before opening it. Try a QR or pasted link for a different origin and verify that the page stays in PulseChat. Exercise the camera when a secure context and camera permission are available. Test native sharing on a supported device and clipboard fallback on desktop.

## PulseChat 1.2 Block 3

- Migrate an isolated database from revision `0009_contact_sharing` and run Alembic's schema check. Run the backend suite with `TEST_DATABASE_URL`. The dedicated coverage exercises the provider allowlist, authenticated device ownership, real VAPID signing and payload encryption through a controlled HTTP transport, retries, stale endpoints, logout, read suppression, preferences, blocks, a failed outbox write and opt-in retention.
- Run the frontend build, lint and Vitest. The worker tests exercise generic text, safe click destinations and workspace-window reuse. Use the production build for browser push and installation checks because the dev frontend does not register the service worker.
- On a supported HTTPS platform or loopback, use two distinct ordinary sessions. From the receiver's profile enable PulsePush, close the receiver's tab or app, and send a message from the sender. Observe provider acceptance and a visible notification independently. Open the notification, verify the correct chat opens, then turn Push off and confirm that no further job is eligible.
- Repeat on Android and on an iPhone or iPad with PulseChat added to its Home Screen. Include a denied permission, two subscribed devices, a revoked session, a blocked peer and a closed or expired conversation.
