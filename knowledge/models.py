from django.conf import settings
from django.db import models
from django.db.models.signals import post_delete

from xzapp.files import Photo, delete_stored_files


class Entry(models.Model):
    """
    A plain-text knowledge base entry owned by one user. Ordered newest edit first (`-updated_at`, `-id`).
    """

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='knowledge_entries')
    title = models.CharField(max_length=255)
    description = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-updated_at', '-id']
        verbose_name_plural = 'entries'

    def __str__(self) -> str:
        return self.title


class EntryPhoto(Photo):
    """
    A photo attached to one knowledge entry (screenshot, whiteboard, note), in the user's order (`position`; an upload
    goes last, the first is the entry's thumbnail in lists). Deleted with its entry (stored files too).
    """

    API_PATH = 'knowledge/entry-photos/'

    entry = models.ForeignKey(Entry, on_delete=models.CASCADE, related_name='photos')
    position = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ['position', 'id']


post_delete.connect(delete_stored_files, sender=EntryPhoto)
