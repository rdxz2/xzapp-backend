import csv
import importlib
import io
import json
from datetime import date
from decimal import Decimal
from unittest.mock import MagicMock, patch
import requests
from django.apps import apps
from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.files.storage import default_storage
from django.core.management import call_command
from django.db import transaction
from django.db.models import ProtectedError
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import Token
from grocery.tests import google_response, image_file
from .models import CATEGORY_COLOR_POOL, INCOME_CATEGORY_COLOR, Board, MOB, Category, Transaction, TransactionPhoto
from .services import get_or_create_mob


def dec(value) -> Decimal:
    return Decimal(str(value))


def token_client(email="owner@example.com") -> APIClient:
    """API client of a (new) user, authenticated with a knox token like the app."""
    user = User.objects.create(username=email, email=email)
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Token {Token.objects.create(user)[1]}")
    client.user = user
    return client


class FinanceTestCase(TestCase):
    def setUp(self):
        self.client = token_client()

    def make_board(self, name="Board", categories=("Expenses",), client=None):
        """Creates a board (which only gets the Income category) plus the given spending categories."""
        client = client or self.client
        res = client.post("/api/finance/boards/", {"name": name}, format="json")
        self.assertEqual(res.status_code, 201)
        for category_name in categories:
            self.add_category(res.data["id"], category_name, client=client)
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

    def add_category(self, board_id, name, budget_mode="rollover", client=None, **extra):
        res = (client or self.client).post(
            "/api/finance/categories/", {"board": board_id, "name": name, "budget_mode": budget_mode, **extra},
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.data)
        return res.data["id"]

    def post_tx(self, category_id, mob_id, tx_date, name, amount, tx_type, **extra):
        return self.client.post("/api/finance/transactions/", {
            "category": category_id, "mob": mob_id, "date": tx_date, "name": name,
            "amount": amount, "type": tx_type, **extra,
        }, format="json")

    def import_csv(self, board_id, content):
        csv_file = SimpleUploadedFile("transactions.csv", content, content_type="text/csv")
        return self.client.post(f"/api/finance/boards/{board_id}/import_csv/", {"file": csv_file}, format="multipart")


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
        self.assertEqual(Board.objects.get(pk=board_id).user, self.client.user)

        # Opening a month does not add a spending category either
        data = self.mob_data(board_id, "2026-10")
        self.assertEqual([c["name"] for c in data["categories"]], ["Income"])

    def test_board_rename_and_delete(self):
        board_id = self.make_board()
        res = self.client.patch(f"/api/finance/boards/{board_id}/", {"name": " Savings "}, format="json")
        self.assertEqual((res.status_code, res.data["name"]), (200, "Savings"))
        self.assertEqual(self.client.patch(f"/api/finance/boards/{board_id}/", {"name": " "}, format="json").status_code, 400)
        self.assertEqual([b["name"] for b in self.client.get("/api/finance/boards/").data], ["Savings"])
        self.assertEqual(self.client.delete(f"/api/finance/boards/{board_id}/").status_code, 204)
        self.assertFalse(Category.objects.filter(board_id=board_id).exists())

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
        self.assertNotIn("reviewed_at", current)

        # Another MOB needs auto_create
        check = self.client.get(f"/api/finance/boards/{board_id}/mob_data/?mob=2028-05").data
        self.assertEqual(check, {
            "exists": False, "mob": "2028-05", "board_id": board_id,
            "period": {"start_date": "2028-05-01", "end_date": "2028-05-31"},
        })

        # Categories are shared across MOBs (same ids)
        dining_id = self.add_category(board_id, "Dining")
        other = self.mob_data(board_id, "2028-05")
        self.assertTrue(other["is_new_mob"])
        self.assertEqual(self.category(other, "Dining")["id"], dining_id)
        self.assertEqual(self.category(other, "Expenses")["id"], self.category(current, "Expenses")["id"])

    def test_invalid_month_is_refused(self):
        board_id = self.make_board()
        for bad in ("2026-13", "2026-1", "oct"):
            res = self.client.get(f"/api/finance/boards/{board_id}/mob_data/?mob={bad}")
            self.assertEqual(res.status_code, 400, bad)
            self.assertIn("expected YYYY-MM", res.data["detail"])


