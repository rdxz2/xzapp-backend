import io
import json
import re
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import requests
from django.contrib.auth.models import User
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError, connection, transaction
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from PIL import Image
from rest_framework.test import APIClient
from storages.backends.gcloud import GoogleCloudStorage

from accounts.models import Token
from xzapp.files import file_response
from .models import Item, ItemPhoto, Space, Store, Trip, TripItem, TripItemPhoto, TripPhoto, Unit, UnitCode
from xzapp.places import google_session

API = '/api/grocery/'


def token_client(email='owner@example.com') -> APIClient:
    """API client of a (new) user, authenticated with a knox token like the app."""
    user = User.objects.create(username=email, email=email)
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f'Token {Token.objects.create(user)[1]}')
    client.user = user
    return client


def image_file(image_format='PNG', name='photo.png', size=(4, 4), **save_options) -> SimpleUploadedFile:
    """A real image made with Pillow, in memory (small by default)."""
    buffer = io.BytesIO()
    Image.new('RGB', size, 'red').save(buffer, image_format, **save_options)
    return SimpleUploadedFile(name, buffer.getvalue())


def stored_image_size(name: str) -> tuple[int, int]:
    with default_storage.open(name) as file, Image.open(file) as image:
        return image.size


class GroceryTestCase(TestCase):
    def setUp(self):
        self.client = token_client()
        self.space = Space.objects.create(user=self.client.user, name='Home')

    def get(self, path, client=None):
        return (client or self.client).get(API + path)

    def post(self, path, data=None, client=None):
        return (client or self.client).post(API + path, data or {}, format='json')

    def patch(self, path, data, client=None):
        return (client or self.client).patch(API + path, data, format='json')

    def delete(self, path, client=None):
        return (client or self.client).delete(API + path)

    def upload(self, path, file, client=None, **fields):
        return (client or self.client).post(API + path, {'file': file, **fields}, format='multipart')

    def make_trip(self, date='2026-12-01', client=None, space_id=None, **extra):
        if space_id is None and client is None:
            space_id = self.space.id
        res = self.post('trips/', {'space': space_id, 'date': date, **extra}, client=client)
        self.assertEqual(res.status_code, 201, res.data)
        return res.data

    def add_row(self, trip_id, item_name, quantity='1', unit='pcs', client=None, **extra):
        return self.post(
            'trip-items/', {'trip': trip_id, 'item_name': item_name, 'quantity': quantity, 'unit': unit, **extra},
            client=client,
        )

    def row(self, trip_id, item_name, quantity='1', unit='pcs', **extra):
        res = self.add_row(trip_id, item_name, quantity, unit, **extra)
        self.assertEqual(res.status_code, 201, res.data)
        return res.data

    def done_trip(self, date, rows, store_name=''):
        """A finished trip with checked rows: (item_name, quantity, unit, unit_price)."""
        trip_id = self.make_trip(date, store_name=store_name)['id']
        for item_name, quantity, unit, unit_price in rows:
            self.row(trip_id, item_name, quantity, unit, unit_price=unit_price, checked=True)
        self.assertEqual(self.post(f'trips/{trip_id}/start/').status_code, 200)
        res = self.post(f'trips/{trip_id}/finish/')
        self.assertEqual(res.status_code, 200, res.data)
        return trip_id


