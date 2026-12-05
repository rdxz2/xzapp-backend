"""Every 4xx API response carries a user-facing `detail` string; the Flutter app shows it as is."""

from rest_framework.views import exception_handler as drf_exception_handler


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
    # Already user-facing (auth, 404, permission errors, CSV import errors with their `errors` list)
    if response is None or isinstance(response.data, dict) and isinstance(response.data.get('detail'), str):
        return response
    # Validation errors: one readable message, the original per-field errors kept next to it
    original = response.data if isinstance(response.data, dict) else {'errors': response.data}
    response.data = {'detail': '\n'.join(_messages(response.data)), **original}
    return response
