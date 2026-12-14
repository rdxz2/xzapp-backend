"""
Shared helpers for sharing user-owned resources (finance Board, asset Portfolio, grocery Space) with other registered
users by email. Shared users get full edit access to the resource's contents; only the owner can delete/rename the
resource (where applicable) or manage sharing.
"""

import logging

from django.contrib.auth.models import User
from django.db.models import Q
from rest_framework import serializers
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

logger = logging.getLogger(__name__)


def shared_users_data(obj) -> list[dict]:
    """Serialized `shared_with` users sorted by email, using any prefetched M2M cache."""
    users = sorted(obj.shared_with.all(), key=lambda u: (u.email or u.username).lower())
    return [{'email': u.email or u.username, 'name': u.get_full_name() or u.email or u.username} for u in users]


class SharingSerializerMixin(serializers.Serializer):
    """Adds read-only `is_owner`, `owner_email` and `shared_with` fields to a shareable resource serializer."""

    is_owner = serializers.SerializerMethodField()
    owner_email = serializers.SerializerMethodField()
    shared_with = serializers.SerializerMethodField()

    def get_is_owner(self, obj) -> bool:
        request = self.context.get('request')
        return bool(request and obj.user_id == request.user.id)

    def get_owner_email(self, obj) -> str:
        return obj.user.email or obj.user.username if obj.user else ''

    def get_shared_with(self, obj) -> list[dict]:
        return shared_users_data(obj)


class SharingViewSetMixin:
    """Adds owner checks and `POST {id}/share/` + `POST {id}/unshare/` actions to a resource ViewSet."""

    def require_owner(self, obj, request, message: str = 'Only the owner can perform this action.') -> None:
        if obj.user_id != request.user.id:
            raise PermissionDenied(message)

    @action(detail=True, methods=['post'])
    def share(self, request, pk=None):
        """Shares this resource with another registered user by email. Body: {"email": "..."}"""
        obj = self.get_object()
        self.require_owner(obj, request, 'Only the owner can manage sharing.')

        email = str(request.data.get('email', '')).strip().lower()
        if not email:
            raise ValidationError('Email is required.')

        target = User.objects.filter(Q(email__iexact=email) | Q(username__iexact=email)).first()
        if not target:
            raise ValidationError('User does not exist')
        if target.id == request.user.id:
            raise ValidationError('Cannot share with yourself.')
        if obj.shared_with.filter(pk=target.pk).exists():
            raise ValidationError('Already shared with this user.')

        obj.shared_with.add(target)
        logger.info(
            'resource_shared model=%s id=%d owner_id=%d target_id=%d',
            obj._meta.label,
            obj.pk,
            request.user.id,
            target.id,
        )
        return Response({'shared_with': shared_users_data(obj)})

    @action(detail=True, methods=['post'])
    def unshare(self, request, pk=None):
        """Removes a shared user by email. Body: {"email": "..."}"""
        obj = self.get_object()
        self.require_owner(obj, request, 'Only the owner can manage sharing.')

        email = str(request.data.get('email', '')).strip().lower()
        if not email:
            raise ValidationError('Email is required.')

        target = obj.shared_with.filter(Q(email__iexact=email) | Q(username__iexact=email)).first()
        if target:
            obj.shared_with.remove(target)
            logger.info(
                'resource_unshared model=%s id=%d owner_id=%d target_id=%d',
                obj._meta.label,
                obj.pk,
                request.user.id,
                target.id,
            )
        return Response({'shared_with': shared_users_data(obj)})
