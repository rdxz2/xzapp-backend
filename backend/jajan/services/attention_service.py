from datetime import date, timedelta
from typing import Any, Dict, List, Optional

from django.db.models import QuerySet

from ..models import Board, MOB, Transaction
from .mob_service import get_category_carryovers, get_funded_remaining, get_pool_plan

DUE_SOON_DAYS = 7
MAX_ROWS = 50  # per transaction list; the totals count every row


def previous_mob_str(mob_str: str) -> str:
    year, month = map(int, mob_str.split('-'))
    return f'{year - 1}-12' if month == 1 else f'{year}-{month - 1:02d}'


def _row(tx: Transaction) -> Dict[str, Any]:
    return {
        'id': tx.id,
        'board_id': tx.mob.board_id,
        'board_name': tx.mob.board.name,
        'mob': tx.mob.mob_str,
        'category_id': tx.category_id,
        'category_name': tx.category.name,
        'category_color': tx.category.color,
        'category_is_income': tx.category.is_income,
        'name': tx.name,
        'amount': tx.amount,
        'date': tx.date,
        'is_recurring': tx.is_recurring,
    }


def _rows(qs: QuerySet) -> Dict[str, Any]:
    qs = qs.select_related('mob__board', 'category').order_by('date', 'created_at', 'id')
    return {'total': qs.count(), 'items': [_row(tx) for tx in qs[:MAX_ROWS]]}


def get_attention(board_ids: Optional[List[int]] = None, today: Optional[date] = None) -> Dict[str, Any]:
    """
    What needs the user's attention across boards (all boards when `board_ids` is empty):
    - overdue: planned (unpaid) rows dated before today;
    - due_soon: planned rows dated today through the next DUE_SOON_DAYS days (informational, not counted);
    - over_budget: funded categories whose remaining balance (paid and unpaid rows) is negative in the current MOB;
    - negative_pool: boards whose unallocated pool is negative in the current MOB;
    - unreviewed: boards whose previous month exists and has not been reviewed yet.
    Only existing MOBs are read; nothing is created. `count` is the number of actionable items (all but due_soon).
    """
    today = today or date.today()
    boards = Board.objects.all().order_by('id')
    if board_ids:
        boards = boards.filter(id__in=board_ids)
    boards = list(boards)

    unpaid = Transaction.objects.filter(mob__board__in=boards, is_paid=False)
    overdue = _rows(unpaid.filter(date__lt=today))
    due_soon = _rows(unpaid.filter(date__gte=today, date__lte=today + timedelta(days=DUE_SOON_DAYS)))

    over_budget: List[Dict[str, Any]] = []
    negative_pool: List[Dict[str, Any]] = []
    unreviewed: List[Dict[str, Any]] = []
    for board in boards:
        current = board.get_mob_for_date(today)
        mob_obj = MOB.objects.filter(board=board, mob_str=current).first()
        if mob_obj:
            carryovers = get_category_carryovers(board, current)
            remaining = get_funded_remaining(board, mob_obj, carryovers)
            categories = {c.id: c for c in board.categories.filter(id__in=remaining.keys())}
            for category_id, balance in remaining.items():
                if balance < 0:
                    category = categories[category_id]
                    over_budget.append({
                        'board_id': board.id,
                        'board_name': board.name,
                        'mob': current,
                        'category_id': category.id,
                        'category_name': category.name,
                        'category_color': category.color,
                        'budget_mode': category.budget_mode,
                        'remaining': balance,
                    })
            _, _, unallocated = get_pool_plan(board, mob_obj, carryovers)
            if unallocated < 0:
                negative_pool.append({
                    'board_id': board.id,
                    'board_name': board.name,
                    'mob': current,
                    'unallocated': unallocated,
                })

        previous = MOB.objects.filter(board=board, mob_str=previous_mob_str(current), reviewed_at__isnull=True).first()
        if previous:
            unreviewed.append({
                'board_id': board.id,
                'board_name': board.name,
                'mob': previous.mob_str,
                'mob_id': previous.id,
                'unpaid_count': previous.transactions.filter(is_paid=False).count(),
            })

    return {
        'today': today,
        'count': overdue['total'] + len(over_budget) + len(negative_pool) + len(unreviewed),
        'overdue': overdue,
        'due_soon': due_soon,
        'over_budget': over_budget,
        'negative_pool': negative_pool,
        'unreviewed': unreviewed,
    }
