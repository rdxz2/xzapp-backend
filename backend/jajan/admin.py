from django.contrib import admin
from .models import Board, MOB, Category, Transaction, UserSettings

admin.site.register(Board)
admin.site.register(MOB)
admin.site.register(Category)
admin.site.register(Transaction)
admin.site.register(UserSettings)
