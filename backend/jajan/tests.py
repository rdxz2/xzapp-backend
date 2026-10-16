import csv
import io
from datetime import date
from decimal import Decimal
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from rest_framework.test import APIClient
from .models import Board, MOB, Category, Transaction, UserSettings
from .serializers import TransactionSerializer


class JajanModelAndPeriodTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def test_mob_period_standard(self):
        board = Board.objects.create(name="Monthly Spending")
        start_date, end_date = board.get_period_for_mob("2026-10")
        self.assertEqual(start_date.isoformat(), "2026-10-01")
        self.assertEqual(end_date.isoformat(), "2026-10-31")

        start_feb, end_feb = board.get_period_for_mob("2026-02")
        self.assertEqual(start_feb.isoformat(), "2026-02-01")
        self.assertEqual(end_feb.isoformat(), "2026-02-28")

    def test_get_mob_for_date(self):
        board = Board.objects.create(name="Standard Board")
        self.assertEqual(board.get_mob_for_date(date(2026, 9, 25)), "2026-09")
        self.assertEqual(board.get_mob_for_date(date(2026, 10, 24)), "2026-10")
        self.assertEqual(board.get_mob_for_date(date(2026, 10, 25)), "2026-10")
        self.assertEqual(board.get_mob_for_date(date(2026, 12, 25)), "2026-12")
        self.assertEqual(board.get_mob_for_date(date(2027, 1, 5)), "2027-01")

    def test_board_creation(self):
        response = self.client.post("/api/boards/", {
            "name": "My Main Board",
            "income": "5000000.00"
        }, format="json")
        self.assertEqual(response.status_code, 201)
        board_id = response.data["id"]
        board = Board.objects.get(id=board_id)
        self.assertEqual(board.name, "My Main Board")

    def test_mob_current_day_direct_creation_and_category_clone(self):
        res = self.client.post("/api/boards/", {"name": "Test Board", "income": "10000000.00"}, format="json")
        board_id = res.data["id"]
        board = Board.objects.get(id=board_id)
        current_mob = board.get_mob_for_date(date.today())

        # 1. Accessing current MOB directly creates it with initial Expenses category with budget 0
        response1 = self.client.get(f"/api/boards/{board_id}/mob_data/?mob={current_mob}")
        self.assertEqual(response1.status_code, 200)
        self.assertTrue(response1.data.get("is_new_mob"))
        self.assertEqual(Decimal(str(response1.data["income"])), Decimal("10000000.00"))
        self.assertEqual(len(response1.data["categories"]), 1)
        self.assertEqual(response1.data["categories"][0]["name"], "Expenses")
        self.assertEqual(Decimal(str(response1.data["categories"][0]["monthly_budget"])), Decimal("0.00"))

        # Add another category to current MOB
        cat_res = self.client.post("/api/categories/", {
            "mob": response1.data["mob_id"],
            "name": "Dining",
            "monthly_budget": "2000000.00"
        }, format="json")
        self.assertEqual(cat_res.status_code, 201)

        # 2. Accessing a non-current MOB without auto_create=true asks user (exists: False)
        other_mob = "2028-05"
        check_res = self.client.get(f"/api/boards/{board_id}/mob_data/?mob={other_mob}")
        self.assertEqual(check_res.status_code, 200)
        self.assertFalse(check_res.data.get("exists", True))

        # 3. Accessing with auto_create=true creates it, cloning categories from latest MOB
        create_res = self.client.get(f"/api/boards/{board_id}/mob_data/?mob={other_mob}&auto_create=true")
        self.assertEqual(create_res.status_code, 200)
        self.assertTrue(create_res.data.get("is_new_mob"))
        cats = create_res.data["categories"]
        cat_names = [c["name"] for c in cats]
        self.assertIn("Expenses", cat_names)
        self.assertIn("Dining", cat_names)
        dining_cat = next(c for c in cats if c["name"] == "Dining")
        self.assertEqual(Decimal(str(dining_cat["monthly_budget"])), Decimal("2000000.00"))

    def test_mob_income_definition_and_update(self):
        res = self.client.post("/api/boards/", {
            "name": "Budget Board",
            "income": "5000000.00"
        }, format="json")
        board_id = res.data["id"]

        # Create MOB 2026-10 with auto_create
        mob_res = self.client.get(f"/api/boards/{board_id}/mob_data/?mob=2026-10&auto_create=true")
        mob_id = mob_res.data["mob_id"]
        cat_id = mob_res.data["categories"][0]["id"]

        # Update MOB income directly via MOBViewSet
        patch_res = self.client.patch(f"/api/mobs/{mob_id}/", {"income": "6000000.00"}, format="json")
        self.assertEqual(patch_res.status_code, 200)
        self.assertEqual(Decimal(str(patch_res.data["income"])), Decimal("6000000.00"))

        # Add an expense (-2,000,000) and an extra income (+500,000)
        self.client.post("/api/transactions/", {
            "category": cat_id,
            "date": "2026-10-02",
            "name": "Groceries",
            "amount": "2000000.00",
            "type": "expense"
        }, format="json")

        self.client.post("/api/transactions/", {
            "category": cat_id,
            "date": "2026-10-05",
            "name": "Freelance Bonus",
            "amount": "500000.00",
            "type": "income"
        }, format="json")

        # Verify stats
        res_check = self.client.get(f"/api/boards/{board_id}/mob_data/?mob=2026-10")
        stats = res_check.data["stats"]

        self.assertEqual(Decimal(str(stats["starting_balance"])), Decimal("0.00"))
        self.assertEqual(Decimal(str(stats["defined_income"])), Decimal("6000000.00"))
        self.assertEqual(Decimal(str(stats["total_income"])), Decimal("6500000.00"))
        self.assertEqual(Decimal(str(stats["total_expenses"])), Decimal("-2000000.00"))
        self.assertEqual(Decimal(str(stats["net_change"])), Decimal("4500000.00"))
        self.assertEqual(Decimal(str(stats["ending_balance"])), Decimal("4500000.00"))

    def test_ledger_chaining_with_mob_income(self):
        res = self.client.post("/api/boards/", {
            "name": "Chain Board",
            "income": "5000000.00"
        }, format="json")
        board_id = res.data["id"]

        # MOB 1: 2026-09
        mob1_res = self.client.get(f"/api/boards/{board_id}/mob_data/?mob=2026-09&auto_create=true")
        cat1_id = mob1_res.data["categories"][0]["id"]
        # Expense: -1,500,000
        self.client.post("/api/transactions/", {
            "category": cat1_id,
            "date": "2026-09-10",
            "name": "Rent",
            "amount": "1500000.00",
            "type": "expense"
        }, format="json")

        # MOB 1 Ending balance = 0 + 5,000,000 - 1,500,000 = 3,500,000

        # MOB 2: 2026-10 -> Starting balance must be 3,500,000!
        mob2_res = self.client.get(f"/api/boards/{board_id}/mob_data/?mob=2026-10&auto_create=true")
        stats2 = mob2_res.data["stats"]
        self.assertEqual(Decimal(str(stats2["starting_balance"])), Decimal("3500000.00"))

    def test_transaction_type_toggle_and_amount_sign(self):
        res = self.client.post("/api/boards/", {"name": "Sign Board"}, format="json")
        board_id = res.data["id"]
        mob_res = self.client.get(f"/api/boards/{board_id}/mob_data/?mob=2026-10&auto_create=true")
        cat_id = mob_res.data["categories"][0]["id"]

        # Create expense
        tx1_res = self.client.post("/api/transactions/", {
            "category": cat_id,
            "date": "2026-10-01",
            "name": "Coffee",
            "amount": "40000.00",
            "type": "expense"
        }, format="json")
        self.assertEqual(tx1_res.status_code, 201)
        self.assertEqual(Decimal(str(tx1_res.data["amount"])), Decimal("-40000.00"))
        self.assertEqual(tx1_res.data["type"], "expense")

        # Create income
        tx2_res = self.client.post("/api/transactions/", {
            "category": cat_id,
            "date": "2026-10-02",
            "name": "Refund",
            "amount": "15000.00",
            "type": "income"
        }, format="json")
        self.assertEqual(tx2_res.status_code, 201)
        self.assertEqual(Decimal(str(tx2_res.data["amount"])), Decimal("15000.00"))
        self.assertEqual(tx2_res.data["type"], "income")

    def test_board_csv_import_across_mobs(self):
        res = self.client.post("/api/boards/", {"name": "CSV Board"}, format="json")
        board_id = res.data["id"]

        csv_content = (
            b"trx_date,category,name,amount,note\n"
            b"2026-09-26,Groceries,Supermarket,-150000,Weekly groceries\n"
            b"2026-10-01,Food,Restaurant,-50000,Dinner\n"
            b"2026-10-26,Groceries,Snacks,-30000,Snacks\n"
        )
        csv_file = SimpleUploadedFile("transactions.csv", csv_content, content_type="text/csv")
        import_res = self.client.post(f"/api/boards/{board_id}/import_csv/", {"file": csv_file}, format="multipart")
        self.assertEqual(import_res.status_code, 201)
        self.assertEqual(import_res.data["count"], 3)

        # 2026-09-26 belongs to MOB 2026-09
        mob09_res = self.client.get(f"/api/boards/{board_id}/mob_data/?mob=2026-09")
        cats09 = {c["name"]: len(c["transactions"]) for c in mob09_res.data["categories"]}
        self.assertIn("Groceries", cats09)
        self.assertEqual(cats09["Groceries"], 1)

        # 2026-10-01 and 2026-10-26 belong to MOB 2026-10
        mob10_res = self.client.get(f"/api/boards/{board_id}/mob_data/?mob=2026-10")
        cats10 = {c["name"]: len(c["transactions"]) for c in mob10_res.data["categories"]}
        self.assertIn("Groceries", cats10)
        self.assertEqual(cats10["Groceries"], 1)
        self.assertIn("Food", cats10)
        self.assertEqual(cats10["Food"], 1)

    def test_board_csv_export(self):
        res = self.client.post("/api/boards/", {"name": "Export Board"}, format="json")
        board_id = res.data["id"]

        mob_res = self.client.get(f"/api/boards/{board_id}/mob_data/?mob=2026-10&auto_create=true")
        cat_id = mob_res.data["categories"][0]["id"]

        self.client.post("/api/transactions/", {
            "category": cat_id,
            "date": "2026-10-05",
            "name": "Coffee",
            "amount": "25000.00",
            "type": "expense"
        }, format="json")

        export_res = self.client.get(f"/api/boards/{board_id}/export_csv/")
        self.assertEqual(export_res.status_code, 200)
        content = export_res.content.decode("utf-8")
        reader = list(csv.reader(io.StringIO(content)))
        self.assertEqual(len(reader), 2)
        self.assertEqual(reader[0], ["mob_date", "trx_date", "category", "name", "amount", "note"])
        self.assertEqual(reader[1], ["2026-10", "2026-10-05", "Expenses", "Coffee", "-25000", ""])

    def test_board_csv_import_with_mob_date(self):
        res = self.client.post("/api/boards/", {"name": "MOB Date Board"}, format="json")
        board_id = res.data["id"]

        # Transaction 1: trx_date in September, but mob_date explicitly set to 2026-10 (YYYY-MM)
        # Transaction 2: trx_date in October, mob_date set to 2026-10-01 (YYYY-MM-DD)
        # Transaction 3: trx_date in November, no mob_date (fallback to 2026-11)
        csv_content = (
            b"mob_date,trx_date,category,name,amount,note\n"
            b"2026-10,2026-09-28,Groceries,Late Sept Groceries,-45000,Belongs to October MOB\n"
            b"2026-10-01,2026-10-05,Food,Lunch,-25000,Full date in mob_date\n"
            b",2026-11-02,Groceries,Snacks,-15000,Fallback to trx_date MOB\n"
        )
        csv_file = SimpleUploadedFile("transactions_mob.csv", csv_content, content_type="text/csv")
        import_res = self.client.post(f"/api/boards/{board_id}/import_csv/", {"file": csv_file}, format="multipart")
        self.assertEqual(import_res.status_code, 201)
        self.assertEqual(import_res.data["count"], 3)

        # MOB 2026-10 should have both "Late Sept Groceries" and "Lunch"
        mob10_res = self.client.get(f"/api/boards/{board_id}/mob_data/?mob=2026-10")
        cats10 = {c["name"]: c["transactions"] for c in mob10_res.data["categories"]}
        self.assertIn("Groceries", cats10)
        self.assertEqual(len(cats10["Groceries"]), 1)
        # Verify transaction date is preserved as 2026-09-28 under MOB 2026-10!
        self.assertEqual(cats10["Groceries"][0]["date"], "2026-09-28")
        self.assertEqual(cats10["Groceries"][0]["name"], "Late Sept Groceries")

        self.assertIn("Food", cats10)
        self.assertEqual(len(cats10["Food"]), 1)
        self.assertEqual(cats10["Food"][0]["date"], "2026-10-05")

        # MOB 2026-11 should have "Snacks"
        mob11_res = self.client.get(f"/api/boards/{board_id}/mob_data/?mob=2026-11")
        cats11 = {c["name"]: c["transactions"] for c in mob11_res.data["categories"]}
        self.assertIn("Groceries", cats11)
        self.assertEqual(len(cats11["Groceries"]), 1)
        self.assertEqual(cats11["Groceries"][0]["name"], "Snacks")

    def test_board_csv_import_invalid_mob_date(self):
        res = self.client.post("/api/boards/", {"name": "Invalid MOB Board"}, format="json")
        board_id = res.data["id"]

        csv_content = (
            b"mob_date,trx_date,category,name,amount,note\n"
            b"not-a-date,2026-10-01,Food,Lunch,-25000,Invalid\n"
        )
        csv_file = SimpleUploadedFile("invalid.csv", csv_content, content_type="text/csv")
        import_res = self.client.post(f"/api/boards/{board_id}/import_csv/", {"file": csv_file}, format="multipart")
        self.assertEqual(import_res.status_code, 400)
        self.assertIn("Invalid mob_date format", import_res.data["details"][0])

    def test_insights_endpoint(self):
        res1 = self.client.post("/api/boards/", {"name": "Board 1", "income": "10000000.00"}, format="json")
        b1_id = res1.data["id"]

        # Generate MOB 2026-10
        mob_res = self.client.get(f"/api/boards/{b1_id}/mob_data/?mob=2026-10&auto_create=true")
        cat_id = mob_res.data["categories"][0]["id"]

        self.client.post("/api/transactions/", {
            "category": cat_id,
            "date": "2026-10-05",
            "name": "Groceries",
            "amount": "1500000.00",
            "type": "expense"
        }, format="json")

        insights_res = self.client.get(f"/api/boards/insights/?board_ids={b1_id}&mob=2026-10")
        self.assertEqual(insights_res.status_code, 200)
        data = insights_res.data
        self.assertEqual(data["summary"]["total_income"], 10000000.0)
        self.assertEqual(data["summary"]["total_expenses"], 1500000.0)
        self.assertEqual(data["summary"]["net_savings"], 8500000.0)

    def test_transactions_from_any_date_in_mob(self):
        res = self.client.post("/api/boards/", {"name": "Free Date Board", "income": "1000000.00"}, format="json")
        board_id = res.data["id"]

        # MOB 2026-10
        mob_res = self.client.get(f"/api/boards/{board_id}/mob_data/?mob=2026-10&auto_create=true")
        cat_id = mob_res.data["categories"][0]["id"]

        # Add a transaction with a date from August (2026-08-15) and another from November (2026-11-20)
        self.client.post("/api/transactions/", {
            "category": cat_id,
            "date": "2026-11-20",
            "name": "Late November Bill",
            "amount": "100000.00",
            "type": "expense"
        }, format="json")

        self.client.post("/api/transactions/", {
            "category": cat_id,
            "date": "2026-08-15",
            "name": "Early August Receipt",
            "amount": "50000.00",
            "type": "expense"
        }, format="json")

        mob_data = self.client.get(f"/api/boards/{board_id}/mob_data/?mob=2026-10").data
        txs = mob_data["categories"][0]["transactions"]
        self.assertEqual(len(txs), 2)
        # Should be ordered by date asc
        self.assertEqual(txs[0]["name"], "Early August Receipt")
        self.assertEqual(txs[0]["date"], "2026-08-15")
        self.assertEqual(txs[1]["name"], "Late November Bill")
        self.assertEqual(txs[1]["date"], "2026-11-20")

        # Stats must include both expenses (-150,000)
        self.assertEqual(Decimal(str(mob_data["stats"]["total_expenses"])), Decimal("-150000.00"))

    def test_category_starting_balance_carryover_and_overspend_prevention(self):
        res = self.client.post("/api/boards/", {"name": "Jajan Board", "income": "10000000.00"}, format="json")
        board_id = res.data["id"]

        # 1. MOB 2026-06
        mob06_res = self.client.get(f"/api/boards/{board_id}/mob_data/?mob=2026-06&auto_create=true")
        mob06_id = mob06_res.data["mob_id"]

        # Create Category "Jajan" with 2,100,000 budget
        cat_res = self.client.post("/api/categories/", {
            "mob": mob06_id,
            "name": "Jajan",
            "monthly_budget": "2100000.00"
        }, format="json")
        self.assertEqual(cat_res.status_code, 201)
        jajan06_id = cat_res.data["id"]

        # Spend 1,978,205 in June (leaving exactly 121,795)
        tx_res = self.client.post("/api/transactions/", {
            "category": jajan06_id,
            "date": "2026-06-15",
            "name": "June Snacks",
            "amount": "1978205.00",
            "type": "expense"
        }, format="json")
        self.assertEqual(tx_res.status_code, 201)

        # 2. MOB 2026-07 auto_create
        mob07_res = self.client.get(f"/api/boards/{board_id}/mob_data/?mob=2026-07&auto_create=true")
        self.assertEqual(mob07_res.status_code, 200)

        jajan07 = next(c for c in mob07_res.data["categories"] if c["name"] == "Jajan")
        # Check starting_balance carried over exactly 121,795.00
        self.assertEqual(Decimal(str(jajan07["starting_balance"])), Decimal("121795.00"))
        self.assertEqual(Decimal(str(jajan07["monthly_budget"])), Decimal("2100000.00"))

        # Update July Jajan monthly_budget to 2,000,000
        jajan07_id = jajan07["id"]
        patch_cat_res = self.client.patch(f"/api/categories/{jajan07_id}/", {
            "monthly_budget": "2000000.00"
        }, format="json")
        self.assertEqual(patch_cat_res.status_code, 200)

        # Effective total budget for July = 2,000,000 + 121,795 = 2,121,795.00
        # Try to spend 2,121,796 (1 rupiah over) -> must be blocked with 400!
        overspend_res = self.client.post("/api/transactions/", {
            "category": jajan07_id,
            "date": "2026-07-02",
            "name": "Too expensive",
            "amount": "2121796.00",
            "type": "expense"
        }, format="json")
        self.assertEqual(overspend_res.status_code, 400)
        self.assertIn("exceeds remaining category budget", str(overspend_res.data))

        # Spend exactly 2,121,795.00 -> should succeed
        valid_res = self.client.post("/api/transactions/", {
            "category": jajan07_id,
            "date": "2026-07-02",
            "name": "Exact total budget",
            "amount": "2121795.00",
            "type": "expense"
        }, format="json")
        self.assertEqual(valid_res.status_code, 201)

        # Further expense is blocked because remaining is 0
        extra_res = self.client.post("/api/transactions/", {
            "category": jajan07_id,
            "date": "2026-07-03",
            "name": "One more candy",
            "amount": "100.00",
            "type": "expense"
        }, format="json")
        self.assertEqual(extra_res.status_code, 400)

    def test_category_income_raises_quota(self):
        board_id = self.client.post("/api/boards/", {"name": "Krom Board", "income": "1500000.00"}, format="json").data["id"]
        mob09 = self.client.get(f"/api/boards/{board_id}/mob_data/?mob=2026-09&auto_create=true").data
        cat_id = mob09["categories"][0]["id"]
        self.assertEqual(self.client.patch(f"/api/categories/{cat_id}/", {"name": "Jajan", "monthly_budget": "1500000.00"}, format="json").status_code, 200)

        def post_tx(name, amount, tx_type, **extra):
            return self.client.post("/api/transactions/", {
                "category": cat_id, "date": "2026-09-10", "name": name, "amount": amount, "type": tx_type, **extra,
            }, format="json")

        self.assertEqual(post_tx("Snacks", "1500000.00", "expense").status_code, 201)
        self.assertEqual(post_tx("Over", "100.00", "expense").status_code, 400)

        # Extra income in the category (unpaid too) raises its quota without touching MOB income
        krom = post_tx("Krom", "250000.00", "income", is_paid=False)
        self.assertEqual(krom.status_code, 201)
        self.assertEqual(post_tx("Dinner", "200000.00", "expense").status_code, 201)
        self.assertEqual(post_tx("Over", "50001.00", "expense").status_code, 400)

        # Income cannot be lowered, flipped to expense or deleted while it covers expenses
        krom_id = krom.data["id"]
        self.assertEqual(self.client.patch(f"/api/transactions/{krom_id}/", {"amount": "100000.00"}, format="json").status_code, 400)
        self.assertEqual(self.client.patch(f"/api/transactions/{krom_id}/", {"type": "expense"}, format="json").status_code, 400)
        self.assertEqual(self.client.delete(f"/api/transactions/{krom_id}/").status_code, 400)
        self.assertEqual(self.client.patch(f"/api/transactions/{krom_id}/", {"amount": "200000.00"}, format="json").status_code, 200)
        self.assertEqual(Decimal(str(Transaction.objects.get(id=krom_id).amount)), Decimal("200000.00"))

        # Budget cannot drop below expenses net of category income (1,700,000 - 200,000)
        self.assertEqual(self.client.patch(f"/api/categories/{cat_id}/", {"monthly_budget": "1499999.00"}, format="json").status_code, 400)

        # MOB extra income reflects the category income; leftover carries over
        self.assertEqual(self.client.patch(f"/api/transactions/{krom_id}/", {"amount": "250000.00"}, format="json").status_code, 200)
        mob09 = self.client.get(f"/api/boards/{board_id}/mob_data/?mob=2026-09").data
        self.assertEqual(Decimal(str(mob09["stats"]["expected_income"])), Decimal("1750000.00"))
        mob10 = self.client.get(f"/api/boards/{board_id}/mob_data/?mob=2026-10&auto_create=true").data
        jajan10 = next(c for c in mob10["categories"] if c["name"] == "Jajan")
        self.assertEqual(Decimal(str(jajan10["starting_balance"])), Decimal("50000.00"))



class UserSettingsApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def test_get_creates_defaults(self):
        res = self.client.get("/api/settings/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(Decimal(res.data["expense_shade_min"]), Decimal("0.00"))
        self.assertEqual(Decimal(res.data["expense_shade_max"]), Decimal("1000000.00"))
        self.assertEqual(Decimal(res.data["income_shade_min"]), Decimal("0.00"))
        self.assertEqual(Decimal(res.data["income_shade_max"]), Decimal("1000000.00"))
        self.assertEqual(UserSettings.objects.count(), 1)

    def test_patch_updates_singleton(self):
        res = self.client.patch("/api/settings/", {
            "expense_shade_min": "200000",
            "expense_shade_max": "1000000",
        }, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(Decimal(res.data["expense_shade_min"]), Decimal("200000.00"))
        self.assertEqual(UserSettings.objects.count(), 1)
        self.assertEqual(self.client.get("/api/settings/").data["expense_shade_min"], "200000.00")

    def test_patch_rejects_max_not_above_min(self):
        res = self.client.patch("/api/settings/", {"expense_shade_min": "1000000"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("expense_shade_max", res.data)

    def test_patch_rejects_negative_min(self):
        res = self.client.patch("/api/settings/", {"expense_shade_min": "-1"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("expense_shade_min", res.data)

    def test_patch_income_range_independent_of_expense(self):
        res = self.client.patch("/api/settings/", {
            "income_shade_min": "500000",
            "income_shade_max": "5000000",
        }, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(Decimal(res.data["income_shade_min"]), Decimal("500000.00"))
        self.assertEqual(Decimal(res.data["income_shade_max"]), Decimal("5000000.00"))
        self.assertEqual(Decimal(res.data["expense_shade_min"]), Decimal("0.00"))
        self.assertEqual(Decimal(res.data["expense_shade_max"]), Decimal("1000000.00"))

    def test_patch_rejects_income_max_not_above_min(self):
        res = self.client.patch("/api/settings/", {"income_shade_min": "1000000"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("income_shade_max", res.data)

    def test_patch_rejects_negative_income_min(self):
        res = self.client.patch("/api/settings/", {"income_shade_min": "-1"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("income_shade_min", res.data)
