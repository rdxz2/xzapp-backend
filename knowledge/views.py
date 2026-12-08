from django.db.models import Q
from rest_framework import viewsets
from rest_framework.decorators import action

from xzapp.files import PhotoViewSet, reorder_photos, upload_photo

from .models import Entry, EntryPhoto
from .serializers import EntryPhotoSerializer, EntrySerializer

METHODS_WITHOUT_PUT = ['get', 'post', 'patch', 'delete', 'head', 'options']


class EntryViewSet(viewsets.ModelViewSet):
    """The user's knowledge entries (`?q=` filters by multi-keyword match over title and description)."""

    serializer_class = EntrySerializer
    http_method_names = METHODS_WITHOUT_PUT

    def get_queryset(self):
        queryset = Entry.objects.filter(user=self.request.user).prefetch_related('photos')
        q = self.request.query_params.get('q') if self.action == 'list' else None
        if not q:
            return queryset
        for term in q.split():
            queryset = queryset.filter(Q(title__icontains=term) | Q(description__icontains=term))
        return queryset

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    @action(detail=True, methods=['post'])
    def photos(self, request, pk=None):
        """Adds a photo of the entry (multipart `file`) after the others."""
        entry = self.get_object()
        return upload_photo(request, EntryPhotoSerializer, after=entry.photos.all(), entry=entry)

    @action(detail=True, methods=['post'], url_path='reorder-photos')
    def reorder_photos(self, request, pk=None):
        """Body: {"photo_ids": [3, 1, 2]} (photos of this entry); the first is its thumbnail in lists."""
        return reorder_photos(request, self.get_object().photos.all(), 'Some photos are not of this entry.')


class EntryPhotoViewSet(PhotoViewSet):
    def get_queryset(self):
        return EntryPhoto.objects.filter(entry__user=self.request.user)
