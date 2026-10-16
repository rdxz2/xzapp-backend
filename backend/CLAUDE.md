# Backend Service & Architecture Guide (`CLAUDE.md`)

This guide outlines the backend architecture, service structure, API endpoints, database models, business logic (MOB, ledger chaining, and insights aggregation), and code locations for the Jajan API service. Use this lookup to instantly identify which file and class/method handles each functionality.

---

## 1. Tech Stack & Architecture
- **Language & Runtime**: Python 3.14 with `uv` package manager
- **Web Framework**: Django 6.x (`jajan_project`) + Django REST Framework (`djangorestframework`)
- **Database**: PostgreSQL (`psycopg[binary]`) via Docker; SQLite fallback (`db.sqlite3`) for local testing
- **CORS**: `django-cors-headers` allowing local Vite dev origin
- **Architecture Pattern**: ViewSet controllers delegate heavy business calculations and file parsing to dedicated service modules under `jajan/services/`.

---

## 2. Directory Structure
```
backend/
├── pyproject.toml              # Dependencies and Python version requirements
├── uv.lock                     # uv lockfile
├── manage.py                   # Django CLI management script
├── db.sqlite3                  # Local SQLite database (fallback)
├── jajan_project/              # Project settings & root routing
│   ├── settings.py             # App configurations, database setup, REST framework config, CORS
│   ├── urls.py                 # Root URL router (mounts /api/ to jajan.urls)
│   ├── wsgi.py                 # WSGI entry point
│   └── asgi.py                 # ASGI entry point
└── jajan/                      # Main application module
    ├── models.py               # Board, MOB, Category, Transaction, UserSettings models + date calculations
    ├── serializers.py          # DRF Serializers, validation, budget enforcement, and sign handling
    ├── views.py                # ViewSets (BoardViewSet, MOBViewSet, CategoryViewSet, TransactionViewSet) + UserSettingsView
    ├── urls.py                 # API router endpoints (/boards/, /mobs/, /categories/, /transactions/)
    ├── admin.py                # Django admin site configuration
    ├── apps.py                 # AppConfig declaration
    ├── migrations/             # Database migration files
    ├── tests.py                # Automated backend unit and integration tests
    └── services/               # Dedicated domain business services
        ├── __init__.py         # Service entry points
        ├── mob_service.py      # Period calculation, auto-cloning categories, ledger chaining, paid/expected stats
        ├── insight_service.py  # Multi-board & multi-MOB analytics, trend aggregations, and cycle pacing
        └── csv_service.py      # Flexible CSV import with automatic MOB routing and CSV export
```

---

## 3. Core Domain Models (`jajan/models.py`)

### `Board`
- Represents a user ledger/budget bucket (e.g. "Monthly Budget", "Savings").
- **Fields**:
  - `user`: Foreign key to `auth.User` (nullable for single-tenant mode).
  - `name`: CharField (max 100).
  - `income`: DecimalField (default `0.00`, default monthly income for this board).
  - `monthly_budget`: DecimalField (default `0.00`, spending target limit per MOB).
  - `created_at`, `updated_at`: DateTimeField.
- **Key Methods**:
  - `get_period_for_mob(mob_str: str) -> (date, date)`: Calculates start and end dates for the calendar month.
  - `get_mob_for_date(target_date: date) -> str`: Maps any date to its corresponding `YYYY-MM` string.

### `MOB` (Month-Of-Book)
- Represents an instance of a month period on a specific board.
- **Fields**:
  - `board`: ForeignKey to `Board` (`related_name='mobs'`).
  - `mob_str`: CharField (max 7, e.g. `'2026-10'`).
  - `start_date`, `end_date`: DateField (indexed).
  - `income`: DecimalField (total defined income for this MOB, defaults to `board.income`).
  - `created_at`, `updated_at`: DateTimeField.
  - Unique together: `('board', 'mob_str')`.

