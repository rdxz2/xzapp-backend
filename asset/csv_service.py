import csv
from datetime import datetime
from decimal import Decimal, InvalidOperation
import io
import re

from django.db import transaction
from django.db.models import F
from rest_framework.exceptions import ValidationError

from .models import AssetTransaction, AssetType, Portfolio
from .services import format_unit

CSV_COLUMNS = [
    'date',
    'description',
    'amount',
    'type',
    'ref_code',
    'marketplace',
    'unit',
    'unit_label',
    'price_per_unit',
    'note',
]

COLUMN_ALIASES = {
    'date': 'date',
    'buy date': 'date',
    'buy_date': 'date',
    'trx_date': 'date',
    'description': 'description',
    'name': 'description',
    'asset': 'description',
    'amount': 'amount',
    'type': 'type',
    'asset_type': 'type',
    'bucket': 'type',
    'ref_code': 'ref_code',
    'id': 'ref_code',
    'lot': 'ref_code',
    'code': 'ref_code',
    'marketplace': 'marketplace',
    'platform': 'marketplace',
    'unit': 'unit',
    'units': 'unit',
    'qty': 'unit',
    'unit_label': 'unit_label',
    'price_per_unit': 'price_per_unit',
    'price/ unit': 'price_per_unit',
    'price/unit': 'price_per_unit',
    'price': 'price_per_unit',
    'note': 'note',
    'notes': 'note',
}

INLINE_UNIT_RE = re.compile(r'^([+-]?[\d,.]+)\s+([^\d\s].*)$')
DATE_FORMATS = ('%Y-%m-%d', '%Y/%m/%d', '%d %B %Y', '%d %b %Y', '%d-%m-%Y', '%d/%m/%Y')


def _parse_date(raw: str):
    text = raw.strip()
    if not text:
        return None
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    raise ValueError(f'Invalid date "{text}" (expected YYYY-MM-DD or DD Month YYYY).')


def _parse_decimal(raw: str, max_decimals: int, label: str) -> Decimal | None:
    text = raw.strip().replace(',', '').replace('$', '').replace('IDR', '').strip()
    if not text:
        return None
    try:
        value = Decimal(text)
    except InvalidOperation:
        raise ValueError(f'Invalid {label} "{raw.strip()}".')
    if not value.is_finite():
        raise ValueError(f'Invalid {label} "{raw.strip()}".')
    if value.as_tuple().exponent < -max_decimals:
        raise ValueError(f'{label} "{raw.strip()}" has more than {max_decimals} decimal places.')
    return value


def _parse_unit_and_label(raw_unit: str, raw_label: str) -> tuple[Decimal | None, str]:
    unit_text = raw_unit.strip()
    label = raw_label.strip()
    if not unit_text:
        return None, label
    match = INLINE_UNIT_RE.match(unit_text)
    if match:
        unit_text = match.group(1)
        if not label:
            label = match.group(2).strip()
    return _parse_decimal(unit_text, 8, 'unit'), label


