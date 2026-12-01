# PulseChat - Agent Instructions

## Project

PulseChat is a real-time messaging Progressive Web App.

## Technology Stack

- React, Vite, TypeScript
- Tailwind CSS v4, shadcn/ui
- Zustand, TanStack Query
- Python, FastAPI
- Native WebSockets
- PostgreSQL, SQLAlchemy Async, Alembic
- Docker Compose, Nginx

## Mandatory Rules

1. Read PROJECT_CONTEXT.md and PROGRESS.md before starting.
2. Work only on the requested development phase.
3. Do not implement future phases prematurely.
4. Preserve the existing project architecture.
5. Never replace working code unnecessarily.
6. Use real database records instead of mocked production data.
7. Do not expose credentials or commit .env files.
8. Validate all backend inputs.
9. Verify conversation membership for every private operation.
10. Persist messages before broadcasting WebSocket events.
11. Prevent duplicate messages using idempotency identifiers.
12. Use strict TypeScript typing.
13. Use asynchronous database operations.
14. Keep business logic outside API endpoints.
15. Avoid unnecessary dependencies and abstractions.
16. Maintain responsive and accessible interfaces.
17. Use native WebSockets, not Socket.IO.
18. Never claim a test has passed without executing it.
19. Do not cache private API responses in the service worker.
20. Do not commit broken builds.

## Context Optimization

- Read only files relevant to the active task.
- Avoid scanning node_modules, .venv, dist and generated files.
- Reuse existing components and utilities.
- Keep documentation concise and accurate.
- Do not rewrite the entire project for minor changes.

## End of Each Phase

- Run relevant tests.
- Run the frontend build.
- Check backend imports and code quality.
- Update PROGRESS.md.
- Update relevant technical documentation.
- Record known issues and incomplete tasks.
- Record the next phase entry point.
- Create a Git commit if all required checks pass.
