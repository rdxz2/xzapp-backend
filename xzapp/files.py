"""
Uploaded files of every app (photos today), one way for all of them:
- Storage: the default storage (`STORAGES` in settings.py): a private Cloud Storage bucket in production, the local
  `media/` folder without `GS_BUCKET_NAME`, memory in tests. Clients never get a bucket URL.
- Model field: `models.FileField(upload_to='<app>/<plural-model>/')`, e.g. `grocery/trip-photos/`.
- Upload: pass the multipart `file` through `validate_image` before saving it (`upload_photo` does both); the stored
  name is random, so a stored file never changes (a new upload is a new row).
- Download: the API serves the bytes after its usual ownership check: a `file/` action on the object's endpoint
  returns `file_response(obj.file)` (`PhotoViewSet`), and the object's JSON carries that path below `/api/`.
- Cleanup: connect `delete_stored_files` as a `post_delete` receiver of the model (cascades fire it too). Soft delete
  (stored file kept) only where a model says so.
"""

import uuid

from django.db import models
from django.http import FileResponse
from PIL import Image
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

MAX_IMAGE_BYTES = 10 * 1024 * 1024
# Pillow format -> extension of the stored name
IMAGE_EXTENSIONS = {'JPEG': 'jpg', 'PNG': 'png', 'WEBP': 'webp'}


def validate_image(file):
    """
    Checks an uploaded image (JPEG, PNG or WebP, at most 10 MB, read by Pillow, not trusted from its name) and renames
    it to `<uuid4 hex>.<real extension>`. Raises a 400 with a user-facing message.
    """
    if file is None:
        raise ValidationError('Upload the image in the "file" field.')
    if file.size > MAX_IMAGE_BYTES:
        raise ValidationError('Image is larger than 10 MB.')
    try:
        with Image.open(file) as image:
            image_format = image.format
            image.verify()
    except Exception:  # Pillow raises many exception types for unreadable files (Django's ImageField catches all too)
        raise ValidationError('File is not an image.')
    if image_format not in IMAGE_EXTENSIONS:
        raise ValidationError('Image must be JPEG, PNG or WebP.')
    file.seek(0)
    file.name = f'{uuid.uuid4().hex}.{IMAGE_EXTENSIONS[image_format]}'
    return file


def file_response(field_file) -> FileResponse:
    """
    The stored file's bytes, `Content-Type` from its name. Clients may cache it forever: a stored file never changes.
    """
    response = FileResponse(field_file.open('rb'))
    response['Cache-Control'] = 'private, max-age=31536000, immutable'
    return response


def delete_stored_files(sender, instance, **kwargs):
    """`post_delete` receiver: deletes the stored file of every FileField of the deleted row. Connect it per model."""
    for field in instance._meta.concrete_fields:
        if isinstance(field, models.FileField):
            getattr(instance, field.name).delete(save=False)


def upload_photo(request, serializer_class, **parent):
    """Saves the multipart `file` (checked by validate_image) as a new photo of `parent`; 201 with the photo."""
    serializer = serializer_class(data=request.data)
    serializer.is_valid(raise_exception=True)
    serializer.save(file=validate_image(request.FILES.get('file')), **parent)
    return Response(serializer.data, status=status.HTTP_201_CREATED)


class PhotoViewSet(mixins.DestroyModelMixin, viewsets.GenericViewSet):
    """A photo: deleted with its stored file (`delete_stored_files`), its bytes served at `{id}/file/`."""

    @action(detail=True, methods=['get'])
    def file(self, request, pk=None):
        return file_response(self.get_object().file)