class UnitTests(GroceryTestCase):
    def test_every_unit_code_is_a_unit_row(self):
        # Drift guard: the seed migration (or the admin) must provide every unit the code refers to
        self.assertEqual(set(UnitCode.values) - set(Unit.objects.values_list('code', flat=True)), set())

    def test_units_in_display_order(self):
        res = self.get('units/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual([u['code'] for u in res.data], ['pcs', 'kg', 'g', 'L', 'ml'])
        self.assertEqual(res.data[1], {'code': 'kg', 'name': 'Kilogram'})


class ItemAndStoreTests(GroceryTestCase):
    def test_item_name_is_normalized_and_reused(self):
        trip_id = self.make_trip()['id']
        row = self.row(trip_id, '  Telur   Ayam ')
        item = Item.objects.get()
        self.assertEqual((item.display_name, item.name, item.space), ('Telur Ayam', 'telur ayam', self.space))
        self.assertEqual(row['item'], {'id': item.id, 'display_name': 'Telur Ayam'})

        # Another spelling finds the same item and keeps its stored display name
        other_trip = self.make_trip('2026-12-02')['id']
        self.assertEqual(self.row(other_trip, 'TELUR ayam')['item']['id'], item.id)
        self.assertEqual(Item.objects.count(), 1)
        self.assertEqual(self.get(f'items/{item.id}/').data['display_name'], 'Telur Ayam')

        # Blank names are refused
        self.assertEqual(self.add_row(trip_id, '   ').status_code, 400)

    def test_item_list_search_and_rename(self):
        trip_id = self.make_trip()['id']
        self.row(trip_id, 'Telur Ayam')
        milk_id = self.row(trip_id, 'Milk')['item']['id']
        res = self.get('items/')
        self.assertEqual([i['display_name'] for i in res.data], ['Milk', 'Telur Ayam'])
        self.assertEqual(
            set(res.data[0]),
            {'id', 'space', 'name', 'display_name', 'last', 'photo', 'purchase_count', 'created_at', 'updated_at'},
        )
        self.assertEqual(res.data[0]['purchase_count'], 0)
        self.assertEqual([i['name'] for i in self.get('items/?q=TELUR%20%20AY').data], ['telur ayam'])

        res = self.patch(f'items/{milk_id}/', {'display_name': ' telur  AYAM '})
        self.assertEqual((res.status_code, res.data['detail']), (400, '"Telur Ayam" already exists.'))
        res = self.patch(f'items/{milk_id}/', {'display_name': ' Fresh   Milk '})
        self.assertEqual((res.status_code, res.data['display_name'], res.data['name']), (200, 'Fresh Milk', 'fresh milk'))
        # A new case of its own name is fine
        res = self.patch(f'items/{milk_id}/', {'display_name': 'FRESH milk'})
        self.assertEqual((res.status_code, res.data['display_name']), (200, 'FRESH milk'))
        self.assertEqual(self.post('items/', {'display_name': 'x'}).status_code, 405)

    def test_item_delete_is_refused_while_used(self):
        trip_id = self.make_trip()['id']
        row = self.row(trip_id, 'Telur')
        self.row(self.make_trip('2026-12-02')['id'], 'telur')
        item_id = row['item']['id']
        res = self.delete(f'items/{item_id}/')
        self.assertEqual((res.status_code, res.data['detail']), (400, 'Telur is used in 2 trips.'))
        self.delete(f'trips/{trip_id}/')
        self.assertEqual(self.delete(f'items/{item_id}/').data['detail'], 'Telur is used in 1 trip.')
        TripItem.objects.all().delete()
        self.assertEqual(self.delete(f'items/{item_id}/').status_code, 204)
        self.assertFalse(Item.objects.exists())

    def test_store_find_or_create_rename_and_delete(self):
        res = self.post('stores/', {'space': self.space.id, 'display_name': ' Superindo   Kemang '})
        self.assertEqual((res.status_code, res.data['display_name'], res.data['name']), (201, 'Superindo Kemang', 'superindo kemang'))
        store_id = res.data['id']
        res = self.post('stores/', {'space': self.space.id, 'display_name': 'SUPERINDO kemang'})
        self.assertEqual((res.status_code, res.data['id'], res.data['display_name']), (200, store_id, 'Superindo Kemang'))
        self.assertEqual(self.post('stores/', {'space': self.space.id, 'display_name': ' '}).status_code, 400)

        # A trip's store_name finds the same store; empty = no store
        trip = self.make_trip(store_name='superindo  KEMANG')
        self.assertEqual(trip['store'], {'id': store_id, 'display_name': 'Superindo Kemang', 'google_place_id': ''})
        second = self.make_trip(store_name='Superindo Kemang')
        self.assertEqual(self.make_trip(store_name='')['store'], None)
        res = self.patch(f"trips/{trip['id']}/", {'store_name': 'Hero'})
        self.assertEqual(res.data['store']['display_name'], 'Hero')
        self.assertEqual(Store.objects.count(), 2)

        self.post('stores/', {'space': self.space.id, 'display_name': 'Lotte'})
        self.assertEqual([s['display_name'] for s in self.get('stores/').data], ['Hero', 'Lotte', 'Superindo Kemang'])
        self.assertEqual([s['display_name'] for s in self.get('stores/?q=lot').data], ['Lotte'])
        res = self.patch(f'stores/{store_id}/', {'display_name': 'hero'})
        self.assertEqual((res.status_code, res.data['detail']), (400, '"Hero" already exists.'))

        res = self.delete(f'stores/{store_id}/')
        self.assertEqual((res.status_code, res.data['detail']), (400, 'Superindo Kemang is used in 1 trip.'))
        self.delete(f"trips/{second['id']}/")
        self.assertEqual(self.delete(f'stores/{store_id}/').status_code, 204)


class StoreLinkingTests(GroceryTestCase):
    """A store linked to a Google Maps place (trip `store_name` + `google_place_id`, `POST stores/`)."""

    def test_new_store_with_a_place(self):
        trip = self.make_trip(store_name=' Superindo  Kemang ', google_place_id='P1')
        store = Store.objects.get()
        self.assertEqual(trip['store'], {'id': store.id, 'display_name': 'Superindo Kemang', 'google_place_id': 'P1'})
        self.assertEqual(store.google_place_id, 'P1')

    def test_a_linked_store_is_found_by_its_place_and_keeps_its_name(self):
        store_id = self.make_trip(store_name='Superindo Kemang', google_place_id='P1')['store']['id']
        trip = self.make_trip('2026-12-02', store_name='Superindo', google_place_id='P1')
        self.assertEqual(trip['store'], {'id': store_id, 'display_name': 'Superindo Kemang', 'google_place_id': 'P1'})
        self.assertEqual(Store.objects.count(), 1)

    def test_the_store_found_by_name_gets_the_place(self):
        store_id = self.post('stores/', {'space': self.space.id, 'display_name': 'Hero'}).data['id']
        trip = self.make_trip(store_name='hero', google_place_id='P2')
        self.assertEqual(trip['store'], {'id': store_id, 'display_name': 'Hero', 'google_place_id': 'P2'})

        # Its name with another place is refused; without a place the name finds it as before
        res = self.post('trips/', {'space': self.space.id, 'date': '2026-12-02', 'store_name': 'HERO', 'google_place_id': 'P3'})
        self.assertEqual((res.status_code, res.data['detail']), (400, '"Hero" is already another place: change the name.'))
        self.assertEqual(self.make_trip('2026-12-03', store_name='hero')['store']['google_place_id'], 'P2')
        self.assertEqual((Store.objects.count(), Trip.objects.count()), (1, 2))

    def test_a_place_needs_a_store_name(self):
        for data in ({'google_place_id': 'P1'}, {'store_name': ' ', 'google_place_id': 'P1'}):
            res = self.post('trips/', {'space': self.space.id, 'date': '2026-12-01', **data})
            self.assertEqual((res.status_code, res.data['detail']), (400, 'A store name is required with a Google Maps place.'))
        trip_id = self.make_trip(store_name='Hero')['id']
        res = self.patch(f'trips/{trip_id}/', {'google_place_id': 'P1'})
        self.assertEqual((res.status_code, res.data['detail']), (400, 'A store name is required with a Google Maps place.'))
        self.assertEqual((Trip.objects.count(), Store.objects.get().google_place_id), (1, ''))

    def test_patch_trip_with_a_place(self):
        trip_id = self.make_trip(store_name='Hero')['id']
        res = self.patch(f'trips/{trip_id}/', {'store_name': 'Lotte Mart', 'google_place_id': 'P4'})
        store = res.data['store']
        self.assertEqual((store['display_name'], store['google_place_id']), ('Lotte Mart', 'P4'))
        # Other fields (and an empty place id alone) leave the store; an empty store_name removes it
        self.assertEqual(self.patch(f'trips/{trip_id}/', {'note': 'x', 'google_place_id': ''}).data['store'], store)
        self.assertEqual(self.patch(f'trips/{trip_id}/', {'store_name': ''}).data['store'], None)

    def test_post_stores_with_a_place(self):
        res = self.post('stores/', {'space': self.space.id, 'display_name': 'Superindo Kemang', 'google_place_id': 'P1'})
        self.assertEqual((res.status_code, res.data['google_place_id']), (201, 'P1'))
        self.assertEqual(set(res.data), {'id', 'space', 'name', 'display_name', 'google_place_id', 'created_at', 'updated_at'})
        store_id = res.data['id']
        res = self.post('stores/', {'space': self.space.id, 'display_name': 'Superindo', 'google_place_id': 'P1'})
        self.assertEqual((res.status_code, res.data['id'], res.data['display_name']), (200, store_id, 'Superindo Kemang'))

        hero = self.post('stores/', {'space': self.space.id, 'display_name': 'Hero'}).data
        self.assertEqual(hero['google_place_id'], '')
        res = self.post('stores/', {'space': self.space.id, 'display_name': 'hero', 'google_place_id': 'P2'})
        self.assertEqual((res.status_code, res.data['id'], res.data['google_place_id']), (200, hero['id'], 'P2'))
        res = self.post('stores/', {'space': self.space.id, 'display_name': 'Hero', 'google_place_id': 'P3'})
        self.assertEqual((res.status_code, res.data['detail']), (400, '"Hero" is already another place: change the name.'))

        # A rename keeps the link, which PATCH does not change
        res = self.patch(f'stores/{store_id}/', {'display_name': 'Superindo Raya', 'google_place_id': 'P9'})
        self.assertEqual((res.status_code, res.data['display_name'], res.data['google_place_id']), (200, 'Superindo Raya', 'P1'))

    def test_a_place_is_linked_once_per_space(self):
        mine = self.post('stores/', {'space': self.space.id, 'display_name': 'Hero', 'google_place_id': 'P1'}).data
        other = token_client('other@example.com')
        other_space = Space.objects.create(user=other.user, name='Other')
        theirs = self.post(
            'stores/', {'space': other_space.id, 'display_name': 'Hero', 'google_place_id': 'P1'}, client=other
        )
        self.assertEqual(theirs.status_code, 201)
        self.assertNotEqual(theirs.data['id'], mine['id'])

        # The database refuses a second store of the space on the same place; unlinked stores are not limited
        Store.objects.bulk_create([
            Store(space=self.space, name='lotte', display_name='Lotte'),
            Store(space=self.space, name='alfa', display_name='Alfa'),
        ])
        with self.assertRaises(IntegrityError), transaction.atomic():
            Store.objects.create(space=self.space, display_name='Hero Kemang', google_place_id='P1')


def google_response(status_code=200, body=None, text=None) -> requests.Response:
    """A real requests Response from Google with this status and JSON body (or raw text)."""
    response = requests.Response()
    response.status_code = status_code
    response._content = (json.dumps(body or {}) if text is None else text).encode()
    return response


class PlaceSearchTests(GroceryTestCase):
    """`GET places/`, with Google's HTTP call mocked: tests never reach the network."""

    def search(self, query, response=google_response(body={'suggestions': []})):
        """GET places/ with this query; returns (API response, the mocked Google `post`)."""
        session = MagicMock()
        session.post.return_value = response
        with patch('xzapp.places.google_session', return_value=session):
            res = self.client.get(API + 'places/', query)
        return res, session.post

    def test_request_body(self):
        res, post = self.search({'q': 'superindo', 'session': 'tok-1'})
        self.assertEqual((res.status_code, res.data), (200, []))
        post.assert_called_once_with(
            'https://places.googleapis.com/v1/places:autocomplete',
            json={
                'input': 'superindo',
                'includedPrimaryTypes': ['grocery_store', 'supermarket', 'convenience_store', 'market', 'hypermarket'],
                'includedRegionCodes': ['id'],
                'sessionToken': 'tok-1',
            },
            timeout=10,
        )
        # No session token without a session
        _, post = self.search({'q': 'superindo'})
        self.assertNotIn('sessionToken', post.call_args.kwargs['json'])

    def test_location_adds_bias_and_origin(self):
        _, post = self.search({'q': 'hero', 'session': 'tok-1', 'lat': '-6.26', 'lng': '106.81'})
        body = post.call_args.kwargs['json']
        point = {'latitude': -6.26, 'longitude': 106.81}
        self.assertEqual(body['locationBias'], {'circle': {'center': point, 'radius': 10000.0}})
        self.assertEqual(body['origin'], point)

    def test_suggestions_are_mapped_to_places(self):
        body = {'suggestions': [
            {'placePrediction': {
                'placeId': 'P1', 'distanceMeters': 850, 'text': {'text': 'Superindo Kemang, Jakarta'},
                'structuredFormat': {'mainText': {'text': 'Superindo Kemang'}, 'secondaryText': {'text': 'Jakarta'}},
            }},
            {'queryPrediction': {'text': {'text': 'superindo near me'}}},
            {'placePrediction': {'placeId': 'P2', 'structuredFormat': {'mainText': {'text': 'Pasar Santa'}}}},
        ]}
        res, _ = self.search({'q': 'super', 'lat': '-6.26', 'lng': '106.81'}, google_response(body=body))
        self.assertEqual(res.data, [
            {'place_id': 'P1', 'name': 'Superindo Kemang', 'address': 'Jakarta', 'distance_meters': 850},
            {'place_id': 'P2', 'name': 'Pasar Santa', 'address': '', 'distance_meters': None},
        ])
        self.assertFalse(Store.objects.exists())  # nothing is stored

    def test_blank_q_does_not_call_google(self):
        for query in ({}, {'q': ''}, {'q': '   ', 'session': 'tok-1'}):
            res, post = self.search(query)
            self.assertEqual((res.status_code, res.data), (200, []), query)
            post.assert_not_called()

    def test_google_error_is_a_400_with_its_reason(self):
        error = {'error': {'code': 403, 'message': 'Places API (New) has not been used in project 123.', 'status': 'PERMISSION_DENIED'}}
        res, _ = self.search({'q': 'hero'}, google_response(403, error))
        self.assertEqual(
            (res.status_code, res.data['detail']), (400, 'Google Maps search failed: Places API (New) has not been used in project 123.')
        )
        res, _ = self.search({'q': 'hero'}, google_response(502, text='<html>Bad Gateway</html>'))
        self.assertEqual((res.status_code, res.data['detail']), (400, 'Google Maps search failed: HTTP 502'))

    def test_no_answer_from_google_is_a_400(self):
        session = MagicMock()
        session.post.side_effect = requests.Timeout()
        with patch('xzapp.places.google_session', return_value=session):
            res = self.client.get(API + 'places/', {'q': 'hero'})
        self.assertEqual(
            (res.status_code, res.data['detail']), (400, 'Google Maps search failed: no answer from Google, try again.')
        )

    def test_bad_location_is_refused(self):
        for query, field in (({'lat': 'abc', 'lng': '106.8'}, 'lat'), ({'lat': '-6.2', 'lng': '181'}, 'lng')):
            res, post = self.search({'q': 'hero', **query})
            self.assertEqual(res.status_code, 400, query)
            self.assertIn(field, res.data)
            post.assert_not_called()
        res, _ = self.search({'q': 'hero', 'lat': '-6.2'})
        self.assertEqual((res.status_code, res.data['detail']), (400, 'Send both lat and lng, or neither.'))

    def test_the_google_session_uses_adc_and_is_created_once(self):
        google_session.cache_clear()
        self.addCleanup(google_session.cache_clear)
        with (
            patch('google.auth.default', return_value=('credentials', 'quota-project')) as default,
            patch('xzapp.places.AuthorizedSession') as session_class,
        ):
            self.assertIs(google_session(), google_session())
        default.assert_called_once_with(scopes=['https://www.googleapis.com/auth/cloud-platform'])
        session_class.assert_called_once_with('credentials')


class RowTests(GroceryTestCase):
    def setUp(self):
        super().setUp()
        self.trip_id = self.make_trip()['id']

    def assert_refused(self, res, message):
        self.assertEqual(res.status_code, 400, res.data)
        self.assertEqual(res.data['detail'], message)

    def test_row_validation_messages(self):
        self.assert_refused(self.add_row(self.trip_id, 'Telur', '0'), 'Quantity must be more than 0.')
        self.assert_refused(self.add_row(self.trip_id, 'Telur', '-1'), 'Quantity must be more than 0.')
        self.assert_refused(self.add_row(self.trip_id, 'Telur', unit_price='-1'), 'Price cannot be negative.')
        self.assert_refused(self.add_row(self.trip_id, 'Telur', discount='-1'), 'Discount cannot be negative.')
        self.assert_refused(
            self.add_row(self.trip_id, 'Telur', '2', unit_price='10', discount='20.01'),
            'Discount cannot be more than the row amount.',
        )
        self.assertFalse(Item.objects.exists())  # a refused row creates no master item
        res = self.add_row(self.trip_id, 'Telur', '1.0005')
        self.assertEqual(res.status_code, 400)
        self.assertIn('quantity', res.data)
        self.assertEqual(self.add_row(self.trip_id, 'Telur', unit='box').status_code, 400)

        row = self.row(self.trip_id, 'Telur', '2', unit_price='10', discount='20')
        self.assertEqual(row['total'], '0.00')
        self.assert_refused(self.add_row(self.trip_id, ' telur '), 'Telur is already in this trip.')

        # Every update is checked against the row's other values
        path = f"trip-items/{row['id']}/"
        self.assert_refused(self.patch(path, {'quantity': '0'}), 'Quantity must be more than 0.')
        self.assert_refused(self.patch(path, {'quantity': '1'}), 'Discount cannot be more than the row amount.')
        self.assert_refused(self.patch(path, {'unit_price': '-5'}), 'Price cannot be negative.')
        self.assert_refused(
            self.patch(path, {'item_name': 'Milk'}), 'The item of a row cannot change: remove the row and add the other item.'
        )
        res = self.patch(path, {'quantity': '3', 'unit': 'kg'})
        self.assertEqual((res.status_code, res.data['quantity'], res.data['unit'], res.data['total']), (200, '3.000', 'kg', '10.00'))

    def test_total_is_rounded_half_up_minus_discount(self):
        row = self.row(self.trip_id, 'Telur', '0.652', 'kg', unit_price='32500')
        self.assertEqual((row['quantity'], row['unit_price'], row['discount'], row['total']), ('0.652', '32500.00', '0.00', '21190.00'))
        self.assertEqual(self.row(self.trip_id, 'Salt', '0.005', 'kg', unit_price='1')['total'], '0.01')
        self.assertEqual(self.row(self.trip_id, 'Rice', 3, 'kg', unit_price=1000.5, discount='0.5')['total'], '3001.00')
        unpriced = self.row(self.trip_id, 'Milk', '2', discount='5')
        self.assertEqual((unpriced['unit_price'], unpriced['total']), (None, None))
        res = self.patch(f"trip-items/{unpriced['id']}/", {'unit_price': '7.5'})
        self.assertEqual(res.data['total'], '10.00')
        res = self.patch(f"trip-items/{unpriced['id']}/", {'unit_price': None})
        self.assertEqual(res.data['total'], None)

    def test_new_rows_go_last(self):
        positions = [self.row(self.trip_id, name)['position'] for name in ('A', 'B', 'C')]
        self.assertEqual(positions, [0, 1, 2])
        TripItem.objects.filter(position=2).update(position=7)
        self.assertEqual(self.row(self.trip_id, 'D')['position'], 8)

    def test_a_checked_row_requires_a_price(self):
        self.assert_refused(self.add_row(self.trip_id, 'Milk', checked=True), 'Enter a price to check this item.')
        milk = self.row(self.trip_id, 'Milk')
        self.assertFalse(milk['checked'])
        path = f"trip-items/{milk['id']}/"
        self.assert_refused(self.patch(path, {'checked': True}), 'Enter a price to check this item.')
        res = self.patch(path, {'unit_price': '15000', 'checked': True})
        self.assertEqual((res.status_code, res.data['checked']), (200, True))
        self.assert_refused(self.patch(path, {'unit_price': None}), 'Enter a price to check this item.')
        self.assertEqual(self.patch(path, {'quantity': '2'}).data['total'], '30000.00')
        # Unchecking keeps the price; a finished trip may hold unchecked and unpriced rows
        res = self.patch(path, {'checked': False})
        self.assertEqual((res.data['checked'], res.data['unit_price']), (False, '15000.00'))
        trip_id = self.done_trip('2026-11-01', [('Telur', '1', 'kg', '30000')])
        self.assertEqual(self.add_row(trip_id, 'Bread').status_code, 201)

    def test_delete_row(self):
        row = self.row(self.trip_id, 'Telur')
        self.assertEqual(self.delete(f"trip-items/{row['id']}/").status_code, 204)
        self.assertFalse(TripItem.objects.exists())


class TripTests(GroceryTestCase):
    def test_create_and_totals(self):
        trip = self.make_trip('2026-12-01', store_name=' Superindo ', note='weekly')
        self.assertEqual(
            {k: v for k, v in trip.items() if k not in ('id', 'store', 'created_at', 'updated_at')},
            {
                'space': self.space.id, 'status': 'planned', 'date': '2026-12-01', 'note': 'weekly', 'tax': '0.00',
                'discount': '0.00', 'started_at': None, 'finished_at': None, 'row_count': 0, 'checked_count': 0,
                'subtotal': '0.00', 'grand_total': '0.00', 'estimated_total': '0.00', 'estimated_rows': 0, 'rows': [],
                'photos': [],
            },
        )
        trip_id = trip['id']
        # Only checked rows count in the subtotal
        self.row(trip_id, 'Telur', '1.5', 'kg', unit_price='32000', checked=True)
        self.row(trip_id, 'Milk', '2', unit_price='15000', discount='1000', checked=True)
        self.row(trip_id, 'Rice', '1', unit_price='99000')
        self.row(trip_id, 'Bread')
        res = self.patch(f'trips/{trip_id}/', {'tax': '1100', 'discount': 500.5})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(
            (res.data['row_count'], res.data['checked_count'], res.data['subtotal'], res.data['tax'],
             res.data['discount'], res.data['grand_total']),
            (4, 2, '77000.00', '1100.00', '500.50', '77599.50'),
        )
        # The grand total may go negative
        res = self.patch(f'trips/{trip_id}/', {'discount': '100000'})
        self.assertEqual(res.data['grand_total'], '-21900.00')
        listed = self.get('trips/').data[0]
        self.assertNotIn('rows', listed)
        self.assertEqual(
            (listed['row_count'], listed['checked_count'], listed['subtotal'], listed['grand_total']),
            (4, 2, '77000.00', '-21900.00'),
        )

        res = self.patch(f'trips/{trip_id}/', {'tax': '-1'})
        self.assertEqual((res.status_code, res.data['detail']), (400, 'Tax cannot be negative.'))
        res = self.patch(f'trips/{trip_id}/', {'discount': '-0.01'})
        self.assertEqual((res.status_code, res.data['detail']), (400, 'Discount cannot be negative.'))
        self.assertEqual(self.post('trips/', {'store_name': 'x'}).status_code, 400)  # date is required

    def test_list_newest_first_and_status_filter(self):
        old = self.make_trip('2026-11-01')['id']
        new = self.make_trip('2026-12-01')['id']
        self.post(f'trips/{old}/start/')
        self.assertEqual([t['id'] for t in self.get('trips/').data], [new, old])
        self.assertEqual([t['id'] for t in self.get('trips/?status=running').data], [old])
        self.assertEqual([t['id'] for t in self.get('trips/?status=planned').data], [new])

    def test_start_and_finish(self):
        trip_id = self.make_trip()['id']
        res = self.post(f'trips/{trip_id}/finish/')
        self.assertEqual((res.status_code, res.data['detail']), (400, 'Only a running trip can finish.'))
        res = self.post(f'trips/{trip_id}/start/')
        self.assertEqual((res.status_code, res.data['status']), (200, 'running'))
        self.assertIsNotNone(res.data['started_at'])
        res = self.post(f'trips/{trip_id}/start/')
        self.assertEqual((res.status_code, res.data['detail']), (400, 'Only a planned trip can start.'))

        # Finishing checks nothing: unchecked (also unpriced) rows stay as not bought
        self.row(trip_id, 'Milk')
        self.row(trip_id, 'Eggs', unit_price='2500')
        self.row(trip_id, 'Bread', unit_price='12000', checked=True)
        res = self.post(f'trips/{trip_id}/finish/')
        self.assertEqual((res.status_code, res.data['status']), (200, 'done'))
        self.assertIsNotNone(res.data['finished_at'])
        self.assertEqual((res.data['row_count'], res.data['checked_count'], res.data['subtotal']), (3, 1, '12000.00'))
        self.assertEqual(self.post(f'trips/{trip_id}/finish/').data['detail'], 'Only a running trip can finish.')

        # A done trip stays editable
        res = self.patch(f'trips/{trip_id}/', {'note': 'fixed', 'tax': '500'})
        self.assertEqual((res.status_code, res.data['note'], res.data['grand_total']), (200, 'fixed', '12500.00'))

        # An empty run finishes too
        empty = self.make_trip()['id']
        self.post(f'trips/{empty}/start/')
        self.assertEqual(self.post(f'trips/{empty}/finish/').status_code, 200)

    def test_copy(self):
        trip_id = self.done_trip('2026-11-01', [('Telur', '1.5', 'kg', '30000'), ('Milk', '2', 'L', '15000')], 'Hero')
        self.patch(f'trips/{trip_id}/', {'note': 'weekly', 'tax': '100'})
        TripItem.objects.filter(trip_id=trip_id, item__name='milk').update(discount=1000)
        row_id = TripItem.objects.get(trip_id=trip_id, item__name='milk').id
        self.upload(f'trip-items/{row_id}/photos/', image_file())
        self.upload(f'trips/{trip_id}/photos/', image_file())

        res = self.post(f'trips/{trip_id}/copy/', {'date': '2026-12-08'})
        self.assertEqual(res.status_code, 201, res.data)
        copy = res.data
        self.assertNotEqual(copy['id'], trip_id)
        self.assertEqual(
            (copy['status'], copy['date'], copy['store']['display_name'], copy['note'], copy['tax'], copy['photos']),
            ('planned', '2026-12-08', 'Hero', 'weekly', '0.00', []),
        )
        self.assertEqual(
            [(r['item']['display_name'], r['unit'], r['quantity'], r['position'], r['unit_price'], r['discount'],
              r['checked'], r['total'], r['photos']) for r in copy['rows']],
            [('Telur', 'kg', '1.500', 0, None, '0.00', False, None, []),
             ('Milk', 'L', '2.000', 1, None, '0.00', False, None, [])],
        )
        self.assertEqual(self.post(f'trips/{trip_id}/copy/', {}).status_code, 400)

    def test_reorder(self):
        trip_id = self.make_trip()['id']
        a, b, c = (self.row(trip_id, name)['id'] for name in ('A', 'B', 'C'))
        res = self.post(f'trips/{trip_id}/reorder/', {'row_ids': [c, a, b]})
        self.assertEqual((res.status_code, res.data), (200, {'success': True}))
        rows = self.get(f'trips/{trip_id}/').data['rows']
        self.assertEqual([(r['id'], r['position']) for r in rows], [(c, 0), (a, 1), (b, 2)])

        other_row = self.row(self.make_trip()['id'], 'D')['id']
        res = self.post(f'trips/{trip_id}/reorder/', {'row_ids': [a, other_row]})
        self.assertEqual((res.status_code, res.data['detail']), (400, 'Some rows are not in this trip.'))

    def test_delete_trip_takes_rows_and_photos(self):
        trip_id = self.make_trip()['id']
        row_id = self.row(trip_id, 'Telur')['id']
        row_photo = self.upload(f'trip-items/{row_id}/photos/', image_file()).data['id']
        trip_photo = self.upload(f'trips/{trip_id}/photos/', image_file()).data['id']
        names = [TripItemPhoto.objects.get(pk=row_photo).file.name, TripPhoto.objects.get(pk=trip_photo).file.name]
        self.assertEqual(self.delete(f'trips/{trip_id}/').status_code, 204)
        self.assertFalse(TripItem.objects.exists() or TripPhoto.objects.exists() or TripItemPhoto.objects.exists())
        self.assertFalse(any(default_storage.exists(name) for name in names))
        self.assertTrue(Item.objects.exists())  # master items stay


class LastPurchaseTests(GroceryTestCase):
    def setUp(self):
        super().setUp()
        self.first = self.done_trip('2026-11-01', [('Telur', '1', 'kg', '30000'), ('Milk', '1', 'L', '14000')])
        self.second = self.done_trip('2026-11-15', [('Telur', '2', 'kg', '32000'), ('Milk', '1000', 'ml', '15')], 'Hero')
        # Prices of unfinished trips are not purchases
        self.planned = self.make_trip('2026-11-20')['id']
        self.row(self.planned, 'Telur', '1', 'kg', unit_price='99999', checked=True)
        # Neither are unchecked rows of a finished trip (not bought)
        self.not_bought = self.done_trip('2026-11-25', [])
        self.row(self.not_bought, 'Telur', '1', 'kg', unit_price='88888')

    def test_item_last_is_its_latest_finished_purchase(self):
        telur = next(i for i in self.get('items/').data if i['display_name'] == 'Telur')
        self.assertEqual(telur['purchase_count'], 2)
        self.assertEqual(telur['last'], {
            'trip': self.second, 'price_record': None, 'date': '2026-11-15', 'store': 'Hero', 'quantity': '2.000',
            'unit': 'kg', 'unit_price': '32000.00', 'discount': '0.00', 'total': '64000.00', 'note': '',
        })
        self.assertEqual(self.get(f"items/{telur['id']}/").data['purchase_count'], 2)

    def test_same_date_orders_by_finish_time_then_row_id(self):
        later = self.done_trip('2026-11-15', [('Telur', '3', 'kg', '33000')])
        telur = Item.objects.get(name='telur')
        self.assertEqual(self.get(f'items/{telur.id}/').data['last']['trip'], later)
        # Same finish time: the newer row wins
        Trip.objects.filter(pk__in=[self.second, later]).update(finished_at=Trip.objects.get(pk=later).finished_at)
        self.assertEqual(self.get(f'items/{telur.id}/').data['last']['trip'], later)
        Trip.objects.filter(pk=self.second).update(finished_at=Trip.objects.get(pk=later).finished_at.replace(year=2027))
        self.assertEqual(self.get(f'items/{telur.id}/').data['last']['trip'], self.second)

    def test_row_last_leaves_out_its_own_trip(self):
        rows = self.get(f'trips/{self.second}/').data['rows']
        self.assertEqual([r['last']['trip'] for r in rows], [self.first, self.first])
        # Any other finished trip counts, also a later one
        first_rows = self.get(f'trips/{self.first}/').data['rows']
        self.assertEqual([r['last']['trip'] for r in first_rows], [self.second, self.second])
        only = self.done_trip('2026-10-01', [('Rice', '5', 'kg', '14000')])
        self.assertEqual(self.get(f'trips/{only}/').data['rows'][0]['last'], None)
        planned_row = self.get(f'trips/{self.planned}/').data['rows'][0]
        self.assertEqual((planned_row['last']['trip'], planned_row['last']['unit_price']), (self.second, '32000.00'))

        # A row's create and update answers carry it too
        trip_id = self.make_trip('2026-12-01')['id']
        row = self.row(trip_id, 'telur', '1', 'kg')
        self.assertEqual(row['last']['trip'], self.second)
        self.assertEqual(self.patch(f"trip-items/{row['id']}/", {'quantity': '2'}).data['last']['trip'], self.second)

    def test_history_newest_first_finished_only(self):
        telur = Item.objects.get(name='telur')
        row_id = TripItem.objects.get(trip_id=self.first, item=telur).id
        photo_id = self.upload(f'trip-items/{row_id}/photos/', image_file()).data['id']
        history = self.get(f'items/{telur.id}/').data['history']
        self.assertEqual([h['trip'] for h in history], [self.second, self.first])
        self.assertEqual(history[1], {
            'trip': self.first, 'price_record': None, 'date': '2026-11-01', 'store': None, 'quantity': '1.000',
            'unit': 'kg', 'unit_price': '30000.00', 'discount': '0.00', 'total': '30000.00', 'note': '',
            'photos': [{'id': photo_id, 'file': f'grocery/trip-item-photos/{photo_id}/file/',
                        'thumb': f'grocery/trip-item-photos/{photo_id}/thumb/',
                        'created_at': history[1]['photos'][0]['created_at']}],
        })

    def test_estimate_uses_last_price_of_the_same_unit(self):
        trip_id = self.make_trip('2026-12-01')['id']
        self.row(trip_id, 'Telur', '1.5', 'kg')  # last: 32000 / kg -> 48000
        self.row(trip_id, 'Milk', '2', 'L')  # last bought in ml: left out
        self.row(trip_id, 'Bread', '1')  # never bought: left out
        trip = self.get(f'trips/{trip_id}/').data
        self.assertEqual((trip['estimated_total'], trip['estimated_rows']), ('48000.00', 1))

    def test_last_is_read_without_a_query_per_item(self):
        with CaptureQueriesContext(connection) as few:
            self.get('items/')
        self.done_trip('2026-11-16', [(f'Item {n}', '1', 'pcs', '1000') for n in range(5)])
        with CaptureQueriesContext(connection) as many:
            res = self.get('items/')
        self.assertEqual(len(res.data), 7)
        self.assertEqual(len(many), len(few))

        trip_id = self.make_trip('2026-12-01')['id']
        for n in range(2):
            self.row(trip_id, f'Item {n}')
        with CaptureQueriesContext(connection) as few_rows:
            self.get(f'trips/{trip_id}/')
        for n in range(2, 5):
            self.row(trip_id, f'Item {n}')
        with CaptureQueriesContext(connection) as many_rows:
            self.get(f'trips/{trip_id}/')
        self.assertEqual(len(many_rows), len(few_rows))


class PhotoTests(GroceryTestCase):
    def setUp(self):
        super().setUp()
        self.trip_id = self.make_trip()['id']
        self.row_data = self.row(self.trip_id, 'Telur')
        self.item_id = self.row_data['item']['id']

    def test_trip_photo_upload_and_file(self):
        content = image_file().read()
        res = self.upload(f'trips/{self.trip_id}/photos/', SimpleUploadedFile('receipt.png', content))
        self.assertEqual(res.status_code, 201, res.data)
        photo_id = res.data['id']
        self.assertEqual(
            {k: v for k, v in res.data.items() if k != 'created_at'},
            {'id': photo_id, 'kind': 'receipt', 'file': f'grocery/trip-photos/{photo_id}/file/',
             'thumb': f'grocery/trip-photos/{photo_id}/thumb/'},
        )
        stored = TripPhoto.objects.get(pk=photo_id).file.name
        self.assertRegex(stored, r'^grocery/trip-photos/[0-9a-f]{32}\.png$')

        res = self.client.get('/api/' + f'grocery/trip-photos/{photo_id}/file/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.content, content)
        self.assertEqual(res['Content-Type'], 'image/png')
        self.assertEqual(res['Cache-Control'], 'private, max-age=31536000, immutable')
        self.assertEqual(self.get(f'trips/{self.trip_id}/').data['photos'][0]['file'], f'grocery/trip-photos/{photo_id}/file/')

        res = self.upload(f'trips/{self.trip_id}/photos/', image_file(), kind='other')
        self.assertEqual(res.data['kind'], 'other')
        self.assertEqual(self.upload(f'trips/{self.trip_id}/photos/', image_file(), kind='selfie').status_code, 400)

        thumb = TripPhoto.objects.get(pk=photo_id).thumb.name
        self.assertEqual(self.delete(f'trip-photos/{photo_id}/').status_code, 204)
        self.assertFalse(default_storage.exists(stored) or default_storage.exists(thumb))

    def test_thumbnail_made_at_upload(self):
        res = self.upload(f'trips/{self.trip_id}/photos/', image_file('JPEG', name='p.jpg', size=(1600, 1200)))
        photo = TripPhoto.objects.get(pk=res.data['id'])
        self.assertRegex(photo.thumb.name, r'^grocery/trip-photos/[0-9a-f]{32}\.webp$')
        # Shorter side 320, aspect kept
        self.assertEqual(stored_image_size(photo.thumb.name), (427, 320))
        res = self.client.get(API + f'trip-photos/{photo.id}/thumb/')
        self.assertEqual((res.status_code, res['Content-Type']), (200, 'image/webp'))
        self.assertEqual(res['Cache-Control'], 'private, max-age=31536000, immutable')
        self.assertEqual(Image.open(io.BytesIO(res.content)).size, (427, 320))

        # Never enlarged
        res = self.upload(f'trips/{self.trip_id}/photos/', image_file())
        self.assertEqual(stored_image_size(TripPhoto.objects.get(pk=res.data['id']).thumb.name), (4, 4))

    def test_thumbnail_follows_exif_orientation(self):
        exif = Image.Exif()
        exif[0x0112] = 6  # Orientation: rotate 90 degrees to show upright
        res = self.upload(f'trips/{self.trip_id}/photos/', image_file('JPEG', name='p.jpg', size=(40, 20), exif=exif))
        self.assertEqual(stored_image_size(TripPhoto.objects.get(pk=res.data['id']).thumb.name), (20, 40))

    def test_photo_without_thumbnail_gets_it_on_first_request(self):
        photo_id = self.upload(f'trips/{self.trip_id}/photos/', image_file()).data['id']
        old_thumb = TripPhoto.objects.get(pk=photo_id).thumb.name
        TripPhoto.objects.filter(pk=photo_id).update(thumb='')  # as uploaded before thumbnails existed
        res = self.client.get(API + f'trip-photos/{photo_id}/thumb/')
        self.assertEqual((res.status_code, res['Content-Type']), (200, 'image/webp'))
        thumb = TripPhoto.objects.get(pk=photo_id).thumb.name
        self.assertTrue(thumb and thumb != old_thumb and default_storage.exists(thumb))
        self.assertEqual(self.client.get(API + f'trip-photos/{photo_id}/thumb/').content, res.content)

    def test_cloud_storage_file_is_read_in_one_request(self):
        storage = GoogleCloudStorage(bucket_name='bucket', location='dev')
        storage._bucket = MagicMock()
        storage._bucket.blob.return_value.download_as_bytes.return_value = b'bytes'
        res = file_response(SimpleNamespace(storage=storage, name='grocery/trip-photos/abc.jpg'))
        self.assertEqual((res.content, res['Content-Type']), (b'bytes', 'image/jpeg'))
        storage._bucket.blob.assert_called_once_with('dev/grocery/trip-photos/abc.jpg')
        storage._bucket.get_blob.assert_not_called()

    def test_stored_name_uses_the_real_format(self):
        res = self.upload(f'trips/{self.trip_id}/photos/', image_file('JPEG', name='photo.png'))
        stored = TripPhoto.objects.get(pk=res.data['id']).file.name
        self.assertTrue(re.fullmatch(r'grocery/trip-photos/[0-9a-f]{32}\.jpg', stored), stored)
        self.assertEqual(self.client.get('/api/' + res.data['file'])['Content-Type'], 'image/jpeg')
        res = self.upload(f'trips/{self.trip_id}/photos/', image_file('WEBP', name='photo'))
        self.assertTrue(TripPhoto.objects.get(pk=res.data['id']).file.name.endswith('.webp'))

    def test_refused_uploads(self):
        path = f'trips/{self.trip_id}/photos/'
        res = self.upload(path, SimpleUploadedFile('photo.png', b'not an image'))
        self.assertEqual((res.status_code, res.data['detail']), (400, 'File is not an image.'))
        res = self.upload(path, image_file('GIF', name='photo.gif'))
        self.assertEqual((res.status_code, res.data['detail']), (400, 'Image must be JPEG, PNG or WebP.'))
        res = self.upload(path, SimpleUploadedFile('photo.png', b'0' * (10 * 1024 * 1024 + 1)))
        self.assertEqual((res.status_code, res.data['detail']), (400, 'Image is larger than 10 MB.'))
        res = self.client.post(API + path, {}, format='multipart')
        self.assertEqual((res.status_code, res.data['detail']), (400, 'Upload the image in the "file" field.'))
        self.assertFalse(TripPhoto.objects.exists())

    def test_row_photos_go_with_their_row(self):
        row_id = self.row_data['id']
        res = self.upload(f'trip-items/{row_id}/photos/', image_file())
        self.assertEqual(res.status_code, 201)
        photo_id = res.data['id']
        self.assertEqual(res.data['file'], f'grocery/trip-item-photos/{photo_id}/file/')
        self.assertEqual(self.client.get('/api/' + res.data['file']).status_code, 200)
        self.assertEqual(self.get(f'trips/{self.trip_id}/').data['rows'][0]['photos'][0]['id'], photo_id)
        stored = TripItemPhoto.objects.get(pk=photo_id).file.name

        self.delete(f'trip-items/{row_id}/')
        self.assertFalse(TripItemPhoto.objects.exists())
        self.assertFalse(default_storage.exists(stored))

    def test_item_photo_soft_delete(self):
        first = self.upload(f'items/{self.item_id}/photos/', image_file()).data
        second = self.upload(f'items/{self.item_id}/photos/', image_file())
        self.assertEqual(second.status_code, 201)
        second = second.data
        self.assertEqual(second['file'], f"grocery/item-photos/{second['id']}/file/")

        # The first uploaded photo is the item's photo (its thumbnail), also on its rows; listed in upload order
        self.assertEqual(self.get('items/').data[0]['photo'], first['thumb'])
        self.assertEqual(self.get(f'trips/{self.trip_id}/').data['rows'][0]['item_photo'], first['thumb'])
        self.assertEqual([p['id'] for p in self.get(f'items/{self.item_id}/').data['photos']], [first['id'], second['id']])

        stored = ItemPhoto.objects.get(pk=first['id']).file.name
        self.assertEqual(self.delete(f"item-photos/{first['id']}/").status_code, 204)
        self.assertIsNotNone(ItemPhoto.objects.get(pk=first['id']).deleted_at)
        self.assertTrue(default_storage.exists(stored))
        self.assertEqual(self.client.get('/api/' + first['file']).status_code, 404)
        self.assertEqual(self.client.get('/api/' + first['thumb']).status_code, 404)
        self.assertEqual(self.delete(f"item-photos/{first['id']}/").status_code, 404)
        self.assertEqual(self.get('items/').data[0]['photo'], second['thumb'])
        self.assertEqual([p['id'] for p in self.get(f'items/{self.item_id}/').data['photos']], [second['id']])

        self.delete(f"item-photos/{second['id']}/")
        self.assertIsNone(self.get('items/').data[0]['photo'])
        self.assertIsNone(self.get(f'trips/{self.trip_id}/').data['rows'][0]['item_photo'])

    def test_item_photo_order(self):
        a, b, c = (self.upload(f'items/{self.item_id}/photos/', image_file()).data['id'] for _ in range(3))
        res = self.post(f'items/{self.item_id}/reorder-photos/', {'photo_ids': [c, a, b]})
        self.assertEqual((res.status_code, res.data), (200, {'success': True}))
        self.assertEqual([p['id'] for p in self.get(f'items/{self.item_id}/').data['photos']], [c, a, b])
        self.assertEqual(self.get('items/').data[0]['photo'], f'grocery/item-photos/{c}/thumb/')
        self.assertEqual(self.get(f'trips/{self.trip_id}/').data['rows'][0]['item_photo'], f'grocery/item-photos/{c}/thumb/')

        # A new photo goes last; a deleted photo cannot be reordered
        d = self.upload(f'items/{self.item_id}/photos/', image_file()).data['id']
        self.assertEqual([p['id'] for p in self.get(f'items/{self.item_id}/').data['photos']], [c, a, b, d])
        self.delete(f'item-photos/{a}/')
        res = self.post(f'items/{self.item_id}/reorder-photos/', {'photo_ids': [a, c]})
        self.assertEqual((res.status_code, res.data['detail']), (400, 'Some photos are not of this item.'))

    def test_item_photo_limit(self):
        photos = [self.upload(f'items/{self.item_id}/photos/', image_file()).data['id'] for _ in range(5)]
        res = self.upload(f'items/{self.item_id}/photos/', image_file())
        self.assertEqual((res.status_code, res.data['detail']), (400, 'An item has at most 5 photos. Delete one first.'))

        # A deleted photo frees its place
        self.delete(f'item-photos/{photos[0]}/')
        self.assertEqual(self.upload(f'items/{self.item_id}/photos/', image_file()).status_code, 201)

    def test_deleting_an_item_deletes_its_photo_files(self):
        photo = self.upload(f'items/{self.item_id}/photos/', image_file()).data
        stored = ItemPhoto.objects.get(pk=photo['id']).file.name
        self.delete(f'trip-items/{self.row_data["id"]}/')
        self.assertEqual(self.delete(f'items/{self.item_id}/').status_code, 204)
        self.assertFalse(ItemPhoto.objects.exists())
        self.assertFalse(default_storage.exists(stored))


class OwnershipTests(GroceryTestCase):
    def setUp(self):
        super().setUp()
        self.trip_id = self.make_trip(store_name='Hero')['id']
        self.store_id = Store.objects.get().id
        row = self.row(self.trip_id, 'Telur')
        self.row_id, self.item_id = row['id'], row['item']['id']
        self.trip_photo = self.upload(f'trips/{self.trip_id}/photos/', image_file()).data['id']
        self.row_photo = self.upload(f'trip-items/{self.row_id}/photos/', image_file()).data['id']
        self.item_photo = self.upload(f'items/{self.item_id}/photos/', image_file()).data['id']
        self.other = token_client('other@example.com')

    def test_anonymous_requests_are_refused(self):
        anonymous = APIClient()
        for path in (
            'units/', 'items/', 'stores/', 'places/?q=hero', 'trips/', f'trips/{self.trip_id}/',
            f'trip-photos/{self.trip_photo}/file/',
        ):
            self.assertEqual(anonymous.get(API + path).status_code, 401, path)

    def test_another_users_data_is_invisible(self):
        for path in ('items/', 'stores/', 'trips/'):
            self.assertEqual(self.get(path, client=self.other).data, [], path)
        self.assertEqual(len(self.get('units/', client=self.other).data), 5)  # units are global

        for path in (
            f'trips/{self.trip_id}/', f'items/{self.item_id}/', f'trip-photos/{self.trip_photo}/file/',
            f'trip-item-photos/{self.row_photo}/file/', f'item-photos/{self.item_photo}/file/',
            f'trip-photos/{self.trip_photo}/thumb/', f'trip-item-photos/{self.row_photo}/thumb/',
            f'item-photos/{self.item_photo}/thumb/',
        ):
            self.assertEqual(self.get(path, client=self.other).status_code, 404, path)
        for path in (f'trips/{self.trip_id}/', f'trip-items/{self.row_id}/', f'items/{self.item_id}/', f'stores/{self.store_id}/'):
            self.assertEqual(self.patch(path, {'note': 'x', 'quantity': '2', 'display_name': 'x'}, client=self.other).status_code, 404, path)
        for path in (f'trips/{self.trip_id}/start/', f'trips/{self.trip_id}/copy/', f'trips/{self.trip_id}/reorder/'):
            self.assertEqual(self.post(path, {'date': '2026-12-01', 'row_ids': []}, client=self.other).status_code, 404, path)
        for path in (f'trips/{self.trip_id}/photos/', f'trip-items/{self.row_id}/photos/', f'items/{self.item_id}/photos/'):
            self.assertEqual(self.upload(path, image_file(), client=self.other).status_code, 404, path)
        for path in (
            f'trip-photos/{self.trip_photo}/', f'trip-item-photos/{self.row_photo}/', f'item-photos/{self.item_photo}/',
            f'trip-items/{self.row_id}/', f'items/{self.item_id}/', f'stores/{self.store_id}/', f'trips/{self.trip_id}/',
        ):
            self.assertEqual(self.delete(path, client=self.other).status_code, 404, path)
        self.assertEqual((TripPhoto.objects.count(), TripItemPhoto.objects.count(), TripItem.objects.count()), (1, 1, 1))
        self.assertIsNone(ItemPhoto.objects.get().deleted_at)

    def test_another_users_trip_is_refused_in_a_row(self):
        res = self.add_row(self.trip_id, 'Milk', client=self.other)
        self.assertEqual(res.status_code, 400)
        self.assertIn('trip', res.data)

    def test_names_are_per_space(self):
        # The same names make the other space's own item and store
        other_space = Space.objects.create(user=self.other.user, name='Other')
        other_trip = self.make_trip(store_name='hero', client=self.other, space_id=other_space.id)
        other_row = self.add_row(other_trip['id'], 'telur', client=self.other).data
        self.assertNotEqual(other_trip['store']['id'], self.store_id)
        self.assertNotEqual(other_row['item']['id'], self.item_id)
        self.assertEqual(other_row['last'], None)
        self.assertEqual(other_row['item_photo'], None)


class UserDeletionTests(GroceryTestCase):
    def test_deleting_a_user_deletes_their_grocery_data(self):
        """RESTRICT refuses deleting a used item or store, but not the cascade from their user."""
        trip = self.make_trip(store_name='Hero')
        self.row(trip['id'], 'Telur')
        self.client.user.delete()
        self.assertEqual((Trip.objects.count(), Item.objects.count(), Store.objects.count()), (0, 0, 0))


class ReceiptOcrTests(GroceryTestCase):
    def setUp(self):
        super().setUp()
        self.trip_id = self.make_trip(store_name='Superindo')['id']
        self.post(f'trips/{self.trip_id}/start/')
        self.milk_row = self.row(self.trip_id, 'Ultra Milk', quantity='1', unit='L')
        # Existing master item not yet in this trip
        self.bread_item = Item.objects.create(space=self.space, display_name='Sari Roti')

    @staticmethod
    def _vertex_response(payload: dict, ok: bool = True, status_code: int = 200, usage: dict | None = None):
        if ok:
            body = {'candidates': [{'content': {'parts': [{'text': json.dumps(payload)}]}}]}
            if usage is not None:
                body['usageMetadata'] = usage
        else:
            body = payload
        res = MagicMock(ok=ok, status_code=status_code)
        res.content = json.dumps(body).encode()
        res.json.return_value = body
        return res

    def _upload_ocr(self, response, **fields):
        session = MagicMock()
        session.post.return_value = response
        with patch('xzapp.vertex._vertex_client', return_value=(session, 'test-project')):
            return self.upload(f'trips/{self.trip_id}/photos/', image_file('JPEG', name='receipt.jpg'), **fields), session

    def test_ocr_updates_existing_row_reuses_master_item_creates_new_and_sets_bill(self):
        ocr_payload = {
            'items': [
                {
                    'matched_row_id': self.milk_row['id'],
                    'item_name': 'Ultra Milk',
                    'quantity': 2,
                    'unit': 'L',
                    'unit_price': 18500,
                    'discount': 1000,
                },
                {
                    'matched_row_id': None,
                    'item_name': 'Sari Roti',
                    'quantity': 1,
                    'unit': 'pcs',
                    'unit_price': 15000,
                    'discount': 0,
                },
                {
                    'matched_row_id': None,
                    'item_name': 'Indomie Goreng',
                    'quantity': 5,
                    'unit': 'unknown_unit',
                    'unit_price': 3100,
                    'discount': 500,
                },
            ],
            'tax': 2500,
            'discount': 5000,
        }
        res, session = self._upload_ocr(self._vertex_response(ocr_payload), ocr='true')
        self.assertEqual(res.status_code, 201, res.data)
        session.post.assert_called_once()
        photo_id = res.data['id']

        detail = self.get(f'trips/{self.trip_id}/').data
        self.assertEqual((detail['tax'], detail['discount']), ('2500.00', '5000.00'))
        rows = {row['item']['display_name']: row for row in detail['rows']}
        self.assertEqual(set(rows), {'Ultra Milk', 'Sari Roti', 'Indomie Goreng'})

        # Matched existing row: same row id, updated fields, checked & from_ocr
        milk = rows['Ultra Milk']
        self.assertEqual(milk['id'], self.milk_row['id'])
        self.assertEqual((milk['quantity'], milk['unit'], milk['unit_price'], milk['discount']), ('2.000', 'L', '18500.00', '1000.00'))
        self.assertEqual((milk['checked'], milk['from_ocr']), (True, True))

        # Reused existing master item without duplicate
        bread = rows['Sari Roti']
        self.assertEqual(bread['item']['id'], self.bread_item.id)
        self.assertEqual((bread['unit_price'], bread['checked'], bread['from_ocr']), ('15000.00', True, True))

        # New item with unknown unit falls back to pcs
        indomie = rows['Indomie Goreng']
        self.assertEqual((indomie['quantity'], indomie['unit'], indomie['unit_price'], indomie['discount']), ('5.000', 'pcs', '3100.00', '500.00'))
        self.assertEqual((indomie['checked'], indomie['from_ocr']), (True, True))

        # Manual edit clears from_ocr
        patched = self.patch(f"trip-items/{milk['id']}/", {'quantity': '3'}).data
        self.assertFalse(patched['from_ocr'])

        # Deleting the receipt photo keeps OCR rows intact
        self.assertEqual(self.delete(f'trip-photos/{photo_id}/').status_code, 204)
        self.assertEqual(len(self.get(f'trips/{self.trip_id}/').data['rows']), 3)

    def test_upload_without_ocr_does_not_call_vertex(self):
        with patch('xzapp.vertex._vertex_client') as mock_client:
            res = self.upload(f'trips/{self.trip_id}/photos/', image_file())
        self.assertEqual(res.status_code, 201)
        mock_client.assert_not_called()
        row = self.get(f'trips/{self.trip_id}/').data['rows'][0]
        self.assertFalse(row['from_ocr'])
        self.assertFalse(row['checked'])

    def test_ocr_error_returns_400_and_saves_nothing(self):
        res, _ = self._upload_ocr(
            self._vertex_response({'error': {'message': 'Permission denied'}}, ok=False, status_code=403),
            ocr='true',
        )
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.data['detail'], 'Receipt OCR failed: Permission denied')
        self.assertEqual(TripPhoto.objects.count(), 0)
        self.assertEqual(TripItem.objects.filter(from_ocr=True).count(), 0)

    def test_ocr_timeout_returns_400(self):
        session = MagicMock()
        session.post.side_effect = requests.Timeout('timed out')
        with patch('xzapp.vertex._vertex_client', return_value=(session, 'test-project')):
            res = self.upload(f'trips/{self.trip_id}/photos/', image_file(), ocr='true')
        self.assertEqual(res.status_code, 400)
        self.assertIn('no answer from Vertex AI', res.data['detail'])
        self.assertEqual(TripPhoto.objects.count(), 0)

    def test_vertex_client_falls_back_to_quota_project_id(self):
        from xzapp.vertex import _vertex_client

        creds = MagicMock(quota_project_id='xz12321')
        _vertex_client.cache_clear()
        try:
            with patch('xzapp.vertex.google.auth.default', return_value=(creds, None)):
                _, project = _vertex_client()
            self.assertEqual(project, 'xz12321')
        finally:
            _vertex_client.cache_clear()

    def test_ocr_logs_external_api_metrics(self):
        from xzapp.models import ExternalApiLog

        usage = {
            'promptTokenCount': 512,
            'candidatesTokenCount': 128,
            'thoughtsTokenCount': 64,
            'totalTokenCount': 704,
        }
        with self.assertLogs('grocery.ocr', level='INFO') as logs:
            res, _ = self._upload_ocr(self._vertex_response({'items': []}, usage=usage), ocr='true')
        self.assertEqual(res.status_code, 201)
        api_logs = [m for m in logs.output if 'external_api' in m]
        self.assertEqual(len(api_logs), 1)
        for token in ('method=POST', 'endpoint=https://', 'status=200', 'input_bytes=', 'output_bytes=', 'latency_ms='):
            self.assertIn(token, api_logs[0])

        row = ExternalApiLog.objects.get()
        self.assertEqual(row.caller, 'grocery.ocr')
        self.assertEqual(row.method, 'POST')
        self.assertEqual(row.status, 200)
        self.assertEqual(row.error, '')
        inline_data = row.request_body['contents'][0]['parts'][0]['inlineData']['data']
        self.assertTrue(inline_data.startswith('<base64 '))
        self.assertIn('candidates', row.response_body)
        self.assertEqual(row.response_body['usageMetadata'], usage)
        self.assertEqual(row.metadata['input_tokens'], 512)
        self.assertEqual(row.metadata['output_tokens'], 128)
        self.assertEqual(row.metadata['thoughts_tokens'], 64)
        self.assertEqual(row.metadata['total_tokens'], 704)
        self.assertEqual(row.metadata['trip_id'], self.trip_id)


class PriceRecordTests(GroceryTestCase):
    def test_create_edit_delete_and_validation(self):
        # Creates master item and store (with optional Google Maps place link)
        res = self.post('price-records/', {
            'space': self.space.id,
            'item_name': '  Telur   Ayam ',
            'date': '2026-12-10',
            'store_name': 'Superindo',
            'google_place_id': 'place-superindo',
            'unit': 'kg',
            'unit_price': '28500',
            'note': 'Promo weekend',
        })
        self.assertEqual(res.status_code, 201)
        rec = res.data
        self.assertEqual(rec['item']['display_name'], 'Telur Ayam')
        self.assertEqual(rec['store']['display_name'], 'Superindo')
        self.assertEqual(rec['store']['google_place_id'], 'place-superindo')
        self.assertEqual(rec['unit'], 'kg')
        self.assertEqual(rec['unit_price'], '28500.00')
        self.assertEqual(rec['note'], 'Promo weekend')

        # Negative price refused
        bad = self.post('price-records/', {
            'space': self.space.id, 'item_name': 'Telur Ayam', 'date': '2026-12-10', 'unit': 'kg', 'unit_price': '-1',
        })
        self.assertEqual(bad.status_code, 400)
        self.assertEqual(bad.data['detail'], 'Price cannot be negative.')

        # Item cannot change on PATCH
        bad_patch = self.patch(f"price-records/{rec['id']}/", {'item_name': 'Other'})
        self.assertEqual(bad_patch.status_code, 400)

        # Edit price, clear store, update note
        updated = self.patch(f"price-records/{rec['id']}/", {
            'unit_price': '29000', 'store_name': '', 'note': 'Regular price',
        })
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.data['unit_price'], '29000.00')
        self.assertIsNone(updated.data['store'])
        self.assertEqual(updated.data['note'], 'Regular price')

        # Item cannot be deleted while referenced by a price record
        del_item = self.delete(f"items/{rec['item']['id']}/")
        self.assertEqual(del_item.status_code, 400)
        self.assertEqual(del_item.data['detail'], 'Telur Ayam is used in 1 price record.')

        # Delete price record succeeds; item can now be deleted
        self.assertEqual(self.delete(f"price-records/{rec['id']}/").status_code, 204)
        self.assertEqual(self.delete(f"items/{rec['item']['id']}/").status_code, 204)

    def test_merges_into_last_history_count_and_trip_estimate(self):
        # Done trip on Dec 1
        trip_id = self.done_trip('2026-12-01', [('Telur', '1', 'kg', '30000')], 'Hero')
        # Newer standalone price record on Dec 5
        rec = self.post('price-records/', {
            'space': self.space.id,
            'item_name': 'telur',
            'date': '2026-12-05',
            'store_name': 'Pasar',
            'unit': 'kg',
            'unit_price': '27000',
            'note': 'Fresh',
        }).data
        # Upload photo on price record
        photo = self.upload(f"price-records/{rec['id']}/photos/", image_file()).data
        self.assertEqual(self.get(photo['file'].removeprefix('grocery/')).status_code, 200)
        self.assertEqual(self.get(photo['thumb'].removeprefix('grocery/')).status_code, 200)

        # Items list shows purchase_count = 2 and last = price record
        items = self.get('items/').data
        telur = next(i for i in items if i['display_name'] == 'Telur')
        self.assertEqual(telur['purchase_count'], 2)
        self.assertEqual(telur['last']['price_record'], rec['id'])
        self.assertIsNone(telur['last']['trip'])
        self.assertEqual(telur['last']['unit_price'], '27000.00')
        self.assertEqual(telur['last']['note'], 'Fresh')

        # Item detail history has newest first: price record then trip purchase
        detail = self.get(f"items/{telur['id']}/").data
        self.assertEqual(len(detail['history']), 2)
        self.assertEqual(detail['history'][0]['price_record'], rec['id'])
        self.assertEqual(len(detail['history'][0]['photos']), 1)
        self.assertEqual(detail['history'][1]['trip'], trip_id)

        # Trip estimate uses the latest standalone price record (2 * 27000 = 54000)
        planned = self.make_trip('2026-12-10')['id']
        self.row(planned, 'Telur', '2', 'kg')
        trip_detail = self.get(f'trips/{planned}/').data
        self.assertEqual((trip_detail['estimated_total'], trip_detail['estimated_rows']), ('54000.00', 1))

        # Does not appear in trips list
        self.assertEqual(len(self.get('trips/?status=done').data), 1)

        # Delete photo
        self.assertEqual(self.delete(f"price-record-photos/{photo['id']}/").status_code, 204)
        self.assertEqual(len(self.get(f"items/{telur['id']}/").data['history'][0]['photos']), 0)

    def test_ownership_isolation(self):
        rec_id = self.post('price-records/', {
            'space': self.space.id, 'item_name': 'Milk', 'date': '2026-12-10', 'unit': 'L', 'unit_price': '20000',
        }).data['id']
        other = token_client('other@example.com')
        self.assertEqual(self.patch(f'price-records/{rec_id}/', {'unit_price': '1'}, client=other).status_code, 404)
        self.assertEqual(self.delete(f'price-records/{rec_id}/', client=other).status_code, 404)


