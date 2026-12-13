from decimal import Decimal

from django.db import transaction
from django.db.models import Count, F, Prefetch, Q, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .models import Item, ItemPhoto, PriceRecord, Store, Trip, TripItem, collapse_spaces

# Latest purchase first: trip date, then finish time, then row id (last purchase and item history)
LATEST_FIRST = ('-trip__date', '-trip__finished_at', '-id')
PRICE_RECORD_LATEST_FIRST = ('-date', '-created_at', '-id')


def find_or_create(model, user, typed_name: str, **new_values):
    """
    The user's Item or Store with this typed name (case and extra spaces ignored), created (with `new_values`) when
    missing; an existing one keeps its stored display name. Returns (object, created).
    """
    display_name = collapse_spaces(typed_name)
    return model.objects.get_or_create(
        user=user, name=display_name.lower(), defaults={'display_name': display_name, **new_values}
    )


def find_or_create_store(user, typed_name: str, google_place_id: str = ''):
    """
    Store linking (a trip's `store_name`, `POST stores/`): without a place, find_or_create. With a Google Maps place,
    the user's store already linked to it is used as is (its name unchanged); else the store found by name gets the
    place id (refused when it is linked to another place), or a new store is created with both. Returns
    (store, created).
    """
    if not google_place_id:
        return find_or_create(Store, user, typed_name)
    if not typed_name.strip():
        raise ValidationError('A store name is required with a Google Maps place.')
    linked = Store.objects.filter(user=user, google_place_id=google_place_id).first()
    if linked:
        return linked, False
    store, created = find_or_create(Store, user, typed_name, google_place_id=google_place_id)
    if created:
        return store, True
    if store.google_place_id:
        raise ValidationError(f'"{store.display_name}" is already another place: change the name.')
    store.google_place_id = google_place_id
    store.save()
    return store, False


def purchases():
    """Purchases: the checked rows of finished trips (last price, item history)."""
    return TripItem.objects.filter(trip__status=Trip.Status.DONE, checked=True)


def price_event_sort_key(entry):
    """Sort key (newest first when reversed) unifying TripItem purchases and standalone PriceRecords."""
    if isinstance(entry, PriceRecord):
        return (entry.date, entry.created_at, entry.id)
    return (entry.trip.date, entry.trip.finished_at or entry.created_at, entry.id)


def _annotate_items(queryset):
    """Adds purchase_count, visible_photos, latest_rows and latest_price_records to an Item queryset."""
    done_rows = purchases().select_related('trip__store')
    latest_records = PriceRecord.objects.select_related('store').order_by(*PRICE_RECORD_LATEST_FIRST)[:1]
    return (
        queryset.annotate(
            purchase_count=Count(
                'rows', filter=Q(rows__trip__status=Trip.Status.DONE, rows__checked=True), distinct=True
            )
            + Count('price_records', distinct=True)
        )
        .order_by('name')
        .prefetch_related(
            Prefetch('photos', queryset=ItemPhoto.objects.filter(deleted_at=None), to_attr='visible_photos'),
            Prefetch('rows', queryset=done_rows.order_by(*LATEST_FIRST)[:2], to_attr='latest_rows'),
            Prefetch('price_records', queryset=latest_records, to_attr='latest_price_records'),
        )
    )


def items_of(user):
    """
    The user's items, by name, each with `purchase_count` (checked rows of finished trips + standalone price records),
    `visible_photos` (in their order, soft-deleted ones left out), `latest_rows` (two latest trip purchases), and
    `latest_price_records` (latest standalone price record); read the latest through `last_purchase`.
    """
    return _annotate_items(Item.objects.filter(user=user))


def items_accessible_to(user):
    """Items owned by `user` or present in a trip shared with `user` (for reading price history on shared trips)."""
    return _annotate_items(
        Item.objects.filter(Q(user=user) | Q(rows__trip__in=Trip.accessible_to(user))).distinct()
    )


def last_purchase(item, exclude_trip_id=None):
    """
    The item's latest price entry (trip purchase or standalone price record), leaving out the trip `exclude_trip_id`
    (a row's own trip). Reads `latest_rows` and `latest_price_records` of items_of().
    """
    candidates = []
    trip_row = next((row for row in item.latest_rows if row.trip_id != exclude_trip_id), None)
    if trip_row is not None:
        candidates.append(trip_row)
    if item.latest_price_records:
        candidates.append(item.latest_price_records[0])
    return max(candidates, key=price_event_sort_key) if candidates else None


def item_history(item):
    """All price entries of `item` (checked rows of finished trips + standalone price records), newest first."""
    rows = list(
        purchases()
        .filter(item=item)
        .select_related('trip__store')
        .prefetch_related('photos')
    )
    records = list(
        PriceRecord.objects.filter(item=item)
        .select_related('store')
        .prefetch_related('photos')
    )
    return sorted([*rows, *records], key=price_event_sort_key, reverse=True)


def rows_of(user):
    """Rows of trips accessible to `user`, with their photos and their item (prefetched like items_of)."""
    return TripItem.objects.filter(trip__in=Trip.accessible_to(user)).prefetch_related(
        'photos', Prefetch('item', queryset=_annotate_items(Item.objects.all()))
    )


def trips_of(user):
    """
    Trips owned by or shared with `user`, newest date first, with `row_count`, `checked_count`, `subtotal` (sum of the
    checked rows' totals) and `grand_total`.
    """
    checked = Q(rows__checked=True)
    return (
        Trip.accessible_to(user)
        .select_related('store', 'user')
        .prefetch_related('shared_with')
        .annotate(
            row_count=Count('rows'),
            checked_count=Count('rows', filter=checked),
            subtotal=Coalesce(Sum('rows__total', filter=checked), Decimal('0')),
        )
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
    """Running -> done, whatever is checked: unchecked rows stay as not bought. A done trip stays editable."""
    if trip.status != Trip.Status.RUNNING:
        raise ValidationError('Only a running trip can finish.')
    trip.status = Trip.Status.DONE
    trip.finished_at = timezone.now()
    trip.save()


@transaction.atomic
def copy_trip(trip: Trip, date, user=None) -> Trip:
    """
    A new planned trip on `date` with the same store and note, and the same items, units, quantities and order;
    no prices, discounts, checks or photos. When copied by a shared user, the copy belongs to that user with their own
    master store and items.
    """
    target_user = user or trip.user
    if target_user.id == trip.user_id:
        copy = Trip.objects.create(user_id=trip.user_id, date=date, store_id=trip.store_id, note=trip.note)
        TripItem.objects.bulk_create(
            TripItem(trip=copy, item_id=row.item_id, unit_id=row.unit_id, position=row.position, quantity=row.quantity)
            for row in trip.rows.all()
        )
        return copy

    store = None
    if trip.store:
        try:
            store, _ = find_or_create_store(target_user, trip.store.display_name, trip.store.google_place_id)
        except ValidationError:
            store, _ = find_or_create(Store, target_user, trip.store.display_name)
    copy = Trip.objects.create(user=target_user, date=date, store=store, note=trip.note)
    TripItem.objects.bulk_create(
        TripItem(
            trip=copy,
            item=find_or_create(Item, target_user, row.item.display_name)[0],
            unit_id=row.unit_id,
            position=row.position,
            quantity=row.quantity,
        )
        for row in trip.rows.select_related('item').all()
    )
    return copy

