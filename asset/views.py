from django.db.models import RestrictedError
from django.http import HttpResponse
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from xzapp.files import PhotoViewSet, reorder_photos, upload_photo
from xzapp.ordering import reorder
from xzapp.sharing import SharingViewSetMixin

from .csv_service import export_portfolio_csv, import_portfolio_csv
from .models import AssetTransaction, AssetTransactionPhoto, AssetType, Portfolio
from .serializers import (
    AssetTransactionPhotoSerializer,
    AssetTransactionSerializer,
    AssetTypeReorderSerializer,
    AssetTypeSerializer,
    PortfolioSerializer,
)
from .services import create_portfolio_with_defaults, get_portfolio_data, get_portfolio_suggestions

METHODS_WITHOUT_PUT = ['get', 'post', 'patch', 'delete', 'head', 'options']


class PortfolioViewSet(SharingViewSetMixin, viewsets.ModelViewSet):
    serializer_class = PortfolioSerializer
    http_method_names = METHODS_WITHOUT_PUT

    def get_queryset(self):
        return Portfolio.accessible_to(self.request.user).select_related('user').prefetch_related('shared_with')

    def perform_create(self, serializer):
        serializer.instance = create_portfolio_with_defaults(
            user=self.request.user,
            name=serializer.validated_data['name'],
        )

    def perform_update(self, serializer):
        self.require_owner(serializer.instance, self.request, 'Only the owner can rename this portfolio.')
        serializer.save()

    def perform_destroy(self, instance):
        self.require_owner(instance, self.request, 'Only the owner can delete this portfolio.')
        instance.delete()

    @action(detail=True, methods=['get'])
    def data(self, request, pk=None):
        """Full portfolio payload: summary (total, by_type, holdings with lots) + transactions."""
        return Response(get_portfolio_data(self.get_object(), AssetTransactionSerializer))

    @action(detail=True, methods=['get'])
    def suggestions(self, request, pk=None):
        """Autocomplete suggestions: descriptions, marketplaces, unit labels, lot prefixes, and open lots."""
        return Response(get_portfolio_suggestions(self.get_object()))

    @action(detail=True, methods=['post'])
    def import_csv(self, request, pk=None):
        file_obj = request.FILES.get('file')
        if not file_obj:
            raise ValidationError('Upload the CSV file in the "file" field.')
        count = import_portfolio_csv(self.get_object(), file_obj)
        return Response(
            {'success': True, 'count': count, 'message': f'Imported {count} transactions.'},
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=['get'])
    def export_csv(self, request, pk=None):
        csv_content, filename = export_portfolio_csv(self.get_object())
        response = HttpResponse(csv_content, content_type='text/csv; charset=utf-8')
        response['Content-Disposition'] = f'attachment; filename="{filename}"'
        return response


class AssetTypeViewSet(viewsets.ModelViewSet):
    serializer_class = AssetTypeSerializer
    http_method_names = METHODS_WITHOUT_PUT

    def get_queryset(self):
        qs = AssetType.objects.filter(portfolio__in=Portfolio.accessible_to(self.request.user))
        portfolio_id = self.request.query_params.get('portfolio')
        if portfolio_id:
            qs = qs.filter(portfolio_id=portfolio_id)
        return qs

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        try:
            instance.delete()
        except RestrictedError:
            count = instance.transactions.count()
            raise ValidationError(
                f'{instance.name} is used in {count} transaction{"" if count == 1 else "s"}.'
            )
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=['post'])
    def reorder(self, request):
        serializer = AssetTypeReorderSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        portfolio = serializer.validated_data['portfolio']
        reorder(portfolio.types.all(), serializer.validated_data['type_ids'], 'Some types are not in this portfolio.')
        return Response({'status': 'ok'})


class AssetTransactionViewSet(viewsets.ModelViewSet):
    serializer_class = AssetTransactionSerializer
    http_method_names = METHODS_WITHOUT_PUT

    def get_queryset(self):
        qs = (
            AssetTransaction.objects.filter(portfolio__in=Portfolio.accessible_to(self.request.user))
            .select_related('asset_type')
            .prefetch_related('photos')
        )
        portfolio_id = self.request.query_params.get('portfolio')
        if portfolio_id:
            qs = qs.filter(portfolio_id=portfolio_id)
        return qs

    @action(detail=True, methods=['post'])
    def photos(self, request, pk=None):
        txn = self.get_object()
        return upload_photo(request, AssetTransactionPhotoSerializer, after=txn.photos.all(), transaction=txn)

    @action(detail=True, methods=['post'], url_path='reorder-photos')
    def reorder_photos(self, request, pk=None):
        return reorder_photos(request, self.get_object().photos.all(), 'Some photos are not of this transaction.')


class AssetTransactionPhotoViewSet(PhotoViewSet):
    def get_queryset(self):
        return AssetTransactionPhoto.objects.filter(
            transaction__portfolio__in=Portfolio.accessible_to(self.request.user)
        )
