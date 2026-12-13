from decimal import Decimal

from django.db import transaction
from rest_framework import serializers
from rest_framework.exceptions import ValidationError

from xzapp.files import PhotoSerializer
from xzapp.sharing import SharingSerializerMixin

from .models import AssetTransaction, AssetTransactionPhoto, AssetType, Portfolio
from .services import format_unit, next_ref_code, normalize_ref_prefix


class PortfolioSerializer(SharingSerializerMixin, serializers.ModelSerializer):
    class Meta:
        model = Portfolio
        fields = ['id', 'name', 'is_owner', 'owner_email', 'shared_with', 'created_at', 'updated_at']
        read_only_fields = ['id', 'is_owner', 'owner_email', 'shared_with', 'created_at', 'updated_at']

    def validate_name(self, value: str) -> str:
        name = value.strip()
        if not name:
            raise ValidationError('Portfolio name is required.')
        return name


class AssetTypeSerializer(serializers.ModelSerializer):
    class Meta:
        model = AssetType
        fields = ['id', 'portfolio', 'name', 'position', 'created_at']
        read_only_fields = ['id', 'position', 'created_at']

    def get_fields(self):
        fields = super().get_fields()
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        if user and user.is_authenticated:
            fields['portfolio'].queryset = Portfolio.accessible_to(user)
        else:
            fields['portfolio'].queryset = Portfolio.objects.none()
        return fields

    def validate_name(self, value: str) -> str:
        name = value.strip()
        if not name:
            raise ValidationError('Type name is required.')
        return name

    def validate(self, attrs):
        portfolio = attrs.get('portfolio') or (self.instance.portfolio if self.instance else None)
        if self.instance and 'portfolio' in attrs and attrs['portfolio'] != self.instance.portfolio:
            raise ValidationError('Cannot move a type to another portfolio.')
        name = attrs.get('name')
        if portfolio and name:
            qs = AssetType.objects.filter(portfolio=portfolio, name__iexact=name)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise ValidationError(f'Type "{name}" already exists in this portfolio.')
        return attrs

    def create(self, validated_data):
        portfolio = validated_data['portfolio']
        last = portfolio.types.order_by('-position').first()
        validated_data['position'] = (last.position + 1) if last else 0
        return super().create(validated_data)


class AssetTypeReorderSerializer(serializers.Serializer):
    portfolio = serializers.PrimaryKeyRelatedField(queryset=Portfolio.objects.none())
    type_ids = serializers.ListField(child=serializers.IntegerField(), allow_empty=False)

    def get_fields(self):
        fields = super().get_fields()
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        if user and user.is_authenticated:
            fields['portfolio'].queryset = Portfolio.accessible_to(user)
        return fields


class AssetTransactionPhotoSerializer(PhotoSerializer):
    class Meta:
        model = AssetTransactionPhoto
        fields = ['id', 'file', 'thumb', 'created_at']


class AssetTransactionSerializer(serializers.ModelSerializer):
    asset_type_name = serializers.CharField(source='asset_type.name', read_only=True)
    ref_prefix = serializers.CharField(write_only=True, required=False, allow_blank=True, default='')
    photos = AssetTransactionPhotoSerializer(many=True, read_only=True)

    class Meta:
        model = AssetTransaction
        fields = [
            'id',
            'portfolio',
            'asset_type',
            'asset_type_name',
            'date',
            'description',
            'amount',
            'ref_code',
            'ref_prefix',
            'marketplace',
            'unit',
            'unit_label',
            'price_per_unit',
            'note',
            'photos',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'asset_type_name', 'photos', 'created_at', 'updated_at']

    def get_fields(self):
        fields = super().get_fields()
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        if user and user.is_authenticated:
            portfolios = Portfolio.accessible_to(user)
            fields['portfolio'].queryset = portfolios
            fields['asset_type'].queryset = AssetType.objects.filter(portfolio__in=portfolios)
        else:
            fields['portfolio'].queryset = Portfolio.objects.none()
            fields['asset_type'].queryset = AssetType.objects.none()
        return fields

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data['unit'] = format_unit(instance.unit)
        return data

    def validate_description(self, value: str) -> str:
        desc = value.strip()
        if not desc:
            raise ValidationError('Description is required.')
        return desc

    def validate_amount(self, value: Decimal) -> Decimal:
        if value == 0:
            raise ValidationError('Amount must be non-zero.')
        return value

    def validate_price_per_unit(self, value: Decimal | None) -> Decimal | None:
        if value is not None and value < 0:
            raise ValidationError('Price per unit cannot be negative.')
        return value

    def validate_ref_code(self, value: str) -> str:
        return value.strip().upper()

    def validate(self, attrs):
        portfolio = attrs.get('portfolio') or (self.instance.portfolio if self.instance else None)
        if self.instance and 'portfolio' in attrs and attrs['portfolio'] != self.instance.portfolio:
            raise ValidationError('Cannot move a transaction to another portfolio.')

        asset_type = attrs.get('asset_type') or (self.instance.asset_type if self.instance else None)
        if portfolio and asset_type and asset_type.portfolio_id != portfolio.id:
            raise ValidationError('Asset type does not belong to this portfolio.')

        ref_prefix = (attrs.get('ref_prefix') or '').strip()
        ref_code = attrs.get('ref_code')
        if ref_prefix and ref_code:
            raise ValidationError('Send either ref_prefix or ref_code, not both.')
        if ref_prefix:
            attrs['ref_prefix'] = normalize_ref_prefix(ref_prefix)

        return attrs

    def create(self, validated_data):
        ref_prefix = validated_data.pop('ref_prefix', '').strip()
        with transaction.atomic():
            if ref_prefix:
                validated_data['ref_code'] = next_ref_code(validated_data['portfolio'], ref_prefix)
            return super().create(validated_data)

    def update(self, instance, validated_data):
        ref_prefix = validated_data.pop('ref_prefix', '').strip()
        with transaction.atomic():
            if ref_prefix:
                validated_data['ref_code'] = next_ref_code(instance.portfolio, ref_prefix)
            return super().update(instance, validated_data)
