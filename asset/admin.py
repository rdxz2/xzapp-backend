from django.contrib import admin

from .models import AssetTransaction, AssetTransactionPhoto, AssetType, Portfolio


@admin.register(Portfolio)
class PortfolioAdmin(admin.ModelAdmin):
    list_display = ['id', 'name', 'user', 'created_at']


@admin.register(AssetType)
class AssetTypeAdmin(admin.ModelAdmin):
    list_display = ['id', 'portfolio', 'name', 'position']


@admin.register(AssetTransaction)
class AssetTransactionAdmin(admin.ModelAdmin):
    list_display = ['id', 'portfolio', 'date', 'description', 'amount', 'asset_type', 'ref_code', 'marketplace']
    list_filter = ['portfolio', 'asset_type']
    search_fields = ['description', 'ref_code', 'marketplace', 'note']


@admin.register(AssetTransactionPhoto)
class AssetTransactionPhotoAdmin(admin.ModelAdmin):
    list_display = ['id', 'transaction', 'position', 'created_at']
