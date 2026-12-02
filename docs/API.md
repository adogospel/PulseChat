# API

The API prefix is `/api/v1`. JSON request bodies accept the fields listed below. Auth and profile responses include `Cache-Control: no-store`.

| Method and path | Input | Success |
| --- | --- | --- |
| GET `/health` | — | 200 with PostgreSQL connectivity status, 503 on failure |
| POST `/auth/register` | `username`, `email`, `display_name`, `password` | 201 with user object |
| POST `/auth/guest` | `username`, `challenge` when required | 201 with a pseudonymous session, refresh cookie and one-time `recovery_key` |
| POST `/auth/login` | `identifier` (email or username), `password` | 200 with session and refresh cookie |
| POST `/auth/refresh` | Refresh cookie | 200 with session and rotated cookie |
| POST `/auth/logout` | Optional refresh cookie | 204 with cookie deletion, including absent or expired sessions |
| GET `/auth/me` | Bearer access token | 200 with user object |
| GET `/auth/sessions` | Bearer | Current user's sessions with family ID, device label, last refresh and current flag |
| POST `/auth/sessions/{id}/revoke` | Bearer and another device's UUID | 204. To end the current session, use logout. |
| POST `/auth/sessions/revoke-others` | Bearer | 204. The current device stays signed in. |
| POST `/auth/pulse-id/rotate` | Bearer | 200 with user object and a replacement PulseID |
| POST `/auth/recovery-key` | Bearer and its matching refresh cookie | 200 with one-time `key` for a pseudonymous identity |
| POST `/auth/recover` | `key` in JSON | 200 with a new session, refresh cookie and one-time replacement `recovery_key`. Revokes all prior sessions. |
| PATCH `/users/me` | Bearer access token and optional `display_name`, `bio` | 200 with updated user object. Use `"bio": null` to clear it. |

Session responses contain `access_token`, `token_type: "bearer"` and `user`. The user object contains `id`, `username`, `pulse_id`, `email`, `display_name`, `bio`, `avatar_url`, `is_active`, `last_seen_at`, `created_at` and `updated_at`. Dates are timezone-aware ISO 8601 strings. The refresh token is issued via `Set-Cookie`.

Usernames accept 3–30 ASCII letters, digits, underscores and periods. Emails and usernames are trimmed and lowercased. Display names accept 2–80 characters and bios accept up to 160 after trimming. Passwords accept 8–128 characters and preserve whitespace.

Pseudonymous identities have a null email and share the username namespace with password accounts. A valid browser session or the current PulseRecovery key restores access. A PulseID is a case-insensitive `pc_` code followed by 24 hexadecimal characters.

Auth POST requests, including calls from a CLI, require an `Origin` header matching `FRONTEND_ORIGIN`. Error responses use `detail`. A 422 includes safe validation locations and error codes. Other expected statuses are 401 for invalid credentials or sessions, 403 for denied origins, 409 for a duplicate email or username and 429 for login or account creation throttling.


## Messaging

Use a bearer access token for all endpoints below. Private responses carry `Cache-Control: no-store`. A missing conversation and a conversation outside the caller's membership both return 404.

| Endpoint | Input | Success |
| --- | --- | --- |
| GET `/users/search` | `q` (2–80 characters), `limit` (1–30, default 15) | Directory profiles. Public accounts match display-name substrings, username prefixes, exact usernames or exact PulseIDs. Private accounts match exact usernames or exact PulseIDs. Invisible accounts, either-direction blocks, the caller and inactive users are excluded. Guests must have a valid refresh session. |
| POST `/conversations` | `{"user_id":"<peer UUID>"}` | 200 for an existing pair, including a pair whose peer is inactive. An unestablished pair returns 403 without confirming whether the supplied UUID exists. Self-selection returns 404. |
| GET `/conversations` | `after` (optional conversation UUID), `limit` (1–100, default 30) | `{"items":[...],"next_cursor":null}`, sorted by conversation UUID ascending |
| GET `/conversations/{id}` | Conversation UUID | Personalized conversation summary |
| GET `/conversations/{id}/messages` | Optional `before` or `after` decimal cursor, and `limit` (1–100, default 50) | `{"items":[...],"next_cursor":null}`. Latest and `before` pages are descending, and `after` pages are ascending. Cursors are exclusive. Use `after=0` to start at the beginning. Supplying both returns 422. |
| POST `/auth/ws-ticket` | Exact configured `Origin` plus bearer | 201 with `{"ticket":"<opaque>","expires_at":"<UTC>"}`. Pending-ticket capacity returns 429. |

