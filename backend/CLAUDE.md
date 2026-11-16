# Backend Service & Architecture Guide (`CLAUDE.md`)

This guide outlines the backend architecture, service structure, API endpoints, database models, business logic (MOB, ledger chaining, and insights aggregation), and code locations for the xzapp API (apps `finance` and `todo`). Use this lookup to instantly identify which file and class/method handles each functionality.

---

## 1. Tech Stack & Architecture
- **Language & Runtime**: Python 3.14 with `uv` package manager
- **Web Framework**: Django 6.x (project package `xzapp`, apps `finance` and `todo`) + Django REST Framework (`djangorestframework`)
- **Database**: PostgreSQL (`psycopg[binary]`) via Docker when `DB_HOST` is set; otherwise SQLite (`SQLITE_PATH`, default `db.sqlite3`) for local testing
- **CORS**: `django-cors-headers` allowing local Vite dev origin
- **Architecture Pattern**: ViewSet controllers delegate heavy business calculations and file parsing to dedicated service modules under `finance/services/` (finance) and `todo/services.py` (todo).

---

## 2. Directory Structure
```
backend/
├── pyproject.toml              # Dependencies and Python version requirements
├── uv.lock                     # uv lockfile
├── manage.py                   # Django CLI management script
├── xzapp/                      # Project settings & root routing
│   ├── settings.py             # App configurations, database setup, REST framework config, CORS
│   ├── urls.py                 # Root URL router (/api/finance/ -> finance.urls, /api/todo/ -> todo.urls)
│   ├── wsgi.py                 # WSGI entry point
│   └── asgi.py                 # ASGI entry point
├── todo/                       # Todo app (see section 7)
└── finance/                    # Finance app
    ├── models.py               # Board, MOB, Category, Transaction, UserSettings models + date calculations
    ├── serializers.py          # DRF Serializers, category name/board validation, and sign handling
    ├── views.py                # ViewSets (BoardViewSet, MOBViewSet, CategoryViewSet, TransactionViewSet) + UserSettingsView
    ├── urls.py                 # API router endpoints (/boards/, /mobs/, /categories/, /transactions/)
    ├── admin.py                # Django admin site configuration
    ├── apps.py                 # AppConfig declaration
    ├── migrations/             # Database migration files
    ├── tests.py                # Automated backend unit and integration tests
    └── services/               # Dedicated domain business services
        ├── __init__.py         # Service entry points
        ├── mob_service.py      # MOB creation + plan copy-forward, default categories, carry-over, ledger chaining, paid/expected stats
        ├── insight_service.py  # Multi-board & multi-MOB analytics, trend aggregations, and cycle pacing
        ├── csv_service.py      # Flexible CSV import with automatic MOB routing and CSV export
        ├── suggestion_service.py # Names used on a board with their latest category and amount (autocomplete, quick add)
        ├── attention_service.py  # Needs-attention inbox across boards (overdue/due-soon planned rows, over budget, negative pool, months to review)
        └── review_service.py     # Month-end review: settle unpaid rows (pay / delete / move to next MOB), mark a MOB reviewed
```

---

## 3. Finance Domain Models (`finance/models.py`)

### `Board`
- Represents a user ledger/budget bucket (e.g. "Monthly Budget", "Savings").
- **Fields**: `user` (FK to `auth.User`, nullable for single-tenant mode), `name` (max 100), `created_at`, `updated_at`.
- **Key Methods**:
  - `get_period_for_mob(mob_str: str) -> (date, date)`: Calculates start and end dates for the calendar month.
  - `get_mob_for_date(target_date: date) -> str`: Maps any date to its corresponding `YYYY-MM` string.

### `MOB` (Month-Of-Book)
- Represents an instance of a month period on a specific board.
- **Fields**: `board` (FK, `related_name='mobs'`), `mob_str` (e.g. `'2026-10'`), `start_date`, `end_date` (indexed), `reviewed_at` (nullable DateTimeField, set by the month-end review), `created_at`, `updated_at`. Unique together: `('board', 'mob_str')`.

