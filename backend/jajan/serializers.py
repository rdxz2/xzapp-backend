from django.db.models import Max
from decimal import Decimal
from rest_framework import serializers
from .models import Board, Category, Transaction


class TransactionSerializer(serializers.ModelSerializer):
    type = serializers.ChoiceField(
        choices=['income', 'expense'],
        required=False,
        write_only=True
    )

    class Meta:
        model = Transaction
        fields = ['id', 'category', 'date', 'name', 'amount', 'note', 'type', 'created_at', 'updated_at']
        read_only_fields = ['id', 'created_at', 'updated_at']

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        ret['type'] = 'income' if instance.amount >= 0 else 'expense'
        return ret

    def create(self, validated_data):
        tx_type = validated_data.pop('type', None)
        category = validated_data['category']
        raw_amount = abs(Decimal(str(validated_data['amount'])))

        if tx_type == 'income':
            validated_data['amount'] = raw_amount
        elif tx_type == 'expense':
            validated_data['amount'] = -raw_amount
        elif Decimal(str(validated_data['amount'])) < Decimal('0.00'):
            validated_data['amount'] = -raw_amount
        else:
            # Fall back to category type
            if category.category_type == Category.CategoryType.EXPENSE:
                validated_data['amount'] = -raw_amount
            else:
                validated_data['amount'] = raw_amount

        return super().create(validated_data)

    def update(self, instance, validated_data):
        tx_type = validated_data.pop('type', None)
        category = validated_data.get('category', instance.category)
        if 'amount' in validated_data or tx_type is not None:
            amount_val = validated_data.get('amount', instance.amount)
            raw_amount = abs(Decimal(str(amount_val)))
            if tx_type == 'income':
                validated_data['amount'] = raw_amount
            elif tx_type == 'expense':
                validated_data['amount'] = -raw_amount
            elif 'amount' in validated_data and Decimal(str(validated_data['amount'])) < Decimal('0.00'):
                validated_data['amount'] = -raw_amount
            else:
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

    def create(self, validated_data):
        if 'order' not in validated_data or validated_data['order'] == 0:
            board = validated_data.get('board')
            if board:
                max_order = Category.objects.filter(board=board).aggregate(Max('order'))['order__max']
                validated_data['order'] = (max_order + 1) if max_order is not None else 0
        return super().create(validated_data)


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
