# WebSocket protocol

Connect to `/ws` on the same origin using `ws:` or `wss:`. Obtain a ticket via `POST /api/v1/auth/ws-ticket` using a bearer access token and the configured `Origin`. Offer the subprotocols `["pulsechat.v1", "ticket.<opaque ticket>"]` in that order. The server selects only `pulsechat.v1`. The server checks the exact Origin before consuming the single-use ticket. Tickets live for up to 30 seconds, capped by JWT expiry, and exist only in worker memory. Invalid handshakes are rejected before upgrade.

## Frames

Frames are UTF-8 JSON text. Every frame has `type`, `request_id` and `payload`. Client request IDs are UUID strings. Server replies echo the request ID. Unsolicited events and schema errors carry `null`. Unknown keys and invalid client payloads are rejected.

```json
{
  "type": "message.send",
  "request_id": "3a60ae26-a76a-42dc-9543-919401892150",
  "payload": {
    "conversation_id": "222bb09f-262d-4317-9e8b-a66619421b3f",
    "client_message_id": "fc45248e-789f-4eb6-96fe-ca1fc362dc2f",
    "content": "Bonjour"
  }
}
```

| Client type | Exact payload fields |
| --- | --- |
| `message.send` | `conversation_id` (UUID), `client_message_id` (UUID), `content` (nonblank string, 1–4000 characters), optional `reply_to_id` (decimal message ID in the same conversation) |
| `message.read` | `conversation_id` (UUID), `message_id` (positive decimal BIGINT string in that conversation) |
| `typing.start`, `typing.stop` | `conversation_id` (UUID) |
| `ping` | `{}` |

| Server type | Exact payload fields and delivery |
| --- | --- |
| `connection.ready` | `heartbeat_interval_ms` (15000), `authenticated_until` (UTC string) |
| `message.ack` | `message` (message object). Initiating connection, including an identical replay |
| `message.new` | `message`. All tabs of both participants for a new committed message |
| `message.read` | `conversation_id`, `user_id` (reader UUID), `message_id` (persisted read cursor). Initiating connection gets the current cursor. Other participant tabs receive an event when it advances. |
| `conversation.updated` | `conversation` (personalized summary object). Emitted on creation, new messages and advancing reads. |
| `presence.updated` | `user_id` (UUID), `online` (boolean), `last_seen_at` (UTC string or null). Shared with conversation partners on first connection and final disconnect. |
| `typing.updated` | `conversation_id`, `user_id`, `is_typing` (boolean). Sent to the peer when at least one tab starts or when all tabs stop or expire. |
| `requests.updated` | `{}`. The client reloads its own request list and unread badge. |
| `relationship.updated` | `user_id` (peer UUID). The client clears cached presence and reloads the personalized summary. |
| `error` | `code`, `message` (strings). `message_cooldown` adds `retry_after` in seconds and boolean `challenge_required`. |
| `pong` | `{}` |

The [API contract](API.md#messaging) defines message and conversation objects. Error codes include `invalid_event`, `conversation_not_found`, `invalid_read_cursor`, `invalid_reply_target`, `idempotency_conflict` and `temporarily_unavailable`. Sender identity is taken from the connection. Reusing a client ID with a different message, conversation or reply target is a conflict. A replay of the original command returns the stored message and emits no second broadcast.

## Lifetimes and limits

- An authenticated connection expires with its issuing access JWT. The handshake, every command and heartbeat validate the active session family and account status in PostgreSQL. Session revocation, suspension, ban and erasure close affected in-process connections with `4401`. Revoked session tickets are rejected on use.
- Send a `ping` every 15 seconds. The server closes an idle connection after 45 seconds and the client reconnects with exponential jitter and a fresh ticket. Cursor-based REST history catches up messages missed while disconnected. In-memory presence and typing are reset when the worker stops.
- Each identity can have five concurrent sockets by default (`SOCKET_LIMIT`). The worker caps concurrent sockets at 1024 and outstanding tickets at 2048, with twelve outstanding tickets per user. Typing expires after six seconds plus up to one second of sweep time.
- A connection's outbound queue holds up to 64 frames, with one sender task and five seconds per write. Frames are limited to 64 KiB, and a connection may send up to 80 frames per ten seconds.
- Common close codes are `4401` for expired/inactive auth, `4408` for idle timeout, `4410` for backpressure and `4429` for rate or capacity limits. Binary messages are unsupported (`1003`). Oversized messages may be closed by the transport (`1009`).
- Tickets and access tokens are excluded from application logs. The handshake uses headers, and the Nginx WebSocket route disables access logs.

## Contact restrictions

Creation goes through REST request acceptance. Existing conversations retain their established membership. Message sends, typing and read commands validate membership and the current block relationship, including on already-open sockets. A block returns `contact_restricted` for affected commands, withdraws pending requests and removes presence in both directions. History remains available to both members. Presence events apply the sender’s online and last-seen preferences independently. Verification is completed through `POST /api/v1/safety/message-challenge`, which leaves any remaining cooldown or suspension in effect.

## Conversation lifecycle

`conversation.lifecycle` signals a changed conversation to the affected devices. Its payload includes `conversation_id`, `discard_history`, `expired` and nullable `hidden_through`. Both participants receive the event after closure, expiration, a retention proposal, a decision or creation through a PulseLink. Archiving, clearing history and muting requests send the event only to the caller’s devices. Clients refresh conversation summaries and pending proposals. A discard event removes cached content immediately. Reconnect refreshes the lifecycle before replaying history.

Redeeming a single-use invitation emits the existing `conversation.lifecycle` event after commit. A reusable contact link creates a standard request and emits `requests.updated`. Opening and previewing either link emits no event.

Message, receipt and typing commands fail with `conversation_read_only` after closure or expiration, including on existing sockets. A recipient’s own clear-history watermark applies to old message IDs and quoted previews. The browser estimates elapsed time from `server_time`. PostgreSQL makes the authorization decision.
