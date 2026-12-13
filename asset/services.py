from collections import defaultdict
from decimal import Decimal
import re

from django.db import transaction
from rest_framework.exceptions import ValidationError

from .models import DEFAULT_ASSET_TYPES, AssetTransaction, AssetType, Portfolio

REF_PREFIX_RE = re.compile(r'^[A-Z][A-Z0-9_-]{0,9}$')
REF_CODE_PARTS_RE = re.compile(r'^([A-Z][A-Z0-9_-]*?)(\d+)$')


def format_decimal_2(value: Decimal) -> str:
    """Formats a currency Decimal with 2 decimals, avoiding '-0.00'."""
    if value == 0:
        return '0.00'
    return f'{value:.2f}'


def format_unit(value: Decimal | None) -> str | None:
    """Formats a high-precision unit Decimal with trailing zeros stripped (up to 8 decimals)."""
    if value is None:
        return None
    if value == 0:
        return '0'
    return format(value.normalize(), 'f')


def create_portfolio_with_defaults(user, name: str) -> Portfolio:
    """Creates a portfolio and seeds its default asset types in one transaction."""
    with transaction.atomic():
        portfolio = Portfolio.objects.create(user=user, name=name)
        AssetType.objects.bulk_create([
            AssetType(portfolio=portfolio, name=type_name, position=idx)
            for idx, type_name in enumerate(DEFAULT_ASSET_TYPES)
        ])
    return portfolio


def normalize_ref_prefix(raw: str) -> str:
    """Validates and normalizes a lot prefix (e.g. 'gld' -> 'GLD', no trailing digits)."""
    prefix = raw.strip().upper()
    if not REF_PREFIX_RE.match(prefix) or prefix[-1].isdigit():
        raise ValidationError('Reference prefix must start with a letter, not end with a digit, and be at most 10 characters.')
    return prefix


def next_ref_code(portfolio: Portfolio, raw_prefix: str) -> str:
    """
    Computes the next 5-digit zero-padded lot code for `prefix` in `portfolio` (e.g. GLD00001).
    Must be called inside a transaction when allocating for a write.
    """
    prefix = normalize_ref_prefix(raw_prefix)
    pattern = re.compile(rf'^{re.escape(prefix)}(\d+)$')
    existing = portfolio.transactions.select_for_update().exclude(ref_code='').values_list('ref_code', flat=True)
    max_num = 0
    for code in existing:
        match = pattern.match(code.upper())
        if match:
            max_num = max(max_num, int(match.group(1)))
    return f'{prefix}{max_num + 1:05d}'


def get_portfolio_data(portfolio: Portfolio, transaction_serializer_class) -> dict:
    """
    Returns the full portfolio view in one payload: total, per-type totals, grouped holdings (with per-lot balances),
    and all transactions (newest first, with photos prefetched).
    """
    types = list(portfolio.types.all())
    txns = list(portfolio.transactions.select_related('asset_type').prefetch_related('photos'))

    total = Decimal('0')
    type_totals: dict[int, Decimal] = defaultdict(Decimal)
    type_counts: dict[int, int] = defaultdict(int)

    # Holdings grouped case-insensitively by description; txns are newest first, so first seen keeps latest spelling
    holdings_map: dict[str, dict] = {}
    lot_map: dict[str, dict[str, dict]] = defaultdict(dict)

    for txn in txns:
        total += txn.amount
        type_totals[txn.asset_type_id] += txn.amount
        type_counts[txn.asset_type_id] += 1

        key = txn.description.strip().lower()
        holding = holdings_map.get(key)
        if holding is None:
            holding = {
                'description': txn.description,
                'amount': Decimal('0'),
                'unit': Decimal('0'),
                'has_unit': False,
                'unit_label': txn.unit_label,
                'asset_type_id': txn.asset_type_id,
                'asset_type_name': txn.asset_type.name,
                'marketplace': txn.marketplace,
                'transaction_count': 0,
            }
            holdings_map[key] = holding
        holding['amount'] += txn.amount
        holding['transaction_count'] += 1
        if txn.unit is not None:
            holding['unit'] += txn.unit
            holding['has_unit'] = True
        if not holding['unit_label'] and txn.unit_label:
            holding['unit_label'] = txn.unit_label
        if not holding['marketplace'] and txn.marketplace:
            holding['marketplace'] = txn.marketplace

        if txn.ref_code:
            lot = lot_map[key].get(txn.ref_code)
            if lot is None:
                lot = {
                    'ref_code': txn.ref_code,
                    'amount': Decimal('0'),
                    'unit': Decimal('0'),
                    'has_unit': False,
                    'unit_label': txn.unit_label,
                }
                lot_map[key][txn.ref_code] = lot
            lot['amount'] += txn.amount
            if txn.unit is not None:
                lot['unit'] += txn.unit
                lot['has_unit'] = True
            if not lot['unit_label'] and txn.unit_label:
                lot['unit_label'] = txn.unit_label

    by_type = [
        {
            'id': t.id,
            'name': t.name,
            'position': t.position,
            'amount': format_decimal_2(type_totals[t.id]),
            'transaction_count': type_counts[t.id],
        }
        for t in types
    ]

    holdings = []
    for key, h in holdings_map.items():
        lots = sorted(lot_map[key].values(), key=lambda l: (l['amount'] == 0, l['ref_code']))
        holdings.append({
            'description': h['description'],
            'amount': format_decimal_2(h['amount']),
            'unit': format_unit(h['unit']) if h['has_unit'] else None,
            'unit_label': h['unit_label'],
            'asset_type_id': h['asset_type_id'],
            'asset_type_name': h['asset_type_name'],
            'marketplace': h['marketplace'],
            'transaction_count': h['transaction_count'],
            'lots': [
                {
                    'ref_code': l['ref_code'],
                    'amount': format_decimal_2(l['amount']),
                    'unit': format_unit(l['unit']) if l['has_unit'] else None,
                    'unit_label': l['unit_label'],
                }
                for l in lots
            ],
        })
    # Non-zero holdings first, largest absolute balance first, then alphabetical
    holdings.sort(key=lambda h: (Decimal(h['amount']) == 0, -abs(Decimal(h['amount'])), h['description'].lower()))

    return {
        'portfolio': {'id': portfolio.id, 'name': portfolio.name},
        'total': format_decimal_2(total),
        'by_type': by_type,
        'holdings': holdings,
        'transactions': transaction_serializer_class(txns, many=True).data,
    }