A page's `next_cursor` is the last included ID when more rows are available. Otherwise it is null.

A directory user has `id`, `username`, `display_name` and nullable `avatar_url`. A conversation summary has `id`, `created_at`, `peer` (directory user plus `online` and nullable `last_seen_at`), nullable `last_message`, integer `unread_count`, nullable `last_read_message_id` and nullable `peer_last_read_message_id` and `can_message`. Presence and last-seen fields are independently filtered. An either-direction block forces `online: false`, `last_seen_at: null` and `can_message: false`.

A message has `id` (decimal BIGINT string), `conversation_id`, `sender_id`, `client_message_id` (UUID strings), `content` and `created_at`. History includes a nullable `reply` with the quoted message's ID, sender ID and up to 160 characters of text. Read cursor fields use the same decimal string format. Timestamps are UTC ISO 8601. See [WebSocket protocol](WEBSOCKET_PROTOCOL.md) for write commands.

## Privacy and safety

All endpoints below require a bearer token except `GET /safety/challenge`. Write requests require the configured frontend Origin. Protected actions include a Turnstile token when `required` is true.

| Endpoint | Input | Success |
| --- | --- | --- |
| GET `/safety/challenge` | — | 200 with `required` and nullable public `site_key` |
| GET, PATCH `/safety/privacy` | PATCH requires `visibility` (`public`, `private`, `invisible`), `allow_requests`, `share_online` and `share_last_seen` | 200 with the caller’s preferences |
| GET `/safety/requests` | — | 200 with up to 100 incoming and outgoing requests, pending first |
| POST `/safety/requests` | `user_id`, `introduction` (1–300 characters), `challenge` when required | 201 with the new pending request |
| POST `/safety/requests/seen` | — | 204, marks pending incoming requests as read |
| POST `/safety/requests/{id}/{action}` | UUID and `accept`, `reject` or `cancel` | 200 with the updated request |
| GET `/safety/blocks` | — | 200 with the caller’s blocked profiles |
| POST `/safety/blocks/{id}`, POST `/safety/blocks/{id}/remove` | User UUID | 204 |
| POST `/safety/reports` | `target_type` (`user`, `message`, `request`), `target_ref` (UUID or decimal message ID), `category`, optional `description` (500 characters), `challenge` when required | 204 |
| POST `/safety/message-challenge` | `challenge` | 204, resolves the extra verification prompt |

Requests include `id`, `peer`, `incoming`, `seen`, `introduction`, `state`, nullable `conversation_id`, `created_at` and `expires_at`. The recipient can accept or reject. The sender can cancel. Pending requests expire after seven days. An active request in either direction, a repeat within 24 hours from the same sender, a duplicate report, or a completed request action returns 409. Report categories are `spam`, `harassment`, `impersonation`, `threat`, `inappropriate` and `other`. A 429 includes `Retry-After`. Verification provider outages or missing live configuration return 503.

## Staff and personal data

The `/admin` API has its own cookie. A chat access token carries no staff permissions. Login accepts `username`, `password` and a six-digit `code`. Login, logout, evidence reads and mutations require the configured frontend Origin. Entries in collection routes are limited to 30 with an offset of at most 9,990.

