from django.db import models
from knox.models import AbstractAuthToken


class Token(AbstractAuthToken):
    """Knox token (`KNOX_TOKEN_MODEL`) with a name telling where it is used: 'google' for app logins, 'mcp', ..."""

    name = models.CharField(max_length=64, blank=True, default='')
