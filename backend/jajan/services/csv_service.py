import csv
import io
import re
from datetime import date
from decimal import Decimal
from typing import Tuple, Dict, Any, Optional

from django.db.models import Sum, Max

from ..models import Board, MOB, Category, Transaction


def import_board_csv(board: Board, file_obj) -> Tuple[Optional[Dict[str, Any]], Optional[Dict[str, Any]], int]:
    """
    Imports transactions from a CSV file into a board across MOBs and categories.
    CSV format: mob_date (optional), trx_date, category, name, amount, note.
    Automatically resolves or creates the MOB for each transaction based on mob_date
    (paired with category), falling back to trx_date if mob_date is omitted.
    Creates categories within each MOB as needed.

    Returns:
        (data_dict, error_dict, status_code)
    """
    if not file_obj:
        return None, {'error': 'No file uploaded under key "file".'}, 400

    try:
        decoded_file = file_obj.read().decode('utf-8-sig')
    except Exception as e:
        return None, {'error': f'Failed to decode file as UTF-8: {str(e)}'}, 400

    reader = csv.reader(io.StringIO(decoded_file))
    header = None
    data_rows = []

    for row_idx, row in enumerate(reader, start=1):
        if not row or not any(field.strip() for field in row):
            continue
        cleaned_row = [field.strip() for field in row]
        if header is None:
            header = cleaned_row
            continue
        data_rows.append((row_idx, cleaned_row))

    if not header:
        return None, {'error': 'CSV file is empty or missing header.'}, 400

    col_map = {}
    for idx, col_name in enumerate(header):
        clean_name = col_name.lower().replace(' ', '_').replace('-', '_')
        if clean_name in ['mob_date', 'mob', 'budget_month', 'budget_date', 'mob_str']:
            col_map['mob_date'] = idx
        elif clean_name in ['trx_date', 'date', 'transaction_date', 'tx_date']:
            col_map['trx_date'] = idx
        elif clean_name in ['category', 'cat', 'category_name']:
            col_map['category'] = idx
        elif clean_name in ['name', 'description', 'title', 'trx_name', 'item']:
            col_map['name'] = idx
        elif clean_name in ['amount', 'nominal', 'total', 'trx_amount']:
            col_map['amount'] = idx
        elif clean_name in ['note', 'notes', 'memo', 'remark', 'remarks', 'description_note']:
            col_map['note'] = idx

    required_cols = ['trx_date', 'category', 'name', 'amount']
    missing_cols = [c for c in required_cols if c not in col_map]
    if missing_cols:
        return None, {
            'error': f"CSV is missing required column(s): {', '.join(missing_cols)}. "
                     f"Found columns: {', '.join(header)}."
        }, 400

    if not data_rows:
        return None, {'error': 'No data rows found in CSV.'}, 400

    errors = []
    parsed_entries = []

    for row_idx, cleaned_row in data_rows:
        def get_val(col_key: str, default: str = '') -> str:
            idx = col_map.get(col_key)
            if idx is not None and idx < len(cleaned_row):
                return cleaned_row[idx]
            return default

        trx_date_str = get_val('trx_date')
        mob_date_str = get_val('mob_date')
        cat_name = get_val('category')
        trx_name = get_val('name')
        trx_amount_str = get_val('amount')
        trx_note = get_val('note')

        if not trx_date_str:
            errors.append(f"Row {row_idx}: 'trx_date' is required.")
            continue
        if not cat_name:
            errors.append(f"Row {row_idx}: 'category' is required.")
            continue
        if not trx_name:
            errors.append(f"Row {row_idx}: 'name' is required.")
            continue

        try:
            trx_date = date.fromisoformat(trx_date_str)
        except ValueError:
            errors.append(f"Row {row_idx}: Invalid date format '{trx_date_str}'. Expected YYYY-MM-DD.")
            continue

        try:
            clean_amount_str = trx_amount_str.replace(',', '').replace('$', '').strip()
            parsed_amount = Decimal(clean_amount_str)
        except Exception:
            errors.append(f"Row {row_idx}: Invalid amount '{trx_amount_str}'.")
            continue

        mob_str = None
        if mob_date_str:
            clean_mob_str = mob_date_str.replace('/', '-')
            if re.match(r'^\d{4}-\d{2}$', clean_mob_str):
                try:
                    y, m = map(int, clean_mob_str.split('-'))
                    if 1 <= m <= 12:
                        mob_str = f"{y:04d}-{m:02d}"
                    else:
                        errors.append(f"Row {row_idx}: Invalid month in mob_date '{mob_date_str}'. Expected YYYY-MM or YYYY-MM-DD.")
                        continue
                except ValueError:
                    errors.append(f"Row {row_idx}: Invalid mob_date format '{mob_date_str}'. Expected YYYY-MM or YYYY-MM-DD.")
                    continue
            elif re.match(r'^\d{4}-\d{2}-\d{2}$', clean_mob_str):
                try:
                    mob_d = date.fromisoformat(clean_mob_str)
                    mob_str = board.get_mob_for_date(mob_d)
                except ValueError:
                    errors.append(f"Row {row_idx}: Invalid mob_date format '{mob_date_str}'. Expected YYYY-MM or YYYY-MM-DD.")
                    continue
            else:
                errors.append(f"Row {row_idx}: Invalid mob_date format '{mob_date_str}'. Expected YYYY-MM or YYYY-MM-DD.")
                continue
        else:
            mob_str = board.get_mob_for_date(trx_date)

        parsed_entries.append({
            'row_idx': row_idx,
            'date': trx_date,
            'mob_str': mob_str,
            'category_name': cat_name,
            'name': trx_name,
            'amount': parsed_amount,
            'note': trx_note,
        })

    if errors:
        return None, {
            'error': f'Import failed with {len(errors)} error(s).',
            'details': errors
        }, 400

    if not parsed_entries:
        return None, {'error': 'No valid transactions found in CSV.'}, 400

    # 1. Resolve / create MOBs
    distinct_mobs = set(e['mob_str'] for e in parsed_entries)
    mob_map = {}
    for m_str in distinct_mobs:
        m_obj, created = MOB.objects.get_or_create(
            board=board,
            mob_str=m_str,
            defaults={
                'income': board.income,
            }
        )
        if created:
            latest_mob = (
                MOB.objects.filter(board=board)
                .exclude(id=m_obj.id)
                .order_by('-mob_str')
                .first()
            )
            if latest_mob and latest_mob.categories.exists():
                for tc in latest_mob.categories.all().order_by('order'):
                    Category.objects.create(
                        mob=m_obj,
                        name=tc.name,
                        order=tc.order,
                        monthly_budget=tc.monthly_budget,
                    )
        mob_map[m_str] = m_obj

    # 2. Resolve / create Categories per MOB
    category_cache = {}  # (mob_id, lower_name) -> Category
    for m_obj in mob_map.values():
        for c in m_obj.categories.all():
            category_cache[(m_obj.id, c.name.strip().lower())] = c

    created_transactions = []
    for entry in parsed_entries:
        m_obj = mob_map[entry['mob_str']]
        cat_key = (m_obj.id, entry['category_name'].strip().lower())
        if cat_key not in category_cache:
            max_order = Category.objects.filter(mob=m_obj).aggregate(Max('order'))['order__max']
            next_order = 0 if max_order is None else max_order + 1
            cat_expenses = sum(abs(e['amount']) for e in parsed_entries if e['mob_str'] == entry['mob_str'] and e['category_name'].strip().lower() == cat_key[1] and e['amount'] < 0)
            cat_budget = max(Decimal('100000.00'), cat_expenses)
            new_cat = Category.objects.create(
                mob=m_obj,
                name=entry['category_name'].strip(),
                order=next_order,
                monthly_budget=cat_budget,
            )
            category_cache[cat_key] = new_cat
            # Ensure MOB income covers category budgets
            total_cats_budget = m_obj.categories.aggregate(total=Sum('monthly_budget'))['total'] or Decimal('0.00')
            if m_obj.income < total_cats_budget:
                m_obj.income = total_cats_budget
                m_obj.save()

        target_cat = category_cache[cat_key]
        created_transactions.append(
            Transaction(
                category=target_cat,
                date=entry['date'],
                name=entry['name'],
                amount=entry['amount'],
                note=entry['note'],
            )
        )

    Transaction.objects.bulk_create(created_transactions)

    return {
        'success': True,
        'count': len(created_transactions),
        'message': f'Successfully imported {len(created_transactions)} transactions.',
    }, None, 201


