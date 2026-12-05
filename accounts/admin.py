from django.contrib import admin

from .models import Token


@admin.register(Token)
class TokenAdmin(admin.ModelAdmin):
    """Read and revoke tokens; new ones come from Google login or `manage.py create_token`."""

    list_display = ('name', 'user', 'created', 'token_key')
    list_filter = ('name',)
    fields = ('name', 'user', 'created', 'token_key')
    readonly_fields = fields

    def has_add_permission(self, request):
        return False