class CategoryTests(FinanceTestCase):
    def test_name_is_trimmed_and_unique_case_insensitive(self):
        board_id = self.make_board()
        self.add_category(board_id, "  Food ")
        self.assertTrue(Category.objects.filter(board_id=board_id, name="Food").exists())

        dup = self.client.post("/api/finance/categories/", {"board": board_id, "name": " food "}, format="json")
        self.assertEqual(dup.status_code, 400)
        self.assertEqual(dup.data["detail"], 'A category named "Food" already exists.')

        expenses_id = Category.objects.get(board_id=board_id, name="Expenses").id
        rename = self.client.patch(f"/api/finance/categories/{expenses_id}/", {"name": "FOOD"}, format="json")
        self.assertEqual(rename.status_code, 400)

        # Same name on another board is fine
        self.add_category(self.make_board("Other"), "Food")

    def test_new_categories_go_last_and_reorder(self):
        board_id = self.make_board(categories=("Food", "Fun"))
        ids = list(Category.objects.filter(board_id=board_id).values_list("id", flat=True))
        self.assertEqual(list(Category.objects.filter(board_id=board_id).values_list("order", flat=True)), [0, 1, 2])

        res = self.client.post("/api/finance/categories/reorder/", {"category_ids": ids[::-1]}, format="json")
        self.assertEqual(res.status_code, 200)
        names = [c["name"] for c in self.client.get(f"/api/finance/categories/?board={board_id}").data]
        self.assertEqual(names, ["Fun", "Food", "Income"])
        self.assertEqual(
            self.client.post("/api/finance/categories/reorder/", {"category_ids": "x"}, format="json").status_code, 400,
        )

    def test_color_is_chosen_validated_and_kept_on_restore(self):
        board_id = self.make_board(categories=())
        res = self.client.post("/api/finance/categories/", {"board": board_id, "name": "Food", "color": " #1677FF "}, format="json")
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data["color"], "#1677ff")

        for bad in ("blue", "#12345", "#1234567", "1677ff", "#gggggg"):
            bad_res = self.client.post("/api/finance/categories/", {"board": board_id, "name": f"X{bad}", "color": bad}, format="json")
            self.assertEqual(bad_res.status_code, 400, bad)
            self.assertIn("color", bad_res.data)
        bad_res = self.client.post("/api/finance/categories/", {"board": board_id, "name": "X", "color": "blue"}, format="json")
        self.assertEqual(bad_res.data["detail"], "color: Enter a hex color like #1677ff.")

        recolor = self.client.patch(f"/api/finance/categories/{res.data['id']}/", {"color": "#389e0d"}, format="json")
        self.assertEqual(recolor.status_code, 200)
        self.assertEqual(Category.objects.get(pk=res.data["id"]).color, "#389e0d")

        # The month payload carries the color
        self.assertEqual(self.category(self.mob_data(board_id, "2026-10"), "Food")["color"], "#389e0d")

        # Re-creating an archived category restores it with the newly chosen color
        Category.objects.filter(pk=res.data["id"]).update(archived_from="2026-10")
        restored = self.client.post("/api/finance/categories/", {"board": board_id, "name": "food", "color": "#eb2f96"}, format="json")
        self.assertEqual(restored.status_code, 201, restored.data)
        self.assertEqual(restored.data["id"], res.data["id"])
        self.assertEqual(restored.data["color"], "#eb2f96")

    def test_categories_without_a_color_get_a_pool_color(self):
        board_id = self.make_board(categories=("Food",))
        self.assertIn(Category.objects.get(board_id=board_id, name="Food").color, CATEGORY_COLOR_POOL)

    def test_income_category_is_always_green_and_only_it(self):
        self.assertNotIn(INCOME_CATEGORY_COLOR, CATEGORY_COLOR_POOL)
        self.assertEqual(len(CATEGORY_COLOR_POOL), 19)
        board_id = self.make_board(categories=("Food",))
        income = Category.objects.get(board_id=board_id, is_income=True)
        self.assertEqual(income.color, "#52c41a")

        # A color sent for the income category is ignored; the rest of the update applies
        res = self.client.patch(
            f"/api/finance/categories/{income.id}/", {"name": "Salary", "color": "#f5222d", "budget_mode": "flow"},
            format="json",
        )
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual((res.data["name"], res.data["color"]), ("Salary", "#52c41a"))

        # Other categories cannot take that green
        food = Category.objects.get(board_id=board_id, name="Food")
        res = self.client.patch(f"/api/finance/categories/{food.id}/", {"color": "#52C41A"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("reserved for the income category", res.data["detail"])
        res = self.client.post("/api/finance/categories/", {"board": board_id, "name": "Plants", "color": "#52c41a"}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_data_migration_reserves_the_green_for_income(self):
        board_id = self.make_board(categories=("Plants", "Food"))
        Category.objects.filter(board_id=board_id, is_income=True).update(color="#1677ff")
        Category.objects.filter(board_id=board_id, name="Plants").update(color="#52c41a")
        Category.objects.filter(board_id=board_id, name="Food").update(color="#f5222d")
        importlib.import_module("finance.migrations.0003_income_category_color").reserve_green_for_income(apps, None)
        colors = dict(Category.objects.filter(board_id=board_id).values_list("name", "color"))
        self.assertEqual(colors, {"Income": "#52c41a", "Plants": "#389e0d", "Food": "#f5222d"})

    def test_income_category_cannot_be_deleted(self):
        board_id = self.make_board()
        data = self.mob_data(board_id, "2026-10")
        income_id = self.category(data, "Income")["id"]
        self.post_tx(income_id, data["mob_id"], "2026-10-25", "Salary", "5000000", "income")

        # API: with or without a MOB, with rows in it
        res = self.client.delete(f"/api/finance/categories/{income_id}/?mob=2026-10")
        self.assertEqual((res.status_code, res.data["detail"]), (400, "The income category cannot be deleted."))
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
        self.assertFalse(Transaction.objects.filter(category_id=income_id).exists())

    def test_delete_archives_from_mob_and_recreate_restores(self):
        board_id = self.make_board()
        food_id = self.add_category(board_id, "Food")
        self.add_category(board_id, "Fun")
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

        # Re-creating by name restores the archived category with its history and its place in the board order
        res = self.client.post("/api/finance/categories/", {"board": board_id, "name": "food"}, format="json")
        self.assertEqual(res.status_code, 201)
        self.assertEqual((res.data["id"], res.data["order"], res.data["archived_from"]), (food_id, food.order, None))
        oct_food = self.category(self.mob_data(board_id, "2026-10"), "food")
        self.assertEqual(oct_food["carryover"], "-50000.00")

    def test_restoring_as_flow_needs_no_allocation_rows(self):
        board_id = self.make_board(categories=())
        food_id = self.add_category(board_id, "Food")
        sep = self.mob_data(board_id, "2026-09")
        self.post_tx(food_id, sep["mob_id"], "2026-09-01", "Food budget", "100", "income")
        self.client.delete(f"/api/finance/categories/{food_id}/?mob=2026-10")
        res = self.client.post("/api/finance/categories/", {"board": board_id, "name": "Food", "budget_mode": "flow"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("1 allocation row", res.data["detail"])
        self.assertEqual(Category.objects.get(id=food_id).archived_from, "2026-10")

    def test_delete_without_history_removes_category(self):
        board_id = self.make_board()
        food_id = self.add_category(board_id, "Food")
        self.assertEqual(self.client.delete(f"/api/finance/categories/{food_id}/?mob=2026-10").status_code, 204)
        self.assertFalse(Category.objects.filter(id=food_id).exists())

    def test_delete_with_rows_only_from_that_month_onward_removes_category(self):
        board_id = self.make_board(categories=())
        food_id = self.add_category(board_id, "Food", budget_mode="flow")
        nov = self.mob_data(board_id, "2026-11")
        self.post_tx(food_id, nov["mob_id"], "2026-11-10", "Lunch", "200", "expense")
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
        self.assertEqual(expense.data["amount"], "-40000.00")
        self.assertEqual((expense.data["type"], expense.data["kind"]), ("expense", "expense"))

        allocation = self.post_tx(expenses_id, mob_id, "2026-10-01", "Budget", "500000", "income")
        self.assertEqual((allocation.data["type"], allocation.data["kind"]), ("income", "allocation"))

        salary = self.post_tx(income_id, mob_id, "2026-10-25", "Salary", "8000000", "income")
        self.assertEqual(salary.data["kind"], "income")

        # Without a type the amount keeps its sign
        signed = self.client.post("/api/finance/transactions/", {
            "category": expenses_id, "mob": mob_id, "date": "2026-10-02", "name": "Tea", "amount": "-12.5",
        }, format="json")
        self.assertEqual((signed.status_code, signed.data["amount"]), (201, "-12.50"))

    def test_amounts_are_strings_with_two_decimals(self):
        board_id = self.make_board()
        data = self.mob_data(board_id, "2026-10")
        expenses_id = self.category(data, "Expenses")["id"]
        # Numbers and strings are accepted, up to 2 decimals
        res = self.post_tx(expenses_id, data["mob_id"], "2026-10-01", "Coffee", 12.5, "expense")
        self.assertEqual((res.status_code, res.data["amount"]), (201, "-12.50"))
        res = self.post_tx(expenses_id, data["mob_id"], "2026-10-01", "Coffee", "12.345", "expense")
        self.assertEqual(res.status_code, 400)
        self.assertIn("amount", res.data)
        self.assertTrue(res.data["detail"].startswith("amount: "))

        data = self.mob_data(board_id, "2026-10")
        self.assertEqual(data["stats"]["total_expenses"], "-12.50")
        self.assertEqual(data["stats"]["flow_spent"], "0.00")
        self.assertEqual(data["stats"]["unallocated"], "0.00")
        self.assertEqual(self.category(data, "Expenses")["carryover"], "0.00")
        self.assertEqual(self.category(data, "Expenses")["transactions"][0]["amount"], "-12.50")
        self.assertIsInstance(data["stats"]["remaining_percentage"], float)
        suggestions = self.client.get(f"/api/finance/boards/{board_id}/suggestions/").data
        self.assertEqual(suggestions[0]["amount"], "-12.50")

    def test_zero_amount_is_refused(self):
        board_id = self.make_board()
        data = self.mob_data(board_id, "2026-10")
        res = self.post_tx(self.category(data, "Expenses")["id"], data["mob_id"], "2026-10-01", "Coffee", "0", "expense")
        self.assertEqual((res.status_code, res.data["detail"]), (400, "Amount is required."))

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
        self.assertEqual(missing.data["detail"], "mob: This field is required.")

        mismatch = self.post_tx(expenses_id, other["mob_id"], "2026-10-01", "x", "1", "expense")
        self.assertEqual(mismatch.status_code, 400)
        self.assertEqual(mismatch.data["detail"], "The category and the month must belong to the same board.")

    def test_edit_and_delete(self):
        board_id = self.make_board()
        data = self.mob_data(board_id, "2026-10")
        tx_id = self.post_tx(self.category(data, "Expenses")["id"], data["mob_id"], "2026-10-01", "Coffee", "10", "expense").data["id"]
        res = self.client.patch(f"/api/finance/transactions/{tx_id}/", {
            "date": "2026-10-03", "name": " Latte ", "amount": "15", "type": "expense", "is_paid": False,
            "is_recurring": True, "note": " oat ",
        }, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(
            (res.data["date"], res.data["name"], res.data["amount"], res.data["is_paid"], res.data["is_recurring"], res.data["note"]),
            ("2026-10-03", "Latte", "-15.00", False, True, "oat"),
        )
        self.assertEqual(self.client.delete(f"/api/finance/transactions/{tx_id}/").status_code, 204)
        self.assertFalse(Transaction.objects.filter(id=tx_id).exists())

    def test_overspending_is_allowed(self):
        board_id = self.make_board()
        data = self.mob_data(board_id, "2026-10")
        expenses_id = self.category(data, "Expenses")["id"]
        self.post_tx(expenses_id, data["mob_id"], "2026-10-01", "Budget", "100000", "income")
        res = self.post_tx(expenses_id, data["mob_id"], "2026-10-02", "Big buy", "5000000", "expense")
        self.assertEqual(res.status_code, 201)
        data = self.mob_data(board_id, "2026-10")
        self.assertEqual(data["stats"]["unallocated"], "-100000.00")

    def test_transactions_from_any_date_in_mob(self):
        board_id = self.make_board()
        data = self.mob_data(board_id, "2026-10")
        expenses_id = self.category(data, "Expenses")["id"]
        self.post_tx(expenses_id, data["mob_id"], "2026-11-20", "Late November Bill", "100000", "expense")
        self.post_tx(expenses_id, data["mob_id"], "2026-08-15", "Early August Receipt", "50000", "expense")

        data = self.mob_data(board_id, "2026-10")
        txs = self.category(data, "Expenses")["transactions"]
        self.assertEqual([t["name"] for t in txs], ["Early August Receipt", "Late November Bill"])
        self.assertEqual(data["stats"]["total_expenses"], "-150000.00")


class BulkTests(FinanceTestCase):
    def setUp(self):
        super().setUp()
        self.board_id = self.make_board(categories=("Food",))
        data = self.mob_data(self.board_id, "2026-10")
        self.mob_id = data["mob_id"]
        food_id = self.category(data, "Food")["id"]
        self.ids = [
            self.post_tx(food_id, self.mob_id, "2026-10-05", "Lunch", "50", "expense", is_paid=False, note="n").data["id"],
            self.post_tx(food_id, self.mob_id, "2026-10-06", "Rent", "70", "expense", is_recurring=True).data["id"],
        ]

    def bulk(self, ids, action, client=None):
        return (client or self.client).post("/api/finance/transactions/bulk/", {"ids": ids, "action": action}, format="json")

    def test_pay_unpay_recurring_and_delete(self):
        def flags():
            return list(Transaction.objects.filter(id__in=self.ids).order_by("id").values_list("is_paid", "is_recurring"))

        self.assertEqual(self.bulk(self.ids, "pay").data, {"count": 2})
        self.assertEqual(flags(), [(True, False), (True, True)])
        self.assertEqual(self.bulk(self.ids[:1], "unpay").data, {"count": 1})
        self.assertEqual(flags(), [(False, False), (True, True)])
        self.bulk(self.ids, "recurring")
        self.assertEqual(flags(), [(False, True), (True, True)])
        self.bulk(self.ids, "not_recurring")
        self.assertEqual(flags(), [(False, False), (True, False)])
        self.assertEqual(self.bulk(self.ids, "delete").data, {"count": 2})
        self.assertEqual(flags(), [])

    def test_copy_adds_named_non_recurring_copies_in_the_same_month(self):
        self.assertEqual(self.bulk(self.ids, "copy").data, {"count": 2})
        copies = Transaction.objects.exclude(id__in=self.ids).order_by("date")
        self.assertEqual(
            [(t.mob_id, t.date.isoformat(), t.name, t.amount, t.is_paid, t.is_recurring, t.note) for t in copies],
            [
                (self.mob_id, "2026-10-05", "Lunch (Copy)", dec("-50.00"), False, False, "n"),
                (self.mob_id, "2026-10-06", "Rent (Copy)", dec("-70.00"), True, False, ""),
            ],
        )

    def test_other_users_ids_are_ignored_and_payload_is_validated(self):
        other = token_client("other@example.com")
        self.assertEqual(self.bulk(self.ids, "delete", client=other).data, {"count": 0})
        self.assertEqual(Transaction.objects.filter(id__in=self.ids).count(), 2)
        self.assertEqual(self.bulk(self.ids, "archive").status_code, 400)
        self.assertEqual(self.bulk("1", "pay").status_code, 400)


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

    def test_carryover_pool_and_balances_follow_the_budget_modes(self):
        board_id = self.make_board("Modes", categories=())
        savings = self.add_category(board_id, "Savings", budget_mode="rollover")
        food = self.add_category(board_id, "Food", budget_mode="budgeted")
        fun = self.add_category(board_id, "Fun", budget_mode="flow")
        income = Category.objects.get(board_id=board_id, is_income=True).id
        mob_id = self.mob_data(board_id, "2026-10")["mob_id"]
        for category, amount, tx_type, paid in [
            (income, "10000", "income", True), (savings, "3000", "income", True), (savings, "1000", "expense", True),
            (food, "2000", "income", True), (food, "1500", "expense", True), (fun, "500", "expense", False),
        ]:
            self.assertEqual(self.post_tx(category, mob_id, "2026-10-10", "row", amount, tx_type, is_paid=paid).status_code, 201)

        october = self.mob_data(board_id, "2026-10")["stats"]
        self.assertEqual(october["unallocated"], "4500.00")
        self.assertEqual((october["total_expenses"], october["expected_expenses"]), ("-2500.00", "-3000.00"))

        # November without a plan copy: rollover carries 2,000; budgeted and flow nothing; the pool carries
        # income - rollover allocations - budgeted and flow expenses = 10,000 - 3,000 - 1,500 - 500
        get_or_create_mob(Board.objects.get(pk=board_id), "2026-11", copy_plan=False)
        november = self.mob_data(board_id, "2026-11", auto_create=False)
        carryovers = {c["name"]: c["carryover"] for c in november["categories"]}
        self.assertEqual(carryovers, {"Income": "5000.00", "Savings": "2000.00", "Food": "0.00", "Fun": "0.00"})
        self.assertEqual(november["stats"]["starting_balance"], "7500.00")
        self.assertEqual(november["stats"]["expected_starting_balance"], "7000.00")
        self.assertEqual(sum(dec(v) for v in carryovers.values()), dec("7000"))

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
        self.assertEqual(
            res.data["detail"], '"Home" is a flow category: it takes no allocations. Record a refund as income instead.',
        )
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

    def test_row_saved_before_its_category_became_flow_stays_editable(self):
        mob_id = self.mob_data(self.board_id, "2026-10")["mob_id"]
        tx_id = self.post_tx(self.food_id, mob_id, "2026-10-01", "Food budget", "100", "income").data["id"]
        Category.objects.filter(id=self.food_id).update(budget_mode="flow")
        # The app sends every field on edit; unchanged category and amount pass
        res = self.client.patch(f"/api/finance/transactions/{tx_id}/", {
            "category": self.food_id, "amount": "100", "type": "income", "name": "Old budget", "is_paid": False,
        }, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        res = self.client.patch(f"/api/finance/transactions/{tx_id}/", {"amount": "120"}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_switch_to_flow_is_refused_while_category_has_allocations(self):
        mob_id = self.mob_data(self.board_id, "2026-10")["mob_id"]
        self.post_tx(self.food_id, mob_id, "2026-10-02", "Lunch", "50000", "expense")
        allocation_id = self.post_tx(self.food_id, mob_id, "2026-10-01", "Food budget", "100000", "income").data["id"]
        res = self.client.patch(f"/api/finance/categories/{self.food_id}/", {"budget_mode": "flow"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("1 allocation row", res.data["detail"])
        # Other modes and fields stay editable
        res = self.client.patch(f"/api/finance/categories/{self.food_id}/", {"budget_mode": "budgeted", "name": "Meals"}, format="json")
        self.assertEqual(res.status_code, 200)

        self.client.delete(f"/api/finance/transactions/{allocation_id}/")
        res = self.client.patch(f"/api/finance/categories/{self.food_id}/", {"budget_mode": "flow"}, format="json")
        self.assertEqual(res.status_code, 200)

    def test_income_category_ignores_the_flow_switch_rule(self):
        mob_id = self.mob_data(self.board_id, "2026-10")["mob_id"]
        self.post_tx(self.income_id, mob_id, "2026-10-25", "Salary", "100", "income")
        res = self.client.patch(f"/api/finance/categories/{self.income_id}/", {"name": "Pay", "budget_mode": "flow"}, format="json")
        self.assertEqual(res.status_code, 200, res.data)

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
        self.assertEqual([(t["name"], t["amount"], t["is_paid"]) for t in snacks["transactions"]],
                         [("Snack budget", "2000000.00", False)])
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
    def test_board_csv_import_across_mobs(self):
        board_id = self.make_board()
        res = self.import_csv(board_id, (
            b"trx_date,category,name,amount,note,is_paid\n"
            b"2026-09-26,Groceries,Supermarket,-150000,Weekly groceries,\n"
            b"2026-10-01,food,Restaurant,-50000,Dinner,false\n"
            b"2026-10-25,income,Salary,5000000,,true\n"
        ))
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.data, {"success": True, "count": 3, "message": "Imported 3 transactions."})

        sep = self.mob_data(board_id, "2026-09", auto_create=False)
        self.assertEqual(len(self.category(sep, "Groceries")["transactions"]), 1)

        oct_ = self.mob_data(board_id, "2026-10", auto_create=False)
        restaurant = self.category(oct_, "food")["transactions"][0]
        self.assertFalse(restaurant["is_paid"])
        self.assertEqual(self.category(oct_, "Income")["transactions"][0]["kind"], "income")
        # MOBs created by import do not copy the plan forward
        self.assertEqual(len(self.category(oct_, "Groceries")["transactions"]), 0)
        # Categories created by the import go last, with a color from the pool
        names = list(Category.objects.filter(board_id=board_id).values_list("name", flat=True))
        self.assertEqual(names, ["Income", "Expenses", "Groceries", "food"])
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

    def test_header_aliases_months_amounts_and_paid_flags(self):
        board_id = self.make_board(categories=())
        res = self.import_csv(board_id, (
            "﻿Date,Category,Description,Nominal,Memo,Status,MOB\n"
            '2026-09-28,Groceries,Late groceries,"-45,000",Belongs to October,,2026-10\n'
            "\n"
            "2026-10-05,Food,Lunch,-25000.5,,unpaid,2026/10/01\n"
            "2026-11-02,Income,Salary,5000000.00,,yes,\n"
            "2026-11-03,Food,Free sample,0,,,\n"
        ).encode())
        self.assertEqual(res.status_code, 201, res.data)
        rows = Transaction.objects.order_by("date")
        self.assertEqual(
            [(t.mob.mob_str, t.date.isoformat(), t.category.name, t.name, t.amount, t.note, t.is_paid) for t in rows],
            [
                ("2026-10", "2026-09-28", "Groceries", "Late groceries", dec("-45000.00"), "Belongs to October", True),
                ("2026-10", "2026-10-05", "Food", "Lunch", dec("-25000.50"), "", False),
                ("2026-11", "2026-11-02", "Income", "Salary", dec("5000000.00"), "", True),
                ("2026-11", "2026-11-03", "Food", "Free sample", dec("0.00"), "", True),
            ],
        )

    def test_invalid_file_is_refused_with_every_invalid_row(self):
        board_id = self.make_board()
        res = self.import_csv(board_id, (
            b"mob_date,trx_date,category,name,amount,is_paid\n"
            b"not-a-date,2026-10-01,Food,Lunch,-25000,\n"
            b",2026-10-01,Food,Lunch,-25000,maybe\n"
            b",2026-02-30,Food,Lunch,-25000,\n"
            b",2026-10-01,Food,Lunch,12.345,\n"
            b",2026-10-01,,Lunch,-1,\n"
            b"2026-13,2026-10-01,Food,Lunch,-1,\n"
            b",20261001,Food,Lunch,-1,\n"
        ))
        self.assertEqual(res.status_code, 400)
        lines = res.data["detail"].split("\n")
        self.assertEqual(lines[0], "Import failed with 7 errors:")
        self.assertEqual(lines[1:], res.data["errors"])
        self.assertEqual([e.split(":")[0] for e in res.data["errors"]], [f"Row {n}" for n in range(2, 9)])
        self.assertIn("invalid mob_date", lines[1])
        self.assertIn("invalid is_paid", lines[2])
        self.assertIn("invalid date", lines[3])
        self.assertIn("at most 2 decimals", lines[4])
        self.assertIn("required", lines[5])
        self.assertIn("invalid mob_date", lines[6])
        self.assertIn("invalid date", lines[7])
        self.assertFalse(Transaction.objects.exists())

    def test_file_without_the_required_columns_or_rows_is_refused(self):
        board_id = self.make_board()
        for content, message in [
            (b"", "The CSV file is empty or has no header."),
            (b"date,name\n2026-10-01,x\n", "The CSV is missing column(s): category, amount. Found columns: date, name."),
            (b"trx_date,category,name,amount\n", "The CSV has no data rows."),
            (b"\xff\xfe", "The file is not a UTF-8 text (CSV) file."),
        ]:
            res = self.import_csv(board_id, content)
            self.assertEqual((res.status_code, res.data["detail"]), (400, message))
        res = self.client.post(f"/api/finance/boards/{board_id}/import_csv/", {}, format="multipart")
        self.assertEqual(res.status_code, 400)

    def test_import_months_do_not_copy_the_plan_forward(self):
        board_id = self.make_board(categories=())
        savings_id = self.add_category(board_id, "Savings")
        sep = self.mob_data(board_id, "2026-09")
        self.post_tx(savings_id, sep["mob_id"], "2026-09-10", "Saving", "500", "income", is_recurring=True)
        self.import_csv(board_id, b"trx_date,category,name,amount\n2026-10-03,Savings,Gift,-100\n")
        self.assertEqual(list(Transaction.objects.filter(mob__mob_str="2026-10").values_list("name", flat=True)), ["Gift"])

    def test_board_csv_import_and_flow_allocations(self):
        board_id = self.make_board()
        self.add_category(board_id, "Home", budget_mode="flow")
        res = self.import_csv(board_id, (
            b"trx_date,category,name,amount\n"
            b"2026-10-01,Fun,Movie,-10\n"
            b"2026-10-01,home,Home budget,200000\n"
        ))
        self.assertEqual(res.status_code, 400)
        self.assertEqual(
            res.data["detail"], 'Row 3: "Home" is a flow category and takes no allocations (positive amounts).',
        )
        # A refused file adds nothing: no rows, no months, no categories
        self.assertFalse(Transaction.objects.exists())
        self.assertFalse(MOB.objects.exists())
        self.assertFalse(Category.objects.filter(name="Fun").exists())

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

    def test_board_csv_export_quotes_and_imports_back(self):
        board_id = self.make_board(categories=())
        food_id = self.add_category(board_id, "Food", budget_mode="flow")
        data = self.mob_data(board_id, "2026-10")
        self.post_tx(food_id, data["mob_id"], "2026-10-05", "Coffee, large", "25000.50", "expense", is_paid=False,
                     note='with "oat" milk')
        self.post_tx(food_id, data["mob_id"], "2026-10-06", "Tea", "25000", "expense")

        res = self.client.get(f"/api/finance/boards/{board_id}/export_csv/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res["Content-Disposition"], 'attachment; filename="board_transactions.csv"')
        exported = res.content.decode("utf-8")
        self.assertEqual(exported, (
            "mob_date,trx_date,category,name,amount,note,is_paid\n"
            '2026-10,2026-10-05,Food,"Coffee, large",-25000.50,"with ""oat"" milk",false\n'
            "2026-10,2026-10-06,Food,Tea,-25000,,true\n"
        ))
        self.assertEqual(list(csv.reader(io.StringIO(exported)))[1][3], "Coffee, large")

        other_id = self.make_board("Other", categories=())
        self.assertEqual(self.import_csv(other_id, exported.encode()).data["count"], 2)
        self.assertEqual(self.client.get(f"/api/finance/boards/{other_id}/export_csv/").content.decode(), exported)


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
        self.assertEqual(res.data[0], {
            "name": "coffee", "category": food_id, "amount": "-25000.00", "count": 2, "last_date": date(2026, 10, 5),
        })
        self.assertEqual([s["name"] for s in res.data], ["coffee", "Taxi"])
        self.assertEqual(res.json()[0]["last_date"], "2026-10-05")

    def test_other_boards_are_not_suggested(self):
        board_id = self.make_board()
        other = self.mob_data(self.make_board("Other"), "2026-10")
        self.post_tx(self.category(other, "Expenses")["id"], other["mob_id"], "2026-10-01", "Rent", "1", "expense")
        self.assertEqual(self.client.get(f"/api/finance/boards/{board_id}/suggestions/").data, [])


class PhotoTests(FinanceTestCase):
    def setUp(self):
        super().setUp()
        self.board_id = self.make_board(categories=("Food",))
        data = self.mob_data(self.board_id, "2026-10")
        self.mob_id = data["mob_id"]
        self.food_id = self.category(data, "Food")["id"]
        self.tx_id = self.post_tx(
            self.food_id, self.mob_id, "2026-10-05", "Rent", "70", "expense", is_recurring=True,
        ).data["id"]

    def upload(self, tx_id, file=None, client=None):
        return (client or self.client).post(
            f"/api/finance/transactions/{tx_id}/photos/", {"file": file or image_file()}, format="multipart",
        )

    def photos_in_month(self, mob):
        return [tx["photos"] for tx in self.category(self.mob_data(self.board_id, mob), "Food")["transactions"]]

    def test_upload_list_serve_and_delete(self):
        content = image_file().read()
        res = self.upload(self.tx_id, SimpleUploadedFile("receipt.png", content))
        self.assertEqual(res.status_code, 201, res.data)
        photo_id = res.data["id"]
        path = f"finance/transaction-photos/{photo_id}/file/"
        self.assertEqual(
            {k: v for k, v in res.data.items() if k != "created_at"},
            {"id": photo_id, "file": path, "thumb": f"finance/transaction-photos/{photo_id}/thumb/"},
        )
        stored = TransactionPhoto.objects.get(pk=photo_id).file.name
        self.assertRegex(stored, r"^finance/transaction-photos/[0-9a-f]{32}\.png$")

        res = self.client.get("/api/" + path)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.content, content)
        self.assertEqual(res["Cache-Control"], "private, max-age=31536000, immutable")

        # Listed with the row, in upload order, in the month and after an edit
        second_id = self.upload(self.tx_id).data["id"]
        self.assertEqual([[p["id"] for p in photos] for photos in self.photos_in_month("2026-10")], [[photo_id, second_id]])
        res = self.client.patch(f"/api/finance/transactions/{self.tx_id}/", {"name": "Rent Oct"}, format="json")
        self.assertEqual([p["file"] for p in res.data["photos"]][0], path)

        self.assertEqual(self.client.delete(f"/api/finance/transaction-photos/{photo_id}/").status_code, 204)
        self.assertFalse(default_storage.exists(stored))
        self.assertEqual([[p["id"] for p in photos] for photos in self.photos_in_month("2026-10")], [[second_id]])

    def test_reorder_photos_first_is_the_thumbnail(self):
        a, b, c = (self.upload(self.tx_id).data["id"] for _ in range(3))
        path = f"/api/finance/transactions/{self.tx_id}/reorder-photos/"
        res = self.client.post(path, {"photo_ids": [c, a]}, format="json")
        self.assertEqual((res.status_code, res.data), (200, {"success": True}))
        # The listed ones get positions 0..n-1, the others keep theirs; an upload goes last
        d = self.upload(self.tx_id).data["id"]
        self.assertEqual([[p["id"] for p in photos] for photos in self.photos_in_month("2026-10")], [[c, a, b, d]])

        other_tx = self.post_tx(self.food_id, self.mob_id, "2026-10-06", "Lunch", "50", "expense").data["id"]
        other_photo = self.upload(other_tx).data["id"]
        res = self.client.post(path, {"photo_ids": [a, other_photo]}, format="json")
        self.assertEqual((res.status_code, res.data["detail"]), (400, "Some photos are not of this transaction."))
        other = token_client("other@example.com")
        self.assertEqual(other.post(path, {"photo_ids": [a]}, format="json").status_code, 404)

    def test_refused_upload(self):
        res = self.upload(self.tx_id, SimpleUploadedFile("photo.png", b"not an image"))
        self.assertEqual((res.status_code, res.data["detail"]), (400, "File is not an image."))
        self.assertFalse(TransactionPhoto.objects.exists())

    def test_photos_go_with_their_row(self):
        names = [TransactionPhoto.objects.get(pk=self.upload(self.tx_id).data["id"]).file.name]
        other_id = self.post_tx(self.food_id, self.mob_id, "2026-10-06", "Lunch", "50", "expense").data["id"]
        names.append(TransactionPhoto.objects.get(pk=self.upload(other_id).data["id"]).file.name)

        self.assertEqual(self.client.delete(f"/api/finance/transactions/{self.tx_id}/").status_code, 204)
        res = self.client.post("/api/finance/transactions/bulk/", {"ids": [other_id], "action": "delete"}, format="json")
        self.assertEqual(res.data, {"count": 1})
        self.assertFalse(TransactionPhoto.objects.exists())
        self.assertFalse(any(default_storage.exists(name) for name in names))

    def test_copies_take_no_photos(self):
        self.upload(self.tx_id)
        res = self.client.post("/api/finance/transactions/bulk/", {"ids": [self.tx_id], "action": "copy"}, format="json")
        self.assertEqual(res.data, {"count": 1})
        self.assertEqual([len(photos) for photos in self.photos_in_month("2026-10")], [1, 0])
        # The recurring row is copied into next month's plan without its photo
        self.assertEqual(self.photos_in_month("2026-11"), [[]])

    def test_another_users_photos_are_invisible(self):
        other = token_client("other@example.com")
        photo_id = self.upload(self.tx_id).data["id"]
        self.assertEqual(self.upload(self.tx_id, client=other).status_code, 404)
        self.assertEqual(other.get(f"/api/finance/transaction-photos/{photo_id}/file/").status_code, 404)
        self.assertEqual(other.get(f"/api/finance/transaction-photos/{photo_id}/thumb/").status_code, 404)
        self.assertEqual(other.delete(f"/api/finance/transaction-photos/{photo_id}/").status_code, 404)
        self.assertEqual(TransactionPhoto.objects.count(), 1)


class AuthAndIsolationTests(FinanceTestCase):
    def setUp(self):
        super().setUp()
        self.board_id = self.make_board(categories=("Food",))
        data = self.mob_data(self.board_id, "2026-10")
        self.mob_id = data["mob_id"]
        self.food_id = self.category(data, "Food")["id"]
        self.tx_id = self.post_tx(self.food_id, self.mob_id, "2026-10-01", "Lunch", "10", "expense").data["id"]
        self.other = token_client("other@example.com")

    def test_anonymous_requests_are_refused(self):
        anonymous = APIClient()
        for path in (
            "/api/finance/boards/", f"/api/finance/boards/{self.board_id}/mob_data/?mob=2026-10",
            f"/api/finance/boards/{self.board_id}/suggestions/", f"/api/finance/boards/{self.board_id}/export_csv/",
            f"/api/finance/categories/?board={self.board_id}", f"/api/finance/transactions/{self.tx_id}/",
            "/api/finance/places/?q=cafe", "/api/finance/places/P1/",
        ):
            res = anonymous.get(path)
            self.assertEqual(res.status_code, 401, path)
            self.assertEqual(res.data["detail"], "Authentication credentials were not provided.")
        self.assertEqual(anonymous.post("/api/finance/boards/", {"name": "x"}, format="json").status_code, 401)

    def test_another_users_data_is_invisible(self):
        self.assertEqual(self.other.get("/api/finance/boards/").data, [])
        self.assertEqual(self.other.get(f"/api/finance/categories/?board={self.board_id}").data, [])
        for path in (
            f"/api/finance/boards/{self.board_id}/", f"/api/finance/boards/{self.board_id}/mob_data/?mob=2026-10",
            f"/api/finance/boards/{self.board_id}/suggestions/", f"/api/finance/boards/{self.board_id}/export_csv/",
            f"/api/finance/categories/{self.food_id}/", f"/api/finance/transactions/{self.tx_id}/",
        ):
            self.assertEqual(self.other.get(path).status_code, 404, path)
        self.assertEqual(self.other.patch(f"/api/finance/boards/{self.board_id}/", {"name": "x"}, format="json").status_code, 404)
        self.assertEqual(self.other.delete(f"/api/finance/boards/{self.board_id}/").status_code, 404)
        self.assertEqual(self.other.patch(f"/api/finance/categories/{self.food_id}/", {"name": "x"}, format="json").status_code, 404)
        self.assertEqual(self.other.delete(f"/api/finance/categories/{self.food_id}/?mob=2026-10").status_code, 404)
        self.assertEqual(self.other.patch(f"/api/finance/transactions/{self.tx_id}/", {"name": "x"}, format="json").status_code, 404)
        self.assertEqual(self.other.delete(f"/api/finance/transactions/{self.tx_id}/").status_code, 404)
        csv_file = SimpleUploadedFile("t.csv", b"trx_date,category,name,amount\n2026-10-01,Food,x,-1\n")
        res = self.other.post(f"/api/finance/boards/{self.board_id}/import_csv/", {"file": csv_file}, format="multipart")
        self.assertEqual(res.status_code, 404)
        self.assertEqual(Transaction.objects.count(), 1)

    def test_another_users_ids_are_refused_on_create_and_update(self):
        res = self.other.post("/api/finance/categories/", {"board": self.board_id, "name": "Mine"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("board", res.data)

        own_board = self.make_board("Own", categories=("Fun",), client=self.other)
        own = self.other.get(f"/api/finance/boards/{own_board}/mob_data/?mob=2026-10&auto_create=true").data
        fun_id = next(c["id"] for c in own["categories"] if c["name"] == "Fun")
        res = self.other.post("/api/finance/transactions/", {
            "category": self.food_id, "mob": self.mob_id, "date": "2026-10-01", "name": "x", "amount": "-1",
        }, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(set(res.data) - {"detail"}, {"category", "mob"})
        res = self.other.post("/api/finance/transactions/", {
            "category": fun_id, "mob": self.mob_id, "date": "2026-10-01", "name": "x", "amount": "-1",
        }, format="json")
        self.assertEqual(res.status_code, 400)

        own_tx = self.other.post("/api/finance/transactions/", {
            "category": fun_id, "mob": own["mob_id"], "date": "2026-10-01", "name": "x", "amount": "-1",
        }, format="json").data["id"]
        res = self.other.patch(f"/api/finance/transactions/{own_tx}/", {"category": self.food_id}, format="json")
        self.assertEqual(res.status_code, 400)

        res = self.other.post("/api/finance/categories/reorder/", {"category_ids": [fun_id, self.food_id]}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.data["detail"], "Some categories do not exist.")

    def test_claim_data_gives_unowned_boards_to_a_user(self):
        unowned = Board.objects.create(name="Old")
        out = io.StringIO()
        call_command("claim_data", "OWNER@example.com", stdout=out)
        self.assertEqual(out.getvalue().strip(), "1 board(s) now belong to owner@example.com.")
        self.assertEqual(Board.objects.get(pk=unowned.pk).user, self.client.user)
        self.assertEqual(Board.objects.get(pk=self.board_id).user, self.client.user)
        self.assertIn("Old", [b["name"] for b in self.client.get("/api/finance/boards/").data])


class TransactionLocationTests(FinanceTestCase):
    def setUp(self):
        super().setUp()
        self.board_id = self.make_board(categories=("Food",))
        data = self.mob_data(self.board_id, "2026-10")
        self.mob_id = data["mob_id"]
        self.food_id = self.category(data, "Food")["id"]

    def test_create_update_clear_and_copy_location(self):
        res = self.post_tx(
            self.food_id, self.mob_id, "2026-10-05", "Coffee", "35000", "expense",
            is_recurring=True,
            location_name="Starbucks Kemang",
            google_place_id="ChIJ123",
            latitude=-6.261493,
            longitude=106.8106,
        )
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data["location_name"], "Starbucks Kemang")
        self.assertEqual(res.data["google_place_id"], "ChIJ123")
        self.assertAlmostEqual(res.data["latitude"], -6.261493)
        self.assertAlmostEqual(res.data["longitude"], 106.8106)
        tx_id = res.data["id"]

        # Bulk copy carries location
        self.assertEqual(
            self.client.post("/api/finance/transactions/bulk/", {"ids": [tx_id], "action": "copy"}, format="json").status_code,
            200,
        )
        copy = Transaction.objects.exclude(pk=tx_id).get()
        self.assertEqual((copy.location_name, copy.google_place_id), ("Starbucks Kemang", "ChIJ123"))
        self.assertAlmostEqual(copy.latitude, -6.261493)
        self.assertAlmostEqual(copy.longitude, 106.8106)

        # Recurring plan copy into next month carries location
        nov = self.mob_data(self.board_id, "2026-11")
        nov_tx = self.category(nov, "Food")["transactions"][0]
        self.assertEqual((nov_tx["location_name"], nov_tx["google_place_id"]), ("Starbucks Kemang", "ChIJ123"))
        self.assertAlmostEqual(nov_tx["latitude"], -6.261493)
        self.assertAlmostEqual(nov_tx["longitude"], 106.8106)

        # Clearing location via PATCH
        patch_res = self.client.patch(
            f"/api/finance/transactions/{tx_id}/",
            {"location_name": "", "google_place_id": "", "latitude": None, "longitude": None},
            format="json",
        )
        self.assertEqual(patch_res.status_code, 200)
        self.assertEqual(
            (patch_res.data["location_name"], patch_res.data["google_place_id"], patch_res.data["latitude"], patch_res.data["longitude"]),
            ("", "", None, None),
        )

    def test_partial_or_out_of_range_coordinates_are_refused(self):
        res = self.post_tx(self.food_id, self.mob_id, "2026-10-05", "Coffee", "35000", "expense", latitude=-6.26)
        self.assertEqual((res.status_code, res.data["detail"]), (400, "Send both latitude and longitude, or neither."))

        res = self.post_tx(
            self.food_id, self.mob_id, "2026-10-05", "Coffee", "35000", "expense", latitude=91, longitude=106.8,
        )
        self.assertEqual(res.status_code, 400)
        self.assertIn("latitude", res.data)

        # Also checked on PATCH when category and amount do not change
        tx_id = self.post_tx(self.food_id, self.mob_id, "2026-10-05", "Coffee", "35000", "expense").data["id"]
        res = self.client.patch(f"/api/finance/transactions/{tx_id}/", {"longitude": 106.8}, format="json")
        self.assertEqual((res.status_code, res.data["detail"]), (400, "Send both latitude and longitude, or neither."))

    def test_location_suggestions_deduplicate_and_order_by_count_then_recency(self):
        # Empty locations are skipped; case-insensitive duplicates merge keeping latest spelling & coordinates
        self.post_tx(self.food_id, self.mob_id, "2026-10-01", "Lunch", "50000", "expense")
        self.post_tx(
            self.food_id, self.mob_id, "2026-10-02", "Coffee", "25000", "expense",
            location_name="kopi tuku",
        )
        self.post_tx(
            self.food_id, self.mob_id, "2026-10-10", "Coffee", "25000", "expense",
            location_name="Kopi Tuku", google_place_id="P1", latitude=-6.26, longitude=106.81,
        )
        self.post_tx(
            self.food_id, self.mob_id, "2026-10-12", "Dinner", "75000", "expense",
            location_name="Warung Bu Kris",
        )
        # Another board's locations are not included
        other_board = self.make_board(name="Other", categories=("Food",))
        other_mob = self.mob_data(other_board, "2026-10")
        self.post_tx(
            self.category(other_mob, "Food")["id"], other_mob["mob_id"], "2026-10-15", "Snack", "10000", "expense",
            location_name="Elsewhere",
        )

        res = self.client.get(f"/api/finance/boards/{self.board_id}/location_suggestions/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data, [
            {
                "location_name": "Kopi Tuku",
                "google_place_id": "P1",
                "latitude": -6.26,
                "longitude": 106.81,
                "count": 2,
                "last_date": date(2026, 10, 10),
            },
            {
                "location_name": "Warung Bu Kris",
                "google_place_id": "",
                "latitude": None,
                "longitude": None,
                "count": 1,
                "last_date": date(2026, 10, 12),
            },
        ])


class FinancePlaceTests(FinanceTestCase):
    """`GET finance/places/` (all place types) and `GET finance/places/{place_id}/` (lat/lng lookup)."""

    def test_search_sends_no_primary_type_filter(self):
        session = MagicMock()
        session.post.return_value = google_response(body={"suggestions": [
            {"placePrediction": {
                "placeId": "P1", "distanceMeters": 420,
                "structuredFormat": {"mainText": {"text": "Kopi Tuku"}, "secondaryText": {"text": "Cipete"}},
            }},
        ]})
        with patch("xzapp.places.google_session", return_value=session):
            res = self.client.get("/api/finance/places/", {"q": "kopi", "session": "tok-1", "lat": "-6.26", "lng": "106.81"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data, [{"place_id": "P1", "name": "Kopi Tuku", "address": "Cipete", "distance_meters": 420}])
        body = session.post.call_args.kwargs["json"]
        self.assertNotIn("includedPrimaryTypes", body)
        self.assertEqual(body["includedRegionCodes"], ["id"])
        self.assertEqual(body["sessionToken"], "tok-1")

    def test_place_location_lookup_returns_coordinates(self):
        session = MagicMock()
        session.get.return_value = google_response(body={"location": {"latitude": -6.261493, "longitude": 106.8106}})
        with patch("xzapp.places.google_session", return_value=session):
            res = self.client.get("/api/finance/places/ChIJ123/", {"session": "tok-1"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data, {"latitude": -6.261493, "longitude": 106.8106})
        session.get.assert_called_once_with(
            "https://places.googleapis.com/v1/places/ChIJ123",
            headers={"X-Goog-FieldMask": "location"},
            params={"sessionToken": "tok-1"},
            timeout=10,
        )

    def test_place_location_errors_are_400(self):
        session = MagicMock()
        session.get.return_value = google_response(404, {"error": {"message": "Place not found."}})
        with patch("xzapp.places.google_session", return_value=session):
            res = self.client.get("/api/finance/places/bad-id/")
        self.assertEqual((res.status_code, res.data["detail"]), (400, "Google Maps place lookup failed: Place not found."))

        session.get.side_effect = requests.Timeout()
        with patch("xzapp.places.google_session", return_value=session):
            res = self.client.get("/api/finance/places/ChIJ123/")
        self.assertEqual(
            (res.status_code, res.data["detail"]),
            (400, "Google Maps place lookup failed: no answer from Google, try again."),
        )


def _vertex_response(payload: dict, status_code: int = 200) -> MagicMock:
    response = MagicMock()
    response.ok = 200 <= status_code < 300
    response.status_code = status_code
    body = {"candidates": [{"content": {"parts": [{"text": json.dumps(payload)}]}}]} if response.ok else payload
    response.json.return_value = body
    response.content = json.dumps(body).encode("utf-8")
    return response


class TransactionOcrTests(FinanceTestCase):
    """`POST finance/boards/{id}/ocr/`: stateless Vertex AI OCR for receipts and transfer proofs."""

    def setUp(self):
        super().setUp()
        self.board_id = self.make_board(categories=("Food", "Transport"))
        data = self.mob_data(self.board_id, "2026-12")
        self.income_id = self.category(data, "Income")["id"]
        self.food_id = self.category(data, "Food")["id"]
        self.transport_id = self.category(data, "Transport")["id"]
        self.mob_id = data["mob_id"]

    def test_extracts_expense_fields_from_receipt(self):
        session = MagicMock()
        session.post.return_value = _vertex_response({
            "date": "2026-12-10",
            "name": "  Kopi   Tuku ",
            "amount": 45500,
            "is_income": False,
            "category_id": self.food_id,
            "location_name": "Kopi Tuku Cipete",
        })
        with patch("xzapp.vertex._vertex_client", return_value=(session, "test-project")):
            res = self.client.post(
                f"/api/finance/boards/{self.board_id}/ocr/",
                {"file": image_file("JPEG"), "mob": "2026-12"},
                format="multipart",
            )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data, {
            "date": "2026-12-10",
            "name": "Kopi Tuku",
            "amount": "-45500.00",
            "category": self.food_id,
            "location_name": "Kopi Tuku Cipete",
        })
        # Stateless: no transaction or photo created
        self.assertEqual(Transaction.objects.count(), 0)
        self.assertEqual(TransactionPhoto.objects.count(), 0)

    def test_income_and_flow_category_consistency(self):
        # Flow category cannot receive positive amounts: backend redirects to the board's income category
        session = MagicMock()
        session.post.return_value = _vertex_response({
            "date": "2026-12-11",
            "name": "Refund",
            "amount": 120000.5,
            "is_income": True,
            "category_id": self.food_id,
            "location_name": None,
        })
        with patch("xzapp.vertex._vertex_client", return_value=(session, "test-project")):
            res = self.client.post(
                f"/api/finance/boards/{self.board_id}/ocr/",
                {"file": image_file("PNG")},
                format="multipart",
            )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["amount"], "120000.50")
        self.assertEqual(res.data["category"], self.income_id)
        self.assertIsNone(res.data["location_name"])

    def test_sanitizes_invalid_date_amount_and_archived_or_foreign_category(self):
        # Archive Transport from 2026-12 onward
        Category.objects.filter(id=self.transport_id).update(archived_from="2026-12")
        session = MagicMock()
        session.post.return_value = _vertex_response({
            "date": "not-a-date",
            "name": "   ",
            "amount": -50,
            "is_income": False,
            "category_id": self.transport_id,
            "location_name": "",
        })
        with patch("xzapp.vertex._vertex_client", return_value=(session, "test-project")):
            res = self.client.post(
                f"/api/finance/boards/{self.board_id}/ocr/",
                {"file": image_file(), "mob": "2026-12"},
                format="multipart",
            )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data, {
            "date": None,
            "name": None,
            "amount": None,
            "category": None,
            "location_name": None,
        })

    def test_errors_and_permissions(self):
        # Missing file -> 400
        res = self.client.post(f"/api/finance/boards/{self.board_id}/ocr/", {}, format="multipart")
        self.assertEqual(res.status_code, 400)

        # Vertex AI error -> 400 with Transaction OCR failed prefix
        session = MagicMock()
        session.post.return_value = _vertex_response({"error": {"message": "Quota exceeded"}}, status_code=429)
        with patch("xzapp.vertex._vertex_client", return_value=(session, "test-project")):
            res = self.client.post(
                f"/api/finance/boards/{self.board_id}/ocr/",
                {"file": image_file()},
                format="multipart",
            )
        self.assertEqual((res.status_code, res.data["detail"]), (400, "Transaction OCR failed: Quota exceeded"))

        # Network timeout -> 400
        session.post.side_effect = requests.Timeout()
        with patch("xzapp.vertex._vertex_client", return_value=(session, "test-project")):
            res = self.client.post(
                f"/api/finance/boards/{self.board_id}/ocr/",
                {"file": image_file()},
                format="multipart",
            )
        self.assertEqual(
            (res.status_code, res.data["detail"]),
            (400, "Transaction OCR failed: no answer from Vertex AI, try again."),
        )

        # Another user's board -> 404
        other = token_client("other@example.com")
        res = other.post(
            f"/api/finance/boards/{self.board_id}/ocr/",
            {"file": image_file()},
            format="multipart",
        )
        self.assertEqual(res.status_code, 404)


class BoardSharingTests(FinanceTestCase):
    def test_share_unshare_permissions_and_errors(self):
        board_id = self.make_board("Family Budget", categories=("Food",))
        other = token_client("partner@example.com")

        # Unknown email -> 400 "User does not exist"
        res = self.client.post(f"/api/finance/boards/{board_id}/share/", {"email": "nobody@example.com"}, format="json")
        self.assertEqual((res.status_code, res.data["detail"]), (400, "User does not exist"))

        # Self share -> 400
        res = self.client.post(f"/api/finance/boards/{board_id}/share/", {"email": "owner@example.com"}, format="json")
        self.assertEqual(res.status_code, 400)

        # Share with registered user (case-insensitive)
        res = self.client.post(f"/api/finance/boards/{board_id}/share/", {"email": "PARTNER@example.com"}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual([u["email"] for u in res.data["shared_with"]], ["partner@example.com"])

        # Duplicate share -> 400
        res = self.client.post(f"/api/finance/boards/{board_id}/share/", {"email": "partner@example.com"}, format="json")
        self.assertEqual(res.status_code, 400)

        # Shared user sees the board with is_owner=False and can read/write transactions & categories
        boards = other.get("/api/finance/boards/").data
        self.assertEqual(len(boards), 1)
        self.assertEqual((boards[0]["id"], boards[0]["is_owner"], boards[0]["owner_email"]), (board_id, False, "owner@example.com"))

        mob_res = other.get(f"/api/finance/boards/{board_id}/mob_data/?mob=2026-12&auto_create=true")
        self.assertEqual(mob_res.status_code, 200)
        cat_id = next(c["id"] for c in mob_res.data["categories"] if c["name"] == "Food")
        tx_res = other.post("/api/finance/transactions/", {
            "category": cat_id, "mob": mob_res.data["mob_id"], "date": "2026-12-05",
            "name": "Lunch", "amount": "50000", "type": "expense",
        }, format="json")
        self.assertEqual(tx_res.status_code, 201)

        # Shared user cannot rename, delete, or manage sharing
        self.assertEqual(other.patch(f"/api/finance/boards/{board_id}/", {"name": "Hacked"}, format="json").status_code, 403)
        self.assertEqual(other.delete(f"/api/finance/boards/{board_id}/").status_code, 403)
        self.assertEqual(other.post(f"/api/finance/boards/{board_id}/share/", {"email": "owner@example.com"}, format="json").status_code, 403)
        self.assertEqual(other.post(f"/api/finance/boards/{board_id}/unshare/", {"email": "partner@example.com"}, format="json").status_code, 403)

        # Unshare removes access
        res = self.client.post(f"/api/finance/boards/{board_id}/unshare/", {"email": "partner@example.com"}, format="json")
        self.assertEqual((res.status_code, res.data["shared_with"]), (200, []))
        self.assertEqual(other.get(f"/api/finance/boards/{board_id}/").status_code, 404)
