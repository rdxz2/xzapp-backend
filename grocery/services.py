from decimal import Decimal

from django.db import transaction
from django.db.models import Count, F, Prefetch, Q, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .models import Item, ItemPhoto, Store, Trip, TripItem, collapse_spaces

# Latest purchase first: trip date, then finish time, then row id (last purchase and item history)
LATEST_FIRST = ('-trip__date', '-trip__finished_at', '-id')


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


def items_of(user):
    """
    The user's items, by name, each with `visible_photos` (in their order, soft-deleted ones left out) and `latest_rows`
    (its two latest purchases, one query for all items; read them through last_purchase).
    """
    done_rows = purchases().select_related('trip__store')
    return Item.objects.filter(user=user).prefetch_related(
        Prefetch('photos', queryset=ItemPhoto.objects.filter(deleted_at=None), to_attr='visible_photos'),
        Prefetch('rows', queryset=done_rows.order_by(*LATEST_FIRST)[:2], to_attr='latest_rows'),
    )


def last_purchase(item, exclude_trip_id=None):
    """
    The item's latest purchase, leaving out the trip `exclude_trip_id` (a row's own trip). Reads the
    `latest_rows` of items_of(): an item is at most once in a trip, so one of its two latest rows is another trip's.
    """
    return next((row for row in item.latest_rows if row.trip_id != exclude_trip_id), None)


def rows_of(user):
    """The user's trip rows with their photos and their item (prefetched like items_of)."""
    return TripItem.objects.filter(trip__user=user).prefetch_related(
        'photos', Prefetch('item', queryset=items_of(user))
    )


def trips_of(user):
    """
    The user's trips, newest date first, with `row_count`, `checked_count`, `subtotal` (sum of the checked rows'
    totals) and `grand_total`.
    """
    checked = Q(rows__checked=True)
    return (
        Trip.objects.filter(user=user)
        .select_related('store')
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
def copy_trip(trip: Trip, date) -> Trip:
    """
    A new planned trip on `date` with the same store and note, and the same items, units, quantities and order;
    no prices, discounts, checks or photos.
    """
    copy = Trip.objects.create(user_id=trip.user_id, date=date, store_id=trip.store_id, note=trip.note)
    TripItem.objects.bulk_create(
        TripItem(trip=copy, item_id=row.item_id, unit_id=row.unit_id, position=row.position, quantity=row.quantity)
        for row in trip.rows.all()
    )
    return copy


def reorder(queryset, ids: list[int], error: str) -> None:
    """
    The listed objects of `queryset` (trip rows, item photos) get `position` 0..n-1 in that order; the others keep
    theirs. Raises a 400 with `error` when an id is not in `queryset`.
    """
    objects = {obj.id: obj for obj in queryset.filter(id__in=ids)}
    if len(objects) != len(set(ids)):
        raise ValidationError(error)
    for position, obj_id in enumerate(ids):
        objects[obj_id].position = position
    queryset.model.objects.bulk_update(objects.values(), ['position'])
