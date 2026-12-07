"""User-chosen order of objects with a `position` field, every app (grocery trip rows and item photos, finance
transaction photos)."""

from rest_framework.exceptions import ValidationError


def reorder(queryset, ids: list[int], error: str) -> None:
    """
    The listed objects of `queryset` (trip rows, photos) get `position` 0..n-1 in that order; the others keep
    theirs. Raises a 400 with `error` when an id is not in `queryset`.
    """
    objects = {obj.id: obj for obj in queryset.filter(id__in=ids)}
    if len(objects) != len(set(ids)):
        raise ValidationError(error)
    for position, obj_id in enumerate(ids):
        objects[obj_id].position = position
    queryset.model.objects.bulk_update(objects.values(), ['position'])
