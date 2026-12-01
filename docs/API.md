# API

The API prefix is `/api/v1`. JSON request bodies accept the fields listed below. Auth and profile responses include `Cache-Control: no-store`.

| Method and path | Input | Success |
| --- | --- | --- |
| GET `/health` | — | 200 with PostgreSQL connectivity status, 503 on failure |
| POST `/auth/register` | `username`, `email`, `display_name`, `password` | 201 with user object |
| POST `/auth/login` | `identifier` (email or username), `password` | 200 with session and refresh cookie |
| POST `/auth/refresh` | Refresh cookie | 200 with session and rotated cookie |
| POST `/auth/logout` | Optional refresh cookie | 204 with cookie deletion, including absent or expired sessions |
| GET `/auth/me` | Bearer access token | 200 with user object |
| PATCH `/users/me` | Bearer access token and optional `display_name`, `bio` | 200 with updated user object. Use `"bio": null` to clear it. |

Session responses contain `access_token`, `token_type: "bearer"` and `user`. The user object contains `id`, `username`, `email`, `display_name`, `bio`, `avatar_url`, `is_active`, `last_seen_at`, `created_at` and `updated_at`. Dates are timezone-aware ISO 8601 strings. The refresh token is issued via `Set-Cookie`.

Usernames accept 3–30 ASCII letters, digits, underscores and periods. Emails and usernames are trimmed and lowercased. Display names accept 2–80 characters and bios accept up to 160 after trimming. Passwords accept 8–128 characters and preserve whitespace.

All four auth POST requests, including calls from a CLI, require an `Origin` header matching `FRONTEND_ORIGIN`. Error responses use `detail`. A 422 includes safe validation locations and error codes. Other expected statuses are 401 for invalid credentials or sessions, 403 for denied origins, 409 for a duplicate email or username and 429 for login or registration throttling. The 429 response includes `Retry-After`.
