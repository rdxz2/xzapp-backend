import csv
import io
import re
from datetime import date
from decimal import Decimal
from typing import Optional, Tuple

from django.db import transaction as db_transaction
from django.db.models import Max
from rest_framework.exceptions import ValidationError

from ..models import Board, Category, Transaction
from .mob_service import get_or_create_mob

# Columns of an exported board CSV, also the columns an import reads (`mob_date` and `is_paid` are optional)
CSV_COLUMNS = ['mob_date', 'trx_date', 'category', 'name', 'amount', 'note', 'is_paid']
REQUIRED_COLUMNS = ['trx_date', 'category', 'name', 'amount']

# Header names accepted for each column (lowercase, spaces and dashes as '_')
COLUMN_ALIASES = {
    **dict.fromkeys(['mob_date', 'mob', 'budget_month', 'budget_date', 'mob_str'], 'mob_date'),
    **dict.fromkeys(['trx_date', 'date', 'transaction_date', 'tx_date'], 'trx_date'),
    **dict.fromkeys(['category', 'cat', 'category_name'], 'category'),
    **dict.fromkeys(['name', 'description', 'title', 'trx_name', 'item'], 'name'),
    **dict.fromkeys(['amount', 'nominal', 'total', 'trx_amount'], 'amount'),
    **dict.fromkeys(['note', 'notes', 'memo', 'remark', 'remarks', 'description_note'], 'note'),
    **dict.fromkeys(['is_paid', 'paid', 'status'], 'is_paid'),
}
PAID_VALUES = {'': True, 'true': True, '1': True, 'yes': True, 'y': True, 'paid': True,
               'false': False, '0': False, 'no': False, 'n': False, 'unpaid': False}
AMOUNT = re.compile(r'[+-]?(\d*)\.?(\d{0,2})')  # up to 2 decimals; '12.' and '.5' are numbers too
MONTH = re.compile(r'\d{4}-(0[1-9]|1[0-2])')


def _iso_day(text: str) -> Optional[date]:
    """The date of a 'YYYY-MM-DD' text when it is a real calendar day, else None."""
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', text):
        return None
    try:
        return date.fromisoformat(text)
    except ValueError:  # e.g. 2026-02-30
        return None


def _refuse(errors: list[str]):
    """Refuses the whole file: `detail` lists every invalid row, one per line (`errors` holds the same lines)."""
    detail = errors[0] if len(errors) == 1 else f'Import failed with {len(errors)} errors:\n' + '\n'.join(errors)
    raise ValidationError({'detail': detail, 'errors': errors})


def _parse_rows(text: str) -> list[dict]:
    """
    Transactions of a board CSV file: columns matched by header name (any order, aliases above), `trx_date`,
    `category`, `name` and `amount` required. A row goes to its `mob_date` month ('YYYY-MM' or a day), else to
    the month of its `trx_date`. Empty `is_paid` means paid. Every invalid row is reported at once.
    """
    records = [
        (row_number, [field.strip() for field in record])
        for row_number, record in enumerate(csv.reader(io.StringIO(text)), start=1)
        if any(field.strip() for field in record)
    ]
    if not records:
        _refuse(['The CSV file is empty or has no header.'])

    header = records[0][1]
    columns = {}
    for idx, name in enumerate(header):
        column = COLUMN_ALIASES.get(re.sub('[ -]', '_', name.lower()))
        if column:
            columns[column] = idx
    missing = [c for c in REQUIRED_COLUMNS if c not in columns]
    if missing:
        _refuse([f"The CSV is missing column(s): {', '.join(missing)}. Found columns: {', '.join(header)}."])
    if len(records) == 1:
        _refuse(['The CSV has no data rows.'])

    rows, errors = [], []
    for row_number, fields in records[1:]:
        value = {column: fields[idx] if idx < len(fields) else '' for column, idx in columns.items()}
        date_text, category, name = value['trx_date'], value['category'], value['name']
        amount_text = value['amount'].replace('$', '').replace(',', '').strip()
        mob_text = value.get('mob_date', '').replace('/', '-')
        paid_text = value.get('is_paid', '').lower()

        if not (date_text and category and name):
            errors.append(f'Row {row_number}: trx_date, category and name are required.')
            continue
        trx_date = _iso_day(date_text)
        if not trx_date:
            errors.append(f'Row {row_number}: invalid date "{date_text}", expected YYYY-MM-DD.')
            continue
        amount_match = AMOUNT.fullmatch(amount_text)
        if not amount_match or not any(amount_match.groups()):
            errors.append(
                f'Row {row_number}: invalid amount "{value["amount"]}", expected a number with at most 2 decimals.'
            )
            continue
        if paid_text not in PAID_VALUES:
            errors.append(f'Row {row_number}: invalid is_paid "{paid_text}", expected true or false.')
            continue
        if not mob_text:
            mob_str = trx_date.strftime('%Y-%m')
        elif MONTH.fullmatch(mob_text):
            mob_str = mob_text
        elif mob_day := _iso_day(mob_text):
            mob_str = mob_day.strftime('%Y-%m')
        else:
            errors.append(
                f'Row {row_number}: invalid mob_date "{value["mob_date"]}", expected YYYY-MM or YYYY-MM-DD.'
            )
            continue
        rows.append({
            'row': row_number,
            'mob_str': mob_str,
            'date': trx_date,
            'category': category,
            'name': name,
            'amount': Decimal(amount_text),
            'note': value.get('note', ''),
            'is_paid': PAID_VALUES[paid_text],
        })
    if errors:
        _refuse(errors)
    return rows


