from django.conf import settings
from django.db import models
from django.db.models import F, Q
from django.db.models.functions import Lower
from django.db.models.signals import post_delete

from xzapp.files import Photo, delete_stored_files

DEFAULT_ASSET_TYPES = ('Asset', 'Emergency Money')


class Portfolio(models.Model):
    """A user-owned asset portfolio (e.g. 'Asset Bersama', 'Asset Perorangan')."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='asset_portfolios')
    shared_with = models.ManyToManyField(settings.AUTH_USER_MODEL, related_name='shared_asset_portfolios', blank=True)
    name = models.CharField(max_length=120)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    @classmethod
    def accessible_to(cls, user):
        return cls.objects.filter(Q(user=user) | Q(pk__in=user.shared_asset_portfolios.values('pk')))

    class Meta:
        ordering = ['created_at', 'id']

    def __str__(self) -> str:
        return self.name


class AssetType(models.Model):
    """Customizable bucket/type within a portfolio (seeded with Asset, Emergency Money, Holiday)."""

    portfolio = models.ForeignKey(Portfolio, on_delete=models.CASCADE, related_name='types')
    name = models.CharField(max_length=120)
    position = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['position', 'id']
        constraints = [
            models.UniqueConstraint(Lower('name'), 'portfolio', name='unique_asset_type_per_portfolio'),
        ]

    def __str__(self) -> str:
        return f'{self.portfolio.name} / {self.name}'


class AssetTransaction(models.Model):
    """
    A single add (positive amount) or take/withdrawal (negative amount) entry in an asset portfolio.
    `unit` is signed with up to 8 decimals (crypto/funds); `date` is optional for historical dateless rows.
    """

    portfolio = models.ForeignKey(Portfolio, on_delete=models.CASCADE, related_name='transactions')
    asset_type = models.ForeignKey(AssetType, on_delete=models.RESTRICT, related_name='transactions')
    date = models.DateField(null=True, blank=True)
    description = models.CharField(max_length=255)
    amount = models.DecimalField(max_digits=15, decimal_places=2)
    ref_code = models.CharField(max_length=40, blank=True, default='')
    marketplace = models.CharField(max_length=200, blank=True, default='')
    unit = models.DecimalField(max_digits=18, decimal_places=8, null=True, blank=True)
    unit_label = models.CharField(max_length=32, blank=True, default='')
    price_per_unit = models.DecimalField(max_digits=15, decimal_places=2, null=True, blank=True)
    note = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = [F('date').desc(nulls_last=True), '-created_at', '-id']

    def __str__(self) -> str:
        return f'{self.description} ({self.amount})'


class AssetTransactionPhoto(Photo):
    """Receipt or proof photo attached to one asset transaction, in the user's order (`position`)."""

    API_PATH = 'asset/transaction-photos/'

    transaction = models.ForeignKey(AssetTransaction, on_delete=models.CASCADE, related_name='photos')
    position = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ['position', 'id']


post_delete.connect(delete_stored_files, sender=AssetTransactionPhoto)
