from decimal import Decimal

from django.db import transaction
from django.db.models import Count, F, Prefetch, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .models import Item, ItemPhoto, Trip, TripItem, collapse_spaces

# Latest purchase first: trip date, then finish time, then row id (last purchase and item history)
LATEST_FIRST = ('-trip__date', '-trip__finished_at', '-id')


def find_or_create(model, user, typed_name: str):
    """
    The user's Item or Store with this typed name (case and extra spaces ignored), created when missing; an existing
    one keeps its stored display name. Returns (object, created).
    """
    display_name = collapse_spaces(typed_name)
    return model.objects.get_or_create(user=user, name=display_name.lower(), defaults={'display_name': display_name})


def items_of(user):
    """
    The user's items, by name, each with `visible_photos` (newest first, soft-deleted ones left out) and `latest_rows`
    (its two latest rows in finished trips, one query for all items; read them through last_purchase).
    """
    done_rows = TripItem.objects.filter(trip__status=Trip.Status.DONE).select_related('trip__store')
    return Item.objects.filter(user=user).prefetch_related(
        Prefetch('photos', queryset=ItemPhoto.objects.filter(deleted_at=None), to_attr='visible_photos'),
        Prefetch('rows', queryset=done_rows.order_by(*LATEST_FIRST)[:2], to_attr='latest_rows'),
    )


def last_purchase(item, exclude_trip_id=None):
    """
    The item's latest row in a finished trip, leaving out the trip `exclude_trip_id` (a row's own trip). Reads the
    `latest_rows` of items_of(): an item is at most once in a trip, so one of its two latest rows is another trip's.
    """
    return next((row for row in item.latest_rows if row.trip_id != exclude_trip_id), None)


def rows_of(user):
    """The user's trip rows with their photos and their item (prefetched like items_of)."""
    return TripItem.objects.filter(trip__user=user).prefetch_related(
        'photos', Prefetch('item', queryset=items_of(user))
    )


def trips_of(user):
    """The user's trips, newest date first, with `row_count`, `subtotal` (sum of row totals) and `grand_total`."""
    return (
        Trip.objects.filter(user=user)
        .select_related('store')
        .annotate(row_count=Count('rows'), subtotal=Coalesce(Sum('rows__total'), Decimal('0')))
        .annotate(grand_total=F('subtotal') + F('tax') - F('discount'))
        .order_by('-date', '-id')  # aggregated querysets ignore Meta.ordering
    )


def start_trip(trip: Trip) -> None:
    """Planned -> running."""
    if trip.status != Trip.Status.PLANNED:
        raise ValidationError('Only a planned trip can start.')
    trip.status = Trip.Status.RUNNING
    trip.started_at = timezone.now()
    trip.save()


def finish_trip(trip: Trip) -> None:
    """Running -> done, once it has rows and every row has a price. A done trip stays editable."""
    if trip.status != Trip.Status.RUNNING:
        raise ValidationError('Only a running trip can finish.')
    rows = trip.rows.all()
    if not rows:
        raise ValidationError('Add at least one item before finishing.')
    unpriced = [row.item.display_name for row in rows if row.unit_price is None]
    if unpriced:
        raise ValidationError(f'Enter a price or remove: {", ".join(unpriced)}.')
    trip.status = Trip.Status.DONE
    trip.finished_at = timezone.now()
    trip.save()


@transaction.atomic
def copy_trip(trip: Trip, date) -> Trip:
    """
    A new planned trip on `date` with the same store and note, and the same items, units, quantities and order;
    no prices, discounts or photos.
    """
    copy = Trip.objects.create(user_id=trip.user_id, date=date, store_id=trip.store_id, note=trip.note)
    TripItem.objects.bulk_create(
        TripItem(trip=copy, item_id=row.item_id, unit_id=row.unit_id, position=row.position, quantity=row.quantity)
        for row in trip.rows.all()
    )
    return copy


def reorder_rows(trip: Trip, row_ids: list[int]) -> None:
    """The listed rows of the trip get positions 0..n-1 in that order; the other rows keep theirs."""
    rows = {row.id: row for row in trip.rows.filter(id__in=row_ids)}
    if len(rows) != len(set(row_ids)):
        raise ValidationError('Some rows are not in this trip.')
    for position, row_id in enumerate(row_ids):
        rows[row_id].position = position
    TripItem.objects.bulk_update(rows.values(), ['position'])
