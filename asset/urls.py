from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    AssetTransactionPhotoViewSet,
    AssetTransactionViewSet,
    AssetTypeViewSet,
    PortfolioViewSet,
)

# Photo prefixes match their FileField upload_to (xzapp/files.py): asset/<plural-model>/
router = DefaultRouter()
router.register(r'portfolios', PortfolioViewSet, basename='asset-portfolio')
router.register(r'types', AssetTypeViewSet, basename='asset-type')
router.register(r'transactions', AssetTransactionViewSet, basename='asset-transaction')
router.register(r'transaction-photos', AssetTransactionPhotoViewSet, basename='asset-transaction-photo')

urlpatterns = [
    path('', include(router.urls)),
]
