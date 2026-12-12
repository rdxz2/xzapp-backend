import json
import logging
import time

from django.conf import settings
from django.contrib.auth.models import User
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from xzapp.logging import elapsed_ms, log_external_api

from .models import Token

logger = logging.getLogger(__name__)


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
        raw_token = serializer.validated_data['id_token']
        input_bytes = len(raw_token.encode('utf-8'))
        start = time.monotonic()
        try:
            claims = id_token.verify_oauth2_token(
                raw_token,
                google_requests.Request(),
                audience=settings.GOOGLE_OAUTH_CLIENT_IDS,
                clock_skew_in_seconds=10,
            )
        except ValueError as exc:  # bad signature, expired, wrong audience or issuer
            log_external_api(
                logger,
                method='POST',
                endpoint='google.oauth2.verify_oauth2_token',
                input_bytes=input_bytes,
                output_bytes=0,
                latency_ms=elapsed_ms(start),
                error=type(exc).__name__,
            )
            raise ValidationError(f'Invalid Google sign-in token: {exc}') from exc
        log_external_api(
            logger,
            method='POST',
            endpoint='google.oauth2.verify_oauth2_token',
            status=200,
            input_bytes=input_bytes,
            output_bytes=len(json.dumps(claims).encode('utf-8')),
            latency_ms=elapsed_ms(start),
            response_body=claims,
        )
        if not claims.get('email_verified'):
            logger.warning('auth_login_rejected reason=unverified_email email=%s', claims.get('email', ''))
            raise PermissionDenied('This Google account has no verified email.')
        email = claims['email'].lower()
        if email not in settings.ALLOWED_EMAILS:
            logger.warning('auth_login_rejected reason=not_allowed email=%s', email)
            raise PermissionDenied(f'{email} is not allowed to use this app.')

        user, created = User.objects.get_or_create(
            username=email,
            defaults={
                'email': email,
                'first_name': claims.get('given_name', '')[:150],
                'last_name': claims.get('family_name', '')[:150],
            },
        )
        _, token = Token.objects.create(user, name='google')
        logger.info('auth_login_success user_id=%d email=%s created=%s', user.id, email, created)
        return Response({'token': token, 'user': user_data(user)})


class MeView(APIView):
    def get(self, request):
        return Response(user_data(request.user))
