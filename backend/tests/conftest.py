import os
from collections.abc import AsyncIterator
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://unused@localhost/unused")
os.environ.setdefault("TURNSTILE_MODE", "development")
os.environ.setdefault("JWT_SECRET_KEY", uuid4().hex + uuid4().hex)

from app.core.config import settings  # noqa: E402
from app.dependencies.database import get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.middleware.rate_limit import (  # noqa: E402
    identity_change_limit,
    login_limit,
    pulse_link_limit,
    recovery_limit,
    register_limit,
)
from app.services import abuse  # noqa: E402


@pytest.fixture
async def db_sessions() -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    database_url = os.getenv("TEST_DATABASE_URL")
    if not database_url:
        pytest.skip(
            "TEST_DATABASE_URL must point to a migrated PostgreSQL test database"
        )
    url = make_url(database_url)
    if (
        url.drivername != "postgresql+asyncpg"
        or not url.database
        or not url.database.endswith("_test")
        or url.database == settings.database_url().database
    ):
        pytest.fail("Integration tests require an isolated PostgreSQL *_test database")
    engine = create_async_engine(url, poolclass=NullPool, hide_parameters=True)
    try:
        yield async_sessionmaker(engine, expire_on_commit=False)
    finally:
        await engine.dispose()


@pytest.fixture
async def client(db_sessions) -> AsyncIterator[AsyncClient]:
    async def override_db():
        async with db_sessions() as session:
            yield session

    login_limit.attempts.clear()
    register_limit.attempts.clear()
    recovery_limit.attempts.clear()
    identity_change_limit.attempts.clear()
    pulse_link_limit.attempts.clear()
    abuse.challenge_flags.clear()
    for limiter in (
        abuse.identities,
        abuse.contacts,
        abuse.directory,
        abuse.directory_ip,
        abuse.reports,
        abuse.messages,
        abuse.repeated,
        abuse.escalations,
    ):
        limiter.attempts.clear()
    app.dependency_overrides[get_db] = override_db
    try:
        async with AsyncClient(
            transport=ASGITransport(app=app),
            base_url="https://testserver",
            headers={"Origin": settings.FRONTEND_ORIGIN},
        ) as http:
            yield http
    finally:
        app.dependency_overrides.pop(get_db, None)


@pytest.fixture
def signup() -> dict[str, str]:
    suffix = uuid4().hex[:16]
    return {
        "username": f"User_{suffix}",
        "email": f"User_{suffix}@example.com",
        "display_name": " A PulseChat user ",
        "password": " a reliable password ",
    }
