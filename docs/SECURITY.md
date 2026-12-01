# Authentication security

- Argon2id hashes passwords. Password input is preserved and hashing runs in a bounded thread pool. Invalid credentials share one error response.
- Access tokens use HS256 and require `sub`, `exp`, `iat`, `jti` and `type=access`. They last 15 minutes by default and are held in client memory. Protected requests also check the account's active status.
- Refresh tokens use 32 random bytes and are stored as SHA-256 digests. Each login creates an independent seven-day session. Refresh rotates the token under a PostgreSQL row lock, with the original expiry. Reuse of a rotated non-expired token revokes that session family.
- `pulsechat_refresh` is host-only, HttpOnly, SameSite=Strict, and scoped to `/api/v1/auth`. It is Secure with an HTTPS origin. Auth POST endpoints verify the exact configured Origin for CSRF protection. Production requires an HTTPS origin.
- Logout revokes the refresh session, expires the cookie and clears the local access token and query cache. A previously issued JWT stays valid until its expiration while the account is active. There is no JWT denylist.
- Login and registration use in-memory limits of 10 and 5 attempts per minute per observed peer, respectively. With the default Docker proxy trust settings, requests through Nginx share its upstream peer limit. The limits reset on restart.
- Browser Web Locks serialize session-cookie operations across tabs where supported. Each tab also deduplicates refreshes in memory. Concurrent reuse of a rotated token can require signing in again in browsers that lack Web Locks.
- Keep credentials in ignored runtime environment files or the deployment secret store. Docker build contexts exclude `.env` and `.env.*`. The frontend uses relative URLs and does not consume backend environment variables.
- There is no background cleanup for expired refresh-token rows in Phase 1. Those rows have no authority beyond expiry.


## Realtime authentication

The WebSocket ticket endpoint requires a valid bearer and the configured Origin. Tickets are opaque, short-lived and single-use. Message, typing and read commands verify membership and take the sender identity from the connection. Rate, frame, socket and queue limits are listed in [WebSocket protocol](WEBSOCKET_PROTOCOL.md).
