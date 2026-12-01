# Database

PostgreSQL 17 stores PulseChat data. SQLAlchemy uses the asyncpg driver. Timestamps use PostgreSQL `timestamp with time zone` and application-generated dates use UTC.

| Table | Phase 1 schema and indexes |
| --- | --- |
| `users` | UUID PK, unique indexes on normalized `username` and `email`, display name, Argon2 password hash, nullable bio/avatar/last-seen, active status, creation and update timestamps |
| `refresh_tokens` | UUID PK, indexed user FK with cascade, indexed session UUID, unique indexed SHA-256 hash, creation/expiry/revocation timestamps, nullable self-FK to the successor with `ON DELETE SET NULL` |

The initial revision is `0001_auth`. Alembic imports both models and uses `Base.metadata` and the same database configuration as the application. A local `DATABASE_URL` must use `postgresql+asyncpg`. Compose passes discrete PostgreSQL credentials to SQLAlchemy, which handles password characters without URL interpolation.

```sh
docker compose exec backend alembic current --check-heads
docker compose exec backend alembic check
```

For local changes, run `alembic upgrade head` from `backend`. Compose also runs this upgrade before starting FastAPI. Apply and review future migrations before adding application code that depends on them. The initial downgrade drops the two auth tables and requires a deliberate data backup and rollback decision.
