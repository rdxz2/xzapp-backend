import logging
import mimetypes

from django.db import transaction
from django.db.models import Prefetch, RestrictedError
from django.utils import timezone
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from xzapp.files import PhotoViewSet, make_thumbnail, reorder_photos, upload_photo, validate_image
from xzapp.ordering import reorder
from xzapp.places import PlaceSearchSerializer, search_places
from xzapp.sharing import SharingViewSetMixin

from .models import (
    ItemPhoto,
    PriceRecord,
    PriceRecordPhoto,
    Space,
    Store,
    Trip,
    TripItemPhoto,
    TripPhoto,
    Unit,
    collapse_spaces,
)
from .ocr import apply_receipt_ocr, scan_receipt
from .serializers import (
    ItemDetailSerializer,
    ItemPhotoSerializer,
    ItemSerializer,
    PriceRecordPhotoSerializer,
    PriceRecordSerializer,
    RowReorderSerializer,
    RowSerializer,
    SpaceSerializer,
    StoreSerializer,
    TripCopySerializer,
    TripDetailSerializer,
    TripItemPhotoSerializer,
    TripPhotoSerializer,
    TripSerializer,
    UnitSerializer,
)
from .services import (
    copy_trip,
    find_or_create_store,
    finish_trip,
    items_of,
    rows_of,
    start_trip,
    trips_of,
)

# Every queryset is the request user's data only: another user's ids read as unknown (404 or a validation error).
# Units are global.

logger = logging.getLogger(__name__)

METHODS_WITHOUT_PUT = ['get', 'post', 'patch', 'delete', 'head', 'options']  # no PUT


class SpaceViewSet(SharingViewSetMixin, viewsets.ModelViewSet):
    """Grocery spaces owned by or shared with the user. Only the owner can rename, delete, or manage sharing."""

    serializer_class = SpaceSerializer
    http_method_names = METHODS_WITHOUT_PUT

    def get_queryset(self):
        return Space.accessible_to(self.request.user).select_related('user').prefetch_related('shared_with')

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    def perform_update(self, serializer):
        self.require_owner(serializer.instance, self.request, 'Only the owner can rename this grocery.')
        serializer.save()

    def perform_destroy(self, instance):
        self.require_owner(instance, self.request, 'Only the owner can delete this grocery.')
        instance.delete()


class UnitViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    queryset = Unit.objects.all()
    serializer_class = UnitSerializer


class NamedViewSet(mixins.ListModelMixin, mixins.UpdateModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet):
    """Items and stores: listed by name, renamed, deleted only while no trip uses them."""

    http_method_names = METHODS_WITHOUT_PUT

    def search(self, queryset):
        """`?q=`: only the rows whose name contains it (case and extra spaces ignored)."""
        q = self.request.query_params.get('q')
        return queryset.filter(name__contains=collapse_spaces(q).lower()) if q else queryset

    def perform_destroy(self, instance):
        try:
            instance.delete()
        except RestrictedError as error:
            records = sum(isinstance(obj, PriceRecord) for obj in error.restricted_objects)
            trips = len(error.restricted_objects) - records
            parts = []
            if trips:
                parts.append(f'{trips} trip{"" if trips == 1 else "s"}')
            if records:
                parts.append(f'{records} price record{"" if records == 1 else "s"}')
            raise ValidationError(f'{instance.display_name} is used in {" and ".join(parts)}.')


