from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    ItemPhotoViewSet,
    ItemViewSet,
    PlaceViewSet,
    PriceRecordPhotoViewSet,
    PriceRecordViewSet,
    SpaceViewSet,
    StoreViewSet,
    TripItemPhotoViewSet,
    TripItemViewSet,
    TripPhotoViewSet,
    TripViewSet,
    UnitViewSet,
)

# Photo prefixes match their FileField upload_to (xzapp/files.py): grocery/<plural-model>/
router = DefaultRouter()
router.register(r'spaces', SpaceViewSet, basename='space')
router.register(r'units', UnitViewSet, basename='unit')
router.register(r'items', ItemViewSet, basename='item')
router.register(r'item-photos', ItemPhotoViewSet, basename='item-photo')
router.register(r'price-records', PriceRecordViewSet, basename='price-record')
router.register(r'price-record-photos', PriceRecordPhotoViewSet, basename='price-record-photo')
router.register(r'stores', StoreViewSet, basename='store')
router.register(r'places', PlaceViewSet, basename='place')
router.register(r'trips', TripViewSet, basename='trip')
router.register(r'trip-photos', TripPhotoViewSet, basename='trip-photo')
router.register(r'trip-items', TripItemViewSet, basename='trip-item')
router.register(r'trip-item-photos', TripItemPhotoViewSet, basename='trip-item-photo')

urlpatterns = [
    path('', include(router.urls)),
]
