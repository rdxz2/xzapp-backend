import csv
import io
from datetime import date, timedelta
from decimal import Decimal
from django.db.models import Sum, Max
from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.response import Response

from .models import Board, Category, Transaction
from .serializers import BoardSerializer, CategorySerializer, TransactionSerializer


class BoardViewSet(viewsets.ModelViewSet):
    queryset = Board.objects.all().prefetch_related('categories')
    serializer_class = BoardSerializer

    @action(detail=True, methods=['get'])
    def mob_data(self, request, pk=None):
        """
        Retrieves all data for a specific MOB (Month-Of-Book), e.g. ?mob=2026-10.
        Returns:
        - board info (name, reset_day, etc.)
        - date_range (start_date, end_date, dates list)
        - categories with:
            - sum
            - transactions grouped or ordered
        - stats:
            - starting_balance (chained from previous MOBs or initial)
            - total_income
            - total_expenses
            - net_change
            - ending_balance
            - remaining_percentage
        """
        board = self.get_object()
        mob = request.query_params.get('mob')
        if not mob:
            today = date.today()
            mob = today.strftime('%Y-%m')

        try:
            start_date, end_date = board.get_period_for_mob(mob)
        except Exception as e:
            return Response({'error': f'Invalid MOB format: {str(e)}'}, status=status.HTTP_400_BAD_REQUEST)

        # Generate list of all date strings in this period [start_date, end_date]
        dates = []
        curr = start_date
        while curr <= end_date:
            dates.append(curr.isoformat())
            curr += timedelta(days=1)

        # Transactions prior to start_date for this board (to calculate ledger chaining)
        prior_transactions_sum = Transaction.objects.filter(
            category__board=board,
            date__lt=start_date
        ).aggregate(total=Sum('amount'))['total'] or Decimal('0.00')

        starting_balance = board.initial_starting_balance + prior_transactions_sum

        # Categories & current period transactions
        categories_data = []
        mob_income = Decimal('0.00')
        mob_expenses = Decimal('0.00')

        for category in board.categories.all():
            txs = category.transactions.filter(
                date__gte=start_date,
                date__lte=end_date
            ).order_by('date', 'created_at', 'id')

            tx_serializer = TransactionSerializer(txs, many=True)
            cat_sum = txs.aggregate(total=Sum('amount'))['total'] or Decimal('0.00')

            categories_data.append({
                'id': category.id,
                'name': category.name,
                'category_type': category.category_type,
                'order': category.order,
                'total': cat_sum,
                'transactions': tx_serializer.data,
            })

        period_txs = Transaction.objects.filter(
            category__board=board,
            date__gte=start_date,
            date__lte=end_date
        )
        mob_income = period_txs.filter(amount__gt=0).aggregate(total=Sum('amount'))['total'] or Decimal('0.00')
        mob_expenses = period_txs.filter(amount__lt=0).aggregate(total=Sum('amount'))['total'] or Decimal('0.00')

        net_change = mob_income + mob_expenses  # since mob_expenses is negative
        ending_balance = starting_balance + net_change

        # Remaining percentage calculation:
        # Total available funds in this MOB = starting_balance + mob_income
        total_funds = starting_balance + mob_income
        if total_funds > Decimal('0.00'):
            remaining_pct = (ending_balance / total_funds) * Decimal('100.00')
        else:
            remaining_pct = Decimal('0.00')

        return Response({
            'board': BoardSerializer(board).data,
            'mob': mob,
            'period': {
                'start_date': start_date.isoformat(),
                'end_date': end_date.isoformat(),
                'dates': dates,
            },
            'categories': categories_data,
            'stats': {
                'starting_balance': starting_balance,
                'total_income': mob_income,
                'total_expenses': mob_expenses,
                'net_change': net_change,
                'ending_balance': ending_balance,
                'remaining_percentage': round(float(remaining_pct), 2),
            }
        })

    @action(detail=True, methods=['post'])
    def import_csv(self, request, pk=None):
        """
        Imports transactions from a CSV file into this board across categories.
        CSV format: trx_date, category, name, amount, note
        Supports negative and positive amounts regardless of category defaults.
        Auto-creates missing categories on the board after extracting distinct category names.
        """
        board = self.get_object()
        file_obj = request.FILES.get('file')
        if not file_obj:
            return Response({'error': 'No file uploaded under key "file".'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            decoded_file = file_obj.read().decode('utf-8-sig')
        except Exception as e:
            return Response({'error': f'Failed to decode file as UTF-8: {str(e)}'}, status=status.HTTP_400_BAD_REQUEST)

        reader = csv.reader(io.StringIO(decoded_file))
        header = None
        data_rows = []

        for row_idx, row in enumerate(reader, start=1):
            if not row or not any(field.strip() for field in row):
                continue

            cleaned_row = [field.strip() for field in row]

            if header is None:
                # First non-empty row is treated as header
                header = cleaned_row
                continue

            data_rows.append((row_idx, cleaned_row))

        if not header:
            return Response({'error': 'CSV file is empty or missing header.'}, status=status.HTTP_400_BAD_REQUEST)

        # Normalize header column names
        col_map = {}
        for idx, col_name in enumerate(header):
            clean_name = col_name.lower().replace(' ', '_').replace('-', '_')
            if clean_name in ['trx_date', 'date', 'transaction_date', 'tx_date']:
                col_map['trx_date'] = idx
            elif clean_name in ['category', 'cat', 'category_name']:
                col_map['category'] = idx
            elif clean_name in ['name', 'description', 'title', 'trx_name', 'item']:
                col_map['name'] = idx
            elif clean_name in ['amount', 'nominal', 'total', 'trx_amount']:
                col_map['amount'] = idx
            elif clean_name in ['note', 'notes', 'memo', 'remark', 'remarks', 'description_note']:
                col_map['note'] = idx

        # Verify required columns exist
        required_cols = ['trx_date', 'category', 'name', 'amount']
        missing_cols = [c for c in required_cols if c not in col_map]
        if missing_cols:
            return Response({
                'error': f"CSV is missing required column(s): {', '.join(missing_cols)}. "
                         f"Found columns: {', '.join(header)}."
            }, status=status.HTTP_400_BAD_REQUEST)

        if not data_rows:
            return Response({'error': 'No data rows found in CSV.'}, status=status.HTTP_400_BAD_REQUEST)

        errors = []
        parsed_entries = []

        for row_idx, cleaned_row in data_rows:
            def get_val(col_key: str, default: str = '') -> str:
                idx = col_map.get(col_key)
                if idx is not None and idx < len(cleaned_row):
                    return cleaned_row[idx]
                return default

            trx_date_str = get_val('trx_date')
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

            # Parse date
            try:
                trx_date = date.fromisoformat(trx_date_str)
            except ValueError:
                errors.append(f"Row {row_idx}: Invalid date format '{trx_date_str}'. Expected YYYY-MM-DD.")
                continue

            # Parse amount: preserve sign (negative or positive)
            try:
                clean_amount_str = trx_amount_str.replace(',', '').replace('$', '').strip()
                parsed_amount = Decimal(clean_amount_str)
            except Exception:
                errors.append(f"Row {row_idx}: Invalid amount '{trx_amount_str}'.")
                continue

            parsed_entries.append({
                'row_idx': row_idx,
                'date': trx_date,
                'category_name': cat_name,
                'name': trx_name,
                'amount': parsed_amount,
                'note': trx_note,
            })

        if errors:
            return Response({
                'error': f'Import failed with {len(errors)} error(s).',
                'details': errors
            }, status=status.HTTP_400_BAD_REQUEST)

        if not parsed_entries:
            return Response({'error': 'No valid transactions found in CSV.'}, status=status.HTTP_400_BAD_REQUEST)

        # 1. Distinct categories from the CSV rows
        distinct_cat_names = []
        for entry in parsed_entries:
            c_name = entry['category_name']
            if c_name not in distinct_cat_names:
                distinct_cat_names.append(c_name)

        # 2. Fetch existing categories on this board
        existing_categories = {c.name.strip().lower(): c for c in Category.objects.filter(board=board)}
        
        # Determine highest order so far for appending new categories
        max_order = Category.objects.filter(board=board).aggregate(Max('order'))['order__max']
        next_order = 0 if max_order is None else max_order + 1

        category_map = {}
        for c_name in distinct_cat_names:
            key = c_name.strip().lower()
            if key in existing_categories:
                category_map[key] = existing_categories[key]
            else:
                new_cat = Category.objects.create(
                    board=board,
                    name=c_name,
                    category_type=Category.CategoryType.EXPENSE,
                    order=next_order,
                )
                next_order += 1
                category_map[key] = new_cat
                existing_categories[key] = new_cat

        # 3. Create transactions
        created_transactions = [
            Transaction(
                category=category_map[entry['category_name'].strip().lower()],
                date=entry['date'],
                name=entry['name'],
                amount=entry['amount'],
                note=entry['note'],
            )
            for entry in parsed_entries
        ]

        Transaction.objects.bulk_create(created_transactions)

        return Response({
            'success': True,
            'count': len(created_transactions),
            'message': f'Successfully imported {len(created_transactions)} transactions.',
        }, status=status.HTTP_201_CREATED)


class CategoryViewSet(viewsets.ModelViewSet):
    queryset = Category.objects.all()
    serializer_class = CategorySerializer

    @action(detail=True, methods=['post'])
    def import_csv(self, request, pk=None):
        """
        Imports transactions from a CSV file into this category.
        CSV format: trx_date, name, amount, note
        """
        category = self.get_object()
        file_obj = request.FILES.get('file')
        if not file_obj:
            return Response({'error': 'No file uploaded under key "file".'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            decoded_file = file_obj.read().decode('utf-8-sig')
        except Exception as e:
            return Response({'error': f'Failed to decode file as UTF-8: {str(e)}'}, status=status.HTTP_400_BAD_REQUEST)

        reader = csv.reader(io.StringIO(decoded_file))
        created_transactions = []
        errors = []

        is_expense = category.category_type == Category.CategoryType.EXPENSE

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

            # Parse date
            try:
                trx_date = date.fromisoformat(trx_date_str)
            except ValueError:
                errors.append(f"Row {row_idx}: Invalid date format '{trx_date_str}'. Expected YYYY-MM-DD.")
                continue

            # Parse amount
            try:
                # Remove currency symbols or commas if present
                clean_amount_str = trx_amount_str.replace(',', '').replace('$', '').strip()
                parsed_amount = abs(Decimal(clean_amount_str))
                if is_expense:
                    final_amount = -parsed_amount
                else:
                    final_amount = parsed_amount
            except Exception:
                errors.append(f"Row {row_idx}: Invalid amount '{trx_amount_str}'.")
                continue

            created_transactions.append(
                Transaction(
                    category=category,
                    date=trx_date,
                    name=trx_name,
                    amount=final_amount,
                    note=trx_note,
                )
            )

        if errors:
            return Response({
                'error': f'Import failed with {len(errors)} error(s).',
                'details': errors
            }, status=status.HTTP_400_BAD_REQUEST)

        if not created_transactions:
            return Response({'error': 'No valid transactions found in CSV.'}, status=status.HTTP_400_BAD_REQUEST)

        Transaction.objects.bulk_create(created_transactions)

        return Response({
            'success': True,
            'count': len(created_transactions),
            'message': f'Successfully imported {len(created_transactions)} transactions.',
        }, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=['post'])
    def reorder(self, request):
        """
        Reorders categories for a board.
        Body: { "category_ids": [3, 1, 2] }
        """
        category_ids = request.data.get('category_ids')
        if not isinstance(category_ids, list):
            return Response({'error': 'category_ids must be a list of integers'}, status=status.HTTP_400_BAD_REQUEST)

        categories = Category.objects.filter(id__in=category_ids)
        cat_map = {cat.id: cat for cat in categories}

        updates = []
        for idx, cat_id in enumerate(category_ids):
            if cat_id in cat_map:
                cat = cat_map[cat_id]
                cat.order = idx
                updates.append(cat)

        Category.objects.bulk_update(updates, ['order'])
        return Response({'success': True})


class TransactionViewSet(viewsets.ModelViewSet):
    queryset = Transaction.objects.all()
    serializer_class = TransactionSerializer

    @action(detail=True, methods=['post'])
    def move_date(self, request, pk=None):
        """
        Moves transaction to another date within the same category.
        Body: { "date": "2026-10-05" }
        """
        transaction = self.get_object()
        new_date = request.data.get('date')
        if not new_date:
            return Response({'error': 'date is required'}, status=status.HTTP_400_BAD_REQUEST)
        
        transaction.date = new_date
        transaction.save()
        return Response(TransactionSerializer(transaction).data)
