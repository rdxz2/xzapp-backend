# Jajan Backend Service

REST API backend for Jajan, a personal financial ledger tracking monthly income and expenses across customizable boards.

## Features
- **Django 6.x + Django REST Framework** with Python 3.14 managed by `uv`.
- **Month-Of-Book (MOB) engine**: Calendar Month-Of-Book tracking, automated monthly period generation, and copying the previous month's plan (income, allocation and recurring rows) forward.
- **Income pool, allocations & carry-over**: Board-level categories (one income pool; rollover, budgeted or flow budget mode), cumulative carry-over per rollover category, and ledger chaining across months.
- **Paid & Expected tracking**: Unsettled expense forecasting alongside reconciled cash balances.
- **Insights & Analytics**: Pacing analytics, multi-board aggregation, category utilization, and weekly/monthly trends.
- **Engagement**: name suggestions per board, a needs-attention inbox across boards, and month-end review (settle unpaid rows, mark a month reviewed).
- **CSV Data Exchange**: Bulk transaction import with automated MOB routing and export.

## Architecture
- `jajan/models.py`: Domain models (`Board`, `MOB`, `Category`, `Transaction`).
- `jajan/serializers.py`: DRF serializers with category name validation and transaction sign handling.
- `jajan/views.py`: ViewSets exposing REST APIs.
- `jajan/services/`: Modular domain business logic:
  - `mob_service.py`: MOB creation and plan copy-forward, carry-over, starting balance chaining, and balance calculations.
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

For complete architectural details, see [CLAUDE.md](CLAUDE.md).