def import_board_csv(board: Board, file_obj) -> int:
    """
    Adds the rows of a board CSV file (see `_parse_rows`), all or nothing, and returns how many. Categories are
    matched by name (case-insensitive) and created when missing (random pool color, last in board order): rollover
    when the file has positive rows (allocations) for them, else flow. Positive rows for an existing flow category
    refuse the file. Months created here do not copy the plan forward. Amount 0 is accepted.
    """
    try:
        text = file_obj.read().decode('utf-8-sig')
    except UnicodeDecodeError as exc:
        raise ValidationError('The file is not a UTF-8 text (CSV) file.') from exc
    rows = _parse_rows(text)

    categories = {c.name.lower(): c for c in board.categories.all()}
    flow_errors = [
        f'Row {row["row"]}: "{category.name}" is a flow category and takes no allocations (positive amounts).'
        for row in rows
        if row['amount'] > 0 and (category := categories.get(row['category'].lower())) and category.is_flow
    ]
    if flow_errors:
        _refuse(flow_errors)

    allocated = {row['category'].lower() for row in rows if row['amount'] > 0}
    with db_transaction.atomic():
        max_order = board.categories.aggregate(Max('order'))['order__max']
        next_order = 0 if max_order is None else max_order + 1
        mobs = {}
        for row in rows:
            key = row['category'].lower()
            if key not in categories:
                categories[key] = Category.objects.create(
                    board=board,
                    name=row['category'],
                    order=next_order,
                    budget_mode=Category.ROLLOVER if key in allocated else Category.FLOW,
                )
                next_order += 1
            if row['mob_str'] not in mobs:
                mobs[row['mob_str']] = get_or_create_mob(board, row['mob_str'], copy_plan=False)[0]
        Transaction.objects.bulk_create([
            Transaction(
                category=categories[row['category'].lower()],
                mob=mobs[row['mob_str']],
                date=row['date'],
                name=row['name'],
                amount=row['amount'],
                is_paid=row['is_paid'],
                note=row['note'],
            )
            for row in rows
        ])
    return len(rows)


def export_board_csv(board: Board) -> Tuple[str, str]:
    """
    Every transaction of the board in date order, in the columns an import reads (`CSV_COLUMNS`); amounts without
    thousands separators, decimals only when there are some.
    Returns:
        (csv_content, filename)
    """
    transactions = (
        Transaction.objects.filter(mob__board=board)
        .select_related('category', 'mob')
        .order_by('date', 'created_at', 'id')
    )

    output = io.StringIO()
    writer = csv.writer(output, lineterminator='\n')
    writer.writerow(CSV_COLUMNS)
    for tx in transactions:
        writer.writerow([
            tx.mob.mob_str,
            tx.date.isoformat(),
            tx.category.name,
            tx.name,
            str(int(tx.amount)) if tx.amount == tx.amount.to_integral() else f'{tx.amount:.2f}',
            tx.note,
            'true' if tx.is_paid else 'false',
        ])

    safe_name = re.sub(r'[^a-zA-Z0-9_\-]', '_', board.name.strip().lower()) or 'board'
    return output.getvalue(), f'{safe_name}_transactions.csv'
