# Architecture

PulseChat uses a modular monolith with one Uvicorn worker. Nginx serves the Vite SPA and forwards `/api/` to FastAPI. In local development Vite proxies the same relative paths. Nginx has a reserved `/ws` proxy location for Phase 2.

FastAPI routes under `app/api/v1` validate inputs with Pydantic and delegate auth and profile operations to services. Repositories query SQLAlchemy async models in PostgreSQL. The auth dependency resolves an active user from a verified access token. Phase 2 can reuse the token decoder and user lookup for an authenticated WebSocket handshake.

Zustand holds session data in memory. The App provider restores it through the refresh cookie, and React Router gates guest and private routes while restoration runs. An Axios client for authenticated requests retries a 401 once after a shared refresh. The login, register, refresh and logout calls use a separate Axios instance. TanStack Query cache is cleared on identity changes, logout and failed refresh.

The Vite PWA configuration is disabled for Phase 1. Phase 4 can enable it with an explicit cache policy that excludes private API responses.
