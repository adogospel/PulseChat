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


## Messaging schema

Revision `0002_messaging` adds the following tables.

| Table | Constraints and indexes |
| --- | --- |
| `conversations` | UUID primary key, ordered user UUID pair with user foreign keys and a unique pair constraint |
| `conversation_members` | Composite conversation/user key, indexed by user and conversation, nullable read cursor constrained to a message in that conversation |
| `messages` | BIGINT identity primary key, sender membership foreign key, unique sender/client UUID, unique conversation/ID for indexed cursor reads, checked content length |

A conversation row is locked before allocating a message ID or advancing a cursor. This makes ID order safe for one conversation even when writes overlap. IDs may have gaps, including from conflict-handled inserts. The service commits the pair and membership rows in one transaction. Conversation summary queries select last messages and calculate unread counts in PostgreSQL with a bounded set query. Unread counts exclude the caller's own messages and count peer messages after the persisted cursor.
