from django.db import models


class ExternalApiLog(models.Model):
    """
    Persistent record of every outbound external API call (Vertex AI, Google Places, Google OAuth, Cloud Storage, etc.),
    written alongside application logs by `xzapp.logging.log_external_api`.
    """

    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    caller = models.CharField(max_length=100, db_index=True, help_text='Python logger/module that made the call')
    method = models.CharField(max_length=16)
    endpoint = models.TextField()
    status = models.IntegerField(null=True, blank=True, help_text='HTTP status code; null on network/client error')
    error = models.CharField(max_length=200, blank=True, default='', help_text='Exception type on failure')
    input_bytes = models.BigIntegerField(default=0)
    output_bytes = models.BigIntegerField(default=0)
    latency_ms = models.IntegerField(default=0)
    request_body = models.JSONField(null=True, blank=True, help_text='Raw JSON input payload (binary/secrets omitted)')
    response_body = models.JSONField(null=True, blank=True, help_text='Raw JSON output payload')
    metadata = models.JSONField(
        null=True, blank=True, help_text='API-specific structured fields (e.g. model, token counts, entity ids)'
    )

    class Meta:
        ordering = ['-created_at', '-id']

    def __str__(self):
        outcome = f'error={self.error}' if self.error else f'status={self.status}'
        return f'{self.caller} {self.method} {outcome} ({self.latency_ms}ms)'