### `Category`
- Represents a dynamic column within a specific MOB.
- **Fields**:
  - `mob`: ForeignKey to `MOB` (`related_name='categories'`).
  - `name`: CharField (max 100).
  - `order`: PositiveIntegerField (for column display ordering).
  - `monthly_budget`: DecimalField (default `0.00`, base target spending limit).
  - `starting_balance`: DecimalField (default `0.00`, carryover from prior month or manual starting amount).
  - `created_at`: DateTimeField.
- **Key Methods**: `planned_budget` (`monthly_budget + starting_balance`, 0 = no limit), `get_spent()`, `get_extra_income()`, `get_quota()` (planned budget + income transactions); each sum counts paid and unpaid transactions and can exclude one transaction id.
- **Effective Budget & Overspend Protection**:
  - Quota = `get_quota()`, enforced only when `planned_budget > 0`.
  - `check_category_quota()` (`jajan/serializers.py`) blocks with HTTP 400 any transaction create/update/delete that leaves category expenses above the quota: new or larger expenses, and lowering, flipping to expense, moving out or deleting (`TransactionViewSet.perform_destroy`) income.
  - If board `monthly_budget` is configured (> 0), total expenses in the MOB cannot exceed board monthly budget (category income does not raise it).
  - When cloning categories into a new MOB, `max(0, quota - spent)` of the previous month is assigned to `starting_balance`.

### `Transaction`
- Represents individual monetary records assigned to a date and category.
- **Fields**:
  - `category`: ForeignKey to `Category` (`related_name='transactions'`).
  - `date`: DateField (indexed for query performance).
  - `name`: CharField (max 255).
  - `amount`: DecimalField (positive for income, negative for expenses).
  - `is_paid`: BooleanField (default `True`, denotes whether settled).
  - `note`: TextField (optional notes).
  - `created_at`, `updated_at`: DateTimeField.

### `UserSettings`
- Global UI preferences; single-tenant mode keeps one row with `user=None` (created on first access).
- **Fields**:
  - `user`: OneToOneField to `auth.User` (nullable).
  - `expense_shade_min`: DecimalField (default `0.00`): expenses below this absolute amount are shown grey.
  - `expense_shade_max`: DecimalField (default `1000000.00`): expenses at or above it get the deepest red.
  - `income_shade_min`: DecimalField (default `0.00`): income below this amount is shown grey.
  - `income_shade_max`: DecimalField (default `1000000.00`): income at or above it gets the deepest green.
  - `updated_at`: DateTimeField.
- Validation (`UserSettingsSerializer`): for each range (expense, income) independently, min >= 0 and max > min.

---

## 4. API Endpoints & ViewSets Lookup

