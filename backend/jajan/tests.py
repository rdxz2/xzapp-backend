from decimal import Decimal
from django.test import TestCase
from .models import Board, Category, Transaction

class JajanModelAndPeriodTests(TestCase):
    def test_mob_period_day_25(self):
        board = Board.objects.create(name="Monthly Spending", reset_day=25)
        # For 2026-10 MOB with reset_day 25:
        # Start date should be 2026-09-25
        # End date should be 2026-10-24
        start_date, end_date = board.get_period_for_mob("2026-10")
        self.assertEqual(start_date.isoformat(), "2026-09-25")
        self.assertEqual(end_date.isoformat(), "2026-10-24")

    def test_mob_period_day_1(self):
        board = Board.objects.create(name="Monthly Spending", reset_day=1)
        start_date, end_date = board.get_period_for_mob("2026-02")
        self.assertEqual(start_date.isoformat(), "2026-02-01")
        self.assertEqual(end_date.isoformat(), "2026-02-28")

    def test_transaction_creation_and_sign(self):
        board = Board.objects.create(name="Test Board", reset_day=25, initial_starting_balance=Decimal('100.00'))
        inc_cat = Category.objects.create(board=board, name="Income", category_type=Category.CategoryType.INCOME)
        exp_cat = Category.objects.create(board=board, name="Expenses", category_type=Category.CategoryType.EXPENSE)

        # Post via serializer or api
        from .serializers import TransactionSerializer
        serializer_inc = TransactionSerializer(data={'category': inc_cat.id, 'date': '2026-09-26', 'name': 'Salary', 'amount': '2000000.00'})
        self.assertTrue(serializer_inc.is_valid())
        tx_inc = serializer_inc.save()
        self.assertEqual(tx_inc.amount, Decimal('2000000.00'))

        serializer_exp = TransactionSerializer(data={'category': exp_cat.id, 'date': '2026-09-26', 'name': 'Coffee', 'amount': '42500.00'})
        self.assertTrue(serializer_exp.is_valid())
        tx_exp = serializer_exp.save()
        self.assertEqual(tx_exp.amount, Decimal('-42500.00'))
