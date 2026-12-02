from collections import OrderedDict
from time import monotonic

from fastapi import HTTPException, Request


class AttemptLimit:
    def __init__(self, limit: int, window_seconds: int = 60):
        self.limit = limit
        self.window = window_seconds
        self.attempts: OrderedDict[str, tuple[float, int]] = OrderedDict()

    async def __call__(self, request: Request) -> None:
        retry = self.consume(request.client.host if request.client else "unknown")
        if retry:
            raise HTTPException(
                429,
                "Too many attempts. Try again shortly.",
                headers={"Retry-After": str(retry)},
            )

    def consume(self, key: str) -> int:
        now = monotonic()
        while self.attempts and next(iter(self.attempts.values()))[0] <= now:
            self.attempts.popitem(last=False)

        expiry, count = self.attempts.get(key, (now + self.window, 0))
        if count >= self.limit or (count == 0 and len(self.attempts) >= 4096):
            return max(1, int(expiry - now) + 1)
        self.attempts[key] = (expiry, count + 1)
        return 0


login_limit = AttemptLimit(10)
register_limit = AttemptLimit(5)
recovery_limit = AttemptLimit(5)
identity_change_limit = AttemptLimit(5)
pulse_link_limit = AttemptLimit(30)