### `Category`
- Board-level column shared by every MOB of the board (stable id across months).
- **Fields**:
  - `board`: ForeignKey to `Board` (`related_name='categories'`).
  - `name`: CharField (max 100); unique per board case-insensitively (`unique_category_name_per_board`, on `Lower('name')`).
  - `order`: PositiveIntegerField (board-wide display order).
  - `color`: CharField `#rrggbb` (lowercase); defaults to `random_category_color()`, a random pick from `CATEGORY_COLOR_POOL` (20 colors, `finance/models.py`, mirrored in `frontend/src/finance/utils/categoryColors.ts`).
  - `is_income`: BooleanField; at most one per board (`unique_income_category_per_board`, partial unique constraint).
  - `budget_mode`: `'rollover'`, `'budgeted'` or `'flow'` (default; `Category.ROLLOVER` / `BUDGETED` / `FLOW`, `FUNDED_MODES` = rollover and budgeted), ignored for the income category.
  - `archived_from`: `'YYYY-MM'` or null; hidden from that MOB onward unless the MOB has rows in it.
  - `created_at`: DateTimeField.
- **Key Methods**: `is_visible_in(mob_str)`, `is_funded` (property: spending category in rollover or budgeted mode), `is_flow` (property: spending category in flow mode, which takes no positive rows).
- **Income category guard**: `protect_income_category` (`pre_delete` receiver in `finance/models.py`) raises `ProtectedError` for any delete of the income category (instance, queryset, admin, shell) unless the delete originates from its `Board` (cascade). `CategoryViewSet.destroy` also returns 400 before deleting.

### `Transaction`
- **Fields**:
  - `category`: ForeignKey to `Category` (`related_name='transactions'`).
  - `mob`: ForeignKey to `MOB` (`related_name='transactions'`); must belong to the category's board.
  - `date`: DateField (indexed; any date is allowed within a MOB).
  - `name`: CharField (max 255).
  - `amount`: DecimalField (signed).
  - `is_paid`: BooleanField (default `True`; unpaid = planned).
  - `is_recurring`: BooleanField (default `False`); copied into the next MOB as an unpaid row.
  - `note`: TextField (optional notes).
  - `created_at`, `updated_at`: DateTimeField.
- **`kind` property** (serialized read-only): `income` (row of the income category), `allocation` (positive row of a spending category; flow categories refuse new ones, rows saved before that rule are ignored by every figure), `expense` (negative row of a spending category).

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

## 4. Finance API Endpoints & ViewSets Lookup

