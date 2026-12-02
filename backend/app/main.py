import asyncio
import logging
from contextlib import asynccontextmanager
from time import perf_counter

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from app.api.v1.router import router
from app.core import metrics
from app.core.config import settings
from app.db.session import AsyncSessionLocal, engine
from app.middleware.error_handler import validation_error
from app.services.contact_safety import expire_requests
from app.services.conversation_lifecycle import sweep_one
from app.services.pulse_push import run as run_push
from app.services.push_transport import public_key
from app.services.retention import prune, security_event
from app.websockets.manager import manager
from app.websockets.router import router as websocket_router


@asynccontextmanager
async def lifespan(_app: FastAPI):
    _app.state.running = True
    expiry = asyncio.create_task(manager.run_typing_expiry())
    requests = asyncio.create_task(expire_contact_requests())
    retention = asyncio.create_task(prune_old_events())
    conversations = asyncio.create_task(expire_conversations())
    tasks = [expiry, requests, retention, conversations]
    if public_key():
        tasks.append(asyncio.create_task(run_push()))
    try:
        yield
    finally:
        _app.state.running = False
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        await engine.dispose()


async def expire_contact_requests():
    while True:
        await asyncio.sleep(30)
        try:
            async with AsyncSessionLocal() as db:
                await expire_requests(db)
        except Exception:
            logging.getLogger(__name__).warning(
                "Could not expire conversation requests"
            )


async def prune_old_events():
    while True:
        await asyncio.sleep(300)
        try:
            await prune()
        except SQLAlchemyError:
            logging.getLogger(__name__).warning('{"event":"retention_failed"}')


async def expire_conversations():
    while True:
        try:
            for _ in range(8):
                async with AsyncSessionLocal() as db:
                    if not await sweep_one(db):
                        break
        except (SQLAlchemyError, OSError):
            logging.getLogger(__name__).warning(
                '{"event":"conversation_expiry_failed"}'
            )
        await asyncio.sleep(5)


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="PulseChat Real-Time Messaging API",
    lifespan=lifespan,
    docs_url=None if settings.ENVIRONMENT == "production" else "/docs",
    redoc_url=None if settings.ENVIRONMENT == "production" else "/redoc",
    openapi_url=None if settings.ENVIRONMENT == "production" else "/openapi.json",
)
app.include_router(router)
app.include_router(websocket_router)
app.add_exception_handler(RequestValidationError, validation_error)


@app.middleware("http")
async def prevent_private_caching(request: Request, call_next):
    start = perf_counter()
    try:
        response = await call_next(request)
    except Exception:
        response = JSONResponse({"detail": "Internal server error"}, status_code=500)
    metrics.http_result(response.status_code, (perf_counter() - start) * 1000)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
        event_name = None
        if response.status_code == 429:
            event_name = "request_throttled"
        elif response.status_code == 403 and request.url.path.startswith(
            "/api/v1/admin/"
        ):
            event_name = "staff_request_denied"
        if event_name and getattr(request.app.state, "running", False):
            try:
                async with asyncio.timeout(2):
                    await security_event(event_name)
            except (SQLAlchemyError, OSError, TimeoutError):
                logging.getLogger(__name__).warning(
                    '{"event":"security_event_write_failed"}'
                )
    return response


app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.FRONTEND_ORIGIN],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.get("/")
async def root():
    return {
        "name": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "status": "running",
    }