def export_board_csv(board: Board) -> Tuple[str, str]:
    """
    Exports all transactions for a board across categories and MOBs.
    Returns:
        (csv_content, filename)
    """
    transactions = (
        Transaction.objects.filter(category__mob__board=board)
        .select_related('category__mob')
        .order_by('date', 'created_at', 'id')
    )

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(['mob_date', 'trx_date', 'category', 'name', 'amount', 'note'])

    for tx in transactions:
        if tx.amount == tx.amount.to_integral():
            amt_str = str(int(tx.amount))
        else:
            amt_str = f"{tx.amount:.2f}"
        writer.writerow([
            tx.category.mob.mob_str,
            tx.date.isoformat(),
            tx.category.name,
            tx.name,
            amt_str,
            tx.note or '',
        ])

    safe_name = re.sub(r'[^a-zA-Z0-9_\-]', '_', board.name.strip().lower()) or 'board'
    filename = f"{safe_name}_transactions.csv"
    return output.getvalue(), filename


def import_category_csv(category: Category, file_obj) -> Tuple[Optional[Dict[str, Any]], Optional[Dict[str, Any]], int]:
    """
    Imports transactions from a CSV file directly into a category.
    CSV format: trx_date, name, amount, note

    Returns:
        (data_dict, error_dict, status_code)
    """
    if not file_obj:
        return None, {'error': 'No file uploaded under key "file".'}, 400

    try:
        decoded_file = file_obj.read().decode('utf-8-sig')
    except Exception as e:
        return None, {'error': f'Failed to decode file as UTF-8: {str(e)}'}, 400

    reader = csv.reader(io.StringIO(decoded_file))
    created_transactions = []
    errors = []

    for row_idx, row in enumerate(reader, start=1):
        if not row or not any(field.strip() for field in row):
            continue

        cleaned_row = [field.strip() for field in row]

        # Header detection
        if row_idx == 1:
            first_col = cleaned_row[0].lower()
            if 'date' in first_col or 'trx' in first_col:
                continue

        if len(cleaned_row) < 3:
            errors.append(f"Row {row_idx}: Insufficient columns (expected at least trx_date, name, amount).")
            continue

        trx_date_str = cleaned_row[0]
        trx_name = cleaned_row[1]
        trx_amount_str = cleaned_row[2]
        trx_note = cleaned_row[3] if len(cleaned_row) > 3 else ''

        if not trx_name:
            errors.append(f"Row {row_idx}: 'name' is required.")
            continue

        try:
            trx_date = date.fromisoformat(trx_date_str)
        except ValueError:
            errors.append(f"Row {row_idx}: Invalid date format '{trx_date_str}'. Expected YYYY-MM-DD.")
            continue

        try:
            clean_amount_str = trx_amount_str.replace(',', '').replace('$', '').strip()
            parsed_amount = Decimal(clean_amount_str)
        except Exception:
            errors.append(f"Row {row_idx}: Invalid amount '{trx_amount_str}'.")
            continue

        created_transactions.append(
            Transaction(
                category=category,
                date=trx_date,
                name=trx_name,
                amount=parsed_amount,
                note=trx_note,
            )
        )

    if errors:
        return None, {
            'error': f'Import failed with {len(errors)} error(s).',
            'details': errors
        }, 400

    if not created_transactions:
        return None, {'error': 'No valid transactions found in CSV.'}, 400

    Transaction.objects.bulk_create(created_transactions)

    return {
        'success': True,
        'count': len(created_transactions),
        'message': f'Successfully imported {len(created_transactions)} transactions.',
    }, None, 201
