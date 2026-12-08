from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import BoardViewSet, CategoryViewSet, PlaceViewSet, TransactionPhotoViewSet, TransactionViewSet

router = DefaultRouter()
router.register(r'boards', BoardViewSet, basename='board')
router.register(r'categories', CategoryViewSet, basename='category')
router.register(r'transactions', TransactionViewSet, basename='transaction')
# Prefix matches the photo FileField upload_to (xzapp/files.py): finance/<plural-model>/
router.register(r'transaction-photos', TransactionPhotoViewSet, basename='transaction-photo')
router.register(r'places', PlaceViewSet, basename='finance-place')

urlpatterns = [
    path('', include(router.urls)),
]
