import io

from django.contrib.auth.models import User
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from PIL import Image
from rest_framework.test import APIClient

from accounts.models import Token
from .models import EntryPhoto

API = '/api/knowledge/'


def token_client(email='owner@example.com') -> APIClient:
    """API client of a (new) user, authenticated with a knox token like the app."""
    user = User.objects.create(username=email, email=email)
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f'Token {Token.objects.create(user)[1]}')
    client.user = user
    return client


def image_file(image_format='PNG', name='photo.png', size=(8, 8)) -> SimpleUploadedFile:
    buffer = io.BytesIO()
    Image.new('RGB', size, 'blue').save(buffer, image_format)
    return SimpleUploadedFile(name, buffer.getvalue())


class KnowledgeTestCase(TestCase):
    def setUp(self):
        self.client = token_client()

    def get(self, path, client=None):
        return (client or self.client).get(API + path)

    def post(self, path, data=None, client=None):
        return (client or self.client).post(API + path, data or {}, format='json')

    def patch(self, path, data, client=None):
        return (client or self.client).patch(API + path, data, format='json')

    def delete(self, path, client=None):
        return (client or self.client).delete(API + path)

    def upload(self, path, file, client=None):
        return (client or self.client).post(API + path, {'file': file}, format='multipart')

    def make_entry(self, title='SSH Tunnel', description='ssh -L 5433:localhost:5432 prod', client=None):
        res = self.post('entries/', {'title': title, 'description': description}, client=client)
        self.assertEqual(res.status_code, 201, res.data)
        return res.data

    def test_requires_authentication_and_isolates_users(self):
        anon = APIClient()
        self.assertEqual(anon.get(API + 'entries/').status_code, 401)

        entry = self.make_entry()
        photo = self.upload(f"entries/{entry['id']}/photos/", image_file()).data
        other = token_client('other@example.com')

        self.assertEqual(self.get('entries/', client=other).data, [])
        self.assertEqual(self.get(f"entries/{entry['id']}/", client=other).status_code, 404)
        self.assertEqual(self.patch(f"entries/{entry['id']}/", {'title': 'Hacked'}, client=other).status_code, 404)
        self.assertEqual(self.delete(f"entries/{entry['id']}/", client=other).status_code, 404)
        self.assertEqual(self.upload(f"entries/{entry['id']}/photos/", image_file(), client=other).status_code, 404)
        self.assertEqual(
            self.post(f"entries/{entry['id']}/reorder-photos/", {'photo_ids': [photo['id']]}, client=other).status_code,
            404,
        )
        self.assertEqual(other.get('/api/' + photo['file']).status_code, 404)
        self.assertEqual(other.get('/api/' + photo['thumb']).status_code, 404)
        self.assertEqual(self.delete(f"entry-photos/{photo['id']}/", client=other).status_code, 404)

    def test_crud_ordering_and_whitespace_preservation(self):
        blank_title = self.post('entries/', {'title': '   ', 'description': 'body'})
        self.assertEqual(blank_title.status_code, 400)
        self.assertIn('detail', blank_title.data)

        first = self.make_entry(title='  First idea  ', description='')
        self.assertEqual(first['title'], 'First idea')
        self.assertEqual(first['description'], '')

        indented = '  line 1\n    indented line 2\n'
        second = self.make_entry(title='Snippet', description=indented)
        self.assertEqual(second['description'], indented)

        # Newest updated_at comes first
        listed = self.get('entries/').data
        self.assertEqual([e['id'] for e in listed], [second['id'], first['id']])

        # Updating the older entry moves it to the top
        updated = self.patch(f"entries/{first['id']}/", {'description': 'Added details'}).data
        self.assertEqual(updated['description'], 'Added details')
        self.assertEqual([e['id'] for e in self.get('entries/').data], [first['id'], second['id']])

        self.assertEqual(self.delete(f"entries/{first['id']}/").status_code, 204)
        self.assertEqual([e['id'] for e in self.get('entries/').data], [second['id']])

    def test_multi_keyword_search(self):
        postgres = self.make_entry(
            title='Postgres local backup',
            description='Run pg_dump inside the docker compose container before migrations.',
        )
        nginx = self.make_entry(
            title='Nginx SPA fallback',
            description='try_files $uri /index.html; on Cloud Run port.',
        )
        flutter = self.make_entry(
            title='Flutter profile run',
            description='Always measure scroll jank with flutter run --profile.',
        )

        # Blank query returns all entries
        self.assertEqual(len(self.get('entries/?q=   ').data), 3)

        # Case-insensitive single keyword
        self.assertEqual([e['id'] for e in self.get('entries/?q=CLOUD').data], [nginx['id']])

        # Multiple keywords across title and description (order-independent)
        res = self.get('entries/?q=docker+POSTGRES')
        self.assertEqual([e['id'] for e in res.data], [postgres['id']])

        # Every keyword must match somewhere
        self.assertEqual(self.get('entries/?q=docker+nginx').data, [])
        self.assertEqual([e['id'] for e in self.get('entries/?q=run+profile').data], [flutter['id']])

    def test_photos_order_download_and_cleanup(self):
        entry = self.make_entry()
        p1 = self.upload(f"entries/{entry['id']}/photos/", image_file()).data
        p2 = self.upload(f"entries/{entry['id']}/photos/", image_file()).data

        self.assertEqual(p1['file'], f"knowledge/entry-photos/{p1['id']}/file/")
        self.assertEqual(p1['thumb'], f"knowledge/entry-photos/{p1['id']}/thumb/")
        self.assertEqual(self.client.get('/api/' + p1['file']).status_code, 200)
        self.assertEqual(self.client.get('/api/' + p1['thumb']).status_code, 200)

        # Reorder photos
        bad = self.post(f"entries/{entry['id']}/reorder-photos/", {'photo_ids': [9999]})
        self.assertEqual(bad.status_code, 400)
        self.assertEqual(bad.data['detail'], 'Some photos are not of this entry.')

        ok = self.post(f"entries/{entry['id']}/reorder-photos/", {'photo_ids': [p2['id'], p1['id']]})
        self.assertEqual(ok.status_code, 200)
        reloaded = self.get(f"entries/{entry['id']}/").data
        self.assertEqual([p['id'] for p in reloaded['photos']], [p2['id'], p1['id']])

        # Listing entries prefetches photos without N+1 queries (constant query count regardless of entry count)
        for i in range(4):
            extra = self.make_entry(title=f'Another {i}')
            self.upload(f"entries/{extra['id']}/photos/", image_file())
        with CaptureQueriesContext(connection) as queries:
            res = self.get('entries/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(queries), 4)  # knox token auth (2) + entries + prefetched photos

        # Deleting a photo removes its stored files; deleting the entry removes the remaining photo's files
        stored = {p.id: (p.file.name, p.thumb.name) for p in EntryPhoto.objects.all()}
        self.assertEqual(self.delete(f"entry-photos/{p1['id']}/").status_code, 204)
        for name in stored[p1['id']]:
            self.assertFalse(default_storage.exists(name))

        self.assertEqual(self.delete(f"entries/{entry['id']}/").status_code, 204)
        for name in stored[p2['id']]:
            self.assertFalse(default_storage.exists(name))
