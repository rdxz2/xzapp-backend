from django.contrib import admin

from .models import Entry, EntryPhoto


class EntryPhotoInline(admin.TabularInline):
    model = EntryPhoto
    extra = 0


@admin.register(Entry)
class EntryAdmin(admin.ModelAdmin):
    list_display = ['title', 'user', 'updated_at', 'created_at']
    search_fields = ['title', 'description']
    inlines = [EntryPhotoInline]


admin.site.register(EntryPhoto)
