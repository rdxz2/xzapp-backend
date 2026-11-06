import csv
import io
from datetime import date
from decimal import Decimal
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import transaction
from django.db.models import ProtectedError
from django.test import TestCase
from rest_framework.test import APIClient
from .models import CATEGORY_COLOR_POOL, Board, MOB, Category, Transaction, UserSettings
from .services import get_attention


def dec(value) -> Decimal:
    return Decimal(str(value))


class FinanceTestCase(TestCase):
    def setUp(self):
        self.client = APIClient()

    def make_board(self, name="Board", categories=("Expenses",)):
        """Creates a board (which only gets the Income category) plus the given spending categories."""
        res = self.client.post("/api/finance/boards/", {"name": name}, format="json")
        self.assertEqual(res.status_code, 201)
        for category_name in categories:
            self.add_category(res.data["id"], category_name)
        return res.data["id"]

    def mob_data(self, board_id, mob, auto_create=True):
        url = f"/api/finance/boards/{board_id}/mob_data/?mob={mob}"
        if auto_create:
            url += "&auto_create=true"
        res = self.client.get(url)
        self.assertEqual(res.status_code, 200)
        return res.data

    def category(self, data, name):
        return next(c for c in data["categories"] if c["name"] == name)

    def add_category(self, board_id, name, budget_mode="rollover"):
        res = self.client.post(
            "/api/finance/categories/", {"board": board_id, "name": name, "budget_mode": budget_mode}, format="json",
        )
        self.assertEqual(res.status_code, 201, res.data)
        return res.data["id"]

    def post_tx(self, category_id, mob_id, tx_date, name, amount, tx_type, **extra):
        return self.client.post("/api/finance/transactions/", {
            "category": category_id, "mob": mob_id, "date": tx_date, "name": name,
            "amount": amount, "type": tx_type, **extra,
        }, format="json")


class FinanceModelAndPeriodTests(FinanceTestCase):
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
        self.assertEqual(board.get_mob_for_date(date(2026, 10, 25)), "2026-10")
        self.assertEqual(board.get_mob_for_date(date(2027, 1, 5)), "2027-01")

    def test_board_creation_adds_only_income_category(self):
        board_id = self.make_board("My Main Board", categories=())
        cats = list(Category.objects.filter(board_id=board_id).values_list("name", "is_income", "order"))
        self.assertEqual(cats, [("Income", True, 0)])

        # Opening a month does not add a spending category either
        data = self.mob_data(board_id, "2026-10")
        self.assertEqual([c["name"] for c in data["categories"]], ["Income"])

    def test_deleted_last_spending_category_is_not_recreated(self):
        board_id = self.make_board()
        expenses_id = Category.objects.get(board_id=board_id, name="Expenses").id
        self.assertEqual(self.client.delete(f"/api/finance/categories/{expenses_id}/?mob=2026-10").status_code, 204)
        data = self.mob_data(board_id, "2026-10")
        self.assertEqual([c["name"] for c in data["categories"]], ["Income"])

    def test_mob_creation_and_board_level_categories(self):
        board_id = self.make_board()
        current_mob = date.today().strftime("%Y-%m")

        # Current MOB is created on access without auto_create
        current = self.mob_data(board_id, current_mob, auto_create=False)
        self.assertTrue(current["is_new_mob"])
        self.assertEqual([c["name"] for c in current["categories"]], ["Income", "Expenses"])

        # Another MOB needs auto_create
        check = self.client.get(f"/api/finance/boards/{board_id}/mob_data/?mob=2028-05").data
        self.assertFalse(check.get("exists", True))

        # Categories are shared across MOBs (same ids)
        dining_id = self.add_category(board_id, "Dining")
        other = self.mob_data(board_id, "2028-05")
        self.assertTrue(other["is_new_mob"])
        self.assertEqual(self.category(other, "Dining")["id"], dining_id)
        self.assertEqual(self.category(other, "Expenses")["id"], self.category(current, "Expenses")["id"])


