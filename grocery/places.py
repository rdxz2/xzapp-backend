"""
Google Maps store search: Places API (New) Autocomplete, called by the server with ADC (no API key). With the owner's
user credentials (local dev) google-auth sends the ADC quota project as `x-goog-user-project`, so that project is
billed; on Cloud Run the service account's project is.

Google Maps terms: only the place id may be stored long term (`Store.google_place_id`). Google's names and addresses
are shown to the user and never saved by the server; the app may prefill the user's own store label from a name, which
the user then saves as their own label (owner's decision 2026-12-06).
"""

from functools import cache

import google.auth
from google.auth.transport.requests import AuthorizedSession
from requests import RequestException
from rest_framework.exceptions import ValidationError

AUTOCOMPLETE_URL = 'https://places.googleapis.com/v1/places:autocomplete'
STORE_TYPES = ['grocery_store', 'supermarket', 'convenience_store', 'market', 'hypermarket']
NEARBY_RADIUS_METERS = 10000.0
TIMEOUT_SECONDS = 10


@cache
def google_session() -> AuthorizedSession:
    """One HTTP session authorized with ADC, created on first use and reused (it refreshes its own token)."""
    credentials, _ = google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
    return AuthorizedSession(credentials)


def search_places(q: str = '', session: str = '', lat: float | None = None, lng: float | None = None) -> list[dict]:
    """
    Google's grocery-type places in Indonesia matching the typed text `q` (blank = [] without calling Google), as
    `{place_id, name, address, distance_meters}`. `session` groups the requests of one picker opening (one Google
    session token); `lat` / `lng` put nearby places first and give each its distance. An error answer from Google, a
    timeout or no connection is a 400 with its reason (the app shows `detail` for 4xx only).
    """
    if not q.strip():
        return []
    body = {'input': q, 'includedPrimaryTypes': STORE_TYPES, 'includedRegionCodes': ['id']}
    if session:
        body['sessionToken'] = session
    if lat is not None:
        point = {'latitude': lat, 'longitude': lng}
        body['locationBias'] = {'circle': {'center': point, 'radius': NEARBY_RADIUS_METERS}}
        body['origin'] = point  # predictions then carry distanceMeters

    try:
        response = google_session().post(AUTOCOMPLETE_URL, json=body, timeout=TIMEOUT_SECONDS)
    except RequestException:  # timeout or no connection: the picker says so instead of a bare server error
        raise ValidationError('Google Maps search failed: no answer from Google, try again.')
    if not response.ok:
        try:
            reason = response.json()['error']['message']
        except (ValueError, KeyError, TypeError):  # not Google's JSON error body
            reason = f'HTTP {response.status_code}'
        raise ValidationError(f'Google Maps search failed: {reason}')

    # Query predictions (search terms, not places) are skipped
    return [
        {
            'place_id': prediction['placeId'],
            'name': prediction['structuredFormat']['mainText']['text'],
            'address': prediction['structuredFormat'].get('secondaryText', {}).get('text', ''),
            'distance_meters': prediction.get('distanceMeters'),
        }
        for suggestion in response.json().get('suggestions', [])
        if (prediction := suggestion.get('placePrediction'))
    ]