| Endpoint | HTTP Method | View / Action | Description & Business Logic | Delegate Location |
| :--- | :--- | :--- | :--- | :--- |
| `/api/finance/boards/` | `GET`, `POST` | `BoardViewSet` | List boards or create a new board (also creates its "Income" category; no spending category) | `BoardViewSet.perform_create` |
| `/api/finance/boards/{id}/` | `GET`, `PATCH`, `DELETE` | `BoardViewSet` | Retrieve, update board properties, or delete board | `BoardViewSet` |
| `/api/finance/boards/{id}/mob_data/?mob=YYYY-MM` | `GET` | `BoardViewSet.mob_data` | Core MOB endpoint: MOB creation, `reviewed_at`, visible categories (with `color`, `budget_mode`) with `carryover` and rows, paid/expected stats, `allocated`/`flow_spent`/`unallocated` | `services/mob_service.py:get_mob_data` |
| `/api/finance/boards/{id}/suggestions/` | `GET` | `BoardViewSet.suggestions` | One entry per transaction name (case-insensitive, trimmed): latest spelling, `category`, signed `amount`, `count`, `last_date`; most used first, up to 300 | `services/suggestion_service.py:get_name_suggestions` |
| `/api/finance/boards/attention/` | `GET` | `BoardViewSet.attention` | Needs-attention inbox (optional `board_ids`): `overdue` and `due_soon` (`{ total, items }`, first 50 rows each), `over_budget`, `negative_pool`, `unreviewed`, `count` (actionable items, without due-soon rows); reads only, never creates a MOB | `services/attention_service.py:get_attention` |
| `/api/finance/boards/{id}/import_csv/` | `POST` | `BoardViewSet.import_csv` | Multipart CSV upload; parses transactions and auto-assigns MOB/category | `services/csv_service.py:import_board_csv` |
| `/api/finance/boards/{id}/export_csv/` | `GET` | `BoardViewSet.export_csv` | Downloads CSV export of all transactions across all categories/MOBs for board | `services/csv_service.py:export_board_csv` |
| `/api/finance/boards/insights/` | `GET` | `BoardViewSet.insights` | Multi-board and multi-MOB analytics (trends, cumulative daily pacing, category breakdown) | `services/insight_service.py:calculate_insights` |
| `/api/finance/mobs/` | `GET`, `POST` | `MOBViewSet` | List or create MOB records (plain CRUD; the UI creates MOBs through `mob_data`) | `MOBViewSet` |
| `/api/finance/mobs/{id}/` | `GET`, `PATCH`, `DELETE` | `MOBViewSet` | Retrieve, update or delete a MOB (`reviewed_at` is read only) | `MOBViewSet` |
| `/api/finance/mobs/{id}/resolve_unpaid/` | `POST` | `MOBViewSet.resolve_unpaid` | Month-end review: `{ "transaction_ids": [...], "action": "pay" \| "delete" \| "move" }` on this MOB's unpaid rows (other ids ignored); `move` targets the next MOB (created with the plan copied when missing), same day clamped; returns `count` (and `target_mob`) | `services/review_service.py:resolve_unpaid` |
| `/api/finance/mobs/{id}/mark_reviewed/` | `POST` | `MOBViewSet.mark_reviewed` | `{ "reviewed": true \| false }` sets `reviewed_at` to now or clears it; returns the MOB | `services/review_service.py:mark_reviewed` |
| `/api/finance/categories/?board={id}` | `GET`, `POST` | `CategoryViewSet` | List a board's categories or create one (`{ board, name, color?, budget_mode? }`, no color = random pool color, no mode = flow); creating an archived name restores it (with the given color and mode, if any) | `CategorySerializer` |
| `/api/finance/categories/{id}/` | `GET`, `PATCH` | `CategoryViewSet` | Rename, recolor or switch the budget mode of a category (`name`, `color`, `budget_mode`) | `CategorySerializer` |
| `/api/finance/categories/{id}/?mob=YYYY-MM` | `DELETE` | `CategoryViewSet.destroy` | Delete its rows from that MOB onward and archive it (or delete it when no rows are left); 400 for the income category; without `mob` deletes the category and all its rows | `CategoryViewSet.destroy` |
| `/api/finance/categories/{id}/import_csv/` | `POST` | `CategoryViewSet.import_csv` | Import CSV into a category; each row goes to the MOB of its `trx_date` | `services/csv_service.py:import_category_csv` |
| `/api/finance/categories/reorder/` | `POST` | `CategoryViewSet.reorder` | Bulk updates board-wide category ordering: `{ "category_ids": [1, 2, 3] }` | `CategoryViewSet.reorder` |
| `/api/finance/transactions/` | `POST` | `TransactionViewSet.create` | Create transaction (`category`, `mob`, ...) with auto-sign from `type`; no budget limits | `TransactionSerializer` |
| `/api/finance/transactions/{id}/` | `GET`, `PATCH`, `DELETE` | `TransactionViewSet` | Retrieve, edit (amount, date, paid, recurring, note), or delete transaction | `TransactionViewSet` |
| `/api/finance/settings/` | `GET`, `PATCH` | `UserSettingsView` | Get (auto-creating defaults) or partially update the global settings singleton | `UserSettingsView` |
| `/api/finance/transactions/{id}/move_date/` | `POST` | `TransactionViewSet.move_date` | Moves transaction date: `{ "date": "YYYY-MM-DD" }` | `TransactionViewSet.move_date` |

---

## 5. Finance Business Logic
The rules themselves live in the root `CLAUDE.md` ("Core business rules"); this maps them to code.

