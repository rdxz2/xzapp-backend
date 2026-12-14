from decimal import ROUND_HALF_UP, Decimal

from django.contrib.auth.models import User
from django.db import models
from django.db.models import Q
from django.db.models.signals import post_delete

from xzapp.files import Photo, delete_stored_files


def collapse_spaces(text: str) -> str:
    """Trimmed, inner whitespace collapsed: an Item / Store `display_name`; lowercased, it is their unique `name`."""
    return ' '.join(text.split())


def row_amount(quantity: Decimal, unit_price: Decimal) -> Decimal:
    """Quantity x unit price rounded half up to 2 decimals: a row's amount before its discount."""
    return (quantity * unit_price).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)


class UnitCode(models.TextChoices):
    """Units the code refers to. Each one is a Unit row (seeded by a migration; a test fails when one is missing)."""

    PCS = 'pcs', 'Pieces'
    KG = 'kg', 'Kilogram'
    G = 'g', 'Gram'
    L = 'L', 'Liter'
    ML = 'ml', 'Milliliter'


class Unit(models.Model):
    """Global unit list, managed in the Django admin; may hold more units than UnitCode (so `code` has no choices)."""

    code = models.CharField(max_length=20, primary_key=True)
    name = models.CharField(max_length=50)
    position = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ['position', 'code']

    def __str__(self):
        return self.code


class Space(models.Model):
    """A user-owned grocery space (e.g. 'Home', 'Office') holding its own items, stores, and trips."""

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='grocery_spaces')
    shared_with = models.ManyToManyField(User, related_name='shared_grocery_spaces', blank=True)
    name = models.CharField(max_length=120)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    @classmethod
    def accessible_to(cls, user):
        return cls.objects.filter(Q(user=user) | Q(pk__in=user.shared_grocery_spaces.values('pk')))

    class Meta:
        ordering = ['created_at', 'id']

    def __str__(self):
        return self.name


class NamedInSpace(models.Model):
    """
    Per-space master row found by a typed name (Item, Store). `display_name` is kept as typed (trimmed, inner spaces
    collapsed, case kept); `name` is that lowercased, unique per space. Both are set on every save.
    """

    space = models.ForeignKey(Space, on_delete=models.CASCADE, related_name='%(class)ss')
    name = models.CharField(max_length=200)
    display_name = models.CharField(max_length=200)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True
        ordering = ['name']
        constraints = [models.UniqueConstraint(fields=['space', 'name'], name='unique_%(class)s_name_per_space')]

    def __str__(self):
        return self.display_name

    def save(self, *args, **kwargs):
        self.display_name = collapse_spaces(self.display_name)
        self.name = self.display_name.lower()
        super().save(*args, **kwargs)


class Item(NamedInSpace):
    """Master item (e.g. "Telur Ayam"): every trip row points to one, so its purchase history follows its id."""


class Store(NamedInSpace):
    """
    Master store: the space's own label (e.g. "Superindo Kemang"), optionally linked to a Google Maps place. Only the
    place id is stored, never Google's name or address (Google Maps terms, see places.py).
    """

    # Google gives place ids no fixed length
    google_place_id = models.TextField(blank=True, default='', help_text='Google Maps place id; empty = not linked')

    class Meta(NamedInSpace.Meta):
        constraints = [
            *NamedInSpace.Meta.constraints,
            models.UniqueConstraint(
                fields=['space', 'google_place_id'], condition=~Q(google_place_id=''), name='unique_store_place_per_space'
            ),
        ]


class Trip(models.Model):
    """One grocery trip, from plan to receipt: planned (the list), running (in the store), done (finished)."""

    class Status(models.TextChoices):
        PLANNED = 'planned', 'Planned'
        RUNNING = 'running', 'Running'
        DONE = 'done', 'Done'

    space = models.ForeignKey(Space, on_delete=models.CASCADE, related_name='trips')
    status = models.CharField(max_length=7, choices=Status, default=Status.PLANNED)
    date = models.DateField()
    store = models.ForeignKey(Store, on_delete=models.RESTRICT, null=True, blank=True, related_name='trips')
    note = models.TextField(blank=True, default='')
    tax = models.DecimalField(max_digits=15, decimal_places=2, default=0, help_text='Added on top of the rows')
    discount = models.DecimalField(max_digits=15, decimal_places=2, default=0, help_text='Bill discount')
    started_at = models.DateTimeField(null=True, blank=True)
    finished_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    @classmethod
    def accessible_to(cls, user):
        return cls.objects.filter(space__in=Space.accessible_to(user))

    class Meta:
        ordering = ['-date', '-id']

    def __str__(self):
        return f'{self.date} {self.store or ""} ({self.status})'


