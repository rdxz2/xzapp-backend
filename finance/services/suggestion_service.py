from typing import Any, Dict, List

from ..models import Board, Transaction

MAX_SUGGESTIONS = 300


def get_name_suggestions(board: Board, limit: int = MAX_SUGGESTIONS) -> List[Dict[str, Any]]:
    """
    Transaction names used on the board, for autocomplete and quick add: one entry per name (case-insensitive,
    trimmed) with its latest row's spelling, category and signed amount (string, 2 decimals), how often it was used
    and when last.
    Most used first, then most recent.
    """
    rows = (
        Transaction.objects.filter(mob__board=board)
        .order_by('-date', '-created_at', '-id')
        .values('name', 'category_id', 'amount', 'date')
    )
    by_name: Dict[str, Dict[str, Any]] = {}
    for row in rows:
        name = row['name'].strip()
        if not name:
            continue
        entry = by_name.get(name.lower())
        if entry:
            entry['count'] += 1
            continue
        by_name[name.lower()] = {
            'name': name,
            'category': row['category_id'],
            'amount': f"{row['amount']:.2f}",
            'count': 1,
            'last_date': row['date'],
        }
    suggestions = sorted(by_name.values(), key=lambda s: (-s['count'], -s['last_date'].toordinal()))
    return suggestions[:limit]


def get_location_suggestions(board: Board, limit: int = MAX_SUGGESTIONS) -> List[Dict[str, Any]]:
    """
    Locations used on the board, for autocomplete: one entry per location name (case-insensitive, trimmed)
    with its latest row's spelling, Google Maps place id and coordinates, how often it was used and when last.
    Most used first, then most recent.
    """
    rows = (
        Transaction.objects.filter(mob__board=board)
        .exclude(location_name='')
        .order_by('-date', '-created_at', '-id')
        .values('location_name', 'google_place_id', 'latitude', 'longitude', 'date')
    )
    by_name: Dict[str, Dict[str, Any]] = {}
    for row in rows:
        name = row['location_name'].strip()
        if not name:
            continue
        entry = by_name.get(name.lower())
        if entry:
            entry['count'] += 1
            continue
        by_name[name.lower()] = {
            'location_name': name,
            'google_place_id': row['google_place_id'],
            'latitude': row['latitude'],
            'longitude': row['longitude'],
            'count': 1,
            'last_date': row['date'],
        }
    suggestions = sorted(by_name.values(), key=lambda s: (-s['count'], -s['last_date'].toordinal()))
    return suggestions[:limit]
