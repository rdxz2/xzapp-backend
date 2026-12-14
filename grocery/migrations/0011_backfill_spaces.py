from django.db import migrations


def backfill_spaces(apps, schema_editor):
    Space = apps.get_model('grocery', 'Space')
    Item = apps.get_model('grocery', 'Item')
    Store = apps.get_model('grocery', 'Store')
    Trip = apps.get_model('grocery', 'Trip')

    user_ids = (
        set(Item.objects.values_list('user_id', flat=True))
        | set(Store.objects.values_list('user_id', flat=True))
        | set(Trip.objects.values_list('user_id', flat=True))
    )
    for user_id in sorted(user_ids):
        space = Space.objects.create(user_id=user_id, name='Grocery')
        Item.objects.filter(user_id=user_id).update(space=space)
        Store.objects.filter(user_id=user_id).update(space=space)
        Trip.objects.filter(user_id=user_id).update(space=space)


class Migration(migrations.Migration):

    dependencies = [
        ('grocery', '0010_space_and_nullable_fks'),
    ]

    operations = [
        migrations.RunPython(backfill_spaces, migrations.RunPython.noop),
    ]
