from django.contrib import admin

from .models import (
    Item,
    ItemPhoto,
    PriceRecord,
    PriceRecordPhoto,
    Space,
    Store,
    Trip,
    TripItem,
    TripItemPhoto,
    TripPhoto,
    Unit,
)


@admin.register(Space)
class SpaceAdmin(admin.ModelAdmin):
    list_display = ['name', 'user', 'created_at']


@admin.register(Unit)
class UnitAdmin(admin.ModelAdmin):
    list_display = ['code', 'name', 'position']
    list_editable = ['position']


@admin.register(Item, Store)
class NamedAdmin(admin.ModelAdmin):
    list_display = ['display_name', 'name', 'space']
    readonly_fields = ['name']


class TripItemInline(admin.TabularInline):
    model = TripItem
    extra = 0
    readonly_fields = ['total']


@admin.register(Trip)
class TripAdmin(admin.ModelAdmin):
    list_display = ['date', 'store', 'status', 'space']
    list_filter = ['status']
    inlines = [TripItemInline]


@admin.register(PriceRecord)
class PriceRecordAdmin(admin.ModelAdmin):
    list_display = ['item', 'date', 'store', 'unit_price', 'unit']


admin.site.register([TripPhoto, TripItemPhoto, PriceRecordPhoto])


@admin.register(ItemPhoto)
class ItemPhotoAdmin(admin.ModelAdmin):
    """Clear `deleted_at` to restore a photo deleted in the app (its stored file is kept)."""

    list_display = ['id', 'item', 'created_at', 'deleted_at']
    list_filter = [('deleted_at', admin.EmptyFieldListFilter)]
