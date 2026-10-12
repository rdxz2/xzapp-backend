from decimal import Decimal
from rest_framework import serializers
from .models import Board, Category, Transaction


class TransactionSerializer(serializers.ModelSerializer):
    class Meta:
        model = Transaction
        fields = ['id', 'category', 'date', 'name', 'amount', 'note', 'created_at', 'updated_at']
        read_only_fields = ['id', 'created_at', 'updated_at']

    def create(self, validated_data):
        category = validated_data['category']
        raw_amount = abs(Decimal(str(validated_data['amount'])))
        # Sign convention: positive for income, negative for expense
        if category.category_type == Category.CategoryType.EXPENSE:
            validated_data['amount'] = -raw_amount
        else:
            validated_data['amount'] = raw_amount
        return super().create(validated_data)

    def update(self, instance, validated_data):
        category = validated_data.get('category', instance.category)
        if 'amount' in validated_data:
            raw_amount = abs(Decimal(str(validated_data['amount'])))
            if category.category_type == Category.CategoryType.EXPENSE:
                validated_data['amount'] = -raw_amount
            else:
                validated_data['amount'] = raw_amount
        return super().update(instance, validated_data)


class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ['id', 'board', 'name', 'category_type', 'order', 'created_at']
        read_only_fields = ['id', 'created_at']


class BoardSerializer(serializers.ModelSerializer):
    categories = CategorySerializer(many=True, read_only=True)

    class Meta:
        model = Board
        fields = ['id', 'user', 'name', 'reset_day', 'initial_starting_balance', 'categories', 'created_at', 'updated_at']
        read_only_fields = ['id', 'user', 'created_at', 'updated_at']

    def create(self, validated_data):
        board = super().create(validated_data)
        # Create default categories: Income and Expenses
        Category.objects.create(
            board=board,
            name="Income",
            category_type=Category.CategoryType.INCOME,
            order=0
        )
        Category.objects.create(
            board=board,
            name="Expenses",
            category_type=Category.CategoryType.EXPENSE,
            order=1
        )
        return board
