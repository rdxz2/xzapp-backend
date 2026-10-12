from datetime import date, timedelta
from decimal import Decimal
from django.db.models import Sum
from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.response import Response

from .models import Board, Category, Transaction
from .serializers import BoardSerializer, CategorySerializer, TransactionSerializer


class BoardViewSet(viewsets.ModelViewSet):
    queryset = Board.objects.all().prefetch_related('categories')
    serializer_class = BoardSerializer

    @action(detail=True, methods=['get'])
    def mob_data(self, request, pk=None):
        """
        Retrieves all data for a specific MOB (Month-Of-Book), e.g. ?mob=2026-10.
        Returns:
        - board info (name, reset_day, etc.)
        - date_range (start_date, end_date, dates list)
        - categories with:
            - sum
            - transactions grouped or ordered
        - stats:
            - starting_balance (chained from previous MOBs or initial)
            - total_income
            - total_expenses
            - net_change
            - ending_balance
            - remaining_percentage
        """
        board = self.get_object()
        mob = request.query_params.get('mob')
        if not mob:
            today = date.today()
            mob = today.strftime('%Y-%m')

        try:
            start_date, end_date = board.get_period_for_mob(mob)
        except Exception as e:
            return Response({'error': f'Invalid MOB format: {str(e)}'}, status=status.HTTP_400_BAD_REQUEST)

        # Generate list of all date strings in this period [start_date, end_date]
        dates = []
        curr = start_date
        while curr <= end_date:
            dates.append(curr.isoformat())
            curr += timedelta(days=1)

        # Transactions prior to start_date for this board (to calculate ledger chaining)
        prior_transactions_sum = Transaction.objects.filter(
            category__board=board,
            date__lt=start_date
        ).aggregate(total=Sum('amount'))['total'] or Decimal('0.00')

        starting_balance = board.initial_starting_balance + prior_transactions_sum

        # Categories & current period transactions
        categories_data = []
        mob_income = Decimal('0.00')
        mob_expenses = Decimal('0.00')

        for category in board.categories.all():
            txs = category.transactions.filter(
                date__gte=start_date,
                date__lte=end_date
            ).order_by('date', 'created_at', 'id')

            tx_serializer = TransactionSerializer(txs, many=True)
            cat_sum = txs.aggregate(total=Sum('amount'))['total'] or Decimal('0.00')

            if category.category_type == Category.CategoryType.INCOME:
                mob_income += cat_sum
            else:
                mob_expenses += cat_sum  # expense is negative in DB

            categories_data.append({
                'id': category.id,
                'name': category.name,
                'category_type': category.category_type,
                'order': category.order,
                'total': cat_sum,
                'transactions': tx_serializer.data,
            })

        net_change = mob_income + mob_expenses  # since mob_expenses is negative
        ending_balance = starting_balance + net_change

        # Remaining percentage calculation:
        # Total available funds in this MOB = starting_balance + mob_income
        total_funds = starting_balance + mob_income
        if total_funds > Decimal('0.00'):
            remaining_pct = (ending_balance / total_funds) * Decimal('100.00')
        else:
            remaining_pct = Decimal('0.00')

        return Response({
            'board': BoardSerializer(board).data,
            'mob': mob,
            'period': {
                'start_date': start_date.isoformat(),
                'end_date': end_date.isoformat(),
                'dates': dates,
            },
            'categories': categories_data,
            'stats': {
                'starting_balance': starting_balance,
                'total_income': mob_income,
                'total_expenses': mob_expenses,
                'net_change': net_change,
                'ending_balance': ending_balance,
                'remaining_percentage': round(float(remaining_pct), 2),
            }
        })


class CategoryViewSet(viewsets.ModelViewSet):
    queryset = Category.objects.all()
    serializer_class = CategorySerializer


class TransactionViewSet(viewsets.ModelViewSet):
    queryset = Transaction.objects.all()
    serializer_class = TransactionSerializer

    @action(detail=True, methods=['post'])
    def move_date(self, request, pk=None):
        """
        Moves transaction to another date within the same category.
        Body: { "date": "2026-10-05" }
        """
        transaction = self.get_object()
        new_date = request.data.get('date')
        if not new_date:
            return Response({'error': 'date is required'}, status=status.HTTP_400_BAD_REQUEST)
        
        transaction.date = new_date
        transaction.save()
        return Response(TransactionSerializer(transaction).data)
