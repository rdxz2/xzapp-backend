from rest_framework import serializers

from xzapp.files import PhotoSerializer

from .models import Entry, EntryPhoto


class EntryPhotoSerializer(PhotoSerializer):
    class Meta:
        model = EntryPhoto
        fields = ['id', 'file', 'thumb', 'created_at']


class EntrySerializer(serializers.ModelSerializer):
    # Keep indentation and leading/trailing blank lines intact for pasted commands and plain-text notes
    description = serializers.CharField(required=False, allow_blank=True, trim_whitespace=False)
    photos = EntryPhotoSerializer(many=True, read_only=True)

    class Meta:
        model = Entry
        fields = ['id', 'title', 'description', 'photos', 'created_at', 'updated_at']
        read_only_fields = ['id', 'photos', 'created_at', 'updated_at']
