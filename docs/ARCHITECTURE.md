# Architecture

PulseChat uses a modular monolith with one Uvicorn worker. Nginx serves the Vite SPA and forwards `/api/` and WebSocket upgrades on `/ws` to FastAPI. Vite proxies the same routes in development.

FastAPI routes under `app/api/v1` validate inputs with Pydantic and delegate to services. Repositories query SQLAlchemy async models in PostgreSQL. An authenticated HTTP request obtains a one-time WebSocket ticket tied to the access JWT deadline.

Zustand holds session data in memory. The App provider restores it through the refresh cookie, and React Router gates guest and private routes while restoration runs. An Axios client for authenticated requests retries a 401 once after a shared refresh. The login, register, refresh and logout calls use a separate Axios instance. TanStack Query cache is cleared on identity changes, logout and failed refresh.

The Vite PWA configuration is disabled for Phase 1. Phase 4 can enable it with an explicit cache policy that excludes private API responses.

Realtime handlers verify membership and serialize events per conversation on the worker. Database row locks order message IDs and read updates. Frames enter bounded per-connection queues after the database session closes. Multiple tabs share presence, while typing expires automatically.

The browser starts one authenticated socket per tab. TanStack Query caches durable conversation and message data. Zustand tracks connection state, drafts, presence and typing. Event and history merges deduplicate on the decimal message ID. Reconnection uses the cursor captured before loss and keeps that cursor until catch-up succeeds.
