import io

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from PIL import Image
from rest_framework.test import APIClient

from accounts.models import Token
from asset.models import AssetTransaction, AssetTransactionPhoto, AssetType, Portfolio

User = get_user_model()


def _png_bytes(color=(124, 58, 237)) -> bytes:
    buf = io.BytesIO()
    Image.new('RGB', (40, 40), color).save(buf, format='PNG')
    return buf.getvalue()


class AssetApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='owner@example.com', email='owner@example.com')
        self.other = User.objects.create_user(username='other@example.com', email='other@example.com')
        _, token = Token.objects.create(user=self.user)
        _, other_token = Token.objects.create(user=self.other)
        self.client = APIClient()
        self.client.credentials(HTTP_AUTHORIZATION=f'Token {token}')
        self.other_client = APIClient()
        self.other_client.credentials(HTTP_AUTHORIZATION=f'Token {other_token}')

    def _create_portfolio(self, name='Asset Bersama'):
        res = self.client.post('/api/asset/portfolios/', {'name': name}, format='json')
        self.assertEqual(res.status_code, 201)
        return res.json()

    def test_portfolio_seeds_default_types_and_isolates_users(self):
        portfolio = self._create_portfolio()
        data = self.client.get(f"/api/asset/portfolios/{portfolio['id']}/data/").json()
        self.assertEqual([t['name'] for t in data['by_type']], ['Asset', 'Emergency Money'])
        self.assertEqual(data['total'], '0.00')

        # Other user cannot see or modify this portfolio
        self.assertEqual(self.other_client.get(f"/api/asset/portfolios/{portfolio['id']}/data/").status_code, 404)
        self.assertEqual(self.other_client.get('/api/asset/portfolios/').json(), [])

    def test_asset_type_crud_reorder_and_delete_protection(self):
        portfolio = self._create_portfolio()
        pid = portfolio['id']

        # Create custom type
        res = self.client.post('/api/asset/types/', {'portfolio': pid, 'name': 'Retirement'}, format='json')
        self.assertEqual(res.status_code, 201)
        custom = res.json()

        # Duplicate case-insensitive refused
        dup = self.client.post('/api/asset/types/', {'portfolio': pid, 'name': 'retirement'}, format='json')
        self.assertEqual(dup.status_code, 400)

        # Reorder types
        types = self.client.get(f'/api/asset/types/?portfolio={pid}').json()
        reversed_ids = [t['id'] for t in reversed(types)]
        reordered = self.client.post(
            '/api/asset/types/reorder/',
            {'portfolio': pid, 'type_ids': reversed_ids},
            format='json',
        )
        self.assertEqual(reordered.status_code, 200)
        after = self.client.get(f'/api/asset/types/?portfolio={pid}').json()
        self.assertEqual([t['id'] for t in after], reversed_ids)

        # Add a transaction using custom type -> delete refused
        txn = self.client.post(
            '/api/asset/transactions/',
            {
                'portfolio': pid,
                'asset_type': custom['id'],
                'date': '2026-02-19',
                'description': 'DPLK',
                'amount': '1000000.00',
            },
            format='json',
        )
        self.assertEqual(txn.status_code, 201)
        refused = self.client.delete(f"/api/asset/types/{custom['id']}/")
        self.assertEqual(refused.status_code, 400)
        self.assertIn('used in 1 transaction', refused.json()['detail'])

        # Delete transaction -> now type can be deleted
        self.assertEqual(self.client.delete(f"/api/asset/transactions/{txn.json()['id']}/").status_code, 204)
        self.assertEqual(self.client.delete(f"/api/asset/types/{custom['id']}/").status_code, 204)

    def test_delete_portfolio_cascades_with_transactions(self):
        portfolio = self._create_portfolio('To Delete')
        pid = portfolio['id']
        asset_type_id = AssetType.objects.get(portfolio_id=pid, name='Asset').id
        created = self.client.post(
            '/api/asset/transactions/',
            {'portfolio': pid, 'asset_type': asset_type_id, 'description': 'cash', 'amount': '1000.00'},
            format='json',
        )
        self.assertEqual(created.status_code, 201)
        self.assertEqual(self.client.delete(f'/api/asset/portfolios/{pid}/').status_code, 204)
        self.assertFalse(Portfolio.objects.filter(id=pid).exists())

    def test_ref_prefix_auto_increment_and_existing_lot_reuse(self):
        portfolio = self._create_portfolio()
        pid = portfolio['id']
        asset_type_id = AssetType.objects.get(portfolio_id=pid, name='Asset').id

        # Auto-increment with lowercase prefix -> 5 zero-padded digits
        r1 = self.client.post(
            '/api/asset/transactions/',
            {
                'portfolio': pid,
                'asset_type': asset_type_id,
                'date': '2026-02-19',
                'description': 'emas semar batang',
                'amount': '27950000.00',
                'ref_prefix': 'gld',
                'marketplace': 'Semar Nusantara',
                'unit': '10',
                'unit_label': 'gr',
                'price_per_unit': '2795000.00',
            },
            format='json',
        )
        self.assertEqual(r1.status_code, 201)
        self.assertEqual(r1.json()['ref_code'], 'GLD00001')

        r2 = self.client.post(
            '/api/asset/transactions/',
            {
                'portfolio': pid,
                'asset_type': asset_type_id,
                'date': '2026-02-19',
                'description': 'emas semar batang',
                'amount': '8502000.00',
                'ref_prefix': 'GLD',
                'unit': '3',
                'unit_label': 'gr',
            },
            format='json',
        )
        self.assertEqual(r2.status_code, 201)
        self.assertEqual(r2.json()['ref_code'], 'GLD00002')

        # Sending both ref_prefix and ref_code is refused
        bad = self.client.post(
            '/api/asset/transactions/',
            {
                'portfolio': pid,
                'asset_type': asset_type_id,
                'description': 'emas semar batang',
                'amount': '1000.00',
                'ref_prefix': 'GLD',
                'ref_code': 'GLD00001',
            },
            format='json',
        )
        self.assertEqual(bad.status_code, 400)

        # Reusing existing lot code on withdrawal nets out lot GLD00002
        r3 = self.client.post(
            '/api/asset/transactions/',
            {
                'portfolio': pid,
                'asset_type': asset_type_id,
                'date': '2026-03-01',
                'description': 'emas semar batang',
                'amount': '-8502000.00',
                'ref_code': 'gld00002',
                'unit': '-3',
                'unit_label': 'gr',
            },
            format='json',
        )
        self.assertEqual(r3.status_code, 201)
        self.assertEqual(r3.json()['ref_code'], 'GLD00002')

        data = self.client.get(f'/api/asset/portfolios/{pid}/data/').json()
        self.assertEqual(data['total'], '27950000.00')
        holding = data['holdings'][0]
        self.assertEqual(holding['amount'], '27950000.00')
        self.assertEqual(holding['unit'], '10')
        self.assertEqual(holding['unit_label'], 'gr')

        suggestions = self.client.get(f'/api/asset/portfolios/{pid}/suggestions/').json()
        self.assertEqual(suggestions['prefixes'], [{'prefix': 'GLD', 'next_code': 'GLD00003'}])
        self.assertEqual([l['ref_code'] for l in suggestions['open_lots']], ['GLD00001'])

    def test_photos_upload_reorder_and_delete(self):
        portfolio = self._create_portfolio()
        pid = portfolio['id']
        asset_type_id = AssetType.objects.get(portfolio_id=pid, name='Asset').id
        txn_id = self.client.post(
            '/api/asset/transactions/',
            {'portfolio': pid, 'asset_type': asset_type_id, 'description': 'BTC', 'amount': '6660635.00'},
            format='json',
        ).json()['id']

        p1 = self.client.post(
            f'/api/asset/transactions/{txn_id}/photos/',
            {'file': SimpleUploadedFile('a.png', _png_bytes((255, 0, 0)), content_type='image/png')},
            format='multipart',
        )
        self.assertEqual(p1.status_code, 201)
        p2 = self.client.post(
            f'/api/asset/transactions/{txn_id}/photos/',
            {'file': SimpleUploadedFile('b.png', _png_bytes((0, 255, 0)), content_type='image/png')},
            format='multipart',
        )
        self.assertEqual(p2.status_code, 201)

        # Serve file and thumb
        self.assertEqual(self.client.get(f"/api/{p1.json()['file']}").status_code, 200)
        self.assertEqual(self.client.get(f"/api/{p1.json()['thumb']}").status_code, 200)
        self.assertEqual(self.other_client.get(f"/api/{p1.json()['file']}").status_code, 404)

        # Reorder
        re = self.client.post(
            f'/api/asset/transactions/{txn_id}/reorder-photos/',
            {'photo_ids': [p2.json()['id'], p1.json()['id']]},
            format='json',
        )
        self.assertEqual(re.status_code, 200)
        txn = self.client.get(f'/api/asset/transactions/{txn_id}/').json()
        self.assertEqual([p['id'] for p in txn['photos']], [p2.json()['id'], p1.json()['id']])

        # Delete photo
        self.assertEqual(self.client.delete(f"/api/asset/transaction-photos/{p1.json()['id']}/").status_code, 204)
        self.assertEqual(AssetTransactionPhoto.objects.filter(transaction_id=txn_id).count(), 1)

    def test_csv_import_asset_bersama_format_and_round_trip_export(self):
        portfolio = self._create_portfolio('Asset Bersama')
        pid = portfolio['id']

        csv_body = (
            'buy date,description,amount,type,ID,marketplace,unit,price/ unit,notes\n'
            '19 February 2026,cash,20000000,emergency money,EMG00001,,,,\n'
            '19 February 2026,emas semar batang,27950000,asset,GLD00001,Semar Nusantara,10 gr,2795000,\n'
            '20 February 2026,BTC,6660635,asset,CRP00001,triv,0.005804,1147593921,di rek triv\n'
            ',BTC,521000,asset,CRP00001,triv,,,di rek triv\n'
        )
        res = self.client.post(
            f'/api/asset/portfolios/{pid}/import_csv/',
            {'file': SimpleUploadedFile('assets.csv', csv_body.encode('utf-8'), content_type='text/csv')},
            format='multipart',
        )
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json()['count'], 4)

        data = self.client.get(f'/api/asset/portfolios/{pid}/data/').json()
        self.assertEqual(data['total'], '55131635.00')
        by_type = {t['name']: t['amount'] for t in data['by_type']}
        self.assertEqual(by_type['Asset'], '35131635.00')
        self.assertEqual(by_type['Emergency Money'], '20000000.00')
        self.assertNotIn('Holiday', by_type)

        # Export and re-import into a second portfolio -> identical total
        exported = self.client.get(f'/api/asset/portfolios/{pid}/export_csv/')
        self.assertEqual(exported.status_code, 200)

        p2 = self._create_portfolio('Clone')
        reimport = self.client.post(
            f"/api/asset/portfolios/{p2['id']}/import_csv/",
            {'file': SimpleUploadedFile('export.csv', exported.content, content_type='text/csv')},
            format='multipart',
        )
        self.assertEqual(reimport.status_code, 201)
        self.assertEqual(reimport.json()['count'], 4)
        p2_data = self.client.get(f"/api/asset/portfolios/{p2['id']}/data/").json()
        self.assertEqual(p2_data['total'], '55131635.00')

    def test_csv_import_all_or_nothing_errors(self):
        portfolio = self._create_portfolio()
        pid = portfolio['id']
        bad_csv = (
            'date,description,amount,type\n'
            '2026-02-19,cash,1000,Asset\n'
            'not-a-date,,0,Asset\n'
        )
        res = self.client.post(
            f'/api/asset/portfolios/{pid}/import_csv/',
            {'file': SimpleUploadedFile('bad.csv', bad_csv.encode('utf-8'), content_type='text/csv')},
            format='multipart',
        )
        self.assertEqual(res.status_code, 400)
        self.assertIn('Row 3:', res.json()['detail'])
        self.assertEqual(AssetTransaction.objects.filter(portfolio_id=pid).count(), 0)

    def test_portfolio_sharing_permissions_and_errors(self):
        portfolio = self._create_portfolio('Asset Bersama')
        pid = portfolio['id']

        # Unknown user -> 400 "User does not exist"
        res = self.client.post(f'/api/asset/portfolios/{pid}/share/', {'email': 'missing@example.com'}, format='json')
        self.assertEqual((res.status_code, res.json()['detail']), (400, 'User does not exist'))

        # Share with registered user
        res = self.client.post(f'/api/asset/portfolios/{pid}/share/', {'email': 'other@example.com'}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual([u['email'] for u in res.json()['shared_with']], ['other@example.com'])

        # Shared user sees portfolio (is_owner=False) and can add types & transactions
        listed = self.other_client.get('/api/asset/portfolios/').json()
        self.assertEqual(len(listed), 1)
        self.assertEqual((listed[0]['id'], listed[0]['is_owner']), (pid, False))
        type_id = AssetType.objects.get(portfolio_id=pid, name='Asset').id
        txn_res = self.other_client.post(
            '/api/asset/transactions/',
            {'portfolio': pid, 'asset_type': type_id, 'description': 'Gold', 'amount': '5000000.00'},
            format='json',
        )
        self.assertEqual(txn_res.status_code, 201)

        # Shared user cannot rename, delete, or manage sharing
        self.assertEqual(self.other_client.patch(f'/api/asset/portfolios/{pid}/', {'name': 'X'}, format='json').status_code, 403)
        self.assertEqual(self.other_client.delete(f'/api/asset/portfolios/{pid}/').status_code, 403)
        self.assertEqual(self.other_client.post(f'/api/asset/portfolios/{pid}/share/', {'email': 'owner@example.com'}, format='json').status_code, 403)

        # Unshare removes access
        res = self.client.post(f'/api/asset/portfolios/{pid}/unshare/', {'email': 'other@example.com'}, format='json')
        self.assertEqual((res.status_code, res.json()['shared_with']), (200, []))
        self.assertEqual(self.other_client.get(f'/api/asset/portfolios/{pid}/data/').status_code, 404)