def get_portfolio_suggestions(portfolio: Portfolio) -> dict:
    """
    Autocomplete suggestions for a portfolio: past descriptions (with latest type/marketplace/unit_label/prefix),
    marketplaces, unit labels, known prefixes with their next auto-increment code, and open lots (net amount != 0).
    """
    txns = list(portfolio.transactions.select_related('asset_type'))

    descriptions: dict[str, dict] = {}
    marketplaces: dict[str, str] = {}
    unit_labels: dict[str, str] = {}
    prefix_max: dict[str, int] = defaultdict(int)
    lots: dict[str, dict] = {}

    for txn in txns:
        desc_key = txn.description.strip().lower()
        ref_prefix = ''
        if txn.ref_code:
            match = REF_CODE_PARTS_RE.match(txn.ref_code.upper())
            if match:
                ref_prefix = match.group(1)
                prefix_max[ref_prefix] = max(prefix_max[ref_prefix], int(match.group(2)))

            lot = lots.get(txn.ref_code)
            if lot is None:
                lot = {
                    'ref_code': txn.ref_code,
                    'description': txn.description,
                    'asset_type_id': txn.asset_type_id,
                    'marketplace': txn.marketplace,
                    'amount': Decimal('0'),
                    'unit': Decimal('0'),
                    'has_unit': False,
                    'unit_label': txn.unit_label,
                }
                lots[txn.ref_code] = lot
            lot['amount'] += txn.amount
            if txn.unit is not None:
                lot['unit'] += txn.unit
                lot['has_unit'] = True
            if not lot['unit_label'] and txn.unit_label:
                lot['unit_label'] = txn.unit_label
            if not lot['marketplace'] and txn.marketplace:
                lot['marketplace'] = txn.marketplace

        if desc_key not in descriptions:
            descriptions[desc_key] = {
                'description': txn.description,
                'asset_type_id': txn.asset_type_id,
                'marketplace': txn.marketplace,
                'unit_label': txn.unit_label,
                'ref_prefix': ref_prefix,
            }
        else:
            d = descriptions[desc_key]
            if not d['marketplace'] and txn.marketplace:
                d['marketplace'] = txn.marketplace
            if not d['unit_label'] and txn.unit_label:
                d['unit_label'] = txn.unit_label
            if not d['ref_prefix'] and ref_prefix:
                d['ref_prefix'] = ref_prefix

        if txn.marketplace:
            marketplaces.setdefault(txn.marketplace.strip().lower(), txn.marketplace)
        if txn.unit_label:
            unit_labels.setdefault(txn.unit_label.strip().lower(), txn.unit_label)

    prefixes = [
        {'prefix': p, 'next_code': f'{p}{num + 1:05d}'}
        for p, num in sorted(prefix_max.items())
    ]

    open_lots = [
        {
            'ref_code': l['ref_code'],
            'description': l['description'],
            'asset_type_id': l['asset_type_id'],
            'marketplace': l['marketplace'],
            'amount': format_decimal_2(l['amount']),
            'unit': format_unit(l['unit']) if l['has_unit'] else None,
            'unit_label': l['unit_label'],
        }
        for l in sorted(lots.values(), key=lambda x: x['ref_code'])
        if l['amount'] != 0
    ]

    return {
        'descriptions': list(descriptions.values()),
        'marketplaces': list(marketplaces.values()),
        'unit_labels': list(unit_labels.values()),
        'prefixes': prefixes,
        'open_lots': open_lots,
    }