class SpaceSharingTests(GroceryTestCase):
    def test_space_crud_and_isolation(self):
        second = self.post('spaces/', {'name': 'Office'})
        self.assertEqual(second.status_code, 201)
        second_id = second.data['id']

        self.make_trip('2026-12-01', store_name='Superindo')
        office_trip = self.make_trip('2026-12-02', store_name='Alfamart', space_id=second_id)
        self.row(office_trip['id'], 'Coffee', '1', 'pcs', unit_price='25000', checked=True)

        # Filtering by space isolates trips, items, and stores
        self.assertEqual(len(self.get(f'trips/?space={self.space.id}').data), 1)
        self.assertEqual([t['id'] for t in self.get(f'trips/?space={second_id}').data], [office_trip['id']])
        self.assertEqual([i['display_name'] for i in self.get(f'items/?space={second_id}').data], ['Coffee'])
        self.assertEqual([s['display_name'] for s in self.get(f'stores/?space={second_id}').data], ['Alfamart'])

        # Rename and delete space
        renamed = self.patch(f'spaces/{second_id}/', {'name': 'Work Pantry'})
        self.assertEqual((renamed.status_code, renamed.data['name']), (200, 'Work Pantry'))
        self.assertEqual(self.delete(f'spaces/{second_id}/').status_code, 204)
        self.assertEqual(len(self.get('spaces/').data), 1)

    def test_space_sharing_full_collaborative_access_and_owner_guards(self):
        done_id = self.done_trip('2026-12-10', [('Milk', '2', 'L', '15000')], store_name='Superindo')
        planned = self.make_trip('2026-12-15', store_name='Superindo')
        trip_id = planned['id']
        self.row(trip_id, 'Milk', '1', 'L', unit_price='16000', checked=True)
        milk_id = Item.objects.get(space=self.space, name='milk').id
        item_photo = self.upload(f'items/{milk_id}/photos/', image_file()).data
        other = token_client('partner@example.com')
        third = token_client('third@example.com')

        # Unknown user -> 400 "User does not exist"
        res = self.post(f'spaces/{self.space.id}/share/', {'email': 'unknown@example.com'})
        self.assertEqual((res.status_code, res.data['detail']), (400, 'User does not exist'))

        # Share with two users -> trip totals must not be multiplied
        self.assertEqual(self.post(f'spaces/{self.space.id}/share/', {'email': 'partner@example.com'}).status_code, 200)
        self.assertEqual(self.post(f'spaces/{self.space.id}/share/', {'email': 'third@example.com'}).status_code, 200)
        owner_trip = self.get(f'trips/{trip_id}/').data
        self.assertEqual((owner_trip['row_count'], owner_trip['subtotal'], owner_trip['grand_total']), (1, '16000.00', '16000.00'))

        # Shared user sees space (is_owner=False), trips, items, stores, and full price history
        spaces = self.get('spaces/', client=other).data
        self.assertEqual(len(spaces), 1)
        self.assertEqual((spaces[0]['id'], spaces[0]['is_owner'], spaces[0]['owner_email']), (self.space.id, False, 'owner@example.com'))
        self.assertEqual(len(self.get(f'trips/?space={self.space.id}', client=other).data), 2)
        self.assertEqual(len(self.get(f'items/?space={self.space.id}', client=other).data), 1)
        self.assertEqual(len(self.get(f'stores/?space={self.space.id}', client=other).data), 1)
        milk_detail = self.get(f'items/{milk_id}/', client=other).data
        self.assertEqual(len(milk_detail['history']), 1)
        self.assertEqual(milk_detail['history'][0]['trip'], done_id)

        # Shared user can create/edit/start/copy/delete trips, rows, price records, and item photos
        added_row = self.post('trip-items/', {'trip': trip_id, 'item_name': 'Eggs', 'quantity': '1', 'unit': 'kg'}, client=other)
        self.assertEqual(added_row.status_code, 201)
        self.assertEqual(self.post(f'trips/{trip_id}/start/', client=other).status_code, 200)
        copied = self.post(f'trips/{trip_id}/copy/', {'date': '2026-12-20'}, client=other)
        self.assertEqual((copied.status_code, copied.data['space'], copied.data['row_count']), (201, self.space.id, 2))
        self.assertEqual(self.delete(f"trips/{copied.data['id']}/", client=other).status_code, 204)

        rec = self.post(
            'price-records/',
            {'space': self.space.id, 'item_name': 'Milk', 'date': '2026-12-12', 'unit': 'L', 'unit_price': '15500'},
            client=other,
        )
        self.assertEqual(rec.status_code, 201)
        self.assertEqual(self.delete(f"price-records/{rec.data['id']}/", client=other).status_code, 204)
        self.assertEqual(self.delete(f"item-photos/{item_photo['id']}/", client=other).status_code, 204)

        # Shared user cannot rename, delete, or manage sharing on the space itself
        self.assertEqual(self.patch(f'spaces/{self.space.id}/', {'name': 'Hacked'}, client=other).status_code, 403)
        self.assertEqual(self.delete(f'spaces/{self.space.id}/', client=other).status_code, 403)
        self.assertEqual(self.post(f'spaces/{self.space.id}/share/', {'email': 'owner@example.com'}, client=other).status_code, 403)
        self.assertEqual(self.post(f'spaces/{self.space.id}/unshare/', {'email': 'partner@example.com'}, client=other).status_code, 403)

        # Unshare removes access to space, trips, and items
        res = self.post(f'spaces/{self.space.id}/unshare/', {'email': 'partner@example.com'})
        self.assertEqual(res.status_code, 200)
        self.assertEqual([u['email'] for u in res.data['shared_with']], ['third@example.com'])
        self.assertEqual(self.get(f'spaces/{self.space.id}/', client=other).status_code, 404)
        self.assertEqual(self.get(f'trips/{trip_id}/', client=other).status_code, 404)
        self.assertEqual(self.get(f'items/{milk_id}/', client=other).status_code, 404)
