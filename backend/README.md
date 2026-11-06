# xzapp Backend Service

REST API backend for xzapp: Django project package `xzapp` with two apps, `finance` (personal financial ledger tracking monthly income and expenses across customizable boards, under `/api/finance/`) and `todo` (projects, tasks, tags, under `/api/todo/`).

## Finance features
- **Django 6.x + Django REST Framework** with Python 3.14 managed by `uv`.
- **Month-Of-Book (MOB) engine**: Calendar Month-Of-Book tracking, automated monthly period generation, and copying the previous month's plan (income, allocation and recurring rows) forward.
- **Income pool, allocations & carry-over**: Board-level categories (one income pool; rollover, budgeted or flow budget mode), cumulative carry-over per rollover category, and ledger chaining across months.
- **Paid & Expected tracking**: Unsettled expense forecasting alongside reconciled cash balances.
- **Insights & Analytics**: Pacing analytics, multi-board aggregation, category utilization, and weekly/monthly trends.
- **Engagement**: name suggestions per board, a needs-attention inbox across boards, and month-end review (settle unpaid rows, mark a month reviewed).
- **CSV Data Exchange**: Bulk transaction import with automated MOB routing and export.

## Todo features
- Projects -> tasks -> subtasks (up to 10 levels), tags, deadlines, priorities, markdown descriptions.
- Subtree move and sibling reorder, cross-project Today / Upcoming queries via task filters.

## Architecture
- `finance/models.py`: Domain models (`Board`, `MOB`, `Category`, `Transaction`).
- `finance/serializers.py`: DRF serializers with category name validation and transaction sign handling.
- `finance/views.py`: ViewSets exposing REST APIs.
- `finance/services/`: Modular domain business logic:
  - `mob_service.py`: MOB creation and plan copy-forward, carry-over, starting balance chaining, and balance calculations.
  - `insight_service.py`: Analytics aggregations, burn rate pacing, and breakdown metrics.
  - `csv_service.py`: CSV import parsing and export streaming.
- `todo/`: models (`Project`, `Tag`, `Task`), `services.py` (ordering, moves, tags), serializers, viewsets and tests.
- `xzapp/`: settings and root URL routing.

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
