from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    BoardViewSet,
    MOBViewSet,
    CategoryViewSet,
    TransactionViewSet,
)

router = DefaultRouter()
router.register(r'boards', BoardViewSet, basename='board')
router.register(r'mobs', MOBViewSet, basename='mob')
router.register(r'categories', CategoryViewSet, basename='category')
router.register(r'transactions', TransactionViewSet, basename='transaction')

urlpatterns = [
    path('', include(router.urls)),
]
