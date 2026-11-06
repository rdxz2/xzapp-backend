import calendar
from typing import Any, Dict, List, Optional, Tuple

from django.db import transaction as db_transaction
from django.utils import timezone

from ..models import MOB, Transaction
from .mob_service import get_or_create_mob

RESOLVE_ACTIONS = ('pay', 'delete', 'move')


def next_mob_str(mob_str: str) -> str:
    year, month = map(int, mob_str.split('-'))
    return f'{year + 1}-01' if month == 12 else f'{year}-{month + 1:02d}'


def resolve_unpaid(
    mob_obj: MOB, transaction_ids: Any, action: Any,
) -> Tuple[Optional[Dict[str, Any]], Optional[Dict[str, Any]], int]:
    """
    Month-end review: settles planned (unpaid) rows of a MOB. `action` is one of
    - pay: marks them paid (they happened as planned);
    - delete: deletes them (they did not happen);
    - move: moves them into the next MOB (created with the plan copied forward when missing) on the same day of
      month, clamped to its length, still unpaid.
    Ids of other MOBs or of paid rows are ignored. Returns (data, error, status_code).
    """
    if action not in RESOLVE_ACTIONS:
        return None, {'error': f'action must be one of {", ".join(RESOLVE_ACTIONS)}'}, 400
    if not isinstance(transaction_ids, list) or not all(isinstance(i, int) for i in transaction_ids):
        return None, {'error': 'transaction_ids must be a list of integers'}, 400

    rows = mob_obj.transactions.filter(id__in=transaction_ids, is_paid=False)
    result: Dict[str, Any] = {'action': action, 'count': rows.count()}
    with db_transaction.atomic():
        if action == 'pay':
            rows.update(is_paid=True)
        elif action == 'delete':
            rows.delete()
        else:
            target, _ = get_or_create_mob(mob_obj.board, next_mob_str(mob_obj.mob_str))
            last_day = calendar.monthrange(target.start_date.year, target.start_date.month)[1]
            moved: List[Transaction] = list(rows)
            now = timezone.now()
            for tx in moved:
                tx.mob = target
                tx.date = target.start_date.replace(day=min(tx.date.day, last_day))
                tx.updated_at = now
            Transaction.objects.bulk_update(moved, ['mob', 'date', 'updated_at'])
            result['target_mob'] = target.mob_str
    return result, None, 200


def mark_reviewed(mob_obj: MOB, reviewed: bool) -> MOB:
    """Marks the month reviewed (now) or not reviewed again."""
    mob_obj.reviewed_at = timezone.now() if reviewed else None
    mob_obj.save(update_fields=['reviewed_at', 'updated_at'])
    return mob_obj