| Endpoint | HTTP Method | View / Action | Description & Business Logic | Delegate Location |
| :--- | :--- | :--- | :--- | :--- |
| `/api/boards/` | `GET`, `POST` | `BoardViewSet` | List boards or create a new board | `BoardViewSet` |
| `/api/boards/{id}/` | `GET`, `PATCH`, `DELETE` | `BoardViewSet` | Retrieve, update board properties, or delete board | `BoardViewSet` |
| `/api/boards/{id}/mob_data/?mob=YYYY-MM` | `GET` | `BoardViewSet.mob_data` | Core MOB endpoint: calculates dates, ledger chaining, paid ending balance, expected stats, and categorized transactions | `services/mob_service.py:get_mob_data` |
| `/api/boards/{id}/import_csv/` | `POST` | `BoardViewSet.import_csv` | Multipart CSV upload; parses transactions and auto-assigns MOB/category | `services/csv_service.py:import_board_csv` |
| `/api/boards/{id}/export_csv/` | `GET` | `BoardViewSet.export_csv` | Downloads CSV export of all transactions across all categories/MOBs for board | `services/csv_service.py:export_board_csv` |
| `/api/boards/insights/` | `GET` | `BoardViewSet.insights` | Multi-board and multi-MOB analytics (trends, cumulative daily pacing, category breakdown) | `services/insight_service.py:calculate_insights` |
| `/api/mobs/` | `GET`, `POST` | `MOBViewSet` | List or create MOB records | `MOBViewSet` |
| `/api/mobs/{id}/` | `GET`, `PATCH`, `DELETE` | `MOBViewSet` | Retrieve or update MOB defined income | `MOBViewSet` |
| `/api/categories/` | `GET`, `POST` | `CategoryViewSet` | List categories or add category to an MOB | `CategoryViewSet` |
| `/api/categories/{id}/` | `GET`, `PATCH`, `DELETE` | `CategoryViewSet` | Update category name/budget or delete category | `CategoryViewSet` |
| `/api/categories/{id}/import_csv/` | `POST` | `CategoryViewSet.import_csv` | Import CSV directly into a specific category | `services/csv_service.py:import_category_csv` |
| `/api/categories/reorder/` | `POST` | `CategoryViewSet.reorder` | Bulk updates column ordering: `{ "category_ids": [1, 2, 3] }` | `CategoryViewSet.reorder` |
| `/api/transactions/` | `POST` | `TransactionViewSet.create` | Create transaction with auto-sign assignment and budget validation | `TransactionSerializer.create` |
| `/api/transactions/{id}/` | `GET`, `PATCH`, `DELETE` | `TransactionViewSet` | Retrieve, edit (amount, date, paid, note), or delete transaction | `TransactionViewSet` |
| `/api/settings/` | `GET`, `PATCH` | `UserSettingsView` | Get (auto-creating defaults) or partially update the global settings singleton | `UserSettingsView` |
| `/api/transactions/{id}/move_date/` | `POST` | `TransactionViewSet.move_date` | Moves transaction date: `{ "date": "YYYY-MM-DD" }` | `TransactionViewSet.move_date` |

---

## 5. Key Business Logic Rules

1. **MOB Generation & Category Inheritance (`jajan/services/mob_service.py`)**:
   - When a user views an MOB that does not exist:
     - If it is the current calendar cycle (today falls within the period), it is automatically created.
     - Otherwise, the frontend prompts the user to initialize (`auto_create=true`).
   - Categories are cloned from the latest existing MOB on that board with identical names, orders, and monthly budgets; `starting_balance` = `max(0, prior quota - prior spent)` (quota includes category income; spent counts paid and unpaid expenses).
   - If no previous MOB exists, initializes a default `"Expenses"` category with budget `0.00`.

2. **Ledger Chaining Calculation (`jajan/services/mob_service.py`)**:
   - `starting_balance` = (Sum of `income` of MOBs with `mob_str` < current) + (Sum of paid transactions in those MOBs).
   - Starting balance for the earliest MOB is always `0.00`.

3. **Paid vs Expected Tracking (`jajan/services/mob_service.py`)**:
   - `is_paid=True` transactions contribute to actual `total_income`, `total_expenses`, `net_change`, `ending_balance`, and `remaining_percentage`.
   - All transactions (paid + unpaid) calculate `expected_income`, `expected_expenses`, `expected_net_change`, `expected_ending_balance`, and `expected_percentage`.

4. **Category Budget Validation (`jajan/serializers.py`)**:
   - Category budget cannot exceed unallocated MOB income.
   - Category budget cannot be reduced so that its quota (including category income) falls below already recorded expenses.
   - Transaction changes cannot leave category expenses above the quota (`check_category_quota`).

---

## 6. Tests & Commands
- Tests: single file `jajan/tests.py`; run one with `uv run python manage.py test jajan.tests.<Class>.<test>`. Tests use SQLite.
- Run backend locally: `uv run python manage.py runserver 8000`
- Run migrations (user-run only): `uv run python manage.py migrate`
- Create migrations: `uv run python manage.py makemigrations jajan`
- Run test suite: `uv run python manage.py test`
- Type / syntax check: `uv run python manage.py check`
- Manage packages with uv: `uv add <package>` or `uv remove <package>`
