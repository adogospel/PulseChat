# Authentication security

- Argon2id hashes passwords. Password input is preserved and hashing runs in a bounded thread pool. Invalid credentials share one error response.
- Access tokens use HS256 and require `sub`, `exp`, `iat`, `jti` and `type=access`. They last 15 minutes by default and are held in client memory. Protected requests also check the account's active status.
- Refresh tokens use 32 random bytes and are stored as SHA-256 digests. Password logins create independent seven-day sessions. Refresh rotates the token under a PostgreSQL row lock. It preserves fixed deadlines for password sessions. Reuse of a rotated token within its lifetime revokes its session family.
- `pulsechat_refresh` is host-only, HttpOnly, SameSite=Strict, and scoped to `/api/v1/auth`. It is Secure with an HTTPS origin. Auth POST endpoints verify the exact configured Origin for CSRF protection. Production requires an HTTPS origin.
- Logout revokes the refresh session, expires the cookie and clears the local access token and query cache. A previously issued JWT stays valid until its expiration while the account is active. There is no JWT denylist.
- Login uses an in-memory limit of 10 attempts per minute. Guest creation and registration share a limit of five per minute. Nginx enforces the shared signup limit at the edge and also limits API traffic and WebSocket upgrades. The production overlay trusts forwarded client addresses only on its private ingress CIDR.
- Guest creation commits the user and refresh-token digest together. Guests have no email or password hash and can access protected routes through the same session and membership checks as regular users. Guest refresh sessions have no fixed server expiry and remain revocable. The browser cookie lasts up to 365 days per rotation, subject to the browser's retention rules. The directory hides guests without a valid refresh session. Usernames stay reserved.
- Browser Web Locks serialize session-cookie operations across tabs where supported. Each tab also deduplicates refreshes in memory. Concurrent reuse of a rotated token can require signing in again in browsers that lack Web Locks.
- Keep credentials in ignored runtime environment files or the deployment secret store. Docker build contexts exclude `.env` and `.env.*`. The frontend uses relative URLs and does not consume backend environment variables.
- There is no background cleanup for expired refresh-token rows in Phase 1. Those rows have no authority beyond expiry.


## Realtime authentication

The WebSocket ticket endpoint requires a valid bearer and the configured Origin. Tickets are opaque, short-lived and single-use. Message, typing and read commands verify membership and take the sender identity from the connection. Rate, frame, socket and queue limits are listed in [WebSocket protocol](WEBSOCKET_PROTOCOL.md).

## Edge and cache controls

- Nginx limits request bodies to 32 KiB. Uvicorn's WebSocket frame limit remains 64 KiB and the validated message limit remains 4,000 characters.
- The CSP permits same-origin scripts, workers, manifest, fonts and REST, and the host's WebSocket endpoint. Inline styles support dynamic React layout and Sonner. The site disallows frames and object resources and adds nosniff, a no-referrer policy and a restricted Permissions Policy.
- The HTTPS site alone enables HSTS. The production backend disables its Swagger, ReDoc and OpenAPI routes. Nginx logs paths without query arguments, authorization headers or cookies.
- API responses are `no-store`. Workbox caches the versioned static build and the shell, with network-only API routing. JWTs, drafts and private conversation data are held in memory. The service worker never queues sends.
