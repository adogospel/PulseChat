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

Background: #09090B
Surface: #18181B
Primary: #6366F1
Success: #22C55E
Text: #FAFAFA

Typography: Geist or Inter.
Style: modern, minimal, premium, mobile-first.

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
