"""
Receipt OCR for grocery trips via Vertex AI (Gemini), called synchronously with ADC (no API key).
"""

import base64
import json
import logging
import time
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from functools import cache

import google.auth
from django.conf import settings
from django.db import transaction
from django.db.models import Max
from django.db.models.functions import Coalesce
from google.auth.transport.requests import AuthorizedSession
from requests import RequestException
from rest_framework.exceptions import ValidationError

from xzapp.logging import elapsed_ms, log_external_api

from .models import Item, Trip, TripItem, Unit, UnitCode, collapse_spaces, row_amount
from .services import find_or_create

logger = logging.getLogger(__name__)

TIMEOUT_SECONDS = 60

RESPONSE_SCHEMA = {
    'type': 'OBJECT',
    'properties': {
        'items': {
            'type': 'ARRAY',
            'items': {
                'type': 'OBJECT',
                'properties': {
                    'matched_row_id': {'type': 'INTEGER', 'nullable': True},
                    'item_name': {'type': 'STRING'},
                    'quantity': {'type': 'NUMBER'},
                    'unit': {'type': 'STRING'},
                    'unit_price': {'type': 'NUMBER'},
                    'discount': {'type': 'NUMBER'},
                },
                'required': ['item_name', 'quantity', 'unit', 'unit_price', 'discount'],
            },
        },
        'tax': {'type': 'NUMBER', 'nullable': True},
        'discount': {'type': 'NUMBER', 'nullable': True},
    },
    'required': ['items'],
}


@cache
def _vertex_client() -> tuple[AuthorizedSession, str]:
    """One ADC HTTP session and default GCP project, created on first use and reused."""
    credentials, adc_project = google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
    project = adc_project or getattr(credentials, 'quota_project_id', None) or ''
    return AuthorizedSession(credentials), project


def _vertex_url(project: str, location: str, model: str) -> str:
    host = 'aiplatform.googleapis.com' if location == 'global' else f'{location}-aiplatform.googleapis.com'
    return f'https://{host}/v1/projects/{project}/locations/{location}/publishers/google/models/{model}:generateContent'


def _build_prompt(trip: Trip) -> str:
    units = list(Unit.objects.values_list('code', flat=True))
    existing_rows = [
        {
            'row_id': row.id,
            'item_name': row.item.display_name,
            'quantity': str(row.quantity),
            'unit': row.unit_id,
            'checked': row.checked,
        }
        for row in trip.rows.select_related('item')
    ]
    trip_item_ids = {row.item_id for row in trip.rows.all()}
    master_items = list(
        Item.objects.filter(user_id=trip.user_id).exclude(id__in=trip_item_ids).values_list('display_name', flat=True)
    )
    return (
        'You are reading a grocery store receipt image (often Indonesian, e.g. Superindo, Alfamart, Indomaret, '
        'Hypermart, Grand Lucky, Lotte, etc.). Extract all purchased line items and bill-level tax/discount.\n\n'
        f'Allowed unit codes: {json.dumps(units)}\n'
        f'Existing rows in this trip (PRIORITIZE matching these): {json.dumps(existing_rows)}\n'
        f'Other known master items of this user (reuse exact name if matching): {json.dumps(master_items)}\n\n'
        'Rules:\n'
        '1. For each purchased item on the receipt:\n'
        '   - If it matches an existing row in this trip (even if abbreviated on the receipt), set matched_row_id to '
        'that row_id and item_name to its existing item_name.\n'
        '   - Otherwise set matched_row_id to null. If it matches one of the known master items, use that exact '
        'item_name instead of creating a duplicate.\n'
        '   - Otherwise give a clean, human-readable item_name (expand obvious abbreviations where clear).\n'
        '2. quantity must be > 0 (default 1). unit must be one of the allowed unit codes (default "pcs").\n'
        '3. unit_price is the price per single unit (>= 0). If the receipt only shows a line total and quantity, '
        'compute unit_price = line_total / quantity.\n'
        '4. discount is any line-item discount as a positive number (0 if none).\n'
        '5. tax is bill-level tax added ON TOP of item prices (0 or null if tax is already included in item prices, '
        'such as Indonesian PPN-inclusive receipts, or if no separate tax is added).\n'
        '6. Bill-level discount is any voucher/member/bill-wide discount as a positive number (0 if none).'
    )


