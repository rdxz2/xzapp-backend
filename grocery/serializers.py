from django.db.models import Max
from django.db.models.functions import Coalesce
from rest_framework import serializers

from xzapp.files import PhotoSerializer
from xzapp.sharing import SharingSerializerMixin

from .models import (
    Item,
    ItemPhoto,
    PriceRecord,
    PriceRecordPhoto,
    Space,
    Store,
    Trip,
    TripItem,
    TripItemPhoto,
    TripPhoto,
    Unit,
    collapse_spaces,
    row_amount,
)
from .services import find_or_create, find_or_create_store, item_history, last_purchase

# Business-rule errors are raised from validate() (not per field), so their `detail` has no field prefix


class SpaceSerializer(SharingSerializerMixin, serializers.ModelSerializer):
    class Meta:
        model = Space
        fields = ['id', 'name', 'is_owner', 'owner_email', 'shared_with', 'created_at', 'updated_at']
        read_only_fields = ['id', 'is_owner', 'owner_email', 'shared_with', 'created_at', 'updated_at']

    def validate_name(self, value: str) -> str:
        name = value.strip()
        if not name:
            raise serializers.ValidationError('Grocery name is required.')
        return name


class UnitSerializer(serializers.ModelSerializer):
    class Meta:
        model = Unit
        fields = ['code', 'name']


class RefSerializer(serializers.Serializer):
    """`{"id", "display_name"}` of the item of a row."""

    id = serializers.IntegerField(read_only=True)
    display_name = serializers.CharField(read_only=True)


class StoreRefSerializer(RefSerializer):
    """`{"id", "display_name", "google_place_id"}` of the store of a trip."""

    google_place_id = serializers.CharField(read_only=True)


class TripPhotoSerializer(PhotoSerializer):
    class Meta:
        model = TripPhoto
        fields = ['id', 'kind', 'file', 'thumb', 'created_at']


class TripItemPhotoSerializer(PhotoSerializer):
    class Meta:
        model = TripItemPhoto
        fields = ['id', 'file', 'thumb', 'created_at']


class ItemPhotoSerializer(PhotoSerializer):
    class Meta:
        model = ItemPhoto
        fields = ['id', 'file', 'thumb', 'created_at']


class PriceRecordPhotoSerializer(PhotoSerializer):
    class Meta:
        model = PriceRecordPhoto
        fields = ['id', 'file', 'thumb', 'created_at']


def serialize_price_entry(entry, include_photos=False):
    """Unified JSON shape for a TripItem purchase or standalone PriceRecord (`last` and item `history`)."""
    if isinstance(entry, PriceRecord):
        data = {
            'trip': None,
            'price_record': entry.id,
            'date': entry.date.isoformat(),
            'store': entry.store.display_name if entry.store else None,
            'quantity': None,
            'unit': entry.unit_id,
            'unit_price': f'{entry.unit_price:.2f}',
            'discount': '0.00',
            'total': None,
            'note': entry.note,
        }
        if include_photos:
            data['photos'] = PriceRecordPhotoSerializer(entry.photos.all(), many=True).data
        return data

    data = {
        'trip': entry.trip_id,
        'price_record': None,
        'date': entry.trip.date.isoformat(),
        'store': entry.trip.store.display_name if entry.trip.store else None,
        'quantity': f'{entry.quantity:.3f}',
        'unit': entry.unit_id,
        'unit_price': f'{entry.unit_price:.2f}',
        'discount': f'{entry.discount:.2f}',
        'total': f'{entry.total:.2f}',
        'note': '',
    }
    if include_photos:
        data['photos'] = TripItemPhotoSerializer(entry.photos.all(), many=True).data
    return data


class PriceRecordSerializer(serializers.ModelSerializer):
    """
    A standalone price record (not part of a trip). Created with `space`, `item_name` (finds or creates the master item
    in that space), `date`, optional `store_name` + `google_place_id`, `unit`, `unit_price`, and optional `note`.
    `space` and `item_name` cannot change on PATCH.
    """

    space = serializers.PrimaryKeyRelatedField(queryset=Space.objects.none(), write_only=True, required=False)
    item_name = serializers.CharField(write_only=True, max_length=200)
    item = RefSerializer(read_only=True)
    store = StoreRefSerializer(read_only=True)
    store_name = serializers.CharField(write_only=True, required=False, allow_blank=True, max_length=200)
    google_place_id = serializers.CharField(write_only=True, required=False, allow_blank=True)
    photos = PriceRecordPhotoSerializer(many=True, read_only=True)

    class Meta:
        model = PriceRecord
        fields = [
            'id', 'space', 'item', 'item_name', 'date', 'store', 'store_name', 'google_place_id', 'unit', 'unit_price',
            'note', 'photos', 'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']

    def get_fields(self):
        fields = super().get_fields()
        if 'request' in self.context:
            fields['space'].queryset = Space.accessible_to(self.context['request'].user)
        return fields

    def validate(self, data):
        record = self.instance
        if record and 'item_name' in data:
            raise serializers.ValidationError('The item of a price record cannot change: delete and add a new one.')
        if record and 'space' in data and data['space'] != record.item.space:
            raise serializers.ValidationError('Cannot move a price record to another grocery.')
        unit_price = data.get('unit_price', record.unit_price if record else None)
        if unit_price is not None and unit_price < 0:
            raise serializers.ValidationError('Price cannot be negative.')
        if record is None:
            space = data.get('space')
            if space is None:
                raise serializers.ValidationError('Space is required.')
            item, _ = find_or_create(Item, space, data.pop('item_name'))
            data['item'] = item
        return data

    def save(self, **kwargs):
        space = self.validated_data.pop('space', None) or self.instance.item.space
        store_name = self.validated_data.pop('store_name', None)
        google_place_id = self.validated_data.pop('google_place_id', '')
        if store_name or google_place_id:
            kwargs['store'] = find_or_create_store(space, store_name or '', google_place_id)[0]
        elif store_name == '':
            kwargs['store'] = None
        return super().save(**kwargs)


