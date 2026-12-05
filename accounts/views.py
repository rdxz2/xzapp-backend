from django.conf import settings
from django.contrib.auth.models import User
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Token


def user_data(user: User) -> dict:
    return {'email': user.email, 'name': user.get_full_name() or user.email}


class GoogleLoginSerializer(serializers.Serializer):
    id_token = serializers.CharField()


class GoogleLoginView(APIView):
    """
    Body: {"id_token": "<Google ID token>"}. The token must be issued for one of `GOOGLE_OAUTH_CLIENT_IDS` to a
    verified email listed in `ALLOWED_EMAILS`. Creates the user on first login and returns a new knox token
    (one per login, so one per device).
    """

    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = GoogleLoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            claims = id_token.verify_oauth2_token(
                serializer.validated_data['id_token'],
                google_requests.Request(),
                audience=settings.GOOGLE_OAUTH_CLIENT_IDS,
                clock_skew_in_seconds=10,
            )
        except ValueError as exc:  # bad signature, expired, wrong audience or issuer
            raise ValidationError(f'Invalid Google sign-in token: {exc}') from exc
        if not claims.get('email_verified'):
            raise PermissionDenied('This Google account has no verified email.')
        email = claims['email'].lower()
        if email not in settings.ALLOWED_EMAILS:
            raise PermissionDenied(f'{email} is not allowed to use this app.')

        user, _ = User.objects.get_or_create(
            username=email,
            defaults={
                'email': email,
                'first_name': claims.get('given_name', '')[:150],
                'last_name': claims.get('family_name', '')[:150],
            },
        )
        _, token = Token.objects.create(user, name='google')
        return Response({'token': token, 'user': user_data(user)})


class MeView(APIView):
    def get(self, request):
        return Response(user_data(request.user))
