from django.contrib import admin
from .models import Board, MOB, Category, Transaction, TransactionPhoto

admin.site.register(Board)
admin.site.register(MOB)
admin.site.register(Category)
admin.site.register(Transaction)
admin.site.register(TransactionPhoto)
