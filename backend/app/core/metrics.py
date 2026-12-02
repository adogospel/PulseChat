import json
import logging
from collections import Counter

logger = logging.getLogger("uvicorn.error")
http_status: Counter[int] = Counter()
http_count = 0
http_latency_total_ms = 0.0
http_latency_max_ms = 0.0
ws_errors = 0


def http_result(status: int, elapsed_ms: float) -> None:
    global http_count, http_latency_total_ms, http_latency_max_ms
    http_status[status] += 1
    http_count += 1
    http_latency_total_ms += elapsed_ms
    http_latency_max_ms = max(http_latency_max_ms, elapsed_ms)
    if status >= 500:
        logger.warning(
            json.dumps(
                {
                    "event": "http_error",
                    "status": status,
                    "elapsed_ms": round(elapsed_ms, 1),
                }
            )
        )


def websocket_error() -> None:
    global ws_errors
    ws_errors += 1


def snapshot() -> dict:
    return {
        "requests": http_count,
        "http_errors": sum(
            count for status, count in http_status.items() if status >= 400
        ),
        "server_errors": sum(
            count for status, count in http_status.items() if status >= 500
        ),
        "mean_latency_ms": round(http_latency_total_ms / max(http_count, 1), 2),
        "max_latency_ms": round(http_latency_max_ms, 2),
        "websocket_errors": ws_errors,
    }
