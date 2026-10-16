from django.http import HttpResponse
from rest_framework import viewsets, status
from rest_framework.views import APIView
from rest_framework.decorators import action
from rest_framework.response import Response

from .models import Board, MOB, Category, Transaction, UserSettings
from .serializers import (
    BoardSerializer,
    MOBSerializer,
    CategorySerializer,
    TransactionSerializer,
    UserSettingsSerializer,
)
from .services import (
    get_mob_data,
    import_board_csv,
    export_board_csv,
    import_category_csv,
    calculate_insights,
    ensure_income_category,
)


class BoardViewSet(viewsets.ModelViewSet):
    queryset = Board.objects.all()
    serializer_class = BoardSerializer

    def perform_create(self, serializer):
        board = serializer.save()
        ensure_income_category(board)

    @action(detail=True, methods=['get'])
    def mob_data(self, request, pk=None):
        """
        Retrieves all data for a specific MOB (Month-Of-Book), e.g. ?mob=2026-10.
        Delegates calculation and auto-creation to mob_service.
        """
        board = self.get_object()
        mob = request.query_params.get('mob')
        auto_create_param = request.query_params.get('auto_create')

        data, error, status_code = get_mob_data(
            board=board,
            mob=mob,
            auto_create_param=auto_create_param,
        )
        if error:
            return Response(error, status=status_code)
        return Response(data, status=status_code)

    @action(detail=True, methods=['post'])
    def import_csv(self, request, pk=None):
        """
        Imports transactions from a CSV file into this board across MOBs and categories.
        Delegates file parsing and transaction persistence to csv_service.
        """
        board = self.get_object()
        file_obj = request.FILES.get('file')

        data, error, status_code = import_board_csv(board=board, file_obj=file_obj)
        if error:
            return Response(error, status=status_code)
        return Response(data, status=status_code)

    @action(detail=True, methods=['get'])
    def export_csv(self, request, pk=None):
        """
        Exports all transactions for this board across all categories and MOBs into a CSV file.
        Delegates formatting to csv_service.
        """
        board = self.get_object()
        csv_content, filename = export_board_csv(board)

        response = HttpResponse(csv_content, content_type='text/csv; charset=utf-8')
        response['Content-Disposition'] = f'attachment; filename="{filename}"'
        return response

    @action(detail=False, methods=['get'])
    def insights(self, request):
        """
        Dashboard insights endpoint supporting:
        - board_ids: list of board IDs or empty/omitted for ALL boards
        - start_mob: YYYY-MM
        - end_mob: YYYY-MM (or single mob if both are same or start_mob only)
        - mob: convenience for single MOB
        Delegates aggregation to insight_service.
        """
        data, error, status_code = calculate_insights(
            board_ids_param=request.query_params.get('board_ids', ''),
            mob_single=request.query_params.get('mob'),
            start_mob_param=request.query_params.get('start_mob'),
            end_mob_param=request.query_params.get('end_mob'),
        )
        if error:
            return Response(error, status=status_code)
        return Response(data, status=status_code)


class MOBViewSet(viewsets.ModelViewSet):
    queryset = MOB.objects.all()
    serializer_class = MOBSerializer


class CategoryViewSet(viewsets.ModelViewSet):
    serializer_class = CategorySerializer

    def get_queryset(self):
        qs = Category.objects.all()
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
            return Response({'error': 'The income category cannot be deleted.'}, status=status.HTTP_400_BAD_REQUEST)

        mob_str = request.query_params.get('mob')
        if mob_str:
            category.transactions.filter(mob__mob_str__gte=mob_str).delete()
        if not mob_str or not category.transactions.exists():
            category.delete()
        else:
            category.archived_from = mob_str
            category.save(update_fields=['archived_from'])
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['post'])
    def import_csv(self, request, pk=None):
        """
        Imports transactions from a CSV file into this category.
        Delegates parsing to csv_service.
        """
        category = self.get_object()
        file_obj = request.FILES.get('file')

        data, error, status_code = import_category_csv(category=category, file_obj=file_obj)
        if error:
            return Response(error, status=status_code)
        return Response(data, status=status_code)

    @action(detail=False, methods=['post'])
    def reorder(self, request):
        """
        Reorders a board's categories (shared by all its MOBs).
        Body: { "category_ids": [3, 1, 2] }
        """
        category_ids = request.data.get('category_ids')
        if not isinstance(category_ids, list):
            return Response({'error': 'category_ids must be a list of integers'}, status=status.HTTP_400_BAD_REQUEST)

        categories = Category.objects.filter(id__in=category_ids)
        cat_map = {cat.id: cat for cat in categories}

        updates = []
        for idx, cat_id in enumerate(category_ids):
            if cat_id in cat_map:
                cat = cat_map[cat_id]
                cat.order = idx
                updates.append(cat)

        Category.objects.bulk_update(updates, ['order'])
        return Response({'success': True})


class TransactionViewSet(viewsets.ModelViewSet):
    queryset = Transaction.objects.all()
    serializer_class = TransactionSerializer

    @action(detail=True, methods=['post'])
    def move_date(self, request, pk=None):
        """
        Moves transaction to another date within the same category and MOB.
        Body: { "date": "2026-10-05" }
        """
        transaction = self.get_object()
        new_date = request.data.get('date')
        if not new_date:
            return Response({'error': 'date is required'}, status=status.HTTP_400_BAD_REQUEST)

        transaction.date = new_date
        transaction.save()
        return Response(TransactionSerializer(transaction).data)


class UserSettingsView(APIView):
    """Singleton settings resource: GET returns (creating defaults if needed), PATCH updates."""

    def _get_settings(self, request):
        user = request.user if request.user.is_authenticated else None
        settings_obj, _ = UserSettings.objects.get_or_create(user=user)
        return settings_obj

    def get(self, request):
        return Response(UserSettingsSerializer(self._get_settings(request)).data)

    def patch(self, request):
        serializer = UserSettingsSerializer(self._get_settings(request), data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)