class NamedSerializer(serializers.ModelSerializer):
    """Item and Store: shown and renamed through `display_name`; `name` follows it (see NamedInSpace)."""

    class Meta:
        fields = ['id', 'space', 'name', 'display_name', 'created_at', 'updated_at']
        read_only_fields = ['id', 'space', 'name', 'created_at', 'updated_at']

    def validate(self, data):
        # A rename may not take another row's name (a store create finds that row instead, in the view)
        if not self.instance or 'display_name' not in data:
            return data
        same_name = type(self.instance).objects.filter(
            space_id=self.instance.space_id, name=collapse_spaces(data['display_name']).lower()
        )
        conflict = same_name.exclude(pk=self.instance.pk).first()
        if conflict:
            raise serializers.ValidationError(f'"{conflict.display_name}" already exists.')
        return data


class StoreSerializer(NamedSerializer):
    """`google_place_id` is written on create only (store linking, in the view); a rename keeps the link."""

    space = serializers.PrimaryKeyRelatedField(queryset=Space.objects.none())

    class Meta(NamedSerializer.Meta):
        model = Store
        fields = ['id', 'space', 'name', 'display_name', 'google_place_id', 'created_at', 'updated_at']
        read_only_fields = ['id', 'name', 'created_at', 'updated_at']
        validators = []

    def get_fields(self):
        fields = super().get_fields()
        if 'request' in self.context:
            fields['space'].queryset = Space.accessible_to(self.context['request'].user)
        return fields

    def update(self, instance, validated_data):
        validated_data.pop('space', None)
        validated_data.pop('google_place_id', None)
        return super().update(instance, validated_data)


class ItemSerializer(NamedSerializer):
    """Reads an item of items_of() (prefetched photos, latest rows, and purchase_count)."""

    last = serializers.SerializerMethodField()
    photo = serializers.SerializerMethodField()
    purchase_count = serializers.IntegerField(read_only=True)

    class Meta(NamedSerializer.Meta):
        model = Item
        fields = ['id', 'space', 'name', 'display_name', 'last', 'photo', 'purchase_count', 'created_at', 'updated_at']

    def get_last(self, item):
        last = last_purchase(item)
        return serialize_price_entry(last) if last else None

    def get_photo(self, item):
        return item.visible_photos[0].thumb_path if item.visible_photos else None


class ItemDetailSerializer(ItemSerializer):
    photos = ItemPhotoSerializer(source='visible_photos', many=True, read_only=True)
    history = serializers.SerializerMethodField()

    class Meta(ItemSerializer.Meta):
        fields = [*ItemSerializer.Meta.fields, 'photos', 'history']

    def get_history(self, item):
        return [serialize_price_entry(entry, include_photos=True) for entry in item_history(item)]


