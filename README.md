# xzapp-backend

Django REST API of the xzapp personal app suite and the source of truth for its Finance, Grocery and Knowledge business rules. The client
is the Flutter app at `~/Documents/Personal/repos/xzapp` (Android, iOS, macOS, web). Business rules and
contributor/agent guidelines: [CLAUDE.md](CLAUDE.md). Deploy runbook: [docs/deploy.md](docs/deploy.md).

## Features
**Finance** (per user)
- Boards with per-month ledgers (Month-Of-Book, `YYYY-MM`) and board-wide categories.
- An income category (the month's income pool, always green) feeding spending categories: rollover (funded with allocations, leftovers carry over), budgeted (a monthly budget that resets every month) or flow (unbudgeted, spending straight from the pool); everything, including the plan, is a transaction.
- Paid (actual) vs. unpaid (planned) rows, cumulative carry-over per category, balances chained across months.
- Each new month copies the previous month's income, allocations and recurring rows (installments, subscriptions) as planned rows.
- Photos on a row (receipt, proof of transfer).
- Name suggestions per board (autocomplete and quick add in the app), bulk actions on selected rows (pay, unpay, recurring, delete, copy).
- CSV import (all or nothing, automatic month routing) and export.

**Grocery** (per user)
- Grocery trips from plan to receipt: plan (date, store, items with quantity and unit), run in the store (actual prices, add or remove items), finish (tax, discount, grand total), copy into a new plan.
- Master items and stores found by typed name, stores optionally linked to a Google Maps place (store search through the API, only the place id is stored), each item's last purchase, history and an estimated trip total; photos of receipts, rows and items (stored privately in Cloud Storage, served through the API).

**Knowledge** (per user)
- Plain-text knowledge base entries (`title`, `description` with whitespace preserved, ordered photos) searched server-side by multi-keyword matching (`?q=`).

**Todo** (shared by every logged-in user)
- Projects -> tasks -> subtasks (up to 10 levels), tags, deadlines, priorities, markdown descriptions, comments (by the user or by AI agents).
- Subtree move, sibling reorder, cross-project Today / Upcoming queries through task filters, live updates over SSE.
- MCP server (`mcp/`) so Claude can manage tasks.

**Accounts**: mandatory Google sign-in (allowlisted emails), API tokens that never expire (one per device, plus one for the MCP server).

## Stack
Python 3.14 + `uv`, Django 6 + Django REST Framework, django-rest-knox, google-auth, django-storages (Cloud Storage) + Pillow, PostgreSQL 17 (SQLite fallback for tests), gunicorn + WhiteNoise. Project package `xzapp`, apps `accounts`, `finance`, `todo`, `grocery`, `knowledge`. Production: Cloud Run + Postgres on a GCE VM ([docs/deploy.md](docs/deploy.md)).

## Quick start
```bash
make dd        # build and run postgres + backend (runserver with autoreload)
make ddd       # same, plus a fresh .venv volume (after adding dependencies)
make up        # start in background
make down      # stop
make migrate   # apply DB migrations in a one-shot backend container (back up first, see docs/deploy.md step 0)
make test      # backend tests (SQLite) + MCP tool check
```
API: http://localhost:8001/api/ (admin at `/api/admin/`). Postgres: `localhost:5432` (database `xzapp`). Local env: `docker-compose.yml` sets the dev values; put your Google client ids and email in a `.env` next to it (see `.env.example`). CORS allows any `http://localhost:<port>` origin locally (Flutter web dev server).

Without Docker: `uv run python manage.py runserver 8000` (SQLite at `db.sqlite3` unless `DB_HOST` is set).

## API contract
Base path `/api/`. JSON in and out. Every endpoint except `POST auth/google/` needs `Authorization: Token <token>`.

**Conventions**
- Amounts: decimal **strings** with 2 decimals in every response (`"12.50"`, `"-25000.00"`); requests accept a string or a number with up to 2 decimals.
- Dates `"YYYY-MM-DD"`, months `"YYYY-MM"`, timestamps ISO 8601 UTC (`"2026-12-05T08:57:00.123456Z"`), ids integers.
- Errors (4xx): `{"detail": "<user-facing message>"}`, shown as is. Validation errors add their per-field lists next to `detail` (e.g. `{"detail": "amount: Ensure that there are no more than 2 decimal places.", "amount": ["..."]}`); business-rule messages come without a field prefix (e.g. `"Amount is required."`). 401 = missing or bad token (the app should log out), 403 = not allowed, 404 = not found or another user's object.

### Auth
| Method, path | Request | Response |
| :--- | :--- | :--- |
| `POST auth/google/` (no token) | `{"id_token": "<Google ID token>"}` | 200 `{"token": "<knox token>", "user": {"email": "a@b.c", "name": "Ada Lovelace"}}`; 400 invalid token or missing `id_token`; 403 email not verified or not allowed |
| `GET auth/me/` | | 200 `{"email": str, "name": str}` (`name` = full name, else the email) |
| `POST auth/logout/` | | 204, deletes the token used |

### Finance (`finance/`)
**Board** object: `{"id": int, "user": int, "name": str, "created_at": str, "updated_at": str}`

**Category** object: `{"id": int, "board": int, "name": str, "order": int, "color": "#rrggbb", "is_income": bool, "budget_mode": "rollover" | "budgeted" | "flow", "archived_from": "YYYY-MM" | null, "created_at": str}`

**Transaction** object: `{"id": int, "category": int, "mob": int, "date": "YYYY-MM-DD", "name": str, "amount": "-25000.00", "is_paid": bool, "is_recurring": bool, "note": str, "location_name": str, "google_place_id": str, "latitude": float | null, "longitude": float | null, "type": "income" | "expense", "kind": "income" | "allocation" | "expense", "photos": [Photo], "created_at": str, "updated_at": str}`. `photos` = `{"id": int, "file": "finance/transaction-photos/{id}/file/", "thumb": "finance/transaction-photos/{id}/thumb/", "created_at": str}` in the user's order (an upload goes last, `reorder-photos` changes it; the first is the row's thumbnail; Files below); copies (bulk copy, next month's plan) never take them. `amount` is signed; `type` mirrors its sign (`income` when >= 0); `kind` is its meaning (income category row, positive spending row, negative spending row). `latitude` and `longitude` must be sent together or both null.

| Method, path | Request | Response |
| :--- | :--- | :--- |
| `GET boards/` | | 200 `[Board]` (the user's, by id) |
| `POST boards/` | `{"name": str}` | 201 Board (an "Income" category comes with it) |
| `PATCH boards/{id}/` | `{"name": str}` | 200 Board |
| `DELETE boards/{id}/` | | 204 (months, categories, rows go with it) |
| `GET boards/{id}/mob_data/?mob=YYYY-MM[&auto_create=true]` | `mob` defaults to the current month | see below |
| `GET boards/{id}/suggestions/` | | 200 `[{"name": str, "category": int, "amount": "-25000.00", "count": int, "last_date": "YYYY-MM-DD"}]`, most used first, up to 300 |
| `POST boards/{id}/import_csv/` | multipart, field `file` (CSV, UTF-8) | 201 `{"success": true, "count": int, "message": "Imported 3 transactions."}`; 400 `{"detail": "Import failed with 2 errors:\nRow 2: ...\nRow 5: ...", "errors": ["Row 2: ...", "Row 5: ..."]}` (one error: `detail` is that line); 400 `{"detail"}` without a file |
| `GET boards/{id}/export_csv/` | | 200 `text/csv`, `Content-Disposition: attachment; filename="<board>_transactions.csv"`; columns `mob_date,trx_date,category,name,amount,note,is_paid` |
| `GET categories/?board={id}` | | 200 `[Category]` in board order |
| `POST categories/` | `{"board": int, "name": str, "color"?: "#rrggbb", "budget_mode"?: str}` | 201 Category (no color = random pool color, no mode = flow; an archived name is restored: same id) |
| `PATCH categories/{id}/` | any of `{"name", "color", "budget_mode"}` | 200 Category (a color for the income category is ignored) |
| `DELETE categories/{id}/?mob=YYYY-MM` | | 204 (rows from that month on deleted, category archived or deleted); 400 for the income category |
| `POST categories/reorder/` | `{"category_ids": [int, ...]}` | 200 `{"success": true}`; 400 when an id is unknown |
| `POST transactions/` | `{"category": int, "mob": int, "date": str, "name": str, "amount": str \| number, "type"?: "income" \| "expense", "is_paid"?: bool (true), "is_recurring"?: bool (false), "note"?: str, "location_name"?: str, "google_place_id"?: str, "latitude"?: float \| null, "longitude"?: float \| null}` | 201 Transaction. With `type` the amount's sign is set from it (income +, expense -); without, the amount keeps its sign |
| `PATCH transactions/{id}/` | any create field | 200 Transaction |
| `DELETE transactions/{id}/` | | 204 |
| `POST transactions/bulk/` | `{"ids": [int, ...], "action": "pay" \| "unpay" \| "recurring" \| "not_recurring" \| "delete" \| "copy"}` | 200 `{"count": int}` (rows touched; others' ids ignored) |
| `POST transactions/{id}/photos/` | multipart `file` | 201 Photo (goes last) |
| `POST transactions/{id}/reorder-photos/` | `{"photo_ids": [int, ...]}` (photos of this row; listed ones get positions 0..n-1, others keep theirs) | 200 `{"success": true}`; 400 `"Some photos are not of this transaction."` |
| `DELETE transaction-photos/{id}/` | | 204 (stored file deleted too) |
| `GET transaction-photos/{id}/file/`, `GET transaction-photos/{id}/thumb/` | | 200 bytes (photo, thumbnail) |
| `GET places/?q=&session=[&lat=&lng=]` | `q`, `session`, optional `lat`/`lng` | 200 `[Place]` (Google's suggestions, Indonesia, all place types; empty `q` = `[]`) |
| `GET places/{place_id}/?session=` | `session` optional (closes autocomplete session) | 200 `{"latitude": float, "longitude": float}`; 400 on Google lookup failure |

`mob_data` when the month does not exist (not the current month, no `auto_create=true`):
```json
{"exists": false, "mob": "2028-05", "board_id": 1, "period": {"start_date": "2028-05-01", "end_date": "2028-05-31"}}
```
Otherwise (no `exists` key; the month is created first when needed):
```json
{
  "board": {"id": 1, "user": 1, "name": "Personal", "created_at": "...", "updated_at": "..."},
  "mob": "2026-10",
  "mob_id": 12,
  "is_new_mob": false,
  "period": {"start_date": "2026-10-01", "end_date": "2026-10-31", "dates": ["2026-10-01", "...", "2026-10-31"]},
  "categories": [
    {
      "id": 3, "board": 1, "name": "Income", "order": 0, "color": "#52c41a", "is_income": true,
      "budget_mode": "flow", "archived_from": null,
      "carryover": "5000.00",
      "transactions": [Transaction, "..."]
    }
  ],
  "stats": {
    "starting_balance": "7500.00", "total_income": "0.00", "total_expenses": "0.00", "net_change": "0.00",
    "ending_balance": "7500.00", "remaining_percentage": 100.0,
    "expected_starting_balance": "7000.00", "expected_income": "0.00", "expected_expenses": "0.00",
    "expected_net_change": "0.00", "expected_ending_balance": "7000.00", "expected_percentage": 100.0,
    "allocated": "0.00", "flow_spent": "0.00", "unallocated": "5000.00"
  }
}
```
- `categories`: those shown in the month (not archived there, or with rows in it), in board order; `transactions` in ledger order (date, then creation). `carryover` per rules in CLAUDE.md (income = the pool).
- `stats` (amount strings): paid figures (`starting_balance`, `total_income`, `total_expenses` (negative), `net_change`, `ending_balance`), all-row figures (`expected_*`), `allocated` (rollover + budgeted allocations), `flow_spent` (positive), `unallocated` (may be negative). `remaining_percentage` / `expected_percentage` are numbers (ending balance / (starting balance + income) x 100, 0 when that is not positive).

### Files (every app)
Uploaded files (photos) live in Cloud Storage and are never public: the API serves their bytes after its usual
ownership check.
- Upload: `multipart/form-data`, field `file` (plus any other form fields the endpoint names). Images must be JPEG, PNG
  or WebP, at most 10 MB (400 `"File is not an image."`, `"Image must be JPEG, PNG or WebP."`, `"Image is larger than
  10 MB."`); the app shrinks photos before sending them.
- Every photo carries `"file"` and `"thumb"` (paths below `/api/`), e.g. `"grocery/trip-photos/5/file/"` and
  `"grocery/trip-photos/5/thumb/"`. `thumb` is a small WebP (EXIF orientation applied, shorter side at most 320 px) for
  lists and strips; `file` the photo as uploaded. `GET` either path with the token header: 200 with the bytes and their
  `Content-Type`, `Cache-Control: private, max-age=31536000, immutable` (a file never changes: a new upload gets a new
  id).

### Grocery (`grocery/`)
Per user, like Finance. Quantities are decimal **strings** with 3 decimals (`"0.652"`), amounts with 2.

**Unit** object: `{"code": "kg", "name": "Kilogram"}`. Rows reference a unit by `code`.

**Item** object (master item): `{"id": int, "name": "telur ayam", "display_name": "Telur Ayam", "last": Last | null, "photo": str | null, "created_at": str, "updated_at": str}`. `name` = `display_name` trimmed, inner spaces collapsed, lowercased (unique per user). `photo` = `thumb` path of its first reference photo (the user's order).

**Store** object: `{"id": int, "name": "superindo kemang", "display_name": "Superindo Kemang", "google_place_id": str ("" = not linked to a Google Maps place), "created_at": str, "updated_at": str}`.

**Place** (a Google Maps search result, never stored by the server except its id): `{"place_id": str, "name": str, "address": str, "distance_meters": int | null}`. `distance_meters` only when `lat`/`lng` were sent.

**Store linking** (trip `store_name` + `google_place_id`, or `POST stores/` `display_name` + `google_place_id`): a store of the user already linked to that place is used as is (its name unchanged); otherwise the store found by name gets the place id (400 `"<Name>" is already another place: change the name.` when it is linked to a different place), or a new store is created with both. `google_place_id` needs a name (400 `"A store name is required with a Google Maps place."`).

**Last** (the item's latest purchase: purchases = checked rows of finished trips): `{"trip": int, "date": "YYYY-MM-DD", "store": str | null (display name), "quantity": "1.500", "unit": "kg", "unit_price": "32000.00", "discount": "0.00", "total": "48000.00"}`.

**Photo** objects: trip photo `{"id": int, "kind": "receipt" | "other", "file": "grocery/trip-photos/{id}/file/", "thumb": "grocery/trip-photos/{id}/thumb/", "created_at": str}`; row photo `{"id": int, "file": "grocery/trip-item-photos/{id}/file/", "thumb": "grocery/trip-item-photos/{id}/thumb/", "created_at": str}`; item photo `{"id": int, "file": "grocery/item-photos/{id}/file/", "thumb": "grocery/item-photos/{id}/thumb/", "created_at": str}`.

**Row** object (an item in a trip): `{"id": int, "trip": int, "item": {"id": int, "display_name": str}, "unit": "kg", "position": int, "quantity": "1.500", "unit_price": "32000.00" | null, "discount": "0.00", "checked": bool, "total": "48000.00" | null, "last": Last | null, "item_photo": str | null, "photos": [row photo], "created_at": str, "updated_at": str}`. `total` = quantity x unit price (rounded half up to 2 decimals) - discount, null while there is no price. `checked` = in the cart (bought); a checked row needs a price. `last` excludes this trip. `item_photo` = the `thumb` path of the item's first reference photo (photos are in the user's order).

**Trip** object (one plan, run and finished trip are the same object): `{"id": int, "status": "planned" | "running" | "done", "date": "YYYY-MM-DD", "store": {"id": int, "display_name": str, "google_place_id": str} | null, "note": str, "tax": "0.00", "discount": "0.00", "started_at": str | null, "finished_at": str | null, "row_count": int, "checked_count": int, "subtotal": "0.00", "grand_total": "0.00", "created_at": str, "updated_at": str}`. `subtotal` = sum of the checked rows' totals (`checked_count` = how many), `grand_total` = subtotal + tax - discount.

**Trip detail** = Trip + `{"estimated_total": "125000.00", "estimated_rows": int, "rows": [Row], "photos": [trip photo]}`. `estimated_total` = sum over rows whose `last` has the same unit of last unit price x quantity; `estimated_rows` = how many rows that covers.

**Item detail** = Item + `{"photos": [item photo] (the user's order: uploads go last, `reorder-photos` changes it; the first is the item's `photo`), "history": [History] (newest first)}`; History = `{"trip": int, "date": str, "store": str | null, "quantity": str, "unit": str, "unit_price": str, "discount": str, "total": str, "photos": [row photo]}` for every purchase of the item (checked row of a finished trip).

| Method, path | Request | Response |
| :--- | :--- | :--- |
| `GET units/` | | 200 `[Unit]` in display order |
| `GET items/?q=` | `q` optional, matched against `name` | 200 `[Item]` by name |
| `GET items/{id}/` | | 200 Item detail |
| `PATCH items/{id}/` | `{"display_name": str}` | 200 Item; 400 when another item has that name |
| `DELETE items/{id}/` | | 204; 400 while rows use it |
| `POST items/{id}/photos/` | multipart `file` | 201 item photo, placed last; 400 `"An item has at most 5 photos. Delete one first."` when the item has 5 |
| `POST items/{id}/reorder-photos/` | `{"photo_ids": [int, ...]}` | 200 `{"success": true}`; listed photos get that order (the first is the item's `photo`); 400 `"Some photos are not of this item."` when an id is not a visible photo of this item |
| `DELETE item-photos/{id}/` | | 204 (soft delete: hidden from the API, file kept) |
| `GET item-photos/{id}/file/`, `.../thumb/` | | 200 bytes (photo, thumbnail) |
| `GET stores/?q=` | | 200 `[Store]` by name |
| `POST stores/` | `{"display_name": str, "google_place_id"?: str}` | 201 Store (the existing one, 200, when found; see store linking) |
| `GET places/?q=&session=[&lat=&lng=]` | `q` text typed so far; `session` one token per picker opening (URL-safe, at most 36 characters); `lat`/`lng` optional (nearby first) | 200 `[Place]` (Google's suggestions, Indonesia, grocery-type places; empty `q` = `[]`); 400 `{"detail": "Google Maps search failed: <reason>"}` when Google refuses (4xx so the app shows the reason) |
| `PATCH stores/{id}/` | `{"display_name": str}` | 200 Store; 400 when another store has that name |
| `DELETE stores/{id}/` | | 204; 400 while trips use it |
| `GET trips/?status=` | `status` optional | 200 `[Trip]`, newest date first |
| `POST trips/` | `{"date": str, "store_name"?: str, "google_place_id"?: str, "note"?: str}` | 201 Trip detail (planned). `store_name` finds or creates the store (see store linking); empty = no store |
| `GET trips/{id}/` | | 200 Trip detail |
| `PATCH trips/{id}/` | any of `{"date", "store_name", "google_place_id", "note", "tax", "discount"}` | 200 Trip detail (`store_name` `""` = no store) |
| `DELETE trips/{id}/` | | 204 (rows and photos go with it) |
| `POST trips/{id}/start/` | | 200 Trip detail (running); 400 unless planned |
| `POST trips/{id}/finish/` | | 200 Trip detail (done); 400 unless running. Nothing else is checked: unchecked rows stay as not bought |
| `POST trips/{id}/copy/` | `{"date": str}` | 201 Trip detail: new planned trip, same store and note, same items, units, quantities and order; no prices, discounts, checks or photos |
| `POST trips/{id}/reorder/` | `{"row_ids": [int, ...]}` | 200 `{"success": true}`; listed rows get positions in that order; 400 when an id is not a row of this trip |
| `POST trips/{id}/photos/` | multipart `file`, `kind`? (`receipt` default) | 201 trip photo |
| `DELETE trip-photos/{id}/` | | 204 |
| `GET trip-photos/{id}/file/`, `.../thumb/` | | 200 bytes (photo, thumbnail) |
| `POST trip-items/` | `{"trip": int, "item_name": str, "quantity": str \| number, "unit": "kg", "unit_price"?: str \| number \| null, "discount"?: str \| number, "checked"?: bool}` | 201 Row. `item_name` finds or creates the master item; 400 when the trip already has it |
| `PATCH trip-items/{id}/` | any of `{"quantity", "unit", "unit_price", "discount", "checked"}` | 200 Row (the item cannot change) |
| `DELETE trip-items/{id}/` | | 204 (its photos go with it) |
| `POST trip-items/{id}/photos/` | multipart `file` | 201 row photo |
| `DELETE trip-item-photos/{id}/` | | 204 |
| `GET trip-item-photos/{id}/file/`, `.../thumb/` | | 200 bytes (photo, thumbnail) |

Business-rule messages: `"Quantity must be more than 0."`, `"Price cannot be negative."`, `"Discount cannot be negative."`, `"Discount cannot be more than the row amount."`, `"Enter a price to check this item."`, `"<Item> is already in this trip."`, `"Only a planned trip can start."`, `"Only a running trip can finish."`, `"<Item> is used in <n> trips."` / `"... in 1 trip."`, `"<Store> is used in <n> trips."`, `"Tax cannot be negative."`, `"<Name>" already exists.` (rename), `"Some rows are not in this trip."` (reorder), `"Some photos are not of this item."` (photo reorder), `"An item has at most 5 photos. Delete one first."`, `"Upload the image in the \"file\" field."`, `"The item of a row cannot change: remove the row and add the other item."`.

### Knowledge (`knowledge/`)
Per user.

**Entry** object: `{"id": int, "title": str, "description": str, "photos": [Photo], "created_at": str, "updated_at": str}`. `photos` = `{"id": int, "file": "knowledge/entry-photos/{id}/file/", "thumb": "knowledge/entry-photos/{id}/thumb/", "created_at": str}` in the user's order (an upload goes last, `reorder-photos` changes it; the first is the entry's thumbnail). `description` keeps leading/trailing spaces and newlines as sent.

| Method, path | Request | Response |
| :--- | :--- | :--- |
| `GET entries/?q=` | `q` optional, whitespace-separated keywords (every word matches `title` or `description`, case-insensitive) | 200 `[Entry]`, newest `updated_at` first |
| `POST entries/` | `{"title": str, "description"?: str}` | 201 Entry |
| `GET entries/{id}/` | | 200 Entry |
| `PATCH entries/{id}/` | any of `{"title", "description"}` | 200 Entry |
| `DELETE entries/{id}/` | | 204 (its photos go with it) |
| `POST entries/{id}/photos/` | multipart `file` | 201 entry photo (goes last) |
| `POST entries/{id}/reorder-photos/` | `{"photo_ids": [int, ...]}` | 200 `{"success": true}`; 400 `"Some photos are not of this entry."` |
| `DELETE entry-photos/{id}/` | | 204 |
| `GET entry-photos/{id}/file/`, `.../thumb/` | | 200 bytes (photo, thumbnail) |

### Todo (`todo/`)
Projects, tags, tasks, comments and the SSE stream: see `CLAUDE.md` ("Todo" endpoints). Same token header.

## MCP server (Claude Code / Claude Desktop)
The MCP server calls the Todo API with a token. Make one for your account (after your first Google login) with
`uv run python manage.py create_token <your-gmail> --name mcp` (locally, or against the production database, see
`docs/deploy.md` step 9). It needs `uv` on the host.

**Claude Code (every folder):** registered once at user scope:
```bash
claude mcp remove todo -s user      # drop an older registration first
claude mcp add --scope user todo -e TODO_API_URL=http://localhost:8001/api/todo -e XZAPP_API_TOKEN=<token> \
  -- /Users/xz2/.local/bin/uv --directory /Users/xz2/Documents/Personal/repos/xzapp-backend/mcp run todo-mcp
claude mcp get todo                 # check it
```
Use `TODO_API_URL=https://<domain>/api/todo` for the deployed API.

**Claude Desktop:** add to `~/Library/Application Support/Claude/claude_desktop_config.json`, then restart it:
```json
{
  "mcpServers": {
    "todo": {
      "command": "/Users/xz2/.local/bin/uv",
      "args": ["--directory", "/Users/xz2/Documents/Personal/repos/xzapp-backend/mcp", "run", "todo-mcp"],
      "env": { "TODO_API_URL": "http://localhost:8001/api/todo", "XZAPP_API_TOKEN": "<token>" }
    }
  }
}
```
Use the absolute path to `uv` (`which uv`): Claude Desktop does not load your shell `PATH`. Optional env: `TODO_TZ`
(IANA name, e.g. `Asia/Jakarta`). Tools are listed in `mcp/README.md`.

## Layout
```
xzapp/       settings, root URLs (/api/...), error handler, uploaded file helpers (files.py), reorder (ordering.py)
accounts/    Google login, tokens, create_token command
finance/     Finance app (models, serializers, views, services, claim_data command, tests)
todo/        Todo app
grocery/     Grocery app
knowledge/   Knowledge app
mcp/         Todo MCP server -> mcp/README.md
docs/        deploy.md
```