class TripItem(models.Model):
    """
    A row of a trip: one item (at most once per trip) with its quantity and unit, plus its price once known.
    `checked` = in the cart (bought): only checked rows count in the trip's subtotal and as purchases (last price,
    history); a checked row needs a price.
    `total` is stored next to quantity and unit price on purpose: a later input mode will take the total and derive
    the unit price (total / quantity).
    """

    trip = models.ForeignKey(Trip, on_delete=models.CASCADE, related_name='rows')
    item = models.ForeignKey(Item, on_delete=models.RESTRICT, related_name='rows')
    unit = models.ForeignKey(Unit, on_delete=models.PROTECT, related_name='rows')
    position = models.PositiveIntegerField(default=0)
    quantity = models.DecimalField(max_digits=12, decimal_places=3)
    unit_price = models.DecimalField(max_digits=15, decimal_places=2, null=True, blank=True)
    discount = models.DecimalField(max_digits=15, decimal_places=2, default=0)
    checked = models.BooleanField(default=False, help_text='In the cart: counts in the subtotal and as a purchase')
    from_ocr = models.BooleanField(default=False, help_text='Set by receipt OCR; cleared on manual edit')
    total = models.DecimalField(
        max_digits=15, decimal_places=2, null=True, blank=True,
        help_text='Set on save: quantity x unit price (rounded half up) - discount; empty without a price',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['position', 'id']
        constraints = [models.UniqueConstraint(fields=['trip', 'item'], name='unique_item_per_trip')]

    def __str__(self):
        return f'{self.item} {self.quantity} {self.unit_id}'

    def save(self, *args, **kwargs):
        self.total = None if self.unit_price is None else row_amount(self.quantity, self.unit_price) - self.discount
        super().save(*args, **kwargs)


class PriceRecord(models.Model):
    """
    A standalone price observation for a master item (not part of a grocery trip): appears in the item's price history
    and last price (feeding trip estimates), without cluttering the Done trips ledger.
    """

    item = models.ForeignKey(Item, on_delete=models.RESTRICT, related_name='price_records')
    date = models.DateField()
    store = models.ForeignKey(Store, on_delete=models.RESTRICT, null=True, blank=True, related_name='price_records')
    unit = models.ForeignKey(Unit, on_delete=models.PROTECT, related_name='price_records')
    unit_price = models.DecimalField(max_digits=15, decimal_places=2)
    note = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-date', '-created_at', '-id']

    def __str__(self):
        return f'{self.item} {self.unit_price} / {self.unit_id} ({self.date})'


class PriceRecordPhoto(Photo):
    """A photo of a standalone price record (e.g. a shelf price tag)."""

    API_PATH = 'grocery/price-record-photos/'

    price_record = models.ForeignKey(PriceRecord, on_delete=models.CASCADE, related_name='photos')

    class Meta:
        ordering = ['created_at', 'id']


class TripPhoto(Photo):
    """A photo of a whole trip: its receipt, or any other."""

    API_PATH = 'grocery/trip-photos/'

    class Kind(models.TextChoices):
        RECEIPT = 'receipt', 'Receipt'
        OTHER = 'other', 'Other'

    trip = models.ForeignKey(Trip, on_delete=models.CASCADE, related_name='photos')
    kind = models.CharField(max_length=7, choices=Kind, default=Kind.RECEIPT)

    class Meta:
        ordering = ['created_at', 'id']


class TripItemPhoto(Photo):
    """A photo of one trip row (e.g. its price tag)."""

    API_PATH = 'grocery/trip-item-photos/'

    trip_item = models.ForeignKey(TripItem, on_delete=models.CASCADE, related_name='photos')

    class Meta:
        ordering = ['created_at', 'id']


class ItemPhoto(Photo):
    """
    Reference photo of a master item (how it looks in the store), at most MAX_PER_ITEM visible ones, in the user's
    order (`position`; the first is the item's photo in lists). Soft delete: a set `deleted_at` hides it from the API
    and keeps its stored file (clear `deleted_at` in the admin to restore it).
    """

    API_PATH = 'grocery/item-photos/'
    MAX_PER_ITEM = 5

    item = models.ForeignKey(Item, on_delete=models.CASCADE, related_name='photos')
    position = models.PositiveIntegerField(default=0)
    deleted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['position', 'id']


# A deleted photo row (also through a cascade) deletes its stored file
for photo_model in (TripPhoto, TripItemPhoto, ItemPhoto, PriceRecordPhoto):
    post_delete.connect(delete_stored_files, sender=photo_model)