| Method and relative path | Behaviour |
| --- | --- |
| POST `/admin/login`, POST `/admin/logout`, GET `/admin/me` | 20-minute staff session, explicit revocation and current role |
| GET `/admin/overview`, GET `/admin/system` | Real counts and process health metrics |
| GET `/admin/users`, GET `/admin/users/{id}/activity` | Search by optional `q`, sanction history and active session dates |
| GET `/admin/reports` | Optional `state` filter. The list excludes evidence and reporter details |
| POST `/admin/reports/{id}/evidence` | Audited access to the selected evidence and description |
| PATCH `/admin/reports/{id}` | Set `state` to `reviewing`, then `resolved` or `dismissed` |
| GET `/admin/sanctions`, POST `/admin/users/{id}/sanctions`, POST `/admin/sanctions/{id}/revoke` | List, create and revoke sanctions. `reason` is visible to the affected user. `minutes` is required for restrictions and suspensions, from 1 to 10,080. Only admins can issue or revoke bans |
| GET `/admin/events/{category}` | Admin-only `security` or `audit` history |
| GET `/admin/data`, PATCH `/admin/data/{id}` | Admin-only queue. Resolve with `completed`, `declined` or `erase` for approved erasure |
| GET `/data/contact` | Public operator support address or null |
| GET, POST `/data/requests` | Current user's requests. Submit `access`, `erasure` or `appeal` with optional description |
| GET `/data/notices` | The caller’s most recent sanctions, without staff identifiers |

Suspension, ban and completed erasure invalidate ordinary sessions. Old refresh tokens and tickets remain invalid after a sanction is revoked. Suspended users can use the public support contact.

## PulseLink and PulseTemp

Existing conversations and requests default to permanent. Contact requests can include `terms`. The recipient sees those terms before accepting. An approved relative duration starts at activation. A custom `until` is an ISO-8601 timestamp with an offset and must be five minutes to 30 days ahead at approval. Relative choices are `900`, `3600`, `86400`, `604800` or `2592000` seconds.

`terms.mode` is `permanent`, `closing` (close and keep history), or `ephemeral` (expire and purge content). Timed modes require exactly one of `seconds` and `until`. Permanent terms omit both. Offers and invitations with a custom date expire before the last valid approval time.

| Endpoint | Result |
| --- | --- |
| GET `/conversations?archived=true` | Paginated private archive. The default list excludes archived conversations. |
| POST `/conversations/{id}/close` | Closes sending for both participants. The current retention deadline still applies. |
| POST `/conversations/{id}/archive` | `{"enabled":true}` archives only for the caller. Use false to unarchive. |
| POST `/conversations/{id}/clear-history` | Hides messages sent so far on all of the caller’s devices. Later messages can appear. |
| POST `/conversations/{id}/request-mute` | `{"enabled":true}` declines future requests from this peer and cancels their pending requests. Use false to reallow a new request. |
| GET or POST `/conversations/{id}/retention-offer` | Reads the outstanding offer or creates one with `terms` and `reopen`. Offers last up to two days and can expire sooner. |
| POST `/conversations/{id}/retention-offer/{offer_id}` | Recipient `accept` or `reject`. Proposer `cancel`. Body uses the `action` field. |
| GET or POST `/pulse-links` | Lists up to 10 active invitations or creates one with `terms`, optional `expires_in_minutes` (integer from 15 to 10080, default 1440), and `challenge` when required. Metadata includes `id`, `terms`, `expires_at`, and `created_at` (nullable for legacy rows). The opaque `token` is returned only on creation. |
| GET or POST `/pulse-links/contact` | Reads the caller's current contact link or returns null. POST validates `challenge` when required and creates or returns the one current link. Returns `id`, `code` and `created_at`. |
| POST `/pulse-links/public-preview` | Bearer optional. Body `{"kind":"contact","token":"…"}` or `{"kind":"invite","token":"…"}`. Returns `status` (`active`, `expired`, `revoked`, `consumed` or `invalid`), nullable `sender` (`display_name` and `username` of a public profile only), and nullable `terms` (active invitations only). A link blocked for a signed-in viewer returns `invalid`. |
| POST `/pulse-links/contact/request` | Body `{"token":"…","introduction":"…","challenge":"…"}`. Applies standard request safeguards and returns the pending conversation request. |
| POST `/pulse-links/preview` or `/pulse-links/accept` | Body `{"token":"…"}`. The signed-in preview includes invitation metadata and a nullable public sender. Explicit acceptance atomically consumes an eligible invitation and returns its new conversation. |
| POST `/pulse-links/{id}/revoke` | Revokes an invitation or a contact link belonging to the caller. Returns 204. |

