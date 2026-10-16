import calendar
from datetime import date
from decimal import Decimal
from django.db import models
from django.contrib.auth.models import User


class Board(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='boards', null=True, blank=True)
    name = models.CharField(max_length=100)
    income = models.DecimalField(
        max_digits=15,
        decimal_places=2,
        default=Decimal('0.00'),
        help_text="Default monthly income for this board"
    )
    monthly_budget = models.DecimalField(
        max_digits=15,
        decimal_places=2,
        default=Decimal('0.00'),
        help_text="Target spending limit / budget for this board per MOB (0 for no limit)"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return self.name

    def get_period_for_mob(self, mob_str: str):
        """
        Calculates (start_date, end_date) for a given MOB string 'YYYY-MM'.
        In standard MOB, this corresponds to the entire calendar month.
        """
        year, month = map(int, mob_str.split('-'))
        last_day = calendar.monthrange(year, month)[1]
        return date(year, month, 1), date(year, month, last_day)

    def get_mob_for_date(self, target_date: date) -> str:
        """
        Determines the MOB string 'YYYY-MM' that target_date belongs to.
        """
        return target_date.strftime('%Y-%m')


class MOB(models.Model):
    board = models.ForeignKey(Board, on_delete=models.CASCADE, related_name='mobs')
    mob_str = models.CharField(max_length=7, help_text="Month string 'YYYY-MM' e.g. '2026-10'")
    start_date = models.DateField(db_index=True)
    end_date = models.DateField(db_index=True)
    income = models.DecimalField(
        max_digits=15,
        decimal_places=2,
        default=Decimal('0.00'),
        help_text="Total defined income for this MOB"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['mob_str', 'id']
        unique_together = [('board', 'mob_str')]

    def __str__(self):
        return f"{self.board.name} - {self.mob_str}"

    def save(self, *args, **kwargs):
        if not self.start_date or not self.end_date:
            s_date, e_date = self.board.get_period_for_mob(self.mob_str)
            self.start_date = s_date
            self.end_date = e_date
        super().save(*args, **kwargs)


class Category(models.Model):
    mob = models.ForeignKey(MOB, on_delete=models.CASCADE, related_name='categories')
    name = models.CharField(max_length=100)
    order = models.PositiveIntegerField(default=0)
    monthly_budget = models.DecimalField(
        max_digits=15,
        decimal_places=2,
        default=Decimal('0.00'),
        help_text="Target spending limit / budget for this category per MOB (0 for no limit)"
    )
    starting_balance = models.DecimalField(
        max_digits=15,
        decimal_places=2,
        default=Decimal('0.00'),
        help_text="Carryover or starting balance for this category in this MOB"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['order', 'id']

    def __str__(self):
        return f"{self.mob.mob_str} - {self.name}"

    def _sum_transactions(self, exclude_tx_id=None, **filters) -> Decimal:
        qs = self.transactions.filter(**filters)
        if exclude_tx_id is not None:
            qs = qs.exclude(id=exclude_tx_id)
        return qs.aggregate(total=models.Sum('amount'))['total'] or Decimal('0.00')

    def get_spent(self, exclude_tx_id=None) -> Decimal:
        """Absolute sum of all expense transactions (paid and unpaid)."""
        return abs(self._sum_transactions(exclude_tx_id, amount__lt=0))

    def get_extra_income(self, exclude_tx_id=None) -> Decimal:
        """Sum of all income transactions (paid and unpaid); they add to the quota."""
        return self._sum_transactions(exclude_tx_id, amount__gt=0)

    @property
    def planned_budget(self) -> Decimal:
        """monthly_budget + starting_balance; 0 means the category has no limit."""
        return self.monthly_budget + self.starting_balance

    def get_quota(self, exclude_tx_id=None) -> Decimal:
        return self.planned_budget + self.get_extra_income(exclude_tx_id)


class Transaction(models.Model):
    category = models.ForeignKey(Category, on_delete=models.CASCADE, related_name='transactions')
    date = models.DateField(db_index=True)
    name = models.CharField(max_length=255)
    amount = models.DecimalField(
        max_digits=15, 
        decimal_places=2,
        help_text="Positive for income, negative for expenses"
    )
    is_paid = models.BooleanField(
        default=True,
        help_text="Whether this transaction is paid/settled"
    )
    note = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['date', 'created_at', 'id']

    def __str__(self):
        return f"{self.date} | {self.name} | {self.amount}"


class UserSettings(models.Model):
    """Global UI preferences. Single-tenant mode keeps one row with user=None."""
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='settings', null=True, blank=True)
    expense_shade_min = models.DecimalField(
        max_digits=15,
        decimal_places=2,
        default=Decimal('0.00'),
        help_text="Expenses below this absolute amount are not shaded (shown grey)"
    )
    expense_shade_max = models.DecimalField(
        max_digits=15,
        decimal_places=2,
        default=Decimal('1000000.00'),
        help_text="Expenses at or above this absolute amount get the deepest red shade"
    )
    income_shade_min = models.DecimalField(
        max_digits=15,
        decimal_places=2,
        default=Decimal('0.00'),
        help_text="Income below this amount is not shaded (shown grey)"
    )
    income_shade_max = models.DecimalField(
        max_digits=15,
        decimal_places=2,
        default=Decimal('1000000.00'),
        help_text="Income at or above this amount gets the deepest green shade"
    )
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Settings ({self.user or 'default'})"
