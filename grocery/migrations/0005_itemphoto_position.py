from django.db import migrations, models


def number_photos(apps, schema_editor):
    """Each item's photos get positions in upload order: the first uploaded is the item's photo."""
    ItemPhoto = apps.get_model('grocery', 'ItemPhoto')
    photos = list(ItemPhoto.objects.order_by('item_id', 'created_at', 'id'))
    item_id, position = None, 0
    for photo in photos:
        position = position + 1 if photo.item_id == item_id else 0
        item_id = photo.item_id
        photo.position = position
    ItemPhoto.objects.bulk_update(photos, ['position'])


class Migration(migrations.Migration):

    dependencies = [
        ('grocery', '0004_tripitem_checked'),
    ]

    operations = [
        migrations.AlterModelOptions(name='itemphoto', options={'ordering': ['position', 'id']}),
        migrations.AddField(model_name='itemphoto', name='position', field=models.PositiveIntegerField(default=0)),
        migrations.RunPython(number_photos, migrations.RunPython.noop),
    ]
