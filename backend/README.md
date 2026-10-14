# Jajan Backend Service

REST API backend for Jajan, a personal financial ledger tracking monthly income and expenses across customizable boards.

## Features
- **Django 6.x + Django REST Framework** with Python 3.14 managed by `uv`.
- **Month-Of-Book (MOB) engine**: Standard calendar Month-Of-Book tracking, automated monthly period generation, and dynamic category inheritance.
- **Ledger chaining**: Historical income and paid expense accumulation for continuous balance carrying.
- **Paid & Expected tracking**: Unsettled expense forecasting alongside reconciled cash balances.
- **Insights & Analytics**: Pacing analytics, multi-board aggregation, category utilization, and weekly/monthly trends.
- **CSV Data Exchange**: Bulk transaction import with automated MOB routing and export.

## Architecture
- `jajan/models.py`: Domain models (`Board`, `MOB`, `Category`, `Transaction`).
- `jajan/serializers.py`: DRF serializers with budget validation and transaction sign handling.
- `jajan/views.py`: ViewSets exposing REST APIs.
- `jajan/services/`: Modular domain business logic:
  - `mob_service.py`: MOB period calculations, category inheritance, starting balance chaining, and balance calculations.
  - `insight_service.py`: Analytics aggregations, burn rate pacing, and breakdown metrics.
  - `csv_service.py`: CSV import parsing and export streaming.

## Development Commands
```bash
# Run server locally
uv run python manage.py runserver 8000

# Run automated tests
uv run python manage.py test

# System / model check
uv run python manage.py check

# Run migrations
uv run python manage.py migrate
```

For complete architectural details, see [CLAUDE.md](file:///Users/xz2/Documents/Personal/repos/jajan/backend/CLAUDE.md).
