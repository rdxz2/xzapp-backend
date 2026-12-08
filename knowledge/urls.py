from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import EntryPhotoViewSet, EntryViewSet

# Photo prefixes match their FileField upload_to (xzapp/files.py): knowledge/<plural-model>/
router = DefaultRouter()
router.register(r'entries', EntryViewSet, basename='entry')
router.register(r'entry-photos', EntryPhotoViewSet, basename='entry-photo')

urlpatterns = [
    path('', include(router.urls)),
]
