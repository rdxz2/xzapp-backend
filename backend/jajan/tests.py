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

    def test_transaction_type_toggle(self):
        board = Board.objects.create(name="Test Board", reset_day=25)
        inc_cat = Category.objects.create(board=board, name="Income", category_type=Category.CategoryType.INCOME)
        exp_cat = Category.objects.create(board=board, name="Expenses", category_type=Category.CategoryType.EXPENSE)

        from .serializers import TransactionSerializer

        # Income toggle in Expense category -> must be positive
        s1 = TransactionSerializer(data={
            'category': exp_cat.id,
            'date': '2026-09-26',
            'name': 'Cashback / Refund',
            'amount': '15000.00',
            'type': 'income'
        })
        self.assertTrue(s1.is_valid())
        tx1 = s1.save()
        self.assertEqual(tx1.amount, Decimal('15000.00'))
        self.assertEqual(s1.data['type'], 'income')

        # Expense toggle in Income category -> must be negative
        s2 = TransactionSerializer(data={
            'category': inc_cat.id,
            'date': '2026-09-26',
            'name': 'Tax Deduction',
            'amount': '25000.00',
            'type': 'expense'
        })
        self.assertTrue(s2.is_valid())
        tx2 = s2.save()
        self.assertEqual(tx2.amount, Decimal('-25000.00'))
        self.assertEqual(s2.data['type'], 'expense')

    def test_category_csv_import(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        from rest_framework.test import APIClient

        board = Board.objects.create(name="Test Board", reset_day=25)
        exp_cat = Category.objects.create(board=board, name="Expenses", category_type=Category.CategoryType.EXPENSE)
        client = APIClient()

        csv_content = b"trx_date,name,amount,note\n2026-10-01,Groceries,50000,Supermarket\n2026-10-02,Coffee,25000,Cafe"
        csv_file = SimpleUploadedFile("transactions.csv", csv_content, content_type="text/csv")

        response = client.post(f"/api/categories/{exp_cat.id}/import_csv/", {"file": csv_file}, format="multipart")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["count"], 2)

        txs = Transaction.objects.filter(category=exp_cat).order_by('date')
        self.assertEqual(txs.count(), 2)
        self.assertEqual(txs[0].name, "Groceries")
        self.assertEqual(txs[0].amount, Decimal("-50000.00"))
        self.assertEqual(txs[0].note, "Supermarket")
        self.assertEqual(txs[1].name, "Coffee")
        self.assertEqual(txs[1].amount, Decimal("-25000.00"))

    def test_board_csv_import(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        from rest_framework.test import APIClient

        board = Board.objects.create(name="Test Board", reset_day=25)
        # Pre-existing category
        inc_cat = Category.objects.create(board=board, name="Salary", category_type=Category.CategoryType.INCOME, order=0)
        client = APIClient()

        # CSV with existing category and new categories, positive and negative amounts
        # Columns: trx_date, category, name, amount, note
        csv_content = (
            b"trx_date,category,name,amount,note\n"
            b"2026-10-01,Salary,Monthly Paycheck,10000000,October Salary\n"
            b"2026-10-02,Groceries,Supermarket,-150000,Weekly groceries\n"
            b"2026-10-03,Groceries,Refund,20000,Returned damaged item\n"
            b"2026-10-04,Utilities,Electric Bill,-350000,\n"
        )
        csv_file = SimpleUploadedFile("transactions.csv", csv_content, content_type="text/csv")

        response = client.post(f"/api/boards/{board.id}/import_csv/", {"file": csv_file}, format="multipart")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["count"], 4)

        # Check categories created
        categories = Category.objects.filter(board=board).order_by('order')
        self.assertEqual(categories.count(), 3)
        self.assertEqual([c.name for c in categories], ["Salary", "Groceries", "Utilities"])

        # Check transactions
        salary_txs = Transaction.objects.filter(category=inc_cat)
        self.assertEqual(salary_txs.count(), 1)
        self.assertEqual(salary_txs[0].amount, Decimal("10000000.00"))

        groceries_cat = Category.objects.get(board=board, name="Groceries")
        groceries_txs = Transaction.objects.filter(category=groceries_cat).order_by('date')
        self.assertEqual(groceries_txs.count(), 2)
        # Negative preserved
        self.assertEqual(groceries_txs[0].amount, Decimal("-150000.00"))
        # Positive in expense category preserved
        self.assertEqual(groceries_txs[1].amount, Decimal("20000.00"))

        utilities_cat = Category.objects.get(board=board, name="Utilities")
        util_txs = Transaction.objects.filter(category=utilities_cat)
        self.assertEqual(util_txs.count(), 1)
        self.assertEqual(util_txs[0].amount, Decimal("-350000.00"))
        self.assertEqual(util_txs[0].note, "")

    def test_board_csv_import_shuffled_columns(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        from rest_framework.test import APIClient

        board = Board.objects.create(name="Shuffled Board", reset_day=1)
        client = APIClient()

        # Shuffled columns: amount, note, name, trx_date, category
        csv_content = (
            b"amount,note,name,trx_date,category\n"
            b"-50000,Dinner with friends,Resto,2026-10-05,Dining\n"
            b"1500000,Bonus,Side Project,2026-10-06,Freelance\n"
        )
        csv_file = SimpleUploadedFile("transactions_shuffled.csv", csv_content, content_type="text/csv")

        response = client.post(f"/api/boards/{board.id}/import_csv/", {"file": csv_file}, format="multipart")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["count"], 2)

        dining_tx = Transaction.objects.get(category__name="Dining")
        self.assertEqual(dining_tx.amount, Decimal("-50000.00"))
        self.assertEqual(dining_tx.name, "Resto")
        self.assertEqual(dining_tx.note, "Dinner with friends")
        self.assertEqual(dining_tx.date.isoformat(), "2026-10-05")

        freelance_tx = Transaction.objects.get(category__name="Freelance")
        self.assertEqual(freelance_tx.amount, Decimal("1500000.00"))
        self.assertEqual(freelance_tx.name, "Side Project")
        self.assertEqual(freelance_tx.note, "Bonus")
        self.assertEqual(freelance_tx.date.isoformat(), "2026-10-06")

    def test_category_delete(self):
        from rest_framework.test import APIClient

        board = Board.objects.create(name="Test Board", reset_day=25)
        exp_cat = Category.objects.create(board=board, name="Expenses", category_type=Category.CategoryType.EXPENSE)
        Transaction.objects.create(category=exp_cat, date="2026-10-01", name="Food", amount=Decimal("-10000"))

        client = APIClient()
        response = client.delete(f"/api/categories/{exp_cat.id}/")
        self.assertEqual(response.status_code, 204)
        self.assertFalse(Category.objects.filter(id=exp_cat.id).exists())
        self.assertEqual(Transaction.objects.filter(category_id=exp_cat.id).count(), 0)

    def test_category_reorder(self):
        from rest_framework.test import APIClient

        board = Board.objects.create(name="Test Board", reset_day=25)
        cat1 = Category.objects.create(board=board, name="Cat 1", order=0)
        cat2 = Category.objects.create(board=board, name="Cat 2", order=1)
        cat3 = Category.objects.create(board=board, name="Cat 3", order=2)

        client = APIClient()
        response = client.post("/api/categories/reorder/", {"category_ids": [cat3.id, cat1.id, cat2.id]}, format="json")
        self.assertEqual(response.status_code, 200)

        self.assertEqual(Category.objects.get(id=cat3.id).order, 0)
        self.assertEqual(Category.objects.get(id=cat1.id).order, 1)
        self.assertEqual(Category.objects.get(id=cat2.id).order, 2)

    def test_create_category_last_order(self):
        from rest_framework.test import APIClient

        board = Board.objects.create(name="Test Board", reset_day=25)
        Category.objects.create(board=board, name="Income", order=0)
        Category.objects.create(board=board, name="Expenses", order=1)

        client = APIClient()
        response = client.post("/api/categories/", {
            "board": board.id,
            "name": "Food",
            "category_type": "expense"
        }, format="json")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["order"], 2)

    def test_board_update(self):
        from rest_framework.test import APIClient

        board = Board.objects.create(name="Original Name", reset_day=1, initial_starting_balance=Decimal('100.00'))
        client = APIClient()
        response = client.patch(f"/api/boards/{board.id}/", {
            "name": "Updated Bucket",
            "reset_day": 25,
            "initial_starting_balance": "500000.00"
        }, format="json")
        self.assertEqual(response.status_code, 200)
        board.refresh_from_db()
        self.assertEqual(board.name, "Updated Bucket")
        self.assertEqual(board.reset_day, 25)
        self.assertEqual(board.initial_starting_balance, Decimal('500000.00'))

