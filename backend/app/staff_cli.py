"""Provision or revoke staff access from a trusted interactive deployment shell."""

import argparse
import asyncio
import getpass
import hmac
import sys
from secrets import token_bytes
from time import time

from fastapi import HTTPException
from sqlalchemy import delete, select, text

from app.core.security import hash_password, verify_password
from app.db.session import AsyncSessionLocal, engine
from app.models import AuditEvent, StaffCredential, StaffSession, User
from app.services.staff_auth import cipher, seed_display, totp


async def operate(command: str, username: str, role: str) -> None:
    password_hash = None
    password = None
    encrypted = None
    step = None
    if command != "revoke":
        codec = cipher()
        password = getpass.getpass("New staff password (16–128 characters): ")
        if (
            not 16 <= len(password) <= 128
            or len(set(password)) < 8
            or password == username
        ):
            raise ValueError("Choose a long, unique staff passphrase")
        if not hmac.compare_digest(
            password.encode(), getpass.getpass("Confirm staff password: ").encode()
        ):
            raise ValueError("Passwords differ")
        password_hash = await hash_password(password)
        seed = token_bytes(20)
        print(
            "Enter this time-based setup key in your authenticator:", seed_display(seed)
        )
        code = getpass.getpass("Authenticator code: ")
        current = int(time()) // 30
        step = next(
            (
                candidate
                for candidate in (current, current - 1, current + 1)
                if code.isascii() and hmac.compare_digest(totp(seed, candidate), code)
            ),
            None,
        )
        if step is None:
            raise ValueError("Authenticator code did not match")
        encrypted = codec.encrypt(seed).decode()
    async with AsyncSessionLocal.begin() as db:
        await db.execute(text("SELECT pg_advisory_xact_lock(791301)"))
        user = await db.scalar(
            select(User).where(User.username == username).with_for_update()
        )
        if not user or not user.can_access or not user.email:
            raise ValueError("An active password account is required")
        if password is not None and await verify_password(password, user.password_hash):
            raise ValueError("The staff password must differ from the chat password")
        first = not await db.scalar(
            select(User.id).where(User.role == "admin").limit(1)
        )
        if command == "bootstrap":
            if not first or user.role != "user":
                raise ValueError("The first administrator already exists")
            role = "admin"
        elif command == "add" and (first or user.role != "user"):
            raise ValueError(
                "Bootstrap the first admin first and select a regular account"
            )
        elif command in {"reset", "revoke"} and user.role == "user":
            raise ValueError("This account has no staff credentials")
        await db.execute(delete(StaffSession).where(StaffSession.user_id == user.id))
        if command != "revoke":
            if command != "reset":
                user.role = role
            await db.merge(
                StaffCredential(
                    user_id=user.id,
                    password_hash=password_hash,
                    totp_ciphertext=encrypted,
                    last_totp_step=step,
                )
            )
        db.add(
            AuditEvent(
                category="audit", action=f"staff_cli_{command}", target_id=user.id
            )
        )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["bootstrap", "add", "reset", "revoke"])
    parser.add_argument("username", help="Existing normalized username")
    parser.add_argument("--role", choices=["admin", "moderator"], default="moderator")
    args = parser.parse_args()
    if not sys.stdin.isatty() or not sys.stdout.isatty():
        parser.exit(2, "A private interactive terminal is required.\n")

    async def run():
        try:
            await operate(args.command, args.username.strip().lower(), args.role)
        finally:
            await engine.dispose()

    try:
        asyncio.run(run())
    except (HTTPException, ValueError) as exc:
        parser.exit(
            1, str(exc.detail if isinstance(exc, HTTPException) else exc) + "\n"
        )
    print("Staff operation completed.")


if __name__ == "__main__":
    main()