class CategoryTests(FinanceTestCase):
    def test_name_is_trimmed_and_unique_case_insensitive(self):
        board_id = self.make_board()
        self.add_category(board_id, "  Food ")
        self.assertTrue(Category.objects.filter(board_id=board_id, name="Food").exists())

        dup = self.client.post("/api/finance/categories/", {"board": board_id, "name": "food"}, format="json")
        self.assertEqual(dup.status_code, 400)
        self.assertIn("name", dup.data)

        expenses_id = Category.objects.get(board_id=board_id, name="Expenses").id
        rename = self.client.patch(f"/api/finance/categories/{expenses_id}/", {"name": "FOOD"}, format="json")
        self.assertEqual(rename.status_code, 400)

        # Same name on another board is fine
        self.add_category(self.make_board("Other"), "Food")

    def test_color_is_chosen_validated_and_kept_on_restore(self):
        board_id = self.make_board(categories=())
        res = self.client.post("/api/finance/categories/", {"board": board_id, "name": "Food", "color": " #1677FF "}, format="json")
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data["color"], "#1677ff")

        for bad in ("blue", "#12345", "#1234567", "1677ff", "#gggggg"):
            bad_res = self.client.post("/api/finance/categories/", {"board": board_id, "name": f"X{bad}", "color": bad}, format="json")
            self.assertEqual(bad_res.status_code, 400, bad)
            self.assertIn("color", bad_res.data)

        recolor = self.client.patch(f"/api/finance/categories/{res.data['id']}/", {"color": "#52c41a"}, format="json")
        self.assertEqual(recolor.status_code, 200)
        self.assertEqual(Category.objects.get(pk=res.data["id"]).color, "#52c41a")

        # The month payload carries the color
        self.assertEqual(self.category(self.mob_data(board_id, "2026-10"), "Food")["color"], "#52c41a")

        # Re-creating an archived category restores it with the newly chosen color
        Category.objects.filter(pk=res.data["id"]).update(archived_from="2026-10")
        restored = self.client.post("/api/finance/categories/", {"board": board_id, "name": "food", "color": "#eb2f96"}, format="json")
        self.assertEqual(restored.status_code, 201, restored.data)
        self.assertEqual(restored.data["id"], res.data["id"])
        self.assertEqual(restored.data["color"], "#eb2f96")

    def test_categories_without_a_color_get_a_pool_color(self):
        board_id = self.make_board(categories=("Food",))
        for category in Category.objects.filter(board_id=board_id):
            self.assertIn(category.color, CATEGORY_COLOR_POOL)

    def test_income_category_cannot_be_deleted(self):
        board_id = self.make_board()
        data = self.mob_data(board_id, "2026-10")
        income_id = self.category(data, "Income")["id"]
        self.post_tx(income_id, data["mob_id"], "2026-10-25", "Salary", "5000000", "income")

        # API: with or without a MOB, with rows in it
        self.assertEqual(self.client.delete(f"/api/finance/categories/{income_id}/?mob=2026-10").status_code, 400)
        self.assertEqual(self.client.delete(f"/api/finance/categories/{income_id}/").status_code, 400)

        # ORM: instance and queryset deletes are refused too (each in its own savepoint,
        # since Django deletes without one and a refused delete breaks the test transaction)
        income = Category.objects.get(id=income_id)
        with self.assertRaises(ProtectedError), transaction.atomic():
            income.delete()
        with self.assertRaises(ProtectedError), transaction.atomic():
            Category.objects.filter(board_id=board_id).delete()
        self.assertTrue(Category.objects.filter(id=income_id).exists())
        self.assertEqual(Transaction.objects.filter(category_id=income_id).count(), 1)

        # Deleting the board still removes everything
        self.assertEqual(self.client.delete(f"/api/finance/boards/{board_id}/").status_code, 204)
        self.assertFalse(Category.objects.filter(id=income_id).exists())

    def test_delete_archives_from_mob_and_recreate_restores(self):
        board_id = self.make_board()
        food_id = self.add_category(board_id, "Food")
        sep = self.mob_data(board_id, "2026-09")
        oct_ = self.mob_data(board_id, "2026-10")
        self.post_tx(food_id, sep["mob_id"], "2026-09-03", "Lunch", "50000", "expense")
        self.post_tx(food_id, oct_["mob_id"], "2026-10-03", "Lunch", "60000", "expense")

        self.assertEqual(self.client.delete(f"/api/finance/categories/{food_id}/?mob=2026-10").status_code, 204)
        food = Category.objects.get(id=food_id)
        self.assertEqual(food.archived_from, "2026-10")
        self.assertFalse(Transaction.objects.filter(category=food, mob__mob_str="2026-10").exists())

        self.assertIn("Food", [c["name"] for c in self.mob_data(board_id, "2026-09")["categories"]])
        self.assertNotIn("Food", [c["name"] for c in self.mob_data(board_id, "2026-10")["categories"]])

        # Re-creating by name restores the archived category with its history
        res = self.client.post("/api/finance/categories/", {"board": board_id, "name": "food"}, format="json")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.data["id"], food_id)
        oct_food = self.category(self.mob_data(board_id, "2026-10"), "food")
        self.assertEqual(dec(oct_food["carryover"]), dec("-50000"))

    def test_delete_without_history_removes_category(self):
        board_id = self.make_board()
        food_id = self.add_category(board_id, "Food")
        self.assertEqual(self.client.delete(f"/api/finance/categories/{food_id}/?mob=2026-10").status_code, 204)
        self.assertFalse(Category.objects.filter(id=food_id).exists())


class TransactionTests(FinanceTestCase):
    def test_sign_and_kind(self):
        board_id = self.make_board()
        data = self.mob_data(board_id, "2026-10")
        income_id = self.category(data, "Income")["id"]
        expenses_id = self.category(data, "Expenses")["id"]
        mob_id = data["mob_id"]

        expense = self.post_tx(expenses_id, mob_id, "2026-10-01", "Coffee", "40000", "expense")
        self.assertEqual(expense.status_code, 201)
        self.assertEqual(dec(expense.data["amount"]), dec("-40000"))
        self.assertEqual((expense.data["type"], expense.data["kind"]), ("expense", "expense"))

        allocation = self.post_tx(expenses_id, mob_id, "2026-10-01", "Budget", "500000", "income")
        self.assertEqual((allocation.data["type"], allocation.data["kind"]), ("income", "allocation"))

        salary = self.post_tx(income_id, mob_id, "2026-10-25", "Salary", "8000000", "income")
        self.assertEqual(salary.data["kind"], "income")


    def test_mob_required_and_same_board(self):
        board_id = self.make_board()
        data = self.mob_data(board_id, "2026-10")
        expenses_id = self.category(data, "Expenses")["id"]
        other = self.mob_data(self.make_board("Other"), "2026-10")

        missing = self.client.post("/api/finance/transactions/", {
            "category": expenses_id, "date": "2026-10-01", "name": "x", "amount": "1", "type": "expense",
        }, format="json")
        self.assertEqual(missing.status_code, 400)
        self.assertIn("mob", missing.data)

        mismatch = self.post_tx(expenses_id, other["mob_id"], "2026-10-01", "x", "1", "expense")
        self.assertEqual(mismatch.status_code, 400)

    def test_overspending_is_allowed(self):
        board_id = self.make_board()
        data = self.mob_data(board_id, "2026-10")
        expenses_id = self.category(data, "Expenses")["id"]
        self.post_tx(expenses_id, data["mob_id"], "2026-10-01", "Budget", "100000", "income")
        res = self.post_tx(expenses_id, data["mob_id"], "2026-10-02", "Big buy", "5000000", "expense")
        self.assertEqual(res.status_code, 201)
        data = self.mob_data(board_id, "2026-10")
        self.assertEqual(dec(data["stats"]["unallocated"]), dec("-100000"))

    def test_transactions_from_any_date_in_mob(self):
        board_id = self.make_board()
        data = self.mob_data(board_id, "2026-10")
        expenses_id = self.category(data, "Expenses")["id"]
        self.post_tx(expenses_id, data["mob_id"], "2026-11-20", "Late November Bill", "100000", "expense")
        self.post_tx(expenses_id, data["mob_id"], "2026-08-15", "Early August Receipt", "50000", "expense")

        data = self.mob_data(board_id, "2026-10")
        txs = self.category(data, "Expenses")["transactions"]
        self.assertEqual([t["name"] for t in txs], ["Early August Receipt", "Late November Bill"])
        self.assertEqual(dec(data["stats"]["total_expenses"]), dec("-150000"))


