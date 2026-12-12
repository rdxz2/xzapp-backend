"""
Google Maps Places API (New) helpers shared across apps (Grocery store search, Finance transaction location), called
by the server with ADC (no API key). With the owner's user credentials (local dev) google-auth sends the ADC quota
project as `x-goog-user-project`, so that project is billed; on Cloud Run the service account's project is.
"""

import json
import logging
import time
from functools import cache
from urllib.parse import quote, urlencode

import google.auth
from google.auth.transport.requests import AuthorizedSession
from requests import RequestException
from rest_framework import serializers
from rest_framework.exceptions import ValidationError

from .logging import elapsed_ms, log_external_api

logger = logging.getLogger(__name__)

AUTOCOMPLETE_URL = 'https://places.googleapis.com/v1/places:autocomplete'
PLACE_DETAILS_URL = 'https://places.googleapis.com/v1/places/{place_id}'
NEARBY_RADIUS_METERS = 10000.0
TIMEOUT_SECONDS = 10


class PlaceSearchSerializer(serializers.Serializer):
    """Query of `GET places/`: the arguments of places.search_places."""

    q = serializers.CharField(required=False, allow_blank=True)
    session = serializers.CharField(required=False, allow_blank=True)
    lat = serializers.FloatField(required=False, min_value=-90, max_value=90)
    lng = serializers.FloatField(required=False, min_value=-180, max_value=180)

    def validate(self, data):
        if ('lat' in data) != ('lng' in data):
            raise serializers.ValidationError('Send both lat and lng, or neither.')
        return data


@cache
def google_session() -> AuthorizedSession:
    """One HTTP session authorized with ADC, created on first use and reused (it refreshes its own token)."""
    credentials, _ = google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
    return AuthorizedSession(credentials)


def _google_error(response, action: str) -> ValidationError:
    try:
        reason = response.json()['error']['message']
    except (ValueError, KeyError, TypeError):  # not Google's JSON error body
        reason = f'HTTP {response.status_code}'
    return ValidationError(f'Google Maps {action} failed: {reason}')


def search_places(
    q: str = '',
    session: str = '',
    lat: float | None = None,
    lng: float | None = None,
    included_primary_types: list[str] | None = None,
) -> list[dict]:
    """
    Google Maps places in Indonesia matching the typed text `q` (blank = [] without calling Google), as
    `{place_id, name, address, distance_meters}`. `session` groups the requests of one picker opening (one Google
    session token); `lat` / `lng` put nearby places first and give each its distance; `included_primary_types` limits
    results to those Google primary types when given. An error answer from Google, a timeout or no connection is a 400
    with its reason (the app shows `detail` for 4xx only).
    """
    if not q.strip():
        return []
    body: dict = {'input': q, 'includedRegionCodes': ['id']}
    if included_primary_types:
        body['includedPrimaryTypes'] = included_primary_types
    if session:
        body['sessionToken'] = session
    if lat is not None:
        point = {'latitude': lat, 'longitude': lng}
        body['locationBias'] = {'circle': {'center': point, 'radius': NEARBY_RADIUS_METERS}}
        body['origin'] = point  # predictions then carry distanceMeters

    input_bytes = len(json.dumps(body).encode('utf-8'))
    start = time.monotonic()
    try:
        response = google_session().post(AUTOCOMPLETE_URL, json=body, timeout=TIMEOUT_SECONDS)
    except RequestException as exc:  # timeout or no connection: the picker says so instead of a bare server error
        log_external_api(
            logger,
            method='POST',
            endpoint=AUTOCOMPLETE_URL,
            input_bytes=input_bytes,
            output_bytes=0,
            latency_ms=elapsed_ms(start),
            error=type(exc).__name__,
            request_body=body,
        )
        raise ValidationError('Google Maps search failed: no answer from Google, try again.')
    output_bytes = len(response.content) if isinstance(response.content, (bytes, bytearray)) else 0
    # response_body omitted: Google Maps ToS §3.2.3 prohibits storing place names/addresses
    log_external_api(
        logger,
        method='POST',
        endpoint=AUTOCOMPLETE_URL,
        status=response.status_code,
        input_bytes=input_bytes,
        output_bytes=output_bytes,
        latency_ms=elapsed_ms(start),
        request_body=body,
    )
    if not response.ok:
        raise _google_error(response, 'search')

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


def get_place_location(place_id: str, session: str = '') -> dict:
    """
    Coordinates (`{latitude, longitude}`) of a Google Maps place via Places API (New) Place Details, requesting only
    `location`. Passing the autocomplete `session` closes the session under Google's session pricing.
    """
    place_id = place_id.strip()
    if not place_id:
        raise ValidationError('A place id is required.')
    params = {'sessionToken': session} if session else None
    url = PLACE_DETAILS_URL.format(place_id=quote(place_id, safe=''))
    input_bytes = len(urlencode(params).encode('utf-8')) if params else 0
    start = time.monotonic()
    request_body = {'place_id': place_id, **(params or {})}
    try:
        response = google_session().get(
            url,
            headers={'X-Goog-FieldMask': 'location'},
            params=params,
            timeout=TIMEOUT_SECONDS,
        )
    except RequestException as exc:
        log_external_api(
            logger,
            method='GET',
            endpoint=url,
            input_bytes=input_bytes,
            output_bytes=0,
            latency_ms=elapsed_ms(start),
            error=type(exc).__name__,
            request_body=request_body,
        )
        raise ValidationError('Google Maps place lookup failed: no answer from Google, try again.')
    output_bytes = len(response.content) if isinstance(response.content, (bytes, bytearray)) else 0
    try:
        response_json = response.json()
    except ValueError:
        response_json = None
    log_external_api(
        logger,
        method='GET',
        endpoint=url,
        status=response.status_code,
        input_bytes=input_bytes,
        output_bytes=output_bytes,
        latency_ms=elapsed_ms(start),
        request_body=request_body,
        response_body=response_json,
    )
    if not response.ok:
        raise _google_error(response, 'place lookup')

    location = response_json.get('location') if isinstance(response_json, dict) else None
    if not isinstance(location, dict) or 'latitude' not in location or 'longitude' not in location:
        raise ValidationError('Google Maps place lookup failed: location unavailable.')
    return {'latitude': location['latitude'], 'longitude': location['longitude']}
