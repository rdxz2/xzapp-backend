import re
from django.db.models import Max
from decimal import Decimal
from rest_framework import serializers
from xzapp.files import PhotoSerializer
from xzapp.sharing import SharingSerializerMixin

from .models import INCOME_CATEGORY_COLOR, Board, MOB, Category, Transaction, TransactionPhoto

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


class TransactionPhotoSerializer(PhotoSerializer):
    class Meta:
        model = TransactionPhoto
        fields = ['id', 'file', 'thumb', 'created_at']


class TransactionSerializer(serializers.ModelSerializer):
    """
    `category` and `mob` only accept the request user's rows (another user's id reads as unknown); they default to
    an empty queryset, so the serializer only writes when a view passes the request.
    """

    category = serializers.PrimaryKeyRelatedField(queryset=Category.objects.none())
    mob = serializers.PrimaryKeyRelatedField(queryset=MOB.objects.none())
    type = serializers.ChoiceField(
        choices=['income', 'expense'],
        required=False,
        write_only=True
    )
    kind = serializers.CharField(read_only=True)
    photos = TransactionPhotoSerializer(many=True, read_only=True)
    latitude = serializers.FloatField(required=False, allow_null=True, min_value=-90, max_value=90)
    longitude = serializers.FloatField(required=False, allow_null=True, min_value=-180, max_value=180)

    class Meta:
        model = Transaction
        fields = [
            'id', 'category', 'mob', 'date', 'name', 'amount', 'is_paid', 'is_recurring', 'note',
            'location_name', 'google_place_id', 'latitude', 'longitude',
            'type', 'kind', 'photos', 'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']

    def get_fields(self):
        fields = super().get_fields()
        if 'request' in self.context:
            boards = Board.accessible_to(self.context['request'].user)
            fields['category'].queryset = Category.objects.filter(board__in=boards)
            fields['mob'].queryset = MOB.objects.filter(board__in=boards)
        return fields

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        ret['type'] = 'income' if instance.amount >= 0 else 'expense'
        return ret

    def validate(self, data):
        instance = self.instance
        category = data.get('category') or instance.category
        mob = data.get('mob') or instance.mob
        if category.board_id != mob.board_id:
            raise serializers.ValidationError('The category and the month must belong to the same board.')

        lat = data['latitude'] if 'latitude' in data else (instance.latitude if instance else None)
        lng = data['longitude'] if 'longitude' in data else (instance.longitude if instance else None)
        if (lat is None) != (lng is None):
            raise serializers.ValidationError('Send both latitude and longitude, or neither.')

        tx_type = data.pop('type', None)
        if 'amount' in data or tx_type:
            data['amount'] = signed_transaction_amount(data['amount'] if 'amount' in data else instance.amount, tx_type)
        amount = data['amount'] if 'amount' in data else instance.amount
        # Rows saved before a rule applied (e.g. their category became flow) stay editable while their category and
        # amount do not change
        if instance and category == instance.category and amount == instance.amount:
            return data
        if amount == 0:
            raise serializers.ValidationError('Amount is required.')
        # A flow category has no budget, so it takes no allocations
        if category.is_flow and amount > 0:
            raise serializers.ValidationError(
                f'"{category.name}" is a flow category: it takes no allocations. Record a refund as income instead.'
            )
        return data


class CategorySerializer(serializers.ModelSerializer):
    """`board` only accepts the request user's boards (see TransactionSerializer)."""

    board = serializers.PrimaryKeyRelatedField(queryset=Board.objects.none())

    class Meta:
        model = Category
        fields = ['id', 'board', 'name', 'order', 'color', 'is_income', 'budget_mode', 'archived_from', 'created_at']
        read_only_fields = ['id', 'order', 'is_income', 'archived_from', 'created_at']

    def get_fields(self):
        fields = super().get_fields()
        if 'request' in self.context:
            fields['board'].queryset = Board.accessible_to(self.context['request'].user)
        return fields

    def validate_color(self, value):
        value = value.strip().lower()
        if not HEX_COLOR.fullmatch(value):
            raise serializers.ValidationError('Enter a hex color like #1677ff.')
        return value

    def validate(self, data):
        instance = self.instance
        if instance and 'board' in data and data['board'] != instance.board:
            raise serializers.ValidationError('A category cannot be moved to another board.')
        board = data.get('board') or instance.board

        restore = None
        name = data.get('name')
        if name:
            conflict = Category.objects.filter(board=board, name__iexact=name)
            if instance:
                conflict = conflict.exclude(pk=instance.pk)
            conflict = conflict.first()
            if conflict and not instance and conflict.archived_from:
                # Re-creating an archived category restores it (keeping its history and carry-over)
                restore = self._restore = conflict
            elif conflict:
                raise serializers.ValidationError(f'A category named "{conflict.name}" already exists.')

        target = instance or restore
        # The income category is always INCOME_CATEGORY_COLOR (a color sent for it is ignored), and only it
        if target and target.is_income:
            data.pop('color', None)
        elif data.get('color') == INCOME_CATEGORY_COLOR:
            raise serializers.ValidationError('This green is reserved for the income category. Pick another color.')

        switching_to_flow = data.get('budget_mode') == Category.FLOW
        if target and not target.is_income and target.budget_mode != Category.FLOW and switching_to_flow:
            allocations = target.transactions.filter(amount__gt=0).count()
            if allocations:
                raise serializers.ValidationError(
                    f'A flow category takes no allocations: delete or move its {allocations} allocation row(s) first.'
                )
        return data

    def create(self, validated_data):
        restore = getattr(self, '_restore', None)
        if restore:
            # Keeps its place in the board order, like the app
            restore.name = validated_data['name']
            restore.archived_from = None
            for field in ('color', 'budget_mode'):
                if field in validated_data:
                    setattr(restore, field, validated_data[field])
            restore.save()
            return restore
        max_order = Category.objects.filter(board=validated_data['board']).aggregate(Max('order'))['order__max']
        validated_data['order'] = 0 if max_order is None else max_order + 1
        return super().create(validated_data)


class BoardSerializer(SharingSerializerMixin, serializers.ModelSerializer):
    class Meta:
        model = Board
        fields = ['id', 'user', 'name', 'is_owner', 'owner_email', 'shared_with', 'created_at', 'updated_at']
        read_only_fields = ['id', 'user', 'is_owner', 'owner_email', 'shared_with', 'created_at', 'updated_at']


class CategoryReorderSerializer(serializers.Serializer):
    category_ids = serializers.ListField(child=serializers.IntegerField())


class TransactionBulkSerializer(serializers.Serializer):
    ids = serializers.ListField(child=serializers.IntegerField())
    action = serializers.ChoiceField(choices=['pay', 'unpay', 'recurring', 'not_recurring', 'delete', 'copy'])
