import re
from django.db.models import Max
from decimal import Decimal
from rest_framework import serializers
from .models import Board, MOB, Category, Transaction, UserSettings

HEX_COLOR = re.compile(r'#[0-9a-f]{6}')


def signed_transaction_amount(amount, tx_type=None) -> Decimal:
    """Applies the sign implied by `type` (income +, expense -); without a type the amount keeps its sign."""
    amount = Decimal(str(amount))
    raw_amount = abs(amount)
    if tx_type == 'income':
        return raw_amount
    if tx_type == 'expense':
        return -raw_amount
    return -raw_amount if amount < Decimal('0.00') else raw_amount


class TransactionSerializer(serializers.ModelSerializer):
    type = serializers.ChoiceField(
        choices=['income', 'expense'],
        required=False,
        write_only=True
    )
    kind = serializers.CharField(read_only=True)

    class Meta:
        model = Transaction
        fields = [
            'id', 'category', 'mob', 'date', 'name', 'amount', 'is_paid', 'is_recurring', 'note',
            'type', 'kind', 'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        ret['type'] = 'income' if instance.amount >= 0 else 'expense'
        return ret

    def validate(self, data):
        category = data.get('category') or (self.instance.category if self.instance else None)
        mob = data.get('mob') or (self.instance.mob if self.instance else None)
        if not mob:
            raise serializers.ValidationError({'mob': 'This field is required.'})
        if category and category.board_id != mob.board_id:
            raise serializers.ValidationError({'category': 'Category and MOB must belong to the same board.'})
        # A flow category has no budget, so it takes no allocations (rows saved before this rule stay editable)
        if category and category.is_flow and {'category', 'amount', 'type'} & data.keys():
            amount = data.get('amount', self.instance.amount if self.instance else None)
            if amount is not None and signed_transaction_amount(amount, data.get('type')) > 0:
                raise serializers.ValidationError(
                    {'amount': f'"{category.name}" is a flow category: it takes no allocations. Record a refund as income.'}
                )
        return data

    def create(self, validated_data):
        tx_type = validated_data.pop('type', None)
        validated_data['amount'] = signed_transaction_amount(validated_data['amount'], tx_type)
        return super().create(validated_data)

    def update(self, instance, validated_data):
        tx_type = validated_data.pop('type', None)
        if 'amount' in validated_data or tx_type is not None:
            amount_val = validated_data.get('amount', instance.amount)
            validated_data['amount'] = signed_transaction_amount(amount_val, tx_type)
        return super().update(instance, validated_data)


class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ['id', 'board', 'name', 'order', 'color', 'is_income', 'budget_mode', 'archived_from', 'created_at']
        read_only_fields = ['id', 'is_income', 'archived_from', 'created_at']

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError('Category name cannot be empty.')
        return value

    def validate_color(self, value):
        value = value.strip().lower()
        if not HEX_COLOR.fullmatch(value):
            raise serializers.ValidationError('Color must be a hex color like #1677ff.')
        return value

    def validate(self, data):
        board = data.get('board') or (self.instance.board if self.instance else None)
        if self.instance and 'board' in data and data['board'] != self.instance.board:
            raise serializers.ValidationError({'board': 'A category cannot be moved to another board.'})

        name = data.get('name')
        if board and name:
            conflict = Category.objects.filter(board=board, name__iexact=name)
            if self.instance:
                conflict = conflict.exclude(pk=self.instance.pk)
            conflict = conflict.first()
            if conflict and not self.instance and conflict.archived_from:
                # Re-creating an archived category restores it (keeping its history and carry-over)
                self._restore = conflict
            elif conflict:
                raise serializers.ValidationError({'name': f'A category named "{conflict.name}" already exists on this board.'})

        if self.instance and data.get('budget_mode') == Category.FLOW and not self.instance.is_flow:
            allocations = self.instance.transactions.filter(amount__gt=0).count()
            if allocations:
                raise serializers.ValidationError({
                    'budget_mode': f'This category has {allocations} allocation row(s). A flow category takes no '
                                   'allocations: delete or move them before switching it to flow.'
                })
        return data

    def _next_order(self, board) -> int:
        max_order = Category.objects.filter(board=board).aggregate(Max('order'))['order__max']
        return (max_order + 1) if max_order is not None else 0

    def create(self, validated_data):
        restore = getattr(self, '_restore', None)
        if restore:
            restore.name = validated_data['name']
            restore.archived_from = None
            for field in ('color', 'budget_mode'):
                if field in validated_data:
                    setattr(restore, field, validated_data[field])
            restore.order = self._next_order(restore.board)
            restore.save()
            return restore
        if 'order' not in validated_data or validated_data['order'] == 0:
            validated_data['order'] = self._next_order(validated_data['board'])
        return super().create(validated_data)


class MOBSerializer(serializers.ModelSerializer):
    class Meta:
        model = MOB
        fields = ['id', 'board', 'mob_str', 'start_date', 'end_date', 'reviewed_at', 'created_at', 'updated_at']
        read_only_fields = ['id', 'start_date', 'end_date', 'reviewed_at', 'created_at', 'updated_at']


class BoardSerializer(serializers.ModelSerializer):
    class Meta:
        model = Board
        fields = ['id', 'user', 'name', 'created_at', 'updated_at']
        read_only_fields = ['id', 'user', 'created_at', 'updated_at']


class UserSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = UserSettings
        fields = [
            'expense_shade_min', 'expense_shade_max',
            'income_shade_min', 'income_shade_max',
            'updated_at',
        ]
        read_only_fields = ['updated_at']

    def validate(self, attrs):
        # Expense and income shading ranges are validated independently
        for prefix in ('expense', 'income'):
            min_field, max_field = f'{prefix}_shade_min', f'{prefix}_shade_max'
            shade_min = attrs.get(min_field, getattr(self.instance, min_field, Decimal('0.00')))
            shade_max = attrs.get(max_field, getattr(self.instance, max_field, Decimal('0.00')))
            if shade_min < 0:
                raise serializers.ValidationError({min_field: 'Minimum cannot be negative.'})
            if shade_max <= shade_min:
                raise serializers.ValidationError({max_field: 'Maximum must be greater than minimum.'})
        return attrs
