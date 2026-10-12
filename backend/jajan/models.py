import calendar
from datetime import date
from decimal import Decimal
from django.db import models
from django.contrib.auth.models import User


class Board(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='boards', null=True, blank=True)
    name = models.CharField(max_length=100)
    reset_day = models.PositiveSmallIntegerField(default=1, help_text="Day of month when the MOB period starts (1-28)")
    initial_starting_balance = models.DecimalField(
        max_digits=15, 
        decimal_places=2, 
        default=Decimal('0.00'),
        help_text="Starting balance for the very first MOB ledger chain"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return self.name

    def get_period_for_mob(self, mob_str: str):
        """
        Calculates (start_date, end_date) for a given MOB string 'YYYY-MM'.
        
        Rule:
        - If reset_day == 1:
            MOB 'YYYY-MM' is the entire calendar month.
            E.g. mob='2026-02', reset_day=1 -> 2026-02-01 to 2026-02-28.
        - If reset_day > 1:
            The period ends in the MOB month on day (reset_day - 1),
            and started in the previous month on day reset_day.
            E.g. mob='2026-02', reset_day=25:
              Previous month is 2026-01.
              Start date: 2026-01-25.
              End date: 2026-02-24.
        """
        year, month = map(int, mob_str.split('-'))
        if self.reset_day == 1:
            last_day = calendar.monthrange(year, month)[1]
            return date(year, month, 1), date(year, month, last_day)
        
        # Period ends in the MOB month on reset_day - 1
        end_date = date(year, month, self.reset_day - 1)
        
        # Period starts in the previous month on reset_day
        if month == 1:
            start_year = year - 1
            start_month = 12
        else:
            start_year = year
            start_month = month - 1
            
        start_date = date(start_year, start_month, self.reset_day)
        return start_date, end_date


class Category(models.Model):
    class CategoryType(models.TextChoices):
        INCOME = 'income', 'Income'
        EXPENSE = 'expense', 'Expense'

    board = models.ForeignKey(Board, on_delete=models.CASCADE, related_name='categories')
    name = models.CharField(max_length=100)
    category_type = models.CharField(
        max_length=10, 
        choices=CategoryType.choices, 
        default=CategoryType.EXPENSE
    )
    order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['order', 'id']

    def __str__(self):
        return f"{self.board.name} - {self.name} ({self.category_type})"


class Transaction(models.Model):
    category = models.ForeignKey(Category, on_delete=models.CASCADE, related_name='transactions')
    date = models.DateField(db_index=True)
    name = models.CharField(max_length=255)
    amount = models.DecimalField(
        max_digits=15, 
        decimal_places=2,
        help_text="Positive for income, negative for expenses"
    )
    note = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['date', 'created_at', 'id']

    def __str__(self):
        return f"{self.date} | {self.name} | {self.amount}"
