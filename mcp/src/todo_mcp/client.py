"""Thin HTTP client for the Todo REST API (todo/views.py in the xzapp-backend repo)."""

import os
from typing import Any

import httpx
from mcp.server.mcpserver.exceptions import ToolError

API_URL = os.environ.get('TODO_API_URL', 'http://localhost:8001/api/todo').rstrip('/')
# Knox token of the owner's account (`manage.py create_token <email> --name mcp`); every endpoint needs one
API_TOKEN = os.environ.get('XZAPP_API_TOKEN', '')

# X-Todo-Client tells the API these requests come from the MCP server (comments are then flagged is_mcp)
_client = httpx.Client(
    base_url=API_URL,
    timeout=15.0,
    headers={'Authorization': f'Token {API_TOKEN}', 'X-Todo-Client': 'mcp'},
)


def _first_message(data: Any) -> str | None:
    if isinstance(data, str):
        return data
    if isinstance(data, list) and data:
        return _first_message(data[0])
    if isinstance(data, dict) and data:
        key, value = next(iter(data.items()))
        message = _first_message(value)
        return f'{key}: {message}' if message and key not in ('detail', 'non_field_errors') else message
    return None


def request(method: str, path: str, *, params: dict | None = None, json: Any = None) -> Any:
    """Call the API; failures become a ToolError the model can read."""
    if params:
        params = {k: v for k, v in params.items() if v is not None}
    try:
        response = _client.request(method, path, params=params, json=json)
    except httpx.TransportError as exc:
        raise ToolError(
            f'Cannot reach the Todo API at {API_URL} ({exc.__class__.__name__}). '
            'Start it with `make up` in the xzapp-backend repo.'
        ) from exc
    if response.status_code == 401:
        raise ToolError(
            f'The Todo API at {API_URL} refused the token: set XZAPP_API_TOKEN to a token from '
            '`manage.py create_token <email> --name mcp`.'
        )
    if response.status_code >= 400:
        try:
            message = _first_message(response.json())
        except ValueError:
            message = None
        raise ToolError(f'API error {response.status_code}: {message or response.text[:300]}')
    if response.status_code == 204 or not response.content:
        return None
    return response.json()
