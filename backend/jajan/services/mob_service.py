from datetime import date, timedelta
from decimal import Decimal
from typing import Tuple, Dict, Any, Optional

from django.db.models import Sum

from ..models import Board, MOB, Category, Transaction
from ..serializers import BoardSerializer, TransactionSerializer


def get_mob_data(
    board: Board,
    mob: Optional[str] = None,
    auto_create_param: Optional[str] = None,
) -> Tuple[Optional[Dict[str, Any]], Optional[Dict[str, Any]], int]:
    """
    Retrieves all data for a specific MOB (Month-Of-Book), e.g. mob='2026-10'.
    If the MOB does not exist, handles auto-creation logic or returns a non-existent status.

    Returns:
        (data_dict, error_dict, status_code)
    """
    today = date.today()
    current_mob_for_board = board.get_mob_for_date(today)

    if not mob:
        mob = current_mob_for_board

    try:
        start_date, end_date = board.get_period_for_mob(mob)
    except Exception as e:
        return None, {'error': f'Invalid MOB format: {str(e)}'}, 400

    # Check if MOB already exists in database
    mob_obj = MOB.objects.filter(board=board, mob_str=mob).first()
    created = False

    if not mob_obj:
        should_create = (auto_create_param == 'true') or (mob == current_mob_for_board)

        if not should_create:
            return {
                'exists': False,
                'mob': mob,
                'board_id': board.id,
                'period': {
                    'start_date': start_date.isoformat(),
                    'end_date': end_date.isoformat(),
                }
            }, None, 200

        # Create MOB
        mob_obj = MOB.objects.create(
            board=board,
            mob_str=mob,
            start_date=start_date,
            end_date=end_date,
            income=board.income,
        )
        created = True

        # Populate categories: clone from the latest existing MOB on this board,
        # or default to "Expenses" with budget 0 if no prior MOB exists.
        latest_mob = (
            MOB.objects.filter(board=board)
            .exclude(id=mob_obj.id)
            .order_by('-mob_str')
            .first()
        )

        if latest_mob and latest_mob.categories.exists():
            for cat in latest_mob.categories.all().order_by('order'):
                # Carry over previous month's unrealized remaining balance
                cat_spent = abs(cat.transactions.filter(amount__lt=0).aggregate(total=Sum('amount'))['total'] or Decimal('0.00'))
                cat_total_available = cat.monthly_budget + cat.starting_balance
                cat_carryover = max(Decimal('0.00'), cat_total_available - cat_spent) if cat_total_available > Decimal('0.00') else Decimal('0.00')

                Category.objects.create(
                    mob=mob_obj,
                    name=cat.name,
                    order=cat.order,
                    monthly_budget=cat.monthly_budget,
                    starting_balance=cat_carryover,
                )
        else:
            Category.objects.create(
                mob=mob_obj,
                name="Expenses",
                order=0,
                monthly_budget=Decimal('0.00'),
                starting_balance=Decimal('0.00'),
            )

    # Generate list of all date strings in this period [start_date, end_date]
    dates = []
    curr = mob_obj.start_date
    while curr <= mob_obj.end_date:
        dates.append(curr.isoformat())
        curr += timedelta(days=1)

    # Ledger Chaining / Starting balance:
    # Starting balance is strictly zero for the first period, plus prior incomes and prior transactions
    prior_mobs = MOB.objects.filter(
        board=board,
        mob_str__lt=mob_obj.mob_str
    )
    prior_mobs_income = prior_mobs.aggregate(total=Sum('income'))['total'] or Decimal('0.00')

    prior_transactions_sum = Transaction.objects.filter(
        category__mob__in=prior_mobs,
        is_paid=True
    ).aggregate(total=Sum('amount'))['total'] or Decimal('0.00')

    starting_balance = prior_mobs_income + prior_transactions_sum

    # Categories & current period transactions
    categories_data = []
    for category in mob_obj.categories.all():
        txs = category.transactions.all().order_by('date', 'created_at', 'id')

        tx_serializer = TransactionSerializer(txs, many=True)
        cat_sum = txs.aggregate(total=Sum('amount'))['total'] or Decimal('0.00')

        categories_data.append({
            'id': category.id,
            'mob': mob_obj.id,
            'name': category.name,
            'order': category.order,
            'monthly_budget': category.monthly_budget,
            'starting_balance': category.starting_balance,
            'total': cat_sum,
            'transactions': tx_serializer.data,
        })

    period_txs = Transaction.objects.filter(
        category__mob=mob_obj
    )

    # Paid transactions (actual changes to Remaining quota)
    paid_period_txs = period_txs.filter(is_paid=True)
    extra_income = paid_period_txs.filter(amount__gt=0).aggregate(total=Sum('amount'))['total'] or Decimal('0.00')
    total_income = mob_obj.income + extra_income

    total_expenses = paid_period_txs.filter(amount__lt=0).aggregate(total=Sum('amount'))['total'] or Decimal('0.00')
    net_change = total_income + total_expenses  # total_expenses is negative
    ending_balance = starting_balance + net_change

    # All transactions (Expected view: both paid and unpaid)
    expected_extra_income = period_txs.filter(amount__gt=0).aggregate(total=Sum('amount'))['total'] or Decimal('0.00')
    expected_income = mob_obj.income + expected_extra_income

    expected_expenses = period_txs.filter(amount__lt=0).aggregate(total=Sum('amount'))['total'] or Decimal('0.00')
    expected_net_change = expected_income + expected_expenses
    expected_ending_balance = starting_balance + expected_net_change

    # Remaining percentage calculation (for Paid):
    total_funds = starting_balance + total_income
    if total_funds > Decimal('0.00'):
        remaining_pct = (ending_balance / total_funds) * Decimal('100.00')
    else:
        remaining_pct = Decimal('0.00')

    # Expected percentage calculation (for All transactions):
    expected_funds = starting_balance + expected_income
    if expected_funds > Decimal('0.00'):
        expected_pct = (expected_ending_balance / expected_funds) * Decimal('100.00')
    else:
        expected_pct = Decimal('0.00')

    result = {
        'board': BoardSerializer(board).data,
        'mob': mob,
        'mob_id': mob_obj.id,
        'income': mob_obj.income,
        'is_new_mob': created,
        'period': {
            'start_date': mob_obj.start_date.isoformat(),
            'end_date': mob_obj.end_date.isoformat(),
            'dates': dates,
        },
        'categories': categories_data,
        'stats': {
            'starting_balance': starting_balance,
            'defined_income': mob_obj.income,
            'total_income': total_income,
            'total_expenses': total_expenses,
            'net_change': net_change,
            'ending_balance': ending_balance,
            'remaining_percentage': round(float(remaining_pct), 2),
            'expected_income': expected_income,
            'expected_expenses': expected_expenses,
            'expected_net_change': expected_net_change,
            'expected_ending_balance': expected_ending_balance,
            'expected_percentage': round(float(expected_pct), 2),
        }
    }
    return result, None, 200
