"""Shared logging helpers for xzapp-backend."""

import logging
import time

from .models import ExternalApiLog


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
    request_body=None,
    response_body=None,
    metadata: dict | None = None,
) -> ExternalApiLog:
    """
    Records every outbound external API call both to application logs and to `ExternalApiLog` (`xzapp_externalapilog`).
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
    return ExternalApiLog.objects.create(
        caller=logger.name,
        method=method,
        endpoint=endpoint,
        status=status,
        error=error or '',
        input_bytes=input_bytes,
        output_bytes=output_bytes,
        latency_ms=latency_ms,
        request_body=request_body,
        response_body=response_body,
        metadata=metadata,
    )