1. **MOB creation (`services/mob_service.py`)**: `get_or_create_mob()` runs `ensure_income_category()` and, for a new MOB, `copy_plan_forward()` (previous MOB's income rows, rollover and budgeted allocations and recurring rows as unpaid rows, same day clamped). `get_mob_data()` auto-creates the current MOB, or any MOB with `auto_create=true`, else returns `exists: False`. CSV imports call `get_or_create_mob(copy_plan=False)`.
2. **Carry-over (`get_category_carryovers()`)**: per category id, cumulative over earlier MOBs, paid and unpaid; budgeted and flow categories get none (`NO_CARRYOVER`); the income category's value is its rows minus all earlier rollover allocations and all earlier budgeted and flow expenses. Row filters (`EXPENSES`, `FLOW_EXPENSES`, `ALLOCATIONS`, `ROLLOVER_ALLOCATIONS`, `REAL_MONEY`, `NO_CARRYOVER`) are module constants of `mob_service.py`.
3. **Pool and budgets (`get_pool_plan()`, `get_funded_remaining()`)**: the pool plan of a MOB (allocated, flow spent, unallocated) and each funded category's remaining balance (carry-over + allocations - expenses, all rows); used by `get_mob_data()` and the needs-attention inbox.
4. **Stats (`get_mob_data()`)**: real money = income-category rows + negative rows of spending categories. Paid: `starting_balance`, `total_income`, `total_expenses`, `net_change`, `ending_balance`, `remaining_percentage`. All rows: `expected_starting_balance` (= sum of carry-overs), `expected_income`, `expected_expenses`, `expected_net_change`, `expected_ending_balance`, `expected_percentage`, plus `allocated` (this MOB's rollover and budgeted allocations), `flow_spent` (this MOB's flow expenses, positive) and `unallocated` (pool carry-over + expected income - allocated - flow_spent).
5. **Validation (`serializers.py`)**: category names trimmed and unique per board (case-insensitive), category `color` trimmed, lowercased and checked against `#rrggbb` (`HEX_COLOR`), categories cannot change board, transaction `mob` required and on the category's board. A flow category refuses positive rows (`TransactionSerializer.validate`, checked only when `category`, `amount` or `type` is sent, so older rows stay editable), and `CategorySerializer.validate` refuses switching a category to flow while it has positive rows (message gives the count). No budget or overspend checks.
6. **Insights (`services/insight_service.py`)**: income = income-category rows, expenses = expense rows, budget = allocation rows of rollover and budgeted categories (per board, per MOB, per category); budget utilization (summary and per board) compares their expenses with the budget, so flow spending is not counted against it; allocations are excluded from weekly/daily/top-expense figures.
7. **CSV (`services/csv_service.py`)**: a category created by a board import is rollover when the file has positive rows for it, otherwise flow; positive rows for an existing flow category fail the import (board and category imports); `is_recurring` is not part of the CSV; columns `mob_date` (optional), `trx_date`, `category`, `name`, `amount`, `note`, `is_paid` (optional, default true). Categories matched case-insensitively by name on the board and created when missing (with a random pool color); export writes the same columns.
8. **Month-end review and needs attention** (root `CLAUDE.md` rules 9 and 10): `review_service.resolve_unpaid()` / `mark_reviewed()` and `attention_service.get_attention()` (`DUE_SOON_DAYS` = 7, `MAX_ROWS` = 50 per row list; takes an optional `today` for tests).

## 6. Tests & Commands
- Tests: one file per app, `finance/tests.py` and `todo/tests.py`; run one with `uv run python manage.py test finance.tests.<Class>.<test>`. Tests use SQLite.
- Run backend locally: `uv run python manage.py runserver 8000`
- Run migrations (user-run only): `uv run python manage.py migrate`
- Create migrations: `uv run python manage.py makemigrations finance` (or `todo`)
- Run test suite: `uv run python manage.py test`
- Type / syntax check: `uv run python manage.py check`
- Manage packages with uv: `uv add <package>` or `uv remove <package>`

---

## 7. Todo App (`todo/`)
Business rules: root `CLAUDE.md` ("Todo").

### Files
- `todo/models.py`: `Project` (name, emoji, color, is_archived, position), `Tag` (name unique case-insensitive, color), `Task` (project, parent, depth, title, description markdown, deadline, deadline_has_time, priority 1-4, is_completed, completed_at, position, tags M2M), `Comment` (task FK cascade `related_name='comments'`, user FK to `auth.User` with `PROTECT`, is_mcp, body markdown, created_at, updated_at). `MAX_DEPTH`, `COLOR_POOL`.
- `todo/services.py`: annotated querysets (project stats, tag counts, task child counts), `ancestors_map` (breadcrumbs, one query per level), `descendant_ids` / `subtree_height`, `place_new_task`, `set_completed`, `complete_finished_parents` (called by `TaskSerializer.update` when a task is completed), `move_task`, `reorder_tasks` / `reorder_projects` (subset reorder), `resolve_tags`; comments: `is_mcp_request` (reads the `X-Todo-Client` header, `CLIENT_HEADER`), `comment_author` (get-or-create of the `HUMAN_USERNAME` = `me` / `MCP_USERNAME` = `mcp` users, no usable password), `comment_queryset`, `check_comment_writable` (403 when the MCP server touches a non-MCP comment).
- `todo/serializers.py`: `ProjectSerializer`, `TagSerializer`, `TaskSerializer` (read: `project_detail`, `tags`, `ancestors`, `child_count`, `child_done_count`, `comment_count`; write: `tag_names`; project/parent only on create), `CommentSerializer` (read: `user` as `{id, username, name}`, `is_mcp`; write: `task` on create only, `body` trimmed and non-empty), `MoveTaskSerializer`, `ReorderSerializer`.
- `todo/views.py`, `todo/urls.py`: DRF viewsets under `/api/todo/`.
- `todo/events.py`: live updates. `publish(client)` records a todo write in an in-memory broker (`threading.Condition`, last 100 events); `stream()` is the SSE generator; `publish_changes` is the middleware that publishes every successful non-GET `/api/todo/` request (client = `X-Todo-Client` header). Registered last in `MIDDLEWARE` in `xzapp/settings.py`. The broker is in memory, so run a single backend process.
- `todo/tests.py`: API tests (run `uv run python manage.py test todo`).

Aggregated querysets need an explicit `order_by`: Django ignores `Meta.ordering` on GROUP BY queries.

### Endpoints
| Method | Path | Notes |
| :--- | :--- | :--- |
| GET/POST | `/api/todo/projects/` | `?archived=false` (default) / `true` / `all`; stats: total, completed (task or any ancestor completed), pending, overdue (open only) |
| GET/PATCH/DELETE | `/api/todo/projects/<id>/` | delete cascades to tasks |
| POST | `/api/todo/projects/reorder/` | `{"ids": [...]}` |
| GET/POST | `/api/todo/tags/` | counts: `task_count`, `open_task_count` |
| GET/PATCH/DELETE | `/api/todo/tags/<id>/` | |
| GET/POST | `/api/todo/tasks/` | filters: `project`, `parent=<id>|root`, `completed=true|false|all`, `deadline_before` (exclusive), `deadline_after`, `has_deadline`, `tag`, `priority`, `q` (every word must appear in the title or description; open tasks first), `limit`, `include_archived`. Sibling lists (`parent`) order by position, others by deadline, priority |
| GET/PATCH/DELETE | `/api/todo/tasks/<id>/` | delete cascades to the subtree; PATCH refuses project/parent changes |
| POST | `/api/todo/tasks/<id>/move/` | `{"parent": <id>}` or `{"parent": null, "project": <id>}` |
| POST | `/api/todo/tasks/reorder/` | `{"ids": [...]}` sibling ids |
| GET | `/api/todo/events/` | SSE stream (`text/event-stream`): `retry: 2000`, `: ping` every 15 s without events, `data: {"version", "client"}` per successful todo write; `client` = `X-Todo-Client` header of that write (`''` when absent) |
| GET/POST | `/api/todo/comments/` | `CommentViewSet`. GET needs `?task=<id>` (newest first, 400 without it); POST `{"task": <id>, "body": "<markdown>"}`; author and `is_mcp` come from the `X-Todo-Client` header |
| GET/PATCH/DELETE | `/api/todo/comments/<id>/` | PATCH `{"body": ...}` (no PUT; the task cannot change); PATCH/DELETE return 403 for the MCP server on a non-MCP comment |
