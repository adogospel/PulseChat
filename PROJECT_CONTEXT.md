# PulseChat - Project Context

## Product

PulseChat is a mobile-first Progressive Web App for private,
real-time instant messaging.

## MVP Scope

- User registration and authentication
- Pseudonymous onboarding with a persistent UUID, public PulseID and PulseRecovery
- Session-bound access and refresh tokens, device listing and revocation
- User search
- Private conversations
- Persistent text messages
- Real-time messaging through native WebSockets
- Online and offline presence
- Typing indicators
- Read receipts
- Unread message counts
- Automatic reconnection
- Message deduplication
- Responsive desktop and mobile interface
- Installable PWA
- Dockerized infrastructure

## Technology

Frontend:
React, Vite, TypeScript, Tailwind CSS v4, shadcn/ui,
Zustand, TanStack Query, Axios, Framer Motion.

Backend:
Python, FastAPI, native WebSockets, SQLAlchemy Async,
PostgreSQL, Alembic, Pydantic, JWT, Argon2.

Infrastructure:
Docker Compose, Nginx, PostgreSQL 17.

## Architecture

Modular monolith.
REST API for authentication and historical data.
WebSockets for real-time events.
PostgreSQL is the persistent source of truth.

API prefix: /api/v1
WebSocket endpoint: /ws

## Database Entities

- users
- conversations
- conversation_members
- messages
- refresh_tokens

## Design System

The interface uses a warm light canvas, petrol primary actions, light and dark themes, and a small copper accent. Manrope is used for headings and navigation and DM Sans for content. See [design system](docs/DESIGN_SYSTEM.md) for tokens, component conventions and breakpoints.

## Development Phases

Phase 1:
Infrastructure, database and authentication.

Phase 2:
Conversation services and real-time messaging engine.

Phase 3:
Complete frontend and backend integration.

Phase 4:
PWA, security, testing and deployment readiness.

## Technical Constraints

- One Uvicorn worker for the MVP.
- In-memory WebSocket connection manager.
- No Redis or microservices.
- No Socket.IO.
- No private API caching in the service worker.
- Same-origin HTTP and WebSocket access behind Nginx.
- PostgreSQL persistence through Docker volumes.
- Authentication and conversation membership checks are mandatory.

## Out of Scope

Audio calls, video calls, attachments, group chats,
end-to-end encryption, background push notifications
and advanced offline message synchronization.

## PulseChat 1.1 trust and safety

- Ordinary identities retain the existing authentication and immutable user UUIDs. Staff authentication uses dedicated credentials, TOTP and short database-backed cookies. Guest staff roles are rejected by the database.
- PostgreSQL stores contact privacy, consent, blocks, confidential reports, report review state, sanctions, audit events and personal data requests. Staff review exposes selected report evidence. Conversation history continues to require membership.
- Suspension and ban revoke user session families and close affected live connections. Restriction limits new contact requests and message sends. Report decisions, sanction changes, evidence access and erasure resolutions are recorded in the audit log.
- PulseChat 1.1 stays on one worker. Aggregate process metrics are available in the staff console. Follow [deployment](docs/DEPLOYMENT.md) for enrollment, secrets and operator configuration before enabling controlled beta access.

## PulseLink and PulseTemp

PulseLink provides a reusable contact link and single-use invitations. A contact link opens a standard conversation request. An individual invitation can open a conversation after the recipient signs in and confirms. A recipient can create a guest identity or recover an existing one without losing the shared link. PulseQR encodes the share URL and supports PNG export, camera scanning and image import. Shared URLs use fragments to keep the codes out of HTTP requests. Only the server resolves a code or authorizes an action.

PulseID renewal affects directory lookup only. Link revocation affects new uses. Requests, conversations and messages already created remain available under their existing access rules.

PulseTemp adds consent-based timed closures, ephemeral conversation purge and member-level archives and history boundaries. See [database](docs/DATABASE.md), [API](docs/API.md) and [backup policy](docs/SECURITY.md#pulsetemp-retention-and-restores).

## PulsePush and product adoption

PulsePush binds each Web Push subscription to a session family. A PostgreSQL outbox receives message and request references in savepoints. A background worker checks current permissions and sends generic alerts using VAPID. The existing service worker validates notification destinations. The authenticated API checks membership when a conversation opens.

The public landing explains the first-contact workflow in English and French. The staff console shows aggregate adoption, calendar-day retention and provider outcomes. Adoption activity is opt-in. See the [API and metric definitions](docs/API.md#pulsepush-and-adoption) and [VAPID setup](docs/DEPLOYMENT.md#configure-pulsepush).
