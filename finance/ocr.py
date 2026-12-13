"""
Transaction OCR for finance boards via Vertex AI (Gemini), called synchronously with ADC (no API key).
Stateless: extracts date, name, signed amount, category and location_name from a receipt, QRIS screenshot,
bank transfer proof or invoice so the app can pre-fill the transaction sheet for review.
"""

import json
import logging
import re
from datetime import date as date_cls
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from xzapp.vertex import generate_json_from_image

from .models import Board, Category
from .services import get_location_suggestions, get_name_suggestions

logger = logging.getLogger(__name__)

_SPACES = re.compile(r'\s+')

RESPONSE_SCHEMA = {
    'type': 'OBJECT',
    'properties': {
        'date': {'type': 'STRING', 'nullable': True},
        'name': {'type': 'STRING', 'nullable': True},
        'amount': {'type': 'NUMBER', 'nullable': True},
        'is_income': {'type': 'BOOLEAN', 'nullable': True},
        'category_id': {'type': 'INTEGER', 'nullable': True},
        'location_name': {'type': 'STRING', 'nullable': True},
    },
}


def _collapse(text: object, max_len: int = 255) -> str | None:
    if not isinstance(text, str):
        return None
    cleaned = _SPACES.sub(' ', text).strip()
    return cleaned[:max_len] if cleaned else None


def _to_decimal(value) -> Decimal | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        return Decimal(str(value)).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    except (InvalidOperation, ValueError):
        return None


def _visible_categories(board: Board, mob: str | None) -> list[Category]:
    categories = list(board.categories.all())
    if mob:
        return [c for c in categories if c.is_visible_in(mob)]
    return [c for c in categories if not c.archived_from]


def _build_prompt(board: Board, categories: list[Category]) -> str:
    cat_list = [
        {'id': c.id, 'name': c.name, 'is_income': c.is_income}
        for c in categories
    ]
    recent_names = [
        {'name': s['name'], 'category_id': s['category']}
        for s in get_name_suggestions(board, limit=50)
    ]
    recent_locations = [s['location_name'] for s in get_location_suggestions(board, limit=30)]
    return (
        'You are reading a financial transaction image (often Indonesian: store/restaurant receipt, QRIS payment '
        'screenshot, bank transfer proof such as BCA/Mandiri/BNI/BRI/Jago/SeaBank, e-wallet such as GoPay/OVO/Dana/'
        'ShopeePay, e-commerce invoice, or utility bill). Extract the transaction fields.\n\n'
        f'Board categories (pick id from this list): {json.dumps(cat_list)}\n'
        f'Past transaction names on this board (reuse exact name & category when clearly matching): '
        f'{json.dumps(recent_names)}\n'
        f'Past locations on this board (reuse exact location_name when clearly matching): '
        f'{json.dumps(recent_locations)}\n\n'
        'Rules:\n'
        '1. date: transaction date in YYYY-MM-DD format if clearly shown, else null.\n'
        '2. name: short, clean transaction name (e.g. merchant, restaurant, payee, or transfer purpose). '
        'Reuse a matching past transaction name when appropriate.\n'
        '3. amount: the final total paid or received as a positive number (> 0), without currency symbols or '
        'thousands separators (e.g. 52500 for Rp 52.500). Set null if unreadable.\n'
        '4. is_income: true if money was received (incoming transfer, salary, refund, cashback), '
        'false if money was spent/sent (purchase, outgoing transfer, bill payment).\n'
        '5. category_id: best matching category id from the board categories above. Use the is_income=true category '
        'when is_income is true; otherwise pick the best spending category. Set null if unsure.\n'
        '6. location_name: merchant/store/branch name if shown on a receipt or payment to a place '
        '(reuse a matching past location when appropriate); null for pure personal bank transfers with no place.'
    )


def scan_transaction_image(board: Board, image_bytes: bytes, mime_type: str, mob: str | None = None) -> dict:
    """Calls Vertex AI Gemini with a transaction image and board context, returning normalized fields."""
    categories = _visible_categories(board, mob)
    parsed = generate_json_from_image(
        logger=logger,
        image_bytes=image_bytes,
        mime_type=mime_type,
        prompt=_build_prompt(board, categories),
        response_schema=RESPONSE_SCHEMA,
        error_prefix='Transaction OCR failed',
        metadata={'board_id': board.id},
    )

    # Validate date
    raw_date = parsed.get('date')
    tx_date = None
    if isinstance(raw_date, str):
        try:
            tx_date = date_cls.fromisoformat(raw_date.strip()).isoformat()
        except ValueError:
            tx_date = None

    name = _collapse(parsed.get('name'))
    location_name = _collapse(parsed.get('location_name'))

    # Validate category against visible board categories
    cats_by_id = {c.id: c for c in categories}
    income_cat = next((c for c in categories if c.is_income), None)
    raw_cat_id = parsed.get('category_id')
    category = (
        cats_by_id.get(raw_cat_id)
        if isinstance(raw_cat_id, int) and not isinstance(raw_cat_id, bool)
        else None
    )

    is_income = parsed.get('is_income') is True
    # Incoming money always belongs to the board's income category (positive rows in spending categories are
    # internal budget allocations, never receipts/transfer proofs)
    if is_income and income_cat is not None:
        category = income_cat

    raw_amount = _to_decimal(parsed.get('amount'))
    amount_str = None
    if raw_amount is not None and raw_amount > 0:
        signed = raw_amount if is_income else -raw_amount
        amount_str = f'{signed:.2f}'

    return {
        'date': tx_date,
        'name': name,
        'amount': amount_str,
        'category': category.id if category is not None else None,
        'location_name': location_name,
    }