def scan_receipt(trip: Trip, image_bytes: bytes, mime_type: str) -> dict:
    """Calls Vertex AI Gemini with the receipt image and trip context, returning the parsed JSON dict."""
    session, adc_project = _vertex_client()
    project = settings.VERTEX_AI_PROJECT or adc_project
    if not project:
        raise ValidationError('Receipt OCR failed: GCP project is not configured.')

    url = _vertex_url(project, settings.VERTEX_AI_LOCATION, settings.VERTEX_AI_MODEL)
    prompt = _build_prompt(trip)
    generation_config = {
        'temperature': 0,
        'responseMimeType': 'application/json',
        'responseSchema': RESPONSE_SCHEMA,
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
    metadata: dict = {'model': settings.VERTEX_AI_MODEL, 'trip_id': trip.id}

    input_bytes = len(json.dumps(payload).encode('utf-8'))
    start = time.monotonic()
    try:
        response = session.post(url, json=payload, timeout=TIMEOUT_SECONDS)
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
            metadata=metadata,
        )
        raise ValidationError('Receipt OCR failed: no answer from Vertex AI, try again.')
    output_bytes = len(response.content) if isinstance(response.content, (bytes, bytearray)) else 0
    try:
        response_json = response.json()
    except ValueError:
        response_json = None
    if isinstance(response_json, dict) and isinstance(usage := response_json.get('usageMetadata'), dict):
        metadata['input_tokens'] = usage.get('promptTokenCount')
        metadata['output_tokens'] = usage.get('candidatesTokenCount')
        metadata['total_tokens'] = usage.get('totalTokenCount')
        if 'thoughtsTokenCount' in usage:
            metadata['thoughts_tokens'] = usage['thoughtsTokenCount']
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
        metadata=metadata,
    )
    if not response.ok:
        try:
            reason = response_json['error']['message']
        except (KeyError, TypeError):
            reason = f'HTTP {response.status_code}'
        raise ValidationError(f'Receipt OCR failed: {reason}')

    try:
        text = response_json['candidates'][0]['content']['parts'][0]['text']
        parsed = json.loads(text)
    except (ValueError, KeyError, IndexError, TypeError):
        raise ValidationError('Receipt OCR failed: unreadable response from Vertex AI.')
    if not isinstance(parsed, dict) or not isinstance(parsed.get('items'), list):
        raise ValidationError('Receipt OCR failed: unreadable response from Vertex AI.')
    return parsed


def _to_decimal(value, places: int) -> Decimal | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        return Decimal(str(value)).quantize(Decimal(10) ** -places, rounding=ROUND_HALF_UP)
    except (InvalidOperation, ValueError):
        return None


@transaction.atomic
def apply_receipt_ocr(trip: Trip, parsed: dict) -> None:
    """
    Applies parsed receipt OCR output to `trip`: updates matched rows or creates new ones (all checked=True,
    from_ocr=True), and updates trip tax and discount when present.
    """
    valid_units = set(Unit.objects.values_list('code', flat=True))
    existing_rows = list(trip.rows.select_related('item'))
    rows_by_id = {row.id: row for row in existing_rows}
    rows_by_item_id = {row.item_id: row for row in existing_rows}
    next_position = trip.rows.aggregate(last=Coalesce(Max('position'), -1))['last'] + 1

    for entry in parsed.get('items') or []:
        if not isinstance(entry, dict):
            continue
        name = collapse_spaces(str(entry.get('item_name') or ''))
        quantity = _to_decimal(entry.get('quantity'), 3)
        unit_price = _to_decimal(entry.get('unit_price'), 2)
        if not name or quantity is None or quantity <= 0 or unit_price is None or unit_price < 0:
            continue

        raw_discount = _to_decimal(entry.get('discount'), 2) or Decimal('0.00')
        discount = max(Decimal('0.00'), min(raw_discount, row_amount(quantity, unit_price)))
        unit_code = entry.get('unit') if entry.get('unit') in valid_units else UnitCode.PCS

        matched_row_id = entry.get('matched_row_id')
        row = (
            rows_by_id.get(matched_row_id)
            if isinstance(matched_row_id, int) and not isinstance(matched_row_id, bool)
            else None
        )
        item = None
        if row is None:
            item, _ = find_or_create(Item, trip.user, name[:200])
            row = rows_by_item_id.get(item.id)

        if row is not None:
            row.quantity = quantity
            row.unit_id = unit_code
            row.unit_price = unit_price
            row.discount = discount
            row.checked = True
            row.from_ocr = True
            row.save()
        else:
            row = TripItem.objects.create(
                trip=trip,
                item=item,
                unit_id=unit_code,
                position=next_position,
                quantity=quantity,
                unit_price=unit_price,
                discount=discount,
                checked=True,
                from_ocr=True,
            )
            rows_by_id[row.id] = row
            rows_by_item_id[item.id] = row
            next_position += 1

    update_fields = []
    tax = _to_decimal(parsed.get('tax'), 2)
    if tax is not None and tax >= 0:
        trip.tax = tax
        update_fields.append('tax')
    discount = _to_decimal(parsed.get('discount'), 2)
    if discount is not None and discount >= 0:
        trip.discount = discount
        update_fields.append('discount')
    if update_fields:
        trip.save(update_fields=[*update_fields, 'updated_at'])
    logger.info(
        'receipt_ocr_applied trip_id=%d items=%d tax=%s discount=%s',
        trip.id,
        len(parsed.get('items') or []),
        trip.tax,
        trip.discount,
    )