class ItemViewSet(mixins.RetrieveModelMixin, NamedViewSet):
    """Master items are created by rows (`item_name`); here they are listed, read with history, renamed, deleted."""

    def get_queryset(self):
        space_id = self.request.query_params.get('space') if self.action == 'list' else None
        qs = items_of(self.request.user, space_id=space_id)
        return self.search(qs) if self.action == 'list' else qs

    def get_serializer_class(self):
        return ItemDetailSerializer if self.action == 'retrieve' else ItemSerializer

    @action(detail=True, methods=['post'])
    def photos(self, request, pk=None):
        """Adds a reference photo (multipart `file`) after the others; refused once the item has MAX_PER_ITEM."""
        item = self.get_object()
        photos = item.photos.filter(deleted_at=None)
        if photos.count() >= ItemPhoto.MAX_PER_ITEM:
            raise ValidationError(f'An item has at most {ItemPhoto.MAX_PER_ITEM} photos. Delete one first.')
        return upload_photo(request, ItemPhotoSerializer, after=photos, item=item)

    @action(detail=True, methods=['post'], url_path='reorder-photos')
    def reorder_photos(self, request, pk=None):
        """Body: {"photo_ids": [3, 1, 2]} (photos of this item); the first is the item's photo."""
        photos = self.get_object().photos.filter(deleted_at=None)
        return reorder_photos(request, photos, 'Some photos are not of this item.')


