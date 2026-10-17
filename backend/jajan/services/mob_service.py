import calendar
from datetime import date, timedelta
from decimal import Decimal
from typing import Tuple, Dict, Any, Optional

from django.db import transaction as db_transaction
from django.db.models import F, Q, Sum, QuerySet

from ..models import Board, MOB, Category, Transaction
from ..serializers import BoardSerializer, TransactionSerializer

ZERO = Decimal('0.00')

# Row filters by meaning (see Transaction.kind). Allocations only move money from the pool into a funded
# (rollover or budgeted) category; expenses are real money leaving the board (a flow category's straight from the
# pool). Allocation rows of a flow category have no effect, so a category's balance survives a switch of its mode.
# Rollover categories carry their balance over; budgeted and flow categories carry nothing, so only their expenses
# leave the pool for good (a budgeted category's leftover returns to it).
EXPENSES = Q(category__is_income=False, amount__lt=0)
FLOW_EXPENSES = EXPENSES & Q(category__budget_mode=Category.FLOW)
ALLOCATIONS = Q(category__is_income=False, category__budget_mode__in=Category.FUNDED_MODES, amount__gt=0)
ROLLOVER_ALLOCATIONS = ALLOCATIONS & Q(category__budget_mode=Category.ROLLOVER)
REAL_MONEY = Q(category__is_income=True) | EXPENSES
NO_CARRYOVER = Q(category__is_income=False, category__budget_mode__in=(Category.BUDGETED, Category.FLOW))


def _sum(qs: QuerySet) -> Decimal:
    return qs.aggregate(total=Sum('amount'))['total'] or ZERO


def ensure_income_category(board: Board) -> None:
    """Every board has one income pool ("Income", first column); spending categories are only created by the user."""
    if not board.categories.filter(is_income=True).exists():
        board.categories.update(order=F('order') + 1)
        Category.objects.create(board=board, name='Income', order=0, is_income=True)


def copy_plan_forward(mob_obj: MOB) -> None:
    """
    Copies the previous MOB's plan into a new MOB as unpaid (planned) rows on the same day of month,
    clamped to the month's length: income rows and allocations (positive rows of the income, rollover and
    budgeted categories) plus every recurring row (kept recurring). Other rows are not copied. Categories archived
    in the new MOB are skipped.
    """
    previous = (
        MOB.objects.filter(board=mob_obj.board, mob_str__lt=mob_obj.mob_str)
        .order_by('-mob_str')
        .first()
    )
    if not previous:
        return

    last_day = calendar.monthrange(mob_obj.start_date.year, mob_obj.start_date.month)[1]
    rows = []
    plan = Q(amount__gt=0) & (Q(category__is_income=True) | ALLOCATIONS) | Q(is_recurring=True)
    for tx in previous.transactions.filter(plan).select_related('category'):
        if not tx.category.is_visible_in(mob_obj.mob_str):
            continue
        rows.append(Transaction(
            category=tx.category,
            mob=mob_obj,
            date=mob_obj.start_date.replace(day=min(tx.date.day, last_day)),
            name=tx.name,
            amount=tx.amount,
            is_paid=False,
            note=tx.note,
            is_recurring=tx.is_recurring,
        ))
    Transaction.objects.bulk_create(rows)


def get_or_create_mob(board: Board, mob_str: str, copy_plan: bool = True) -> Tuple[MOB, bool]:
    """Returns the board's MOB for `mob_str`, creating it (and copying the plan forward) if needed."""
    with db_transaction.atomic():
        ensure_income_category(board)
        mob_obj, created = MOB.objects.get_or_create(board=board, mob_str=mob_str)
        if created and copy_plan:
            copy_plan_forward(mob_obj)
    return mob_obj, created


def get_category_carryovers(board: Board, mob_str: str) -> Dict[int, Decimal]:
    """
    Cumulative carry-over per category id into `mob_str`, counting paid and unpaid rows of all earlier MOBs:
    - rollover category: sum of its rows (allocations minus expenses, can be negative);
    - budgeted and flow categories: nothing (they reset every month);
    - income category: sum of its rows minus every rollover allocation and every budgeted or flow expense
      (the unallocated pool).
    A category's budget mode applies to its whole history, so switching it moves its balance to or from the pool.
    """
    prior = Transaction.objects.filter(mob__board=board, mob__mob_str__lt=mob_str)
    carryovers = {
        row['category_id']: row['total']
        for row in prior.exclude(NO_CARRYOVER).values('category_id').annotate(total=Sum('amount'))
    }
    pool_outflow = _sum(prior.filter(ROLLOVER_ALLOCATIONS)) - _sum(prior.filter(EXPENSES & NO_CARRYOVER))
    income_category = board.categories.filter(is_income=True).first()
    if income_category:
        carryovers[income_category.id] = carryovers.get(income_category.id, ZERO) - pool_outflow
    return carryovers