def import_portfolio_csv(portfolio: Portfolio, file_obj) -> int:
    """
    Imports rows from a UTF-8 CSV (BOM allowed) into `portfolio`. All or nothing: every invalid row is reported at
    once. Missing `AssetType`s are created case-insensitively at the end of position order.
    """
    try:
        text = file_obj.read().decode('utf-8-sig')
    except UnicodeDecodeError:
        raise ValidationError('CSV file must be UTF-8 encoded.')

    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise ValidationError('CSV file is empty or missing a header row.')

    header_map: dict[str, str] = {}
    for raw_col in reader.fieldnames:
        canonical = COLUMN_ALIASES.get(raw_col.strip().lower())
        if canonical and canonical not in header_map:
            header_map[canonical] = raw_col

    missing = [col for col in ('description', 'amount', 'type') if col not in header_map]
    if missing:
        raise ValidationError(f'Missing required CSV columns: {", ".join(missing)}.')

    parsed_rows = []
    errors = []

    for row_num, raw_row in enumerate(reader, start=2):
        # Skip completely blank lines
        if not any((v or '').strip() for v in raw_row.values()):
            continue
        get = lambda col: (raw_row.get(header_map[col]) or '') if col in header_map else ''

        row_errors = []
        try:
            date_val = _parse_date(get('date'))
        except ValueError as e:
            row_errors.append(str(e))
            date_val = None

        description = get('description').strip()
        if not description:
            row_errors.append('Description is required.')

        type_name = get('type').strip()
        if not type_name:
            row_errors.append('Type is required.')

        try:
            amount = _parse_decimal(get('amount'), 2, 'amount')
            if amount is None or amount == 0:
                row_errors.append('Amount is required and must be non-zero.')
        except ValueError as e:
            row_errors.append(str(e))
            amount = None

        try:
            unit, unit_label = _parse_unit_and_label(get('unit'), get('unit_label'))
        except ValueError as e:
            row_errors.append(str(e))
            unit, unit_label = None, ''

        try:
            price_per_unit = _parse_decimal(get('price_per_unit'), 2, 'price_per_unit')
            if price_per_unit is not None and price_per_unit < 0:
                row_errors.append('Price per unit cannot be negative.')
        except ValueError as e:
            row_errors.append(str(e))
            price_per_unit = None

        if row_errors:
            errors.append(f'Row {row_num}: {" ".join(row_errors)}')
            continue

        parsed_rows.append({
            'date': date_val,
            'description': description,
            'amount': amount,
            'type_name': type_name,
            'ref_code': get('ref_code').strip().upper(),
            'marketplace': get('marketplace').strip(),
            'unit': unit,
            'unit_label': unit_label,
            'price_per_unit': price_per_unit,
            'note': get('note').strip(),
        })

    if errors:
        raise ValidationError({'detail': '\n'.join(errors), 'errors': errors})
    if not parsed_rows:
        raise ValidationError('CSV file has no data rows.')

    with transaction.atomic():
        existing_types = {t.name.strip().lower(): t for t in portfolio.types.all()}
        next_pos = max((t.position for t in existing_types.values()), default=-1) + 1

        to_create = []
        for row in parsed_rows:
            type_key = row['type_name'].lower()
            asset_type = existing_types.get(type_key)
            if asset_type is None:
                asset_type = AssetType.objects.create(
                    portfolio=portfolio,
                    name=row['type_name'],
                    position=next_pos,
                )
                next_pos += 1
                existing_types[type_key] = asset_type

            to_create.append(AssetTransaction(
                portfolio=portfolio,
                asset_type=asset_type,
                date=row['date'],
                description=row['description'],
                amount=row['amount'],
                ref_code=row['ref_code'],
                marketplace=row['marketplace'],
                unit=row['unit'],
                unit_label=row['unit_label'],
                price_per_unit=row['price_per_unit'],
                note=row['note'],
            ))
        AssetTransaction.objects.bulk_create(to_create)

    return len(to_create)


def _format_csv_amount(value: Decimal | None) -> str:
    if value is None:
        return ''
    if value == value.to_integral_value():
        return str(value.to_integral_value())
    return f'{value:.2f}'


def export_portfolio_csv(portfolio: Portfolio) -> tuple[str, str]:
    """Exports every transaction of `portfolio` in chronological order; round-trips through import."""
    txns = portfolio.transactions.select_related('asset_type').order_by(F('date').asc(nulls_last=True), 'id')
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator='\n')
    writer.writerow(CSV_COLUMNS)
    for txn in txns:
        writer.writerow([
            txn.date.isoformat() if txn.date else '',
            txn.description,
            _format_csv_amount(txn.amount),
            txn.asset_type.name,
            txn.ref_code,
            txn.marketplace,
            format_unit(txn.unit) or '',
            txn.unit_label,
            _format_csv_amount(txn.price_per_unit),
            txn.note,
        ])
    slug = re.sub(r'[^a-z0-9_-]', '_', portfolio.name.strip().lower()) or 'asset'
    return buf.getvalue(), f'{slug}_assets.csv'