class LedgerTests(FinanceTestCase):
    def setUp(self):
        super().setUp()
        self.board_id = self.make_board()
        self.food_id = self.add_category(self.board_id, "Food")
        self.income_id = Category.objects.get(board_id=self.board_id, is_income=True).id

    def test_income_pool_and_allocations(self):
        data = self.mob_data(self.board_id, "2026-10")
        mob_id = data["mob_id"]
        self.post_tx(self.income_id, mob_id, "2026-10-25", "Primary job", "8000000", "income")
        self.post_tx(self.income_id, mob_id, "2026-10-28", "Side job", "2000000", "income", is_paid=False)
        self.post_tx(self.food_id, mob_id, "2026-10-01", "Food budget", "9000000", "income")
        self.post_tx(self.food_id, mob_id, "2026-10-02", "Lunch", "50000", "expense")

        stats = self.mob_data(self.board_id, "2026-10")["stats"]
        self.assertEqual(dec(stats["total_income"]), dec("8000000"))
        self.assertEqual(dec(stats["expected_income"]), dec("10000000"))
        self.assertEqual(dec(stats["allocated"]), dec("9000000"))
        self.assertEqual(dec(stats["unallocated"]), dec("1000000"))
        self.assertEqual(dec(stats["total_expenses"]), dec("-50000"))
        self.assertEqual(dec(stats["ending_balance"]), dec("7950000"))
        self.assertEqual(dec(stats["expected_ending_balance"]), dec("9950000"))

    def test_carryover_is_cumulative_negative_and_counts_unpaid(self):
        sep = self.mob_data(self.board_id, "2026-09")
        self.post_tx(self.income_id, sep["mob_id"], "2026-09-25", "Salary", "3000000", "income")
        self.post_tx(self.food_id, sep["mob_id"], "2026-09-01", "Food budget", "1000000", "income")
        self.post_tx(self.food_id, sep["mob_id"], "2026-09-10", "Party", "1200000", "expense", is_paid=False)

        # October copies the plan (salary + allocation, unpaid); Food starts 200k in the red
        oct_ = self.mob_data(self.board_id, "2026-10")
        self.assertEqual(dec(self.category(oct_, "Food")["carryover"]), dec("-200000"))
        self.assertEqual(dec(self.category(oct_, "Income")["carryover"]), dec("2000000"))
        self.post_tx(self.food_id, oct_["mob_id"], "2026-10-10", "Groceries", "300000", "expense")

        nov = self.mob_data(self.board_id, "2026-11")
        self.assertEqual(dec(self.category(nov, "Food")["carryover"]), dec("500000"))
        self.assertEqual(dec(self.category(nov, "Income")["carryover"]), dec("4000000"))

        # Sum of all carry-overs equals the expected starting balance
        total_carryover = sum(dec(c["carryover"]) for c in nov["categories"])
        self.assertEqual(total_carryover, dec(nov["stats"]["expected_starting_balance"]))
        self.assertEqual(dec(nov["stats"]["expected_starting_balance"]), dec("4500000"))

    def test_carryover_follows_category_after_rename(self):
        sep = self.mob_data(self.board_id, "2026-09")
        self.post_tx(self.food_id, sep["mob_id"], "2026-09-01", "Food budget", "1000000", "income")
        self.client.patch(f"/api/finance/categories/{self.food_id}/", {"name": "Groceries"}, format="json")
        oct_ = self.mob_data(self.board_id, "2026-10")
        # Sep allocation (1M) carries; Oct copied allocation is not a carry-over
        self.assertEqual(dec(self.category(oct_, "Groceries")["carryover"]), dec("1000000"))

    def test_starting_balance_counts_paid_real_money_only(self):
        sep = self.mob_data(self.board_id, "2026-09")
        self.post_tx(self.income_id, sep["mob_id"], "2026-09-25", "Salary", "5000000", "income")
        self.post_tx(self.income_id, sep["mob_id"], "2026-09-26", "Bonus", "1000000", "income", is_paid=False)
        self.post_tx(self.food_id, sep["mob_id"], "2026-09-01", "Food budget", "2000000", "income")
        self.post_tx(self.food_id, sep["mob_id"], "2026-09-10", "Rent", "1500000", "expense")

        stats = self.mob_data(self.board_id, "2026-10")["stats"]
        self.assertEqual(dec(stats["starting_balance"]), dec("3500000"))
        self.assertEqual(dec(stats["expected_starting_balance"]), dec("4500000"))

    def test_flow_category_spends_from_pool_without_carryover(self):
        home_id = self.add_category(self.board_id, "Home", budget_mode="flow")
        sep = self.mob_data(self.board_id, "2026-09")
        self.post_tx(self.income_id, sep["mob_id"], "2026-09-25", "Salary", "10000000", "income")
        self.post_tx(self.food_id, sep["mob_id"], "2026-09-01", "Food budget", "2000000", "income")
        self.post_tx(self.food_id, sep["mob_id"], "2026-09-05", "Groceries", "500000", "expense")
        self.post_tx(home_id, sep["mob_id"], "2026-09-10", "AC repair", "3000000", "expense")

        stats = self.mob_data(self.board_id, "2026-09")["stats"]
        self.assertEqual(dec(stats["allocated"]), dec("2000000"))
        self.assertEqual(dec(stats["flow_spent"]), dec("3000000"))
        self.assertEqual(dec(stats["unallocated"]), dec("5000000"))
        self.assertEqual(dec(stats["total_expenses"]), dec("-3500000"))
        self.assertEqual(dec(stats["ending_balance"]), dec("6500000"))

        oct_ = self.mob_data(self.board_id, "2026-10")
        self.assertEqual(dec(self.category(oct_, "Home")["carryover"]), dec("0"))
        self.assertEqual(dec(self.category(oct_, "Food")["carryover"]), dec("1500000"))
        self.assertEqual(dec(self.category(oct_, "Income")["carryover"]), dec("5000000"))
        total_carryover = sum(dec(c["carryover"]) for c in oct_["categories"])
        self.assertEqual(total_carryover, dec(oct_["stats"]["expected_starting_balance"]))
        self.assertEqual(dec(oct_["stats"]["starting_balance"]), dec("6500000"))

        # Switching Food to budgeted applies to its history: its balance returns to the pool
        res = self.client.patch(f"/api/finance/categories/{self.food_id}/", {"budget_mode": "budgeted"}, format="json")
        self.assertEqual(res.status_code, 200)
        oct_ = self.mob_data(self.board_id, "2026-10")
        self.assertEqual(dec(self.category(oct_, "Food")["carryover"]), dec("0"))
        self.assertEqual(dec(self.category(oct_, "Income")["carryover"]), dec("6500000"))
        self.assertEqual(dec(oct_["stats"]["expected_starting_balance"]), dec("6500000"))

    def test_flow_category_refuses_allocations(self):
        home_id = self.add_category(self.board_id, "Home", budget_mode="flow")
        mob_id = self.mob_data(self.board_id, "2026-10")["mob_id"]
        res = self.post_tx(home_id, mob_id, "2026-10-01", "Home budget", "200000", "income")
        self.assertEqual(res.status_code, 400)
        self.assertIn("amount", res.data)
        # Turning an expense into a positive row, or moving an allocation into a flow category, is refused too
        expense_id = self.post_tx(home_id, mob_id, "2026-10-02", "Lamp", "50000", "expense").data["id"]
        res = self.client.patch(f"/api/finance/transactions/{expense_id}/", {"type": "income"}, format="json")
        self.assertEqual(res.status_code, 400)
        allocation_id = self.post_tx(self.food_id, mob_id, "2026-10-03", "Food budget", "100000", "income").data["id"]
        res = self.client.patch(f"/api/finance/transactions/{allocation_id}/", {"category": home_id}, format="json")
        self.assertEqual(res.status_code, 400)
        # The income category is not a flow category
        res = self.post_tx(self.income_id, mob_id, "2026-10-25", "Salary", "5000000", "income")
        self.assertEqual(res.status_code, 201)

    def test_switch_to_flow_is_refused_while_category_has_allocations(self):
        mob_id = self.mob_data(self.board_id, "2026-10")["mob_id"]
        self.post_tx(self.food_id, mob_id, "2026-10-02", "Lunch", "50000", "expense")
        allocation_id = self.post_tx(self.food_id, mob_id, "2026-10-01", "Food budget", "100000", "income").data["id"]
        res = self.client.patch(f"/api/finance/categories/{self.food_id}/", {"budget_mode": "flow"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("1 allocation row", str(res.data["budget_mode"]))
        # Other modes and fields stay editable
        res = self.client.patch(f"/api/finance/categories/{self.food_id}/", {"budget_mode": "budgeted", "name": "Meals"}, format="json")
        self.assertEqual(res.status_code, 200)

        self.client.delete(f"/api/finance/transactions/{allocation_id}/")
        res = self.client.patch(f"/api/finance/categories/{self.food_id}/", {"budget_mode": "flow"}, format="json")
        self.assertEqual(res.status_code, 200)

    def test_budgeted_category_resets_every_month(self):
        snacks_id = self.add_category(self.board_id, "Snacks", budget_mode="budgeted")
        sep = self.mob_data(self.board_id, "2026-09")
        self.post_tx(self.income_id, sep["mob_id"], "2026-09-25", "Salary", "10000000", "income")
        self.post_tx(snacks_id, sep["mob_id"], "2026-09-01", "Snack budget", "2000000", "income")
        self.post_tx(snacks_id, sep["mob_id"], "2026-09-05", "Coffee", "500000", "expense")

        # Within the month the allocation is held back from the pool like a rollover category's
        stats = self.mob_data(self.board_id, "2026-09")["stats"]
        self.assertEqual(dec(stats["allocated"]), dec("2000000"))
        self.assertEqual(dec(stats["unallocated"]), dec("8000000"))

        # Next month it starts from zero and its 1.5M leftover is back in the pool; the plan is copied forward
        oct_ = self.mob_data(self.board_id, "2026-10")
        snacks = self.category(oct_, "Snacks")
        self.assertEqual(dec(snacks["carryover"]), dec("0"))
        self.assertEqual([(t["name"], dec(t["amount"]), t["is_paid"]) for t in snacks["transactions"]],
                         [("Snack budget", dec("2000000.00"), False)])
        self.assertEqual(dec(self.category(oct_, "Income")["carryover"]), dec("9500000"))
        total_carryover = sum(dec(c["carryover"]) for c in oct_["categories"])
        self.assertEqual(total_carryover, dec(oct_["stats"]["expected_starting_balance"]))

        # Overspending resets too: only what was spent leaves the pool (two salaries - 0.5M - 2.5M)
        self.post_tx(snacks_id, oct_["mob_id"], "2026-10-05", "Party", "2500000", "expense")
        nov = self.mob_data(self.board_id, "2026-11")
        self.assertEqual(dec(self.category(nov, "Snacks")["carryover"]), dec("0"))
        self.assertEqual(dec(self.category(nov, "Income")["carryover"]), dec("17000000"))
        self.assertEqual(dec(nov["stats"]["expected_starting_balance"]), dec("17000000"))

    def test_invalid_budget_mode_is_rejected(self):
        res = self.client.patch(f"/api/finance/categories/{self.food_id}/", {"budget_mode": "weekly"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("budget_mode", res.data)

    def test_copy_plan_forward_copies_recurring_rows(self):
        home_id = self.add_category(self.board_id, "Home", budget_mode="flow")
        jan = self.mob_data(self.board_id, "2027-01")
        self.post_tx(home_id, jan["mob_id"], "2027-01-03", "Installment", "3400000", "expense", is_recurring=True)
        self.post_tx(home_id, jan["mob_id"], "2027-01-04", "Gorden", "88000", "expense")
        self.post_tx(self.food_id, jan["mob_id"], "2027-01-06", "Lunch", "50000", "expense")

        feb = self.mob_data(self.board_id, "2027-02")
        copied = Transaction.objects.filter(mob_id=feb["mob_id"])
        self.assertEqual(
            [(t.category_id, t.name, t.amount, t.date.isoformat(), t.is_paid, t.is_recurring) for t in copied],
            [(home_id, "Installment", dec("-3400000.00"), "2027-02-03", False, True)],
        )
        # The copy stays recurring, so the chain continues
        mar = self.mob_data(self.board_id, "2027-03")
        self.assertEqual(Transaction.objects.filter(mob_id=mar["mob_id"], is_recurring=True).count(), 1)

    def test_copy_plan_forward(self):
        jan = self.mob_data(self.board_id, "2027-01")
        self.post_tx(self.income_id, jan["mob_id"], "2027-01-31", "Salary", "5000000", "income")
        self.post_tx(self.food_id, jan["mob_id"], "2027-01-01", "Food budget", "1000000", "income", note="weekly")
        self.post_tx(self.food_id, jan["mob_id"], "2027-01-05", "Lunch", "50000", "expense")
        travel_id = self.add_category(self.board_id, "Travel")
        self.post_tx(travel_id, jan["mob_id"], "2027-01-02", "Trip fund", "700000", "income")
        self.client.delete(f"/api/finance/categories/{travel_id}/?mob=2027-02")

        feb = self.mob_data(self.board_id, "2027-02")
        copied = Transaction.objects.filter(mob_id=feb["mob_id"]).order_by("date")
        self.assertEqual(
            [(t.category_id, t.name, t.amount, t.date.isoformat(), t.is_paid, t.note) for t in copied],
            [
                (self.food_id, "Food budget", dec("1000000.00"), "2027-02-01", False, "weekly"),
                (self.income_id, "Salary", dec("5000000.00"), "2027-02-28", False, ""),
            ],
        )

        # An existing MOB is not re-copied
        self.mob_data(self.board_id, "2027-02")
        self.assertEqual(Transaction.objects.filter(mob_id=feb["mob_id"]).count(), 2)


class CsvTests(FinanceTestCase):
    def import_csv(self, board_id, content):
        csv_file = SimpleUploadedFile("transactions.csv", content, content_type="text/csv")
        return self.client.post(f"/api/finance/boards/{board_id}/import_csv/", {"file": csv_file}, format="multipart")

    def test_board_csv_import_across_mobs(self):
        board_id = self.make_board()
        res = self.import_csv(board_id, (
            b"trx_date,category,name,amount,note,is_paid\n"
            b"2026-09-26,Groceries,Supermarket,-150000,Weekly groceries,\n"
            b"2026-10-01,food,Restaurant,-50000,Dinner,false\n"
            b"2026-10-25,Income,Salary,5000000,,true\n"
        ))
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.data["count"], 3)

        sep = self.mob_data(board_id, "2026-09", auto_create=False)
        self.assertEqual(len(self.category(sep, "Groceries")["transactions"]), 1)

        oct_ = self.mob_data(board_id, "2026-10", auto_create=False)
        restaurant = self.category(oct_, "food")["transactions"][0]
        self.assertFalse(restaurant["is_paid"])
        self.assertEqual(self.category(oct_, "Income")["transactions"][0]["kind"], "income")
        # MOBs created by import do not copy the plan forward
        self.assertEqual(len(self.category(oct_, "Groceries")["transactions"]), 0)
        # Categories created by the import get a color from the pool
        for name in ("Groceries", "food"):
            self.assertIn(Category.objects.get(board_id=board_id, name=name).color, CATEGORY_COLOR_POOL)

    def test_board_csv_import_with_mob_date(self):
        board_id = self.make_board()
        res = self.import_csv(board_id, (
            b"mob_date,trx_date,category,name,amount,note\n"
            b"2026-10,2026-09-28,Groceries,Late Sept Groceries,-45000,Belongs to October MOB\n"
            b"2026-10-01,2026-10-05,Food,Lunch,-25000,Full date in mob_date\n"
            b",2026-11-02,Groceries,Snacks,-15000,Fallback to trx_date MOB\n"
        ))
        self.assertEqual(res.status_code, 201)

        oct_ = self.mob_data(board_id, "2026-10", auto_create=False)
        groceries = self.category(oct_, "Groceries")["transactions"]
        self.assertEqual([(t["name"], t["date"]) for t in groceries], [("Late Sept Groceries", "2026-09-28")])
        self.assertEqual(len(self.category(oct_, "Food")["transactions"]), 1)

        nov = self.mob_data(board_id, "2026-11", auto_create=False)
        self.assertEqual(self.category(nov, "Groceries")["transactions"][0]["name"], "Snacks")

    def test_board_csv_import_invalid_rows(self):
        board_id = self.make_board()
        res = self.import_csv(board_id, (
            b"mob_date,trx_date,category,name,amount,note,is_paid\n"
            b"not-a-date,2026-10-01,Food,Lunch,-25000,Invalid,\n"
            b",2026-10-01,Food,Lunch,-25000,,maybe\n"
        ))
        self.assertEqual(res.status_code, 400)
        self.assertIn("Invalid mob_date format", res.data["details"][0])
        self.assertIn("Invalid is_paid", res.data["details"][1])

    def test_board_csv_export(self):
        board_id = self.make_board()
        data = self.mob_data(board_id, "2026-10")
        self.post_tx(self.category(data, "Expenses")["id"], data["mob_id"], "2026-10-05", "Coffee", "25000", "expense", is_paid=False)

        res = self.client.get(f"/api/finance/boards/{board_id}/export_csv/")
        self.assertEqual(res.status_code, 200)
        rows = list(csv.reader(io.StringIO(res.content.decode("utf-8"))))
        self.assertEqual(rows, [
            ["mob_date", "trx_date", "category", "name", "amount", "note", "is_paid"],
            ["2026-10", "2026-10-05", "Expenses", "Coffee", "-25000", "", "false"],
        ])

    def test_board_csv_import_and_flow_allocations(self):
        board_id = self.make_board()
        self.add_category(board_id, "Home", budget_mode="flow")
        res = self.import_csv(board_id, (
            b"trx_date,category,name,amount\n"
            b"2026-10-01,Home,Home budget,200000\n"
        ))
        self.assertEqual(res.status_code, 400)
        self.assertIn("flow category", res.data["details"][0])

        # A new category with positive rows is created as rollover, one without as flow
        res = self.import_csv(board_id, (
            b"trx_date,category,name,amount\n"
            b"2026-10-01,Savings,Savings budget,500000\n"
            b"2026-10-02,Savings,Gift,-100000\n"
            b"2026-10-03,Snacks,Chips,-20000\n"
        ))
        self.assertEqual(res.status_code, 201)
        self.assertEqual(Category.objects.get(board_id=board_id, name="Savings").budget_mode, "rollover")
        self.assertEqual(Category.objects.get(board_id=board_id, name="Snacks").budget_mode, "flow")

        home = Category.objects.get(board_id=board_id, name="Home")
        csv_file = SimpleUploadedFile("home.csv", b"trx_date,name,amount\n2026-10-01,Home budget,200000\n", content_type="text/csv")
        res = self.client.post(f"/api/finance/categories/{home.id}/import_csv/", {"file": csv_file}, format="multipart")
        self.assertEqual(res.status_code, 400)
        self.assertIn("flow category", res.data["details"][0])

    def test_category_csv_import_routes_by_date(self):
        board_id = self.make_board()
        food_id = self.add_category(board_id, "Food")
        csv_file = SimpleUploadedFile("food.csv", b"trx_date,name,amount\n2026-09-03,Lunch,-20000\n2026-10-04,Dinner,-30000\n", content_type="text/csv")
        res = self.client.post(f"/api/finance/categories/{food_id}/import_csv/", {"file": csv_file}, format="multipart")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(
            sorted(Transaction.objects.filter(category_id=food_id).values_list("mob__mob_str", flat=True)),
            ["2026-09", "2026-10"],
        )


class InsightsTests(FinanceTestCase):
    def test_income_expenses_and_allocations(self):
        board_id = self.make_board()
        data = self.mob_data(board_id, "2026-10")
        income_id = self.category(data, "Income")["id"]
        expenses_id = self.category(data, "Expenses")["id"]
        self.post_tx(income_id, data["mob_id"], "2026-10-25", "Salary", "10000000", "income")
        self.post_tx(expenses_id, data["mob_id"], "2026-10-01", "Budget", "2000000", "income")
        self.post_tx(expenses_id, data["mob_id"], "2026-10-05", "Groceries", "1500000", "expense")

        res = self.client.get(f"/api/finance/boards/insights/?board_ids={board_id}&mob=2026-10")
        self.assertEqual(res.status_code, 200)
        summary = res.data["summary"]
        self.assertEqual(summary["total_income"], 10000000.0)
        self.assertEqual(summary["total_expenses"], 1500000.0)
        self.assertEqual(summary["net_savings"], 8500000.0)
        self.assertEqual(summary["total_budget"], 2000000.0)
        self.assertEqual(summary["budget_utilization_pct"], 75.0)
        expenses_row = next(c for c in res.data["category_breakdown"] if c["category_id"] == expenses_id)
        self.assertEqual((expenses_row["budget"], expenses_row["expenses"], expenses_row["income"]), (2000000.0, 1500000.0, 0.0))

    def test_flow_spending_is_not_measured_against_the_budget(self):
        board_id = self.make_board()
        data = self.mob_data(board_id, "2026-10")
        expenses_id = self.category(data, "Expenses")["id"]
        home_id = self.add_category(board_id, "Home", budget_mode="flow")
        self.post_tx(expenses_id, data["mob_id"], "2026-10-01", "Budget", "2000000", "income")
        self.post_tx(expenses_id, data["mob_id"], "2026-10-05", "Groceries", "1000000", "expense")
        self.post_tx(home_id, data["mob_id"], "2026-10-06", "Repair", "3000000", "expense")
        self.post_tx(home_id, data["mob_id"], "2026-10-07", "Home budget", "500000", "income")

        res = self.client.get(f"/api/finance/boards/insights/?board_ids={board_id}&mob=2026-10")
        summary = res.data["summary"]
        self.assertEqual(summary["total_expenses"], 4000000.0)
        self.assertEqual(summary["total_budget"], 2000000.0)
        # Utilization only measures funded (rollover and budgeted) spending against allocations
        self.assertEqual(summary["budget_utilization_pct"], 50.0)
        home_row = next(c for c in res.data["category_breakdown"] if c["category_id"] == home_id)
        self.assertEqual((home_row["budget"], home_row["expenses"]), (0.0, 3000000.0))

    def test_budgeted_category_counts_towards_utilization(self):
        board_id = self.make_board(categories=())
        data = self.mob_data(board_id, "2026-10")
        snacks_id = self.add_category(board_id, "Snacks", budget_mode="budgeted")
        self.post_tx(snacks_id, data["mob_id"], "2026-10-01", "Budget", "1000000", "income")
        self.post_tx(snacks_id, data["mob_id"], "2026-10-05", "Coffee", "250000", "expense")

        summary = self.client.get(f"/api/finance/boards/insights/?board_ids={board_id}&mob=2026-10").data["summary"]
        self.assertEqual((summary["total_budget"], summary["budget_utilization_pct"]), (1000000.0, 25.0))


class UserSettingsApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def test_get_creates_defaults(self):
        res = self.client.get("/api/finance/settings/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(Decimal(res.data["expense_shade_min"]), Decimal("0.00"))
        self.assertEqual(Decimal(res.data["expense_shade_max"]), Decimal("1000000.00"))
        self.assertEqual(Decimal(res.data["income_shade_min"]), Decimal("0.00"))
        self.assertEqual(Decimal(res.data["income_shade_max"]), Decimal("1000000.00"))
        self.assertEqual(UserSettings.objects.count(), 1)

    def test_patch_updates_singleton(self):
        res = self.client.patch("/api/finance/settings/", {
            "expense_shade_min": "200000",
            "expense_shade_max": "1000000",
        }, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(Decimal(res.data["expense_shade_min"]), Decimal("200000.00"))
        self.assertEqual(UserSettings.objects.count(), 1)
        self.assertEqual(self.client.get("/api/finance/settings/").data["expense_shade_min"], "200000.00")

    def test_patch_rejects_max_not_above_min(self):
        res = self.client.patch("/api/finance/settings/", {"expense_shade_min": "1000000"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("expense_shade_max", res.data)

    def test_patch_rejects_negative_min(self):
        res = self.client.patch("/api/finance/settings/", {"expense_shade_min": "-1"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("expense_shade_min", res.data)

    def test_patch_income_range_independent_of_expense(self):
        res = self.client.patch("/api/finance/settings/", {
            "income_shade_min": "500000",
            "income_shade_max": "5000000",
        }, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(Decimal(res.data["income_shade_min"]), Decimal("500000.00"))
        self.assertEqual(Decimal(res.data["income_shade_max"]), Decimal("5000000.00"))
        self.assertEqual(Decimal(res.data["expense_shade_min"]), Decimal("0.00"))
        self.assertEqual(Decimal(res.data["expense_shade_max"]), Decimal("1000000.00"))

    def test_patch_rejects_income_max_not_above_min(self):
        res = self.client.patch("/api/finance/settings/", {"income_shade_min": "1000000"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("income_shade_max", res.data)

    def test_patch_rejects_negative_income_min(self):
        res = self.client.patch("/api/finance/settings/", {"income_shade_min": "-1"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("income_shade_min", res.data)


class SuggestionTests(FinanceTestCase):
    def test_one_entry_per_name_with_latest_row_most_used_first(self):
        board_id = self.make_board(categories=("Food", "Transport"))
        data = self.mob_data(board_id, "2026-10")
        food_id = self.category(data, "Food")["id"]
        transport_id = self.category(data, "Transport")["id"]
        mob_id = data["mob_id"]
        self.post_tx(food_id, mob_id, "2026-10-01", "Coffee", "20000", "expense")
        self.post_tx(food_id, mob_id, "2026-10-05", " coffee ", "25000", "expense")
        self.post_tx(transport_id, mob_id, "2026-10-03", "Taxi", "50000", "expense")

        res = self.client.get(f"/api/finance/boards/{board_id}/suggestions/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual([s["name"] for s in res.data], ["coffee", "Taxi"])
        coffee = res.data[0]
        self.assertEqual((coffee["category"], dec(coffee["amount"]), coffee["count"]), (food_id, dec("-25000"), 2))

    def test_other_boards_are_not_suggested(self):
        board_id = self.make_board()
        other = self.mob_data(self.make_board("Other"), "2026-10")
        self.post_tx(self.category(other, "Expenses")["id"], other["mob_id"], "2026-10-01", "Rent", "1", "expense")
        self.assertEqual(self.client.get(f"/api/finance/boards/{board_id}/suggestions/").data, [])


class AttentionTests(FinanceTestCase):
    def setUp(self):
        super().setUp()
        self.board_id = self.make_board(categories=())
        self.food_id = self.add_category(self.board_id, "Food", budget_mode="budgeted")
        self.fun_id = self.add_category(self.board_id, "Fun", budget_mode="flow")
        self.income_id = Category.objects.get(board_id=self.board_id, is_income=True).id

    def attention(self, today):
        return get_attention(today=today)

    def test_overdue_and_due_soon_planned_rows(self):
        mob_id = self.mob_data(self.board_id, "2026-10")["mob_id"]
        self.post_tx(self.income_id, mob_id, "2026-10-01", "Salary", "1000", "income", is_paid=False)
        self.post_tx(self.fun_id, mob_id, "2026-10-12", "Cinema", "100", "expense", is_paid=False)
        self.post_tx(self.fun_id, mob_id, "2026-10-30", "Concert", "100", "expense", is_paid=False)
        self.post_tx(self.fun_id, mob_id, "2026-10-02", "Paid snack", "10", "expense")

        result = self.attention(date(2026, 10, 10))
        self.assertEqual([r["name"] for r in result["overdue"]["items"]], ["Salary"])
        self.assertEqual([r["name"] for r in result["due_soon"]["items"]], ["Cinema"])
        self.assertEqual(result["overdue"]["items"][0]["category_name"], "Income")

    def test_over_budget_and_negative_pool_in_current_month(self):
        mob_id = self.mob_data(self.board_id, "2026-10")["mob_id"]
        self.post_tx(self.income_id, mob_id, "2026-10-01", "Salary", "1000", "income")
        self.post_tx(self.food_id, mob_id, "2026-10-01", "Food budget", "500", "income")
        self.post_tx(self.food_id, mob_id, "2026-10-02", "Feast", "700", "expense")
        self.post_tx(self.fun_id, mob_id, "2026-10-03", "Trip", "800", "expense")

        result = self.attention(date(2026, 10, 10))
        self.assertEqual([(c["category_name"], dec(c["remaining"])) for c in result["over_budget"]], [("Food", dec("-200"))])
        self.assertEqual([dec(p["unallocated"]) for p in result["negative_pool"]], [dec("-300")])
        self.assertEqual(result["count"], 2)

    def test_previous_month_to_review_until_marked_reviewed(self):
        sep = self.mob_data(self.board_id, "2026-09")
        self.mob_data(self.board_id, "2026-10")
        result = self.attention(date(2026, 10, 10))
        self.assertEqual([m["mob"] for m in result["unreviewed"]], ["2026-09"])

        res = self.client.post(f"/api/finance/mobs/{sep['mob_id']}/mark_reviewed/", {"reviewed": True}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertIsNotNone(res.data["reviewed_at"])
        self.assertEqual(self.attention(date(2026, 10, 10))["unreviewed"], [])
        self.assertIsNotNone(self.mob_data(self.board_id, "2026-09")["reviewed_at"])

        self.client.post(f"/api/finance/mobs/{sep['mob_id']}/mark_reviewed/", {"reviewed": False}, format="json")
        self.assertEqual(len(self.attention(date(2026, 10, 10))["unreviewed"]), 1)

    def test_endpoint_reads_without_creating_months(self):
        res = self.client.get("/api/finance/boards/attention/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["count"], 0)
        self.assertFalse(MOB.objects.filter(board_id=self.board_id).exists())
        self.assertEqual(self.client.get("/api/finance/boards/attention/?board_ids=x").status_code, 400)


class ResolveUnpaidTests(FinanceTestCase):
    def setUp(self):
        super().setUp()
        self.board_id = self.make_board(categories=("Food",))
        data = self.mob_data(self.board_id, "2026-01")
        self.mob_id = data["mob_id"]
        self.food_id = self.category(data, "Food")["id"]

    def planned(self, name, day="2026-01-31"):
        return self.post_tx(self.food_id, self.mob_id, day, name, "100", "expense", is_paid=False).data["id"]

    def resolve(self, ids, action):
        return self.client.post(
            f"/api/finance/mobs/{self.mob_id}/resolve_unpaid/", {"transaction_ids": ids, "action": action}, format="json",
        )

    def test_pay_and_delete(self):
        pay_id, delete_id = self.planned("Groceries"), self.planned("Cancelled")
        self.assertEqual(self.resolve([pay_id], "pay").data["count"], 1)
        self.assertTrue(Transaction.objects.get(id=pay_id).is_paid)
        self.assertEqual(self.resolve([delete_id], "delete").data["count"], 1)
        self.assertFalse(Transaction.objects.filter(id=delete_id).exists())

    def test_move_to_next_month_clamps_the_day(self):
        tx_id = self.planned("Shoes")
        res = self.resolve([tx_id], "move")
        self.assertEqual((res.status_code, res.data["target_mob"]), (200, "2026-02"))
        tx = Transaction.objects.get(id=tx_id)
        self.assertEqual((tx.mob.mob_str, tx.date.isoformat(), tx.is_paid), ("2026-02", "2026-02-28", False))

    def test_paid_rows_and_other_months_are_ignored(self):
        paid_id = self.post_tx(self.food_id, self.mob_id, "2026-01-05", "Lunch", "10", "expense").data["id"]
        other = self.mob_data(self.board_id, "2026-03")
        other_id = self.post_tx(self.food_id, other["mob_id"], "2026-03-05", "x", "1", "expense", is_paid=False).data["id"]
        self.assertEqual(self.resolve([paid_id, other_id], "delete").data["count"], 0)
        self.assertEqual(Transaction.objects.filter(id__in=[paid_id, other_id]).count(), 2)

    def test_invalid_payload(self):
        self.assertEqual(self.resolve([1], "archive").status_code, 400)
        self.assertEqual(self.resolve("1", "pay").status_code, 400)
