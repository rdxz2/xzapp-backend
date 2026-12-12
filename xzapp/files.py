"""
Uploaded files of every app (photos today), one way for all of them:
- Storage: the default storage (`STORAGES` in settings.py): a private Cloud Storage bucket in production, the local
  `media/` folder without `GS_BUCKET_NAME`, memory in tests. Clients never get a bucket URL.
- Model: a photo model extends `Photo` (`file`, `thumb`, `created_at`) and sets `API_PATH = '<app>/<plural-model>/'`,
  e.g. `grocery/trip-photos/`: the stored files' prefix and the photos' API route.
- Upload: pass the multipart `file` through `validate_image` before saving it, with its thumbnail (`make_thumbnail`;
  `upload_photo` does all); stored names are random, so a stored file never changes (a new upload is a new row).
- Download: the API serves the bytes after its usual ownership check (`PhotoViewSet`): `{id}/file/` the photo,
  `{id}/thumb/` its thumbnail (lists, strips); the object's JSON carries both paths below `/api/` (`PhotoSerializer`).
  `file_response` reads a stored file in one storage request.
- Order: photos the user orders have a `position` (uploads go last: `upload_photo(after=...)`); the parent's
  `reorder-photos/` action calls `reorder_photos`; the first one is the parent's photo in lists.
- Cleanup: connect `delete_stored_files` as a `post_delete` receiver of the model (cascades fire it too). Soft delete
  (stored file kept) only where a model says so.
"""

import io
import logging
import mimetypes
import time
import uuid

from django.core.files.base import ContentFile
from django.db import models
from django.db.models import Max
from django.http import HttpResponse
from PIL import Image, ImageOps
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from storages.backends.gcloud import GoogleCloudStorage
from storages.utils import clean_name

from .logging import elapsed_ms, log_external_api
from .ordering import reorder

logger = logging.getLogger(__name__)

MAX_IMAGE_BYTES = 10 * 1024 * 1024
# Pillow format -> extension of the stored name
IMAGE_EXTENSIONS = {'JPEG': 'jpg', 'PNG': 'png', 'WEBP': 'webp'}
# Shorter side of a thumbnail, in pixels: sharp in a 72 dp square at 3.5 pixels per dp (the app crops to a square)
THUMB_SIDE = 320


def photo_upload_to(photo, filename: str) -> str:
    """`upload_to` of a photo's files: its model's `API_PATH`, e.g. `grocery/trip-photos/<uuid>.jpg`."""
    return f'{photo.API_PATH}{filename}'


