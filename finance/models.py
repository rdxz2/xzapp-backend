import calendar
import random
from datetime import date
from django.db import models
from django.db.models import ProtectedError, Q
from django.db.models.functions import Lower
from django.db.models.signals import post_delete, pre_delete
from django.dispatch import receiver
from django.contrib.auth.models import User

from xzapp.files import Photo, delete_stored_files


class Board(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='boards', null=True, blank=True)
    shared_with = models.ManyToManyField(User, related_name='shared_boards', blank=True)
    name = models.CharField(max_length=100)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    @classmethod
    def accessible_to(cls, user):
        return cls.objects.filter(Q(user=user) | Q(pk__in=user.shared_boards.values('pk')))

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


# Color of every income category, always; kept out of CATEGORY_COLOR_POOL and refused for other categories
INCOME_CATEGORY_COLOR = '#52c41a'

# Colors given to categories created without one (CSV import); also the presets of the app's color picker
# (identical to `categoryColorPool` in the Flutter app)
CATEGORY_COLOR_POOL = [
    '#f5222d', '#fa541c', '#fa8c16', '#faad14', '#fadb14',
    '#a0d911', '#389e0d', '#13c2c2', '#08979c',
    '#1677ff', '#0958d9', '#2f54eb', '#722ed1', '#9254de',
    '#eb2f96', '#c41d7f', '#8c6d1f', '#795548', '#607d8b',
]


def random_category_color() -> str:
    return random.choice(CATEGORY_COLOR_POOL)


class Category(models.Model):
    """
    Board-level column shared by every MOB, so carry-over can follow it across months.
    Exactly one category per board is the income pool (`is_income`); the others are spending
    categories in one of three budget modes (`budget_mode`, ignored for the income category):
    - rollover: funded by allocation rows from the pool; its balance carries over month to month;
    - budgeted: funded by allocation rows like a rollover category, but it resets every month: its leftover (or
      overspend) goes back to the pool and it never carries anything over;
    - flow: no budget; its expenses draw on the pool directly and it never carries anything over. It takes no
      positive rows (the API refuses them; record a refund as income), so it cannot switch to flow while it has any.
    """
    ROLLOVER = 'rollover'
    BUDGETED = 'budgeted'
    FLOW = 'flow'
    BUDGET_MODES = [(ROLLOVER, 'Rollover'), (BUDGETED, 'Budgeted'), (FLOW, 'Flow')]
    FUNDED_MODES = (ROLLOVER, BUDGETED)  # modes funded by allocation rows

    board = models.ForeignKey(Board, on_delete=models.CASCADE, related_name='categories')
    name = models.CharField(max_length=100)
    order = models.PositiveIntegerField(default=0)
    color = models.CharField(
        max_length=7,
        default=random_category_color,
        help_text="Hex color '#rrggbb'; a random pool color when none is given; always INCOME_CATEGORY_COLOR for income"
    )
    is_income = models.BooleanField(
        default=False,
        help_text="The board's income pool; its rows are real income, not allocations"
    )
    budget_mode = models.CharField(
        max_length=8,
        choices=BUDGET_MODES,
        default=FLOW,
        help_text=(
            "rollover: funded by allocations, balance carries over; budgeted: funded by allocations, resets every "
            "month; flow: spends from the pool directly"
        )
    )
    archived_from = models.CharField(
        max_length=7,
        null=True,
        blank=True,
        help_text="Hidden from this MOB ('YYYY-MM') onward unless that MOB has transactions in it"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['order', 'id']
        constraints = [
            models.UniqueConstraint(Lower('name'), 'board', name='unique_category_name_per_board'),
            models.UniqueConstraint(
                fields=['board'],
                condition=models.Q(is_income=True),
                name='unique_income_category_per_board',
            ),
        ]

    def __str__(self):
        return f"{self.board.name} - {self.name}"

    @property
    def is_funded(self) -> bool:
        """Spending category funded by allocations (rollover or budgeted)"""
        return not self.is_income and self.budget_mode in self.FUNDED_MODES

    @property
    def is_flow(self) -> bool:
        """Unbudgeted spending category: takes no allocations (positive rows)"""
        return not self.is_income and self.budget_mode == self.FLOW

    def is_visible_in(self, mob_str: str) -> bool:
        return not self.archived_from or mob_str < self.archived_from


@receiver(pre_delete, sender=Category)
def protect_income_category(sender, instance, origin=None, **kwargs):
    """
    The income category can only go away together with its board (cascade from a Board delete).
    Any other delete (API, admin, shell, queryset) is refused, whether or not it has rows.
    """
    if not instance.is_income:
        return
    origin_model = origin.model if isinstance(origin, models.QuerySet) else type(origin)
    if origin_model is Board:
        return
    raise ProtectedError("The income category cannot be deleted.", {instance})


class Transaction(models.Model):
    """
    Signed amount whose meaning depends on the category:
    - income category: real income (positive) or an income correction (negative);
    - spending category: allocation from the income pool (positive) or expense (negative). In a flow category
      the expense comes straight from the pool and an allocation has no effect.
    `is_recurring` rows are copied into the next MOB as unpaid (planned) rows.
    """
    category = models.ForeignKey(Category, on_delete=models.CASCADE, related_name='transactions')
    mob = models.ForeignKey(MOB, on_delete=models.CASCADE, related_name='transactions')
    date = models.DateField(db_index=True)
    name = models.CharField(max_length=255)
    amount = models.DecimalField(
        max_digits=15,
        decimal_places=2,
        help_text="Positive for income/allocation, negative for expenses"
    )
    is_paid = models.BooleanField(
        default=True,
        help_text="Paid rows are actual; unpaid rows are planned"
    )
    note = models.TextField(blank=True, default='')
    location_name = models.CharField(max_length=255, blank=True, default='')
    google_place_id = models.CharField(max_length=255, blank=True, default='')
    latitude = models.FloatField(null=True, blank=True)
    longitude = models.FloatField(null=True, blank=True)
    is_recurring = models.BooleanField(
        default=False,
        help_text="Copied into the next MOB as an unpaid (planned) row"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['date', 'created_at', 'id']

    def __str__(self):
        return f"{self.date} | {self.name} | {self.amount}"

    @property
    def kind(self) -> str:
        if self.category.is_income:
            return 'income'
        return 'allocation' if self.amount > 0 else 'expense'


class TransactionPhoto(Photo):
    """
    A photo of one transaction (receipt, proof of transfer), in the user's order (`position`; an upload goes last, the
    first is the row's thumbnail in lists). Deleted with its transaction; copies of a transaction (bulk copy, next
    month's plan) never take its photos.
    """

    API_PATH = 'finance/transaction-photos/'

    transaction = models.ForeignKey(Transaction, on_delete=models.CASCADE, related_name='photos')
    position = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ['position', 'id']


# A deleted photo row (also through a cascade) deletes its stored file
post_delete.connect(delete_stored_files, sender=TransactionPhoto)
