"""
Shared Vertex AI (Gemini) image-to-JSON helper, called synchronously with ADC (no API key).
Used by grocery receipt OCR and finance transaction OCR.
"""

import base64
import json
import logging
import time
from functools import cache

import google.auth
from django.conf import settings
from google.auth.transport.requests import AuthorizedSession
from requests import RequestException
from rest_framework.exceptions import ValidationError

from .logging import elapsed_ms, log_external_api

TIMEOUT_SECONDS = 60


@cache
def _vertex_client() -> tuple[AuthorizedSession, str]:
    """One ADC HTTP session and default GCP project, created on first use and reused."""
    credentials, adc_project = google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
    project = adc_project or getattr(credentials, 'quota_project_id', None) or ''
    return AuthorizedSession(credentials), project


def _vertex_url(project: str, location: str, model: str) -> str:
    host = 'aiplatform.googleapis.com' if location == 'global' else f'{location}-aiplatform.googleapis.com'
    return f'https://{host}/v1/projects/{project}/locations/{location}/publishers/google/models/{model}:generateContent'


def generate_json_from_image(
    *,
    logger: logging.Logger,
    image_bytes: bytes,
    mime_type: str,
    prompt: str,
    response_schema: dict,
    error_prefix: str,
    metadata: dict | None = None,
    timeout: int = TIMEOUT_SECONDS,
) -> dict:
    """Calls Vertex AI Gemini with an image, prompt, and JSON responseSchema, returning the parsed JSON dict."""
    session, adc_project = _vertex_client()
    project = settings.VERTEX_AI_PROJECT or adc_project
    if not project:
        raise ValidationError(f'{error_prefix}: GCP project is not configured.')

    url = _vertex_url(project, settings.VERTEX_AI_LOCATION, settings.VERTEX_AI_MODEL)
    generation_config = {
        'temperature': 0,
        'responseMimeType': 'application/json',
        'responseSchema': response_schema,
    }
    payload = {
        'contents': [
            {
                'role': 'user',
                'parts': [
                    {'inlineData': {'mimeType': mime_type, 'data': base64.b64encode(image_bytes).decode('ascii')}},
                    {'text': prompt},
                ],
            }
        ],
        'generationConfig': generation_config,
    }
    logged_request = {
        'contents': [
            {
                'role': 'user',
                'parts': [
                    {'inlineData': {'mimeType': mime_type, 'data': f'<base64 {len(image_bytes)} bytes>'}},
                    {'text': prompt},
                ],
            }
        ],
        'generationConfig': generation_config,
    }
    log_meta: dict = {'model': settings.VERTEX_AI_MODEL, **(metadata or {})}

    input_bytes = len(json.dumps(payload).encode('utf-8'))
    start = time.monotonic()
    try:
        response = session.post(url, json=payload, timeout=timeout)
    except RequestException as exc:
        log_external_api(
            logger,
            method='POST',
            endpoint=url,
            input_bytes=input_bytes,
            output_bytes=0,
            latency_ms=elapsed_ms(start),
            error=type(exc).__name__,
            request_body=logged_request,
            metadata=log_meta,
        )
        raise ValidationError(f'{error_prefix}: no answer from Vertex AI, try again.')

    output_bytes = len(response.content) if isinstance(response.content, (bytes, bytearray)) else 0
    try:
        response_json = response.json()
    except ValueError:
        response_json = None
    if isinstance(response_json, dict) and isinstance(usage := response_json.get('usageMetadata'), dict):
        log_meta['input_tokens'] = usage.get('promptTokenCount')
        log_meta['output_tokens'] = usage.get('candidatesTokenCount')
        log_meta['total_tokens'] = usage.get('totalTokenCount')
        if 'thoughtsTokenCount' in usage:
            log_meta['thoughts_tokens'] = usage['thoughtsTokenCount']
    log_external_api(
        logger,
        method='POST',
        endpoint=url,
        status=response.status_code,
        input_bytes=input_bytes,
        output_bytes=output_bytes,
        latency_ms=elapsed_ms(start),
        request_body=logged_request,
        response_body=response_json,
        metadata=log_meta,
    )
    if not response.ok:
        try:
            reason = response_json['error']['message']
        except (KeyError, TypeError):
            reason = f'HTTP {response.status_code}'
        raise ValidationError(f'{error_prefix}: {reason}')

    try:
        text = response_json['candidates'][0]['content']['parts'][0]['text']
        parsed = json.loads(text)
    except (ValueError, KeyError, IndexError, TypeError):
        raise ValidationError(f'{error_prefix}: unreadable response from Vertex AI.')
    if not isinstance(parsed, dict):
        raise ValidationError(f'{error_prefix}: unreadable response from Vertex AI.')
    return parsed