Consent actions require bearer authentication. Mutations and previews require the configured Origin. Token lookups are rate-limited. Ineligible redemptions return 404 and existing direct chats or duplicate requests can return 409. Link creation and contact requests use the contact abuse budget and Turnstile action. Link opening and previewing do not create a relationship or consume an invitation.

Share a reusable link as `/p#CODE` and an invitation privately as `/invite#TOKEN`. The SPA also handles `/p/:code` and `/invite/:token` and immediately normalizes each to the fragment form. A private profile can send a link with a generic preview. Invisible profiles and suspended or contact-restricted accounts cannot activate links. Contact links also respect the owner's incoming request setting. Invitations respect the recipient's request settings, blocks and muted requests.

Conversation summaries include `state`, `retention_mode`, `expires_at`, `closed_at`, `server_time`, `archived`, `hidden_through` and `requests_muted`. An expired PulseTemp conversation retains a membership-scoped tombstone and returns an empty message page. A closed retained conversation remains readable to its members. Creating after expiration requires new consent. Reopening requires the other participant’s consent and cannot resurrect an expired conversation or compete with another active chat.

## PulsePush and adoption

| Endpoint | Result |
| --- | --- |
| GET `/push` | Current session subscription state, nullable VAPID public key and account preferences. |
| POST `/push/subscription` | Accepts `endpoint`, `keys` with `p256dh` and `auth`, and nullable timezone-aware `expires_at`. Returns 204. Repeated registration of the same endpoint in the same session is idempotent. |
| POST `/push/unsubscribe` | Removes the current session's subscription and queued jobs. Returns 204 even when none exists. |
| PATCH `/push/preferences` | Accepts booleans `messages`, `requests`, `expiry`, `security` and `analytics`. Analytics defaults to off. Switching it off deletes linked activity and resets the first-response marker. |
| POST `/push/activity` | Records `{"kind":"active"}` or `{"kind":"share"}` for opted-in identities. Returns 204. |
| GET `/admin/adoption` | Admin-only aggregate counts using the independent staff session. |

Account endpoints use bearer authentication. Writes require the configured Origin. Registration is limited to eight device records per identity. An endpoint registered to another session returns 409. A missing VAPID configuration returns no public key and rejects registration. Settings never return subscription endpoints or keys.

The last 30 UTC days include the current partial day, except for retention.

- **Identities created** counts new identity rows. **Active participants** counts distinct opted-in identities with a visible authenticated workspace on at least one day.
- **Shares, opens and invitation acceptances** each count at most once per identity per UTC day. Shares are successful clipboard or Web Share actions. Opens are valid previews by signed-in participants. Anonymous opens and QR exports are outside these measures. Acceptances come from invitation transactions.
- **First responses** counts opted-in identities whose first recorded reciprocal exchange occurred in the interval. The server checks for a prior message from the peer in the same conversation.
- **D1, D7 and D30 retention** is `returned / eligible`. Eligible identities were created in the last 35 UTC days, reached the corresponding completed day, and consented by that day. A return is an active day exactly 1, 7 or 30 calendar days after creation.
- **Activation** reports registrations and current device and identity counts. **Provider acceptance rate** divides successful provider responses by delivery attempts. Retries count as separate attempts. Suppressed jobs are outside the denominator. Acceptance measures the provider response.
