from django.contrib import admin

from .models import ExternalApiLog


@admin.register(ExternalApiLog)
class ExternalApiLogAdmin(admin.ModelAdmin):
    list_display = ('created_at', 'caller', 'method', 'status', 'error', 'input_bytes', 'output_bytes', 'latency_ms')
    list_filter = ('caller', 'method', 'status', 'error')
    search_fields = ('endpoint', 'caller', 'error')
    date_hierarchy = 'created_at'
    readonly_fields = (
        'created_at',
        'caller',
        'method',
        'endpoint',
        'status',
        'error',
        'input_bytes',
        'output_bytes',
        'latency_ms',
        'request_body',
        'response_body',
        'metadata',
    )

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False
