"""Live todo updates: every successful todo write is announced to connected clients over SSE.

The broker is in memory, so it only works with a single backend process (runserver locally, one gunicorn worker in production).
`publish_changes` is registered last in `MIDDLEWARE`; `stream()` backs `GET /api/todo/events/`.
"""

import collections
import json
import threading

from rest_framework.permissions import SAFE_METHODS

KEEPALIVE_SECONDS = 15

_condition = threading.Condition()
_version = 0
_recent = collections.deque(maxlen=100)  # (version, client)


def publish(client: str) -> None:
    global _version
    with _condition:
        _version += 1
        _recent.append((_version, client))
        _condition.notify_all()


def stream():
    with _condition:
        seen = _version
    yield 'retry: 2000\n\n'
    while True:
        with _condition:
            _condition.wait_for(lambda: _version != seen, timeout=KEEPALIVE_SECONDS)
            events = [e for e in _recent if e[0] > seen]
        if not events:
            yield ': ping\n\n'
            continue
        for version, client in events:
            yield f'data: {json.dumps({"version": version, "client": client})}\n\n'
            seen = version


def publish_changes(get_response):
    def middleware(request):
        response = get_response(request)
        if request.path.startswith('/api/todo/') and request.method not in SAFE_METHODS and response.status_code < 400:
            publish(request.headers.get('X-Todo-Client', ''))
        return response

    return middleware
