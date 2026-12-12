"""Shared logging helpers for xzapp-backend."""

import logging
import time


def elapsed_ms(start: float) -> int:
    """Milliseconds elapsed since `start` (from `time.monotonic()`)."""
    return round((time.monotonic() - start) * 1000)


def log_external_api(
    logger: logging.Logger,
    *,
    method: str,
    endpoint: str,
    input_bytes: int,
    output_bytes: int,
    latency_ms: int,
    status: int | None = None,
    error: str | None = None,
) -> None:
    """
    Logs every outbound external API call with endpoint, payload sizes and latency.
    INFO on 2xx (or non-HTTP success), WARNING on non-2xx or network/client error.
    """
    is_error = error is not None or (status is not None and status >= 400)
    level = logging.WARNING if is_error else logging.INFO
    outcome = f'error={error}' if error is not None else f'status={status}'
    logger.log(
        level,
        'external_api method=%s endpoint=%s %s input_bytes=%d output_bytes=%d latency_ms=%d',
        method,
        endpoint,
        outcome,
        input_bytes,
        output_bytes,
        latency_ms,
    )
