from collections import OrderedDict
from time import monotonic

from fastapi import HTTPException, Request


class AttemptLimit:
    def __init__(self, limit: int, window_seconds: int = 60):
        self.limit = limit
        self.window = window_seconds
        self.attempts: OrderedDict[str, tuple[float, int]] = OrderedDict()

    async def __call__(self, request: Request) -> None:
        now = monotonic()
        while self.attempts and next(iter(self.attempts.values()))[0] <= now:
            self.attempts.popitem(last=False)

        address = request.client.host if request.client else "unknown"
        expiry, count = self.attempts.get(address, (now + self.window, 0))
        if count >= self.limit or (count == 0 and len(self.attempts) >= 4096):
            raise HTTPException(
                status_code=429,
                detail="Too many attempts. Try again shortly.",
                headers={"Retry-After": str(self.window)},
            )
        self.attempts[address] = (expiry, count + 1)


login_limit = AttemptLimit(10)
register_limit = AttemptLimit(5)
recovery_limit = AttemptLimit(5)
identity_change_limit = AttemptLimit(5)
