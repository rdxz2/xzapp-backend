import io
from unittest.mock import patch

from django.contrib.auth.models import User
from django.core.management import call_command
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from .models import Token

CLAIMS = {
    'email': 'Owner@Example.com', 'email_verified': True, 'given_name': 'Ada', 'family_name': 'Lovelace',
}


@override_settings(GOOGLE_OAUTH_CLIENT_IDS=['web.apps.googleusercontent.com'], ALLOWED_EMAILS=['owner@example.com'])
class GoogleLoginTests(TestCase):
    def login(self, claims=CLAIMS, error=None):
        with patch('accounts.views.id_token.verify_oauth2_token', return_value=claims, side_effect=error) as verify:
            res = APIClient().post('/api/auth/google/', {'id_token': 'google-id-token'}, format='json')
        if not error:
            self.assertEqual(verify.call_args.args[0], 'google-id-token')
            self.assertEqual(verify.call_args.kwargs['audience'], ['web.apps.googleusercontent.com'])
        return res

    def test_allowed_email_gets_a_token_and_an_account(self):
        res = self.login()
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['user'], {'email': 'owner@example.com', 'name': 'Ada Lovelace'})
        user = User.objects.get(username='owner@example.com')
        self.assertEqual((user.email, user.first_name, user.last_name), ('owner@example.com', 'Ada', 'Lovelace'))

        client = APIClient(HTTP_AUTHORIZATION=f"Token {res.data['token']}")
        self.assertEqual(client.get('/api/auth/me/').data, {'email': 'owner@example.com', 'name': 'Ada Lovelace'})

        # Every login (device) gets its own token, which never expires; the account is reused
        second = self.login()
        self.assertNotEqual(second.data['token'], res.data['token'])
        self.assertEqual(User.objects.count(), 1)
        self.assertEqual(list(Token.objects.values_list('name', 'expiry')), [('google', None), ('google', None)])

        # Logout deletes only the current token
        self.assertEqual(client.post('/api/auth/logout/').status_code, 204)
        self.assertEqual(client.get('/api/auth/me/').status_code, 401)
        self.assertEqual(APIClient(HTTP_AUTHORIZATION=f"Token {second.data['token']}").get('/api/auth/me/').status_code, 200)

    def test_email_not_in_the_allowlist_is_refused(self):
        res = self.login({**CLAIMS, 'email': 'stranger@example.com'})
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.data['detail'], 'stranger@example.com is not allowed to use this app.')
        self.assertFalse(User.objects.exists())

    @override_settings(ALLOWED_EMAILS=[])
    def test_empty_allowlist_refuses_everybody(self):
        self.assertEqual(self.login().status_code, 403)

    def test_unverified_email_is_refused(self):
        res = self.login({**CLAIMS, 'email_verified': False})
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.data['detail'], 'This Google account has no verified email.')

    def test_bad_token_is_refused(self):
        res = self.login(error=ValueError('Token expired'))
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.data['detail'], 'Invalid Google sign-in token: Token expired')
        self.assertFalse(Token.objects.exists())

    def test_id_token_is_required(self):
        res = APIClient().post('/api/auth/google/', {}, format='json')
        self.assertEqual((res.status_code, res.data['detail']), (400, 'id_token: This field is required.'))

    def test_me_and_logout_need_a_token(self):
        self.assertEqual(APIClient().get('/api/auth/me/').status_code, 401)
        self.assertEqual(APIClient().post('/api/auth/logout/').status_code, 401)


class CreateTokenCommandTests(TestCase):
    def test_prints_a_named_token_for_an_existing_user(self):
        User.objects.create(username='owner@example.com', email='owner@example.com')
        out = io.StringIO()
        call_command('create_token', 'Owner@example.com', '--name', 'mcp', stdout=out)
        token = out.getvalue().strip()
        self.assertEqual(Token.objects.get().name, 'mcp')
        res = APIClient(HTTP_AUTHORIZATION=f'Token {token}').get('/api/auth/me/')
        self.assertEqual(res.data, {'email': 'owner@example.com', 'name': 'owner@example.com'})

    def test_unknown_user_fails(self):
        with self.assertRaises(User.DoesNotExist):
            call_command('create_token', 'nobody@example.com', stdout=io.StringIO())
