import logging
import mimetypes

from django.http import HttpResponse
from rest_framework import mixins, viewsets, status
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from xzapp.files import PhotoViewSet, reorder_photos, upload_photo, validate_image
from xzapp.places import PlaceSearchSerializer, get_place_location, search_places
from xzapp.sharing import SharingViewSetMixin

from .models import Board, Category, Transaction, TransactionPhoto
from .ocr import scan_transaction_image
from .serializers import (
    BoardSerializer,
    CategoryReorderSerializer,
    CategorySerializer,
    TransactionBulkSerializer,
    TransactionPhotoSerializer,
    TransactionSerializer,
)
from .services import (
    bulk_update_transactions,
    get_mob_data,
    import_board_csv,
    export_board_csv,
    ensure_income_category,
    get_name_suggestions,
    get_location_suggestions,
)

logger = logging.getLogger(__name__)

# Every queryset is the request user's data only: another user's ids read as unknown (404 or a validation error)


class BoardViewSet(SharingViewSetMixin, viewsets.ModelViewSet):
    serializer_class = BoardSerializer

    def get_queryset(self):
        return Board.accessible_to(self.request.user).select_related('user').prefetch_related('shared_with')

    def perform_create(self, serializer):
        board = serializer.save(user=self.request.user)
        ensure_income_category(board)

    def perform_update(self, serializer):
        self.require_owner(serializer.instance, self.request, 'Only the owner can rename this board.')
        serializer.save()

    def perform_destroy(self, instance):
        self.require_owner(instance, self.request, 'Only the owner can delete this board.')
        instance.delete()

    @action(detail=True, methods=['get'])
    def mob_data(self, request, pk=None):
        """
        Everything shown for one month (Month-Of-Book), e.g. ?mob=2026-10; the current month (and any month with
        `auto_create=true`) is created when missing. Delegates calculation and creation to mob_service.
        """
        return Response(get_mob_data(
            board=self.get_object(),
            mob=request.query_params.get('mob'),
            auto_create=request.query_params.get('auto_create') == 'true',
        ))

    @action(detail=True, methods=['post'])
    def import_csv(self, request, pk=None):
        """Imports a CSV file (multipart field `file`) into this board across months and categories."""
        file_obj = request.FILES.get('file')
        if not file_obj:
            raise ValidationError('Upload the CSV file in the "file" field.')
        board = self.get_object()
        count = import_board_csv(board=board, file_obj=file_obj)
        logger.info('csv_imported board_id=%d user_id=%d rows=%d file_bytes=%d', board.id, request.user.id, count, file_obj.size)
        return Response(
            {'success': True, 'count': count, 'message': f'Imported {count} transactions.'},
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=['get'])
    def export_csv(self, request, pk=None):
        """Downloads every transaction of this board as CSV (the columns an import reads)."""
        board = self.get_object()
        csv_content, filename = export_board_csv(board)
        logger.info(
            'csv_exported board_id=%d user_id=%d output_bytes=%d',
            board.id,
            request.user.id,
            len(csv_content.encode('utf-8')),
        )
        response = HttpResponse(csv_content, content_type='text/csv; charset=utf-8')
        response['Content-Disposition'] = f'attachment; filename="{filename}"'
        return response

    @action(detail=True, methods=['get'])
    def suggestions(self, request, pk=None):
        """Names used on this board with their latest category and amount (autocomplete and quick add)."""
        return Response(get_name_suggestions(self.get_object()))

    @action(detail=True, methods=['get'])
    def location_suggestions(self, request, pk=None):
        """Locations used on this board with their latest place id and coordinates (autocomplete)."""
        return Response(get_location_suggestions(self.get_object()))

    @action(detail=True, methods=['post'])
    def ocr(self, request, pk=None):
        """Stateless OCR of a transaction image (multipart `file`, optional `mob`: YYYY-MM)."""
        board = self.get_object()
        image = validate_image(request.FILES.get('file'))
        image_bytes = image.read()
        mime_type = mimetypes.guess_type(image.name)[0] or 'image/jpeg'
        mob = request.data.get('mob') or None
        logger.info(
            'transaction_ocr_started board_id=%d user_id=%d image_bytes=%d mime_type=%s',
            board.id,
            request.user.id,
            len(image_bytes),
            mime_type,
        )
        result = scan_transaction_image(board, image_bytes, mime_type, mob=mob)
        logger.info(
            'transaction_ocr_completed board_id=%d category=%s amount=%s',
            board.id,
            result['category'],
            result['amount'],
        )
        return Response(result)


