# Backend Service & Architecture Guide (`CLAUDE.md`)

This guide outlines the backend architecture, service structure, API endpoints, database models, business logic (MOB and ledger chaining), and code locations for the Jajan API service. Use this lookup to instantly identify which file and class/method handles each functionality.

---

## 1. Tech Stack & Architecture
- **Language & Runtime**: Python 3.14 with `uv` package manager
- **Web Framework**: Django 6.x (`jajan_project`) + Django REST Framework (`djangorestframework`)
- **Database**: PostgreSQL (`psycopg[binary]`) via Docker; SQLite fallback (`db.sqlite3`) for local testing
- **CORS**: `django-cors-headers` allowing local Vite dev origin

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
    ├── models.py               # Board, Category, Transaction models + MOB calculation logic
    ├── serializers.py          # DRF Serializers, validation, and auto-sign handling
    ├── views.py                # ViewSets (BoardViewSet with mob_data, CategoryViewSet, TransactionViewSet)
    ├── urls.py                 # API router endpoints (/boards/, /categories/, /transactions/)
    ├── admin.py                # Django admin site configuration
    ├── apps.py                 # AppConfig declaration
    ├── migrations/             # Database migration files
    └── tests.py                # Automated backend unit and integration tests
```

---

## 3. Core Domain Models (`jajan/models.py`)

### `Board`
- Represents a user ledger/budget bucket (e.g. "Monthly Budget", "Savings").
- **Fields**:
  - `user`: Foreign key to `auth.User` (nullable for single-tenant mode).
  - `name`: CharField (max 100).
  - `reset_day`: PositiveSmallIntegerField (1-28, default: 1).
  - `initial_starting_balance`: DecimalField (default `0.00`).
  - `created_at`, `updated_at`: DateTimeField.
- **Key Method**: `get_period_for_mob(mob_str: str) -> (date, date)`:
  - If `reset_day == 1`: MOB `YYYY-MM` is the full calendar month (`YYYY-MM-01` to last day of month).
  - If `reset_day > 1`: Period ends on `reset_day - 1` of MOB month and starts on `reset_day` of previous month (e.g. MOB `2026-02`, reset 25 -> `2026-01-25` to `2026-02-24`).

### `Category`
- Represents a grouping column within a board.
- **Fields**:
  - `board`: ForeignKey to `Board` (`related_name='categories'`).
  - `name`: CharField (max 100).
  - `category_type`: TextChoices (`'income'` or `'expense'`).
  - `order`: PositiveIntegerField (for column display ordering).

### `Transaction`
- Represents individual monetary records assigned to a date and category.
- **Fields**:
  - `category`: ForeignKey to `Category` (`related_name='transactions'`).
  - `date`: DateField (indexed for query performance).
  - `name`: CharField (max 255).
  - `amount`: DecimalField (stored as **positive** for income, **negative** for expenses).
  - `note`: TextField (optional notes).

---

## 4. API Endpoints & ViewSets Lookup

| Endpoint | HTTP Method | View / Action | Description & Business Logic | File & Location |
| :--- | :--- | :--- | :--- | :--- |
| `/api/boards/` | `GET` | `BoardViewSet.list` | List all boards with nested category outlines | `jajan/views.py` (`BoardViewSet`) |
| `/api/boards/` | `POST` | `BoardViewSet.create` | Create new board; automatically seeds default "Income" & "Expenses" categories | `jajan/serializers.py` (`BoardSerializer.create`) |
| `/api/boards/{id}/` | `GET`, `PUT`, `DELETE` | `BoardViewSet` default | Retrieve, update, or delete board | `jajan/views.py` (`BoardViewSet`) |
| `/api/boards/{id}/mob_data/?mob=YYYY-MM` | `GET` | `BoardViewSet.mob_data` | Core MOB endpoint: calculates date range, ledger chained starting balance, period income/expenses, net change, ending balance, remaining percentage, and categorized transactions | `jajan/views.py` (`mob_data`) |
| `/api/categories/` | `GET`, `POST` | `CategoryViewSet` | List categories or add dynamic custom category to a board | `jajan/views.py` (`CategoryViewSet`) |
| `/api/categories/{id}/` | `GET`, `PUT`, `DELETE` | `CategoryViewSet` | Retrieve, update, or delete category | `jajan/views.py` (`CategoryViewSet`) |
| `/api/transactions/` | `POST` | `TransactionViewSet.create` | Add transaction; automatically negates amount if category is expense or preserves positive if income | `jajan/serializers.py` (`TransactionSerializer.create`) |
| `/api/transactions/{id}/` | `GET`, `PATCH`, `DELETE` | `TransactionViewSet` | Retrieve, partial update (name, note, amount), or delete transaction | `jajan/views.py` (`TransactionViewSet`) |
| `/api/transactions/{id}/move_date/` | `POST` | `TransactionViewSet.move_date` | Update transaction `date` to a new date payload (`{ "date": "YYYY-MM-DD" }`) | `jajan/views.py` (`move_date`) |

---

## 5. Key Business Logic Rules

1. **Ledger Chaining Calculation (`jajan/views.py:53-59`)**:
   - Starting balance for any MOB = `board.initial_starting_balance` + Sum of all transactions before `start_date` (`Transaction.objects.filter(category__board=board, date__lt=start_date)`).
2. **Amount Signs & Normalization (`jajan/serializers.py:23-41`)**:
   - Frontend passes positive amounts. `TransactionSerializer` converts amount to negative if `category.category_type == 'expense'`.
3. **Board Seeding (`jajan/serializers.py:78-93`)**:
   - Creating a board automatically creates two initial categories: `Income` (type income, order 0) and `Expenses` (type expense, order 1).

---

## 6. Development & Test Commands
- Run backend locally: `uv run python manage.py runserver 8000`
- Run migrations: `uv run python manage.py migrate`
- Create migrations: `uv run python manage.py makemigrations`
- Run test suite: `uv run python manage.py test`
- Manage packages with uv: `uv add <package>` or `uv remove <package>`
