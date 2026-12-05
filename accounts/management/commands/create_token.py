from django.contrib.auth.models import User
from django.core.management.base import BaseCommand

from accounts.models import Token


class Command(BaseCommand):
    help = 'Prints a new API token (never expires) for an existing user, e.g. for the MCP server.'

    def add_arguments(self, parser):
        parser.add_argument('email')
        parser.add_argument('--name', default='mcp', help='Where the token is used (default: mcp)')

    def handle(self, email, name, **options):
        user = User.objects.get(username=email.lower())
        _, token = Token.objects.create(user, name=name)
        self.stdout.write(token)