class CategoryViewSet(viewsets.ModelViewSet):
    serializer_class = CategorySerializer
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        qs = Category.objects.filter(board__in=Board.accessible_to(self.request.user))
        board_id = self.request.query_params.get('board')
        if board_id:
            qs = qs.filter(board_id=board_id)
        return qs

    def destroy(self, request, *args, **kwargs):
        """
        Removes a category from a MOB onward: DELETE /categories/{id}/?mob=YYYY-MM.
        Its transactions in that MOB and later ones are deleted; the category is archived from
        that MOB so earlier months keep their history, or deleted outright when nothing is left.
        The income category cannot be deleted.
        """
        category = self.get_object()
        if category.is_income:
            raise ValidationError('The income category cannot be deleted.')

        mob_str = request.query_params.get('mob')
        if mob_str:
            category.transactions.filter(mob__mob_str__gte=mob_str).delete()
        if not mob_str or not category.transactions.exists():
            category.delete()
        else:
            category.archived_from = mob_str
            category.save(update_fields=['archived_from'])
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=['post'])
    def reorder(self, request):
        """
        Board order of the given categories (shared by all months); others keep their positions.
        Body: { "category_ids": [3, 1, 2] }
        """
        serializer = CategoryReorderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        category_ids = serializer.validated_data['category_ids']
        categories = {c.id: c for c in self.get_queryset().filter(id__in=category_ids)}
        if len(categories) != len(set(category_ids)):
            raise ValidationError('Some categories do not exist.')

        for idx, cat_id in enumerate(category_ids):
            categories[cat_id].order = idx
        Category.objects.bulk_update(categories.values(), ['order'])
        return Response({'success': True})


class TransactionViewSet(
    mixins.CreateModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    """Rows are listed through `boards/{id}/mob_data/`; here they are created, edited and deleted."""

    serializer_class = TransactionSerializer
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        return Transaction.objects.filter(mob__board__in=Board.accessible_to(self.request.user))

    @action(detail=False, methods=['post'])
    def bulk(self, request):
        """
        One action on many rows (the app's selection mode); ids that are not the user's are ignored.
        Body: { "ids": [1, 2], "action": "pay" | "unpay" | "recurring" | "not_recurring" | "delete" | "copy" }
        """
        serializer = TransactionBulkSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        rows = self.get_queryset().filter(id__in=serializer.validated_data['ids'])
        action_name = serializer.validated_data['action']
        count = bulk_update_transactions(rows, action_name)
        logger.info('transactions_bulk user_id=%d action=%s count=%d', request.user.id, action_name, count)
        return Response({'count': count})

    @action(detail=True, methods=['post'])
    def photos(self, request, pk=None):
        """Adds a photo of the transaction (multipart `file`) after the others."""
        transaction = self.get_object()
        return upload_photo(request, TransactionPhotoSerializer, after=transaction.photos.all(), transaction=transaction)

    @action(detail=True, methods=['post'], url_path='reorder-photos')
    def reorder_photos(self, request, pk=None):
        """Body: {"photo_ids": [3, 1, 2]} (photos of this transaction); the first is its thumbnail in lists."""
        return reorder_photos(request, self.get_object().photos.all(), 'Some photos are not of this transaction.')


class TransactionPhotoViewSet(PhotoViewSet):
    def get_queryset(self):
        return TransactionPhoto.objects.filter(transaction__mob__board__in=Board.accessible_to(self.request.user))


class PlaceViewSet(viewsets.ViewSet):
    """Google Maps place search (`GET places/`) and coordinate lookup (`GET places/{place_id}/`)."""

    lookup_value_regex = r'[^/]+'

    def list(self, request):
        serializer = PlaceSearchSerializer(data=request.query_params)
        serializer.is_valid(raise_exception=True)
        return Response(search_places(**serializer.validated_data))

    def retrieve(self, request, pk=None):
        return Response(get_place_location(pk or '', session=request.query_params.get('session', '')))
