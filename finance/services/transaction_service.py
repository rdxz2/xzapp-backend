from django.db.models import QuerySet
from django.utils import timezone

from ..models import Transaction


def bulk_update_transactions(rows: QuerySet, action: str) -> int:
    """
    Applies one bulk action of the app's selection mode to `rows` and returns how many rows it touched.
    `copy` adds copies in the same month (same category, date, amount, paid flag and note), named `<name> (Copy)`
    and not recurring, like the app's copy.
    """
    if action == 'copy':
        copies = [
            Transaction(
                category_id=tx.category_id,
                mob_id=tx.mob_id,
                date=tx.date,
                name=f'{tx.name} (Copy)',
                amount=tx.amount,
                is_paid=tx.is_paid,
                note=tx.note,
                location_name=tx.location_name,
                google_place_id=tx.google_place_id,
                latitude=tx.latitude,
                longitude=tx.longitude,
            )
            for tx in rows
        ]
        return len(Transaction.objects.bulk_create(copies))
    if action == 'delete':
        # Rows only, not the photos deleted with them
        return rows.delete()[1].get(Transaction._meta.label, 0)
    field, value = {
        'pay': ('is_paid', True),
        'unpay': ('is_paid', False),
        'recurring': ('is_recurring', True),
        'not_recurring': ('is_recurring', False),
    }[action]
    return rows.update(**{field: value, 'updated_at': timezone.now()})