class StoreViewSet(NamedViewSet):
    serializer_class = StoreSerializer

    def get_queryset(self):
        qs = Store.objects.filter(space__in=Space.accessible_to(self.request.user))
        space_id = self.request.query_params.get('space') if self.action == 'list' else None
        if space_id:
            qs = qs.filter(space_id=space_id)
        return self.search(qs)

    def create(self, request):
        """Store linking by name and optional Google Maps place (201 when created, 200 when found)."""
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        store, created = find_or_create_store(data['space'], data['display_name'], data.get('google_place_id', ''))
        return Response(StoreSerializer(store).data, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


STORE_TYPES = ['grocery_store', 'supermarket', 'convenience_store', 'market', 'hypermarket']


class PlaceViewSet(viewsets.ViewSet):
    """Google Maps store search (`?q=&session=&lat=&lng=`); nothing from Google is stored (xzapp/places.py)."""

    def list(self, request):
        serializer = PlaceSearchSerializer(data=request.query_params)
        serializer.is_valid(raise_exception=True)
        return Response(search_places(**serializer.validated_data, included_primary_types=STORE_TYPES))


class TripViewSet(viewsets.ModelViewSet):
    """Trips (`?space=` and `?status=` filter the list). Every write answers with the trip detail."""

    http_method_names = METHODS_WITHOUT_PUT

    def get_queryset(self):
        space_id = self.request.query_params.get('space') if self.action == 'list' else None
        trips = trips_of(self.request.user, space_id=space_id)
        if self.action != 'list':
            return trips.prefetch_related(Prefetch('rows', queryset=rows_of(self.request.user)), 'photos')
        trip_status = self.request.query_params.get('status')
        return trips.filter(status=trip_status) if trip_status else trips

    def get_serializer_class(self):
        return TripSerializer if self.action == 'list' else TripDetailSerializer

    def detail_response(self, trip, status_code=status.HTTP_200_OK):
        """The trip detail, read again after a change (totals, rows and photos)."""
        serializer = TripDetailSerializer(self.get_queryset().get(pk=trip.pk), context=self.get_serializer_context())
        return Response(serializer.data, status=status_code)

    def create(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return self.detail_response(serializer.save(), status.HTTP_201_CREATED)

    def partial_update(self, request, pk=None):
        serializer = self.get_serializer(self.get_object(), data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        return self.detail_response(serializer.save())

    @action(detail=True, methods=['post'])
    def start(self, request, pk=None):
        trip = self.get_object()
        start_trip(trip)
        logger.info('trip_started trip_id=%d user_id=%d', trip.id, request.user.id)
        return self.detail_response(trip)

    @action(detail=True, methods=['post'])
    def finish(self, request, pk=None):
        trip = self.get_object()
        finish_trip(trip)
        logger.info('trip_finished trip_id=%d user_id=%d', trip.id, request.user.id)
        return self.detail_response(trip)

    @action(detail=True, methods=['post'])
    def copy(self, request, pk=None):
        """New planned trip from this one in the same space. Body: {"date": "YYYY-MM-DD"}"""
        serializer = TripCopySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        source = self.get_object()
        copy = copy_trip(source, serializer.validated_data['date'])
        logger.info('trip_copied source_trip_id=%d new_trip_id=%d user_id=%d', source.id, copy.id, request.user.id)
        return self.detail_response(copy, status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'])
    def reorder(self, request, pk=None):
        """Body: {"row_ids": [3, 1, 2]} (rows of this trip)."""
        serializer = RowReorderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        reorder(self.get_object().rows.all(), serializer.validated_data['row_ids'], 'Some rows are not in this trip.')
        return Response({'success': True})

    @action(detail=True, methods=['post'])
    def photos(self, request, pk=None):
        """Adds a photo (multipart `file`, optional `kind`: receipt (default) or other, optional `ocr`: true)."""
        trip = self.get_object()
        if str(request.data.get('ocr', '')).lower() not in ('true', '1', 'yes'):
            return upload_photo(request, TripPhotoSerializer, trip=trip)
        serializer = TripPhotoSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        image = validate_image(request.FILES.get('file'))
        image_bytes = image.read()
        image.seek(0)
        mime_type = mimetypes.guess_type(image.name)[0] or 'image/jpeg'
        logger.info(
            'receipt_ocr_started trip_id=%d user_id=%d image_bytes=%d mime_type=%s',
            trip.id,
            request.user.id,
            len(image_bytes),
            mime_type,
        )
        parsed = scan_receipt(trip, image_bytes, mime_type)
        with transaction.atomic():
            thumb = make_thumbnail(image)
            photo = serializer.save(file=image, thumb=thumb, trip=trip)
            apply_receipt_ocr(trip, parsed)
        logger.info(
            'receipt_ocr_completed trip_id=%d photo_id=%d file_bytes=%d thumb_bytes=%d',
            trip.id,
            photo.id,
            image.size,
            thumb.size,
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class TripItemViewSet(
    mixins.CreateModelMixin, mixins.UpdateModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet
):
    """Rows are read through their trip (`trips/{id}/`); here they are added, edited and removed."""

    serializer_class = RowSerializer
    http_method_names = METHODS_WITHOUT_PUT

    def get_queryset(self):
        return rows_of(self.request.user)

    def create(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        row = self.get_queryset().get(pk=serializer.save().pk)  # read again with its item, photos and last purchase
        return Response(RowSerializer(row).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'])
    def photos(self, request, pk=None):
        """Adds a photo of the row (multipart `file`)."""
        return upload_photo(request, TripItemPhotoSerializer, trip_item=self.get_object())


class PriceRecordViewSet(
    mixins.CreateModelMixin, mixins.UpdateModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet
):
    """Standalone price records (read through their item's `history`); here they are created, edited and deleted."""

    serializer_class = PriceRecordSerializer
    http_method_names = METHODS_WITHOUT_PUT

    def get_queryset(self):
        return (
            PriceRecord.objects.filter(item__space__in=Space.accessible_to(self.request.user))
            .select_related('item', 'store')
            .prefetch_related('photos')
        )

    @action(detail=True, methods=['post'])
    def photos(self, request, pk=None):
        """Adds a photo of the price record (multipart `file`)."""
        return upload_photo(request, PriceRecordPhotoSerializer, price_record=self.get_object())


class PriceRecordPhotoViewSet(PhotoViewSet):
    def get_queryset(self):
        return PriceRecordPhoto.objects.filter(price_record__item__space__in=Space.accessible_to(self.request.user))


class TripPhotoViewSet(PhotoViewSet):
    def get_queryset(self):
        return TripPhoto.objects.filter(trip__in=Trip.accessible_to(self.request.user))


class TripItemPhotoViewSet(PhotoViewSet):
    def get_queryset(self):
        return TripItemPhoto.objects.filter(trip_item__trip__in=Trip.accessible_to(self.request.user))


class ItemPhotoViewSet(PhotoViewSet):
    """Soft delete: a deleted photo is hidden from the API (its file URL too) and keeps its stored file."""

    def get_queryset(self):
        return ItemPhoto.objects.filter(item__space__in=Space.accessible_to(self.request.user), deleted_at=None)

    def perform_destroy(self, photo):
        photo.deleted_at = timezone.now()
        photo.save()
