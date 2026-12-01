# PulseChat

PulseChat is a mobile-first messaging PWA under development. The authenticated workspace combines private conversations, durable history, contacts and profile settings with native WebSocket messaging.

## Run with Docker

1. For a fresh installation, copy `.env.example` to `.env`. Set the PostgreSQL credentials and a unique signing key with at least 32 bytes. You can generate one locally with `python -c "import secrets; print(secrets.token_urlsafe(48))"`. Keep the existing PostgreSQL credentials when reusing an initialized volume.
2. Run these commands from the repository root.

   ```sh
   docker compose config --quiet
   docker compose up --build --wait
   docker compose ps
   docker compose exec backend alembic current --check-heads
   ```

- App and Nginx API health endpoint at http://localhost:8080 and http://localhost:8080/api/v1/health
- Direct FastAPI docs at http://127.0.0.1:8000/docs

The backend applies Alembic migrations after PostgreSQL becomes healthy and before starting Uvicorn. `docker compose stop` stops services and keeps the database volume. Set `FRONTEND_ORIGIN` to the exact origin used by the browser. For an HTTPS deployment, set `ENVIRONMENT=production` with an HTTPS origin and terminate TLS at the public edge.

## Run locally

Start PostgreSQL with `docker compose up -d --wait db` or use an existing PostgreSQL 17 instance. In `backend`, set up `.env` from its example with matching database credentials and a signing key. Activate the Python environment before running these commands.

```sh
alembic upgrade head
uvicorn app.main:app --host 127.0.0.1 --port 8000 --ws websockets --ws-max-size 65536 --ws-max-queue 16
```

From `frontend`, use `npm run dev` and open http://localhost:5173. Vite proxies relative API calls. The local backend origin must match http://localhost:5173. Use the existing dependencies or install from `backend/requirements.txt` and `frontend/package-lock.json` on a fresh setup.

Sign in at `/chat` to browse and search conversations. Open `/contacts` to find a person and `/settings` to edit your profile, set in-app notifications or sign out. The Vite-only `/dev/realtime` page remains available for protocol diagnostics. See [WebSocket protocol](docs/WEBSOCKET_PROTOCOL.md).

## Verify

- In `frontend`, run `npm run build`, `npm run lint` and `npm test`.
- In `backend`, run `ruff check app alembic tests` and `python -m pytest`. See [Testing](docs/TESTING.md) to enable PostgreSQL integration tests.
- See [Progress](PROGRESS.md) for the phase status and [API](docs/API.md) for the authentication and messaging contracts.
