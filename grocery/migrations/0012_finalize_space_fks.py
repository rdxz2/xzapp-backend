import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('grocery', '0011_backfill_spaces'),
    ]

    operations = [
        migrations.RemoveConstraint(
            model_name='item',
            name='unique_item_name_per_user',
        ),
        migrations.RemoveConstraint(
            model_name='store',
            name='unique_store_name_per_user',
        ),
        migrations.RemoveConstraint(
            model_name='store',
            name='unique_store_place_per_user',
        ),
        migrations.RemoveField(
            model_name='item',
            name='user',
        ),
        migrations.RemoveField(
            model_name='store',
            name='user',
        ),
        migrations.RemoveField(
            model_name='trip',
            name='shared_with',
        ),
        migrations.RemoveField(
            model_name='trip',
            name='user',
        ),
        migrations.AlterField(
            model_name='item',
            name='space',
            field=models.ForeignKey(
                on_delete=django.db.models.deletion.CASCADE,
                related_name='%(class)ss',
                to='grocery.space',
            ),
        ),
        migrations.AlterField(
            model_name='store',
            name='space',
            field=models.ForeignKey(
                on_delete=django.db.models.deletion.CASCADE,
                related_name='%(class)ss',
                to='grocery.space',
            ),
        ),
        migrations.AlterField(
            model_name='trip',
            name='space',
            field=models.ForeignKey(
                on_delete=django.db.models.deletion.CASCADE,
                related_name='trips',
                to='grocery.space',
            ),
        ),
        migrations.AddConstraint(
            model_name='item',
            constraint=models.UniqueConstraint(fields=('space', 'name'), name='unique_item_name_per_space'),
        ),
        migrations.AddConstraint(
            model_name='store',
            constraint=models.UniqueConstraint(fields=('space', 'name'), name='unique_store_name_per_space'),
        ),
        migrations.AddConstraint(
            model_name='store',
            constraint=models.UniqueConstraint(
                condition=models.Q(('google_place_id', ''), _negated=True),
                fields=('space', 'google_place_id'),
                name='unique_store_place_per_space',
            ),
        ),
    ]
