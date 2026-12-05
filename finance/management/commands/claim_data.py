from django.contrib.auth.models import User
from django.core.management.base import BaseCommand

from finance.models import Board


class Command(BaseCommand):
    help = 'Gives every finance board without an owner (data from before user accounts) to an existing user.'

    def add_arguments(self, parser):
        parser.add_argument('email')

    def handle(self, email, **options):
        user = User.objects.get(username=email.lower())
        count = Board.objects.filter(user__isnull=True).update(user=user)
        self.stdout.write(f'{count} board(s) now belong to {user.username}.')
