# Architecture

PulseChat uses a modular monolith with one Uvicorn worker. Nginx serves the Vite SPA and forwards `/api/` and WebSocket upgrades on `/ws` to FastAPI. Vite proxies the same routes in development.

FastAPI routes under `app/api/v1` validate inputs with Pydantic and delegate to services. Repositories query SQLAlchemy async models in PostgreSQL. An authenticated HTTP request obtains a one-time WebSocket ticket tied to the access JWT deadline.

Zustand holds session data in memory. The App provider restores it through the refresh cookie, and React Router gates guest and private routes while restoration runs. An Axios client for authenticated requests retries a 401 once after a shared refresh. The login, register, refresh and logout calls use a separate Axios instance. TanStack Query cache is cleared on identity changes, logout and failed refresh.

The production Vite build generates the manifest and Workbox worker. Cache Storage holds only the public shell and static files. Authenticated requests always go to the network. An offline reload shows a safe shell until the session can be restored.

Realtime handlers verify membership and serialize events per conversation on the worker. Database row locks order message IDs and read updates. Frames enter bounded per-connection queues after the database session closes. Multiple tabs share presence, while typing expires automatically.

The browser starts one authenticated socket per tab. TanStack Query caches durable conversation and message data. Zustand tracks connection state, drafts, presence and typing. Event and history merges deduplicate on the decimal message ID. Reconnection uses the cursor captured before loss and keeps that cursor until catch-up succeeds.

## Authenticated workspace

`ChatLayout` owns protected workspace navigation, the desktop and mobile layouts, the conversation directory and a single in-app notification subscription. Desktop pins the navigation rail and sidebar. On mobile and tablet, the conversation opens independently with its own back action and a safe-area-aware composer. Contacts and profile are separate routes. Route modules and realtime logic are loaded on demand.

`useConversationDirectory` progressively fetches the UUID-cursor pages, orders them by activity and merges live summaries immediately. `ChatWindow` combines a presence header, the timestamped message timeline and a composer. When older pages prepend, the list preserves the visible message anchor. It follows new messages while near the bottom and offers a jump to latest when the reader has scrolled away.

`useMessageVisibility` observes incoming message end markers inside the active timeline. A view must remain in a visible, focused document for 400 ms before contributing to the read cursor. The cursor advances only through the continuous viewed unread prefix. If history is incomplete before that prefix, the reader can load older pages. Failed optimistic sends retain their original text and client message ID.

Profile edits use the existing REST operation. An account-scoped boolean in local storage lets the user disable internal alerts. Session tokens and optimistic drafts remain in memory.