def get_pool_plan(board: Board, mob_obj: MOB, carryovers: Dict[int, Decimal]) -> Tuple[Decimal, Decimal, Decimal]:
    """
    Pool plan of a MOB (paid and unpaid rows): (allocated, flow_spent, unallocated), where allocated is this MOB's
    rollover and budgeted allocations, flow_spent its flow expenses (positive) and unallocated the pool's balance
    after both (pool carry-over + income - allocated - flow_spent; negative = over-allocated or over-spent).
    """
    period_txs = Transaction.objects.filter(mob=mob_obj)
    allocated = _sum(period_txs.filter(ALLOCATIONS))
    flow_spent = -_sum(period_txs.filter(FLOW_EXPENSES))
    income = _sum(period_txs.filter(category__is_income=True))
    income_category = board.categories.filter(is_income=True).first()
    pool_carryover = carryovers.get(income_category.id, ZERO) if income_category else ZERO
    return allocated, flow_spent, pool_carryover + income - allocated - flow_spent


def get_funded_remaining(board: Board, mob_obj: MOB, carryovers: Dict[int, Decimal]) -> Dict[int, Decimal]:
    """
    Remaining balance (paid and unpaid rows) per funded category shown in the MOB: carry-over (rollover only) +
    this MOB's allocations - its expenses. Negative = over budget.
    """
    totals = {
        row['category_id']: row['total']
        for row in Transaction.objects.filter(mob=mob_obj).values('category_id').annotate(total=Sum('amount'))
    }
    remaining = {}
    for category in board.categories.filter(is_income=False, budget_mode__in=Category.FUNDED_MODES):
        if not (category.is_visible_in(mob_obj.mob_str) or category.id in totals):
            continue
        remaining[category.id] = carryovers.get(category.id, ZERO) + totals.get(category.id, ZERO)
    return remaining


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

        mob_obj, created = get_or_create_mob(board, mob)
    else:
        ensure_income_category(board)

    # Generate list of all date strings in this period [start_date, end_date]
    dates = []
    curr = mob_obj.start_date
    while curr <= mob_obj.end_date:
        dates.append(curr.isoformat())
        curr += timedelta(days=1)

    carryovers = get_category_carryovers(board, mob_obj.mob_str)

    period_txs = Transaction.objects.filter(mob=mob_obj)
    categories_with_txs = set(period_txs.values_list('category_id', flat=True))

    categories_data = []
    for category in board.categories.all():
        if not (category.is_visible_in(mob_obj.mob_str) or category.id in categories_with_txs):
            continue
        txs = period_txs.filter(category=category).order_by('date', 'created_at', 'id')
        categories_data.append({
            'id': category.id,
            'board': board.id,
            'name': category.name,
            'order': category.order,
            'color': category.color,
            'is_income': category.is_income,
            'budget_mode': category.budget_mode,
            'archived_from': category.archived_from,
            'carryover': carryovers.get(category.id, ZERO),
            'transactions': TransactionSerializer(txs, many=True).data,
        })

    # Ledger chaining: real money is income-category rows plus expenses; allocations only move
    # money between the pool and a funded category, so they never change the board balance.
    prior_txs = Transaction.objects.filter(mob__board=board, mob__mob_str__lt=mob_obj.mob_str)
    starting_balance = _sum(prior_txs.filter(REAL_MONEY, is_paid=True))
    expected_starting_balance = _sum(prior_txs.filter(REAL_MONEY))

    income_txs = period_txs.filter(category__is_income=True)
    expense_txs = period_txs.filter(EXPENSES)

    total_income = _sum(income_txs.filter(is_paid=True))
    total_expenses = _sum(expense_txs.filter(is_paid=True))  # negative
    net_change = total_income + total_expenses
    ending_balance = starting_balance + net_change

    expected_income = _sum(income_txs)
    expected_expenses = _sum(expense_txs)
    expected_net_change = expected_income + expected_expenses
    expected_ending_balance = expected_starting_balance + expected_net_change

    allocated, flow_spent, unallocated = get_pool_plan(board, mob_obj, carryovers)

    total_funds = starting_balance + total_income
    remaining_pct = (ending_balance / total_funds) * Decimal('100.00') if total_funds > ZERO else ZERO

    expected_funds = expected_starting_balance + expected_income
    expected_pct = (expected_ending_balance / expected_funds) * Decimal('100.00') if expected_funds > ZERO else ZERO

    result = {
        'board': BoardSerializer(board).data,
        'mob': mob,
        'mob_id': mob_obj.id,
        'is_new_mob': created,
        'reviewed_at': mob_obj.reviewed_at,
        'period': {
            'start_date': mob_obj.start_date.isoformat(),
            'end_date': mob_obj.end_date.isoformat(),
            'dates': dates,
        },
        'categories': categories_data,
        'stats': {
            'starting_balance': starting_balance,
            'total_income': total_income,
            'total_expenses': total_expenses,
            'net_change': net_change,
            'ending_balance': ending_balance,
            'remaining_percentage': round(float(remaining_pct), 2),
            'expected_starting_balance': expected_starting_balance,
            'expected_income': expected_income,
            'expected_expenses': expected_expenses,
            'expected_net_change': expected_net_change,
            'expected_ending_balance': expected_ending_balance,
            'expected_percentage': round(float(expected_pct), 2),
            'allocated': allocated,
            'flow_spent': flow_spent,
            'unallocated': unallocated,
        }
    }
    return result, None, 200
