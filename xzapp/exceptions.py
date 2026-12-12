"""Every 4xx API response carries a user-facing `detail` string; the Flutter app shows it as is."""

import logging

from rest_framework.views import exception_handler as drf_exception_handler

logger = logging.getLogger(__name__)


def _messages(data, field=None) -> list[str]:
    """Flattens DRF error data into readable lines; field errors are prefixed with the field name."""
    if isinstance(data, dict):
        return [
            line
            for key, value in data.items()
            for line in _messages(value, None if key in ('detail', 'non_field_errors') else key)
        ]
    if isinstance(data, list):
        return [line for item in data for line in _messages(item, field)]
    return [f'{field}: {data}' if field else str(data)]


def exception_handler(exc, context):
    response = drf_exception_handler(exc, context)
    if response is None:
        return None
    if not (isinstance(response.data, dict) and isinstance(response.data.get('detail'), str)):
        # Validation errors: one readable message, the original per-field errors kept next to it
        original = response.data if isinstance(response.data, dict) else {'errors': response.data}
        response.data = {'detail': '\n'.join(_messages(response.data)), **original}
    request = context.get('request')
    method = request.method if request else '?'
    path = request.path if request else '?'
    user_id = getattr(getattr(request, 'user', None), 'id', None)
    detail = response.data.get('detail') if isinstance(response.data, dict) else response.data
    logger.warning(
        'api_error method=%s path=%s status=%d user_id=%s detail=%r',
        method,
        path,
        response.status_code,
        user_id,
        str(detail),
    )
    return response
