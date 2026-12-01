# API

The API prefix is `/api/v1`. JSON request bodies accept the fields listed below. Auth and profile responses include `Cache-Control: no-store`.

| Method and path | Input | Success |
| --- | --- | --- |
| GET `/health` | — | 200 with PostgreSQL connectivity status, 503 on failure |
| POST `/auth/register` | `username`, `email`, `display_name`, `password` | 201 with user object |
| POST `/auth/guest` | `username` | 201 with a guest session and refresh cookie |
| POST `/auth/login` | `identifier` (email or username), `password` | 200 with session and refresh cookie |
| POST `/auth/refresh` | Refresh cookie | 200 with session and rotated cookie |
| POST `/auth/logout` | Optional refresh cookie | 204 with cookie deletion, including absent or expired sessions |
| GET `/auth/me` | Bearer access token | 200 with user object |
| PATCH `/users/me` | Bearer access token and optional `display_name`, `bio` | 200 with updated user object. Use `"bio": null` to clear it. |

Session responses contain `access_token`, `token_type: "bearer"` and `user`. The user object contains `id`, `username`, `email`, `display_name`, `bio`, `avatar_url`, `is_active`, `last_seen_at`, `created_at` and `updated_at`. Dates are timezone-aware ISO 8601 strings. The refresh token is issued via `Set-Cookie`.

Usernames accept 3–30 ASCII letters, digits, underscores and periods. Emails and usernames are trimmed and lowercased. Display names accept 2–80 characters and bios accept up to 160 after trimming. Passwords accept 8–128 characters and preserve whitespace.

Guest accounts have a null email, share the username namespace with regular accounts and require their original browser session for continued access.

Auth POST requests, including calls from a CLI, require an `Origin` header matching `FRONTEND_ORIGIN`. Error responses use `detail`. A 422 includes safe validation locations and error codes. Other expected statuses are 401 for invalid credentials or sessions, 403 for denied origins, 409 for a duplicate email or username and 429 for login or account creation throttling.


## Messaging

Use a bearer access token for all endpoints below. Private responses carry `Cache-Control: no-store`. A missing conversation and a conversation outside the caller's membership both return 404.

| Endpoint | Input | Success |
| --- | --- | --- |
| GET `/users/search` | `q` (2–80 characters), `limit` (1–30, default 15) | Array of directory users. A guest appears while their refresh session is valid. The caller and inactive accounts are excluded. |
| POST `/conversations` | `{"user_id":"<peer UUID>"}` | Conversation summary, 201 for a new pair and 200 for an existing pair. An unavailable recipient or self-selection returns 404. |
| GET `/conversations` | `after` (optional conversation UUID), `limit` (1–100, default 30) | `{"items":[...],"next_cursor":null}`, sorted by conversation UUID ascending |
| GET `/conversations/{id}` | Conversation UUID | Personalized conversation summary |
| GET `/conversations/{id}/messages` | Optional `before` or `after` decimal cursor, and `limit` (1–100, default 50) | `{"items":[...],"next_cursor":null}`. Latest and `before` pages are descending, and `after` pages are ascending. Cursors are exclusive. Use `after=0` to start at the beginning. Supplying both returns 422. |
| POST `/auth/ws-ticket` | Exact configured `Origin` plus bearer | 201 with `{"ticket":"<opaque>","expires_at":"<UTC>"}`. Pending-ticket capacity returns 429. |

A page's `next_cursor` is the last included ID when more rows are available. Otherwise it is null.

A directory user has `id`, `username`, `display_name` and nullable `avatar_url`. A conversation summary has `id`, `created_at`, `peer` (directory user plus `online` and nullable `last_seen_at`), nullable `last_message`, integer `unread_count`, nullable `last_read_message_id` and nullable `peer_last_read_message_id`.

A message has `id` (decimal BIGINT string), `conversation_id`, `sender_id`, `client_message_id` (UUID strings), `content` and `created_at`. History includes a nullable `reply` with the quoted message's ID, sender ID and up to 160 characters of text. Read cursor fields use the same decimal string format. Timestamps are UTC ISO 8601. See [WebSocket protocol](WEBSOCKET_PROTOCOL.md) for write commands.