class RowSerializer(serializers.ModelSerializer):
    """
    A trip row. Created with `trip` (the request user's trips only) and `item_name` (finds or creates the master
    item); neither changes afterwards. Reads a row of rows_of() (prefetched item and photos).
    """

    trip = serializers.PrimaryKeyRelatedField(queryset=Trip.objects.none())
    item_name = serializers.CharField(write_only=True, max_length=200)
    item = RefSerializer(read_only=True)
    last = serializers.SerializerMethodField()
    item_photo = serializers.SerializerMethodField()
    photos = TripItemPhotoSerializer(many=True, read_only=True)

    class Meta:
        model = TripItem
        fields = [
            'id', 'trip', 'item', 'item_name', 'unit', 'position', 'quantity', 'unit_price', 'discount', 'checked',
            'from_ocr', 'total', 'last', 'item_photo', 'photos', 'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'position', 'from_ocr', 'total', 'created_at', 'updated_at']

    def get_fields(self):
        fields = super().get_fields()
        if 'request' in self.context:
            fields['trip'].queryset = Trip.accessible_to(self.context['request'].user)
        return fields

    def get_last(self, row):
        last = last_purchase(row.item, exclude_trip_id=row.trip_id)
        return serialize_price_entry(last) if last else None

    def get_item_photo(self, row):
        return row.item.visible_photos[0].thumb_path if row.item.visible_photos else None

    def validate(self, data):
        row = self.instance
        if row and ('trip' in data or 'item_name' in data):
            raise serializers.ValidationError('The item of a row cannot change: remove the row and add the other item.')
        trip = row.trip if row else data['trip']
        current = {'unit_price': None, 'discount': 0, 'checked': False} if row is None else {
            'quantity': row.quantity, 'unit_price': row.unit_price, 'discount': row.discount, 'checked': row.checked,
        }
        values = {**current, **data}
        quantity, unit_price, discount = values['quantity'], values['unit_price'], values['discount']

        if quantity <= 0:
            raise serializers.ValidationError('Quantity must be more than 0.')
        if unit_price is not None and unit_price < 0:
            raise serializers.ValidationError('Price cannot be negative.')
        if discount < 0:
            raise serializers.ValidationError('Discount cannot be negative.')
        if unit_price is not None and discount > row_amount(quantity, unit_price):
            raise serializers.ValidationError('Discount cannot be more than the row amount.')
        if values['checked'] and unit_price is None:
            raise serializers.ValidationError('Enter a price to check this item.')

        if row is None:
            item, _ = find_or_create(Item, trip.space, data.pop('item_name'))
            if trip.rows.filter(item=item).exists():
                raise serializers.ValidationError(f'{item.display_name} is already in this trip.')
            data['item'] = item
        return data

    def create(self, validated_data):
        # New rows go last
        trip = validated_data['trip']
        validated_data['position'] = trip.rows.aggregate(last=Coalesce(Max('position'), -1))['last'] + 1
        return super().create(validated_data)

    def update(self, instance, validated_data):
        validated_data['from_ocr'] = False
        return super().update(instance, validated_data)


class TripSerializer(serializers.ModelSerializer):
    """
    A trip (list item). Written with `space`, `date`, `note`, `tax`, `discount`, and `store_name` + `google_place_id?`
    (store linking: find_or_create_store; an empty `store_name` without a place = no store). Reads a trip of trips_of()
    (row_count, subtotal and grand_total annotated).
    """

    space = serializers.PrimaryKeyRelatedField(queryset=Space.objects.none())
    store = StoreRefSerializer(read_only=True)
    store_name = serializers.CharField(write_only=True, required=False, allow_blank=True, max_length=200)
    google_place_id = serializers.CharField(write_only=True, required=False, allow_blank=True)
    row_count = serializers.IntegerField(read_only=True)
    checked_count = serializers.IntegerField(read_only=True)
    subtotal = serializers.DecimalField(max_digits=None, decimal_places=2, read_only=True)
    grand_total = serializers.DecimalField(max_digits=None, decimal_places=2, read_only=True)

    class Meta:
        model = Trip
        fields = [
            'id', 'space', 'status', 'date', 'store', 'store_name', 'google_place_id', 'note', 'tax', 'discount',
            'started_at', 'finished_at', 'row_count', 'checked_count', 'subtotal', 'grand_total',
            'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'status', 'started_at', 'finished_at', 'created_at', 'updated_at']

    def get_fields(self):
        fields = super().get_fields()
        if 'request' in self.context:
            fields['space'].queryset = Space.accessible_to(self.context['request'].user)
        return fields

    def validate(self, data):
        if self.instance and 'space' in data and data['space'] != self.instance.space:
            raise serializers.ValidationError('Cannot move a trip to another grocery.')
        if data.get('tax', 0) < 0:
            raise serializers.ValidationError('Tax cannot be negative.')
        if data.get('discount', 0) < 0:
            raise serializers.ValidationError('Discount cannot be negative.')
        return data

    def save(self, **kwargs):
        store_name = self.validated_data.pop('store_name', None)
        google_place_id = self.validated_data.pop('google_place_id', '')
        space = self.instance.space if self.instance else self.validated_data['space']
        if store_name or google_place_id:
            kwargs['store'] = find_or_create_store(space, store_name or '', google_place_id)[0]
        elif store_name == '':
            kwargs['store'] = None
        return super().save(**kwargs)


class TripDetailSerializer(TripSerializer):
    """
    Trip + rows, photos and the estimate: for each row whose last purchase used the same unit, last unit price x
    quantity (rounded like a row amount). Reads a trip of trips_of() with its rows from rows_of() and its photos.
    """

    def to_representation(self, trip):
        rows = trip.rows.all()
        estimates = [
            row_amount(row.quantity, last.unit_price)
            for row in rows
            if (last := last_purchase(row.item, exclude_trip_id=trip.id)) and last.unit_id == row.unit_id
        ]
        return {
            **super().to_representation(trip),
            'estimated_total': f'{sum(estimates, 0):.2f}',
            'estimated_rows': len(estimates),
            'rows': RowSerializer(rows, many=True).data,
            'photos': TripPhotoSerializer(trip.photos.all(), many=True).data,
        }


class TripCopySerializer(serializers.Serializer):
    date = serializers.DateField()


class RowReorderSerializer(serializers.Serializer):
    row_ids = serializers.ListField(child=serializers.IntegerField())