class Photo(models.Model):
    """
    Base of every photo model. `API_PATH` = '<app>/<plural-model>/': the stored files' prefix and the photos' API route
    (`{id}/file/`, `{id}/thumb/`). `thumb` = a small WebP of `file` for lists; empty for a photo uploaded before
    thumbnails existed, which gets it on its first `thumb/` request.
    """

    API_PATH = ''

    file = models.FileField(upload_to=photo_upload_to)
    thumb = models.FileField(upload_to=photo_upload_to, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        abstract = True

    @property
    def file_path(self) -> str:
        """Path below /api/ that serves the file."""
        return f'{self.API_PATH}{self.id}/file/'

    @property
    def thumb_path(self) -> str:
        """Path below /api/ that serves the thumbnail."""
        return f'{self.API_PATH}{self.id}/thumb/'


class PhotoSerializer(serializers.ModelSerializer):
    """Base of every photo serializer: the `file` and `thumb` paths below /api/ (list them in `Meta.fields`)."""

    file = serializers.CharField(source='file_path', read_only=True)
    thumb = serializers.CharField(source='thumb_path', read_only=True)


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


def make_thumbnail(image_file) -> ContentFile:
    """
    The thumbnail of a valid image: WebP, EXIF orientation applied, shorter side at most THUMB_SIDE (never enlarged),
    named `<uuid4 hex>.webp`. Leaves `image_file` rewound.
    """
    image_file.seek(0)
    with Image.open(image_file) as opened:
        image = ImageOps.exif_transpose(opened).convert('RGB')
    image_file.seek(0)
    scale = THUMB_SIDE / min(image.size)
    if scale < 1:
        image = image.resize((round(image.width * scale), round(image.height * scale)), Image.Resampling.LANCZOS)
    buffer = io.BytesIO()
    image.save(buffer, 'WEBP', quality=75)
    return ContentFile(buffer.getvalue(), name=f'{uuid.uuid4().hex}.webp')


def file_response(field_file) -> HttpResponse:
    """
    The stored file's bytes, `Content-Type` from its name. Clients may cache it forever: a stored file never changes.
    Read in one storage request: opening a Cloud Storage file through the storage first fetches its metadata, then
    downloads it to a temporary file.
    """
    storage = field_file.storage
    if isinstance(storage, GoogleCloudStorage):
        blob_name = storage._normalize_name(clean_name(field_file.name))
        endpoint = f'gcs://{storage.bucket.name}/{blob_name}'
        start = time.monotonic()
        try:
            content = storage.bucket.blob(blob_name).download_as_bytes()
        except Exception as exc:
            log_external_api(
                logger,
                method='GET',
                endpoint=endpoint,
                input_bytes=0,
                output_bytes=0,
                latency_ms=elapsed_ms(start),
                error=type(exc).__name__,
            )
            raise
        log_external_api(
            logger,
            method='GET',
            endpoint=endpoint,
            status=200,
            input_bytes=0,
            output_bytes=len(content),
            latency_ms=elapsed_ms(start),
        )
    else:
        with field_file.open('rb') as file:
            content = file.read()
    response = HttpResponse(content, content_type=mimetypes.guess_type(field_file.name)[0])
    response['Cache-Control'] = 'private, max-age=31536000, immutable'
    return response


def delete_stored_files(sender, instance, **kwargs):
    """`post_delete` receiver: deletes the stored file of every FileField of the deleted row. Connect it per model."""
    for field in instance._meta.concrete_fields:
        if isinstance(field, models.FileField):
            getattr(instance, field.name).delete(save=False)


def upload_photo(request, serializer_class, after=None, **parent):
    """
    Saves the multipart `file` (checked by validate_image) as a new photo of `parent`; 201 with the photo. `after` =
    the parent's photos when the user orders them (`position`): the new one goes last.
    """
    if after is not None:
        last = after.aggregate(last=Max('position'))['last']
        parent['position'] = 0 if last is None else last + 1
    serializer = serializer_class(data=request.data)
    serializer.is_valid(raise_exception=True)
    image = validate_image(request.FILES.get('file'))
    thumb = make_thumbnail(image)
    photo = serializer.save(file=image, thumb=thumb, **parent)
    logger.info(
        'photo_uploaded model=%s id=%d file_bytes=%d thumb_bytes=%d',
        type(photo).__name__,
        photo.id,
        image.size,
        thumb.size,
    )
    return Response(serializer.data, status=status.HTTP_201_CREATED)


class PhotoReorderSerializer(serializers.Serializer):
    photo_ids = serializers.ListField(child=serializers.IntegerField())


def reorder_photos(request, photos, error: str):
    """Body: {"photo_ids": [3, 1, 2]} (some of `photos`, the parent's); the first is the parent's photo in lists."""
    serializer = PhotoReorderSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    reorder(photos, serializer.validated_data['photo_ids'], error)
    return Response({'success': True})


class PhotoViewSet(mixins.DestroyModelMixin, viewsets.GenericViewSet):
    """A photo: deleted with its stored files (`delete_stored_files`), served at `{id}/file/` and `{id}/thumb/`."""

    @action(detail=True, methods=['get'])
    def file(self, request, pk=None):
        return file_response(self.get_object().file)

    @action(detail=True, methods=['get'])
    def thumb(self, request, pk=None):
        photo = self.get_object()
        if not photo.thumb:
            # Uploaded before thumbnails existed: made once, now
            with photo.file.open('rb') as file:
                photo.thumb = make_thumbnail(file)
            photo.save(update_fields=['thumb'])
        return file_response(photo.thumb)
