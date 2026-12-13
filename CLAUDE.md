# xzapp-backend

Django REST API of the xzapp personal app suite, and the **single source of truth for the Finance, Grocery and Knowledge business rules**:
- **Finance**: personal financial ledger: boards, monthly ledgers (MOB), board-level categories with budget modes, planned vs. paid rows, carry-over. Per user.
- **Grocery**: grocery trips from plan to receipt (planned -> running -> done), master items and stores, rows with quantity, unit and price, each item's last purchase and history, photos (receipts, rows, items). Per user.
- **Knowledge**: plain-text knowledge base: entries with title, description and ordered photos, searched server-side by multi-keyword matching (`?q=`). Per user.
- **Asset**: personal/shared asset portfolios with customizable types (seeded with Asset, Emergency Money), add/take transactions with signed high-precision units, prefix-based 5-digit auto-incrementing lot codes (`GLD00001`), server-computed summary/holdings/lots, photos, and CSV import/export. Per user.
- **Todo**: projects -> tasks -> subtasks, tags, deadlines, priorities, markdown descriptions, task comments, plus an MCP server (`mcp/`) so Claude can manage tasks. Not per user.

Client: the Flutter app at `~/Documents/Personal/repos/xzapp` (Android, iOS, macOS, web) uses Finance, Grocery, Knowledge and the auth endpoints. It follows the rules below; when a rule changes, it changes here first. Todo has no Flutter client yet (only the MCP server and the API).

All code and docs are in English. Personal project, single owner today: breaking changes to models, rules and data are acceptable, but real data exists, so every model change needs a migration.

Stack: Python 3.14 + `uv`, Django 6 + DRF, django-rest-knox (tokens), google-auth (Google sign-in), django-storages (Cloud Storage) + Pillow (uploaded photos), PostgreSQL 17 (SQLite fallback for tests), gunicorn + WhiteNoise in production; MCP via the official `mcp` Python SDK.

## Layout
```
xzapp/        settings.py (all config from env), urls.py (everything under /api/), exceptions.py (error shape), files.py (uploaded files, every app), sharing.py (shared_with serialization, owner checks, share/unshare actions), models.py (`ExternalApiLog` table), admin.py, logging.py (shared external API logging + DB persistence helper), ordering.py (reorder: user-chosen positions, every app), places.py (Google Maps Places API (New) autocomplete & location lookup), tests.py, wsgi.py
accounts/     Google login, me, logout; Token model (knox, named); management command create_token
finance/      models.py, serializers.py, views.py, urls.py, ocr.py, services/, management/commands/claim_data.py, tests.py
todo/         models.py, serializers.py, views.py, urls.py, services.py, events.py (SSE), tests.py
grocery/      models.py, serializers.py, views.py, urls.py, services.py, ocr.py, admin.py, migrations/0002_seed_units.py, tests.py
knowledge/    models.py, serializers.py, views.py, urls.py, admin.py, tests.py
asset/        models.py, services.py, csv_service.py, serializers.py, views.py, urls.py, admin.py, tests.py
mcp/          Todo MCP server (stdio) -> mcp/README.md
docs/         deploy.md (Cloud Run runbook, run by the owner), grocery-later.md (Grocery work planned for later)
scripts/      gcloud-setup.sh (one-time gcloud CLI + ADC login into .config/gcloud, run by the owner)
Dockerfile    production image (gunicorn); docker-compose.yml runs it locally with runserver + Postgres
.env.example  every env var
```

## Execution rules (IMPORTANT)
- Edit code directly, then run fast checks only: `uv run python manage.py check`, `uv run python manage.py makemigrations --check --dry-run`, `uv run python manage.py test` (SQLite), and the MCP tool check (`make test` runs tests + MCP check).
- Do **not** run `migrate`, `docker compose` (`exec`, `up`, `run`), container restarts, `gcloud` commands or `make deploy`. You may create migration files with `makemigrations` (data migrations: `makemigrations <app> --empty --name <name>`); the owner applies them (`make migrate` locally after a backup, the container on deploy).
- Dependencies: `uv add "<package>"`; tell the owner to run `make ddd`.
- Commands (owner): `make dd` (build + run postgres and backend, API on http://localhost:8001/api/), `make ddd` (same, fresh `.venv` volume), `make up` / `make down` / `make logs`, `make migrate`, `make test`, `make mcp-check`, `make clean`, `make deploy`.

## Auth and API conventions
- Every endpoint needs `Authorization: Token <token>` (knox, `DEFAULT_AUTHENTICATION_CLASSES` = knox only, `DEFAULT_PERMISSION_CLASSES` = IsAuthenticated), except `POST /api/auth/google/`. Missing or bad token = 401. Todo too, including the SSE stream.
- Login: the client sends a Google ID token; it must be issued for one of `GOOGLE_OAUTH_CLIENT_IDS` (web, Android, iOS client ids) to a verified email in `ALLOWED_EMAILS` (case-insensitive; empty = nobody). The user (`auth.User`, username = email) is created on first login. Each login creates a new token (one per device); tokens never expire (`TOKEN_TTL: None`); logout deletes the current token only. `manage.py create_token <email> [--name mcp]` prints a token for the MCP server. Tokens are `accounts.Token` (knox `AbstractAuthToken` + `name`: `google` or the `--name`), listed and revocable in the admin.
- Errors: every 4xx body has a user-facing `detail` string (`xzapp/exceptions.py`); the app shows it as is. Validation errors are flattened into one message (one line per error; field errors as `<field>: <message>`, business-rule errors without a prefix) and keep their per-field keys next to `detail`. CSV import errors list every invalid row in `detail` (one per line) and in `errors`.
- Amounts: every amount in every response (serializers and service dicts) is a decimal string with 2 decimals (`"12.50"`, `"-25000.00"`); requests accept strings or numbers with up to 2 decimals. Service code formats `Decimal`s with `f'{value:.2f}'` (DRF would turn a raw `Decimal` into a float); never use unary minus on a zero `Decimal` (`-0.00`).
- Admin at `/api/admin/`, static files at `/api/static/` (WhiteNoise): the load balancer only forwards `/api/*`.

## Files (every app)
Binary files (photos today) follow one standard in every app; the shared code is `xzapp/files.py`.
- **Storage**: the default storage (`STORAGES` in `xzapp/settings.py`). With `GS_BUCKET_NAME` set: Cloud Storage through django-storages, objects named `<GS_LOCATION>/<upload_to><name>` (`GS_LOCATION` = `dev` locally, `prod` on Cloud Run), ADC credentials (the library default), no object ACL: objects stay private. Without a bucket: the local `media/` folder (gitignored, dockerignored). Tests (`'test' in sys.argv`) use `InMemoryStorage`, so they never touch the bucket the local `.env` names.
- **Model**: every photo model extends the abstract `xzapp.files.Photo` (`file`, `thumb`, `created_at`; `file_path`, `thumb_path`) and sets `API_PATH = '<app>/<plural-model>/'`, e.g. `grocery/trip-photos/`: the stored files' prefix (`photo_upload_to`) and the API route prefix, so `file_path` = `'<app>/<plural-model>/{id}/file/'` and `thumb_path` = `'.../{id}/thumb/'`. Its serializer extends `PhotoSerializer` (`file`, `thumb` paths).
- **Thumbnail**: `make_thumbnail` (at upload, in `upload_photo`): WebP quality 75, EXIF orientation applied, shorter side at most `THUMB_SIDE` (320 px, never enlarged: sharp in a 72 dp square at 3.5x after the app's square crop). Lists and strips show `thumb`, the viewer `file`. A photo uploaded before thumbnails existed (empty `thumb`) gets one on its first `thumb/` request, saved then.
- **Helpers** (`xzapp/files.py`): `upload_photo(request, serializer_class, after=None, **parent)` (the `photos` upload action of a parent: `validate_image`, save, 201 with the photo; `after` = the parent's photos when the user orders them: the new one goes last), `reorder_photos(request, photos, error)` (the parent's `reorder-photos/` action: `{"photo_ids": [...]}` through `reorder()` of `xzapp/ordering.py`), `PhotoViewSet` (base of every photo endpoint: `DELETE {id}/`, `GET {id}/file/` and `GET {id}/thumb/`; subclasses give `get_queryset` with the ownership filter), `validate_image(file)` (400 without a file; Pillow reads the bytes; JPEG, PNG or WebP only; at most 10 MB; renames the upload to `<uuid4 hex>.<real ext>`), `file_response(field_file)` (the bytes in one storage request: on Cloud Storage `bucket.blob(name).download_as_bytes()`, since opening the file through django-storages first fetches its metadata, then downloads it to a temporary file; `Content-Type` from the name, `Cache-Control: private, max-age=31536000, immutable`), `delete_stored_files` (`post_delete` receiver deleting the stored file of every FileField of the row).
- **Served through the API only**: never a bucket URL, signed URL or public object. A photo's JSON carries `"file"` and `"thumb"` (paths below /api/); `GET` on either runs the usual ownership check, then returns `file_response`. A stored file never changes (a new upload is a new row), so clients cache it.
- **Order**: photos the user orders have `position` (model `ordering = ['position', 'id']`); an upload goes last, `reorder-photos/` reorders them, the first one is the parent's photo in lists (grocery item photos, finance transaction photos). Others stay in upload order.
- **Cleanup**: connect `delete_stored_files` as `post_delete` receiver of every model with a file (cascades fire it too). Soft delete (row hidden, stored file kept) only where a model says so (`grocery.ItemPhoto`).

## Finance

### Product direction
Finance is a tool to **plan and track** personal financial statements: the user plans where money should go (planned rows, `is_paid = false`) and tracks what actually happened (paid rows), month by month. The app informs rather than enforces: it shows plan vs. actual, over-spending and carry-over, but does not block the user from recording what really happened.

### Core business rules (source of truth)
1. **Ownership**: every board belongs to one user (`Board.user`; nullable in the DB only for data from before accounts, given to a user with `manage.py claim_data <email>`). Every finance query is filtered to the request user (boards by `user`, categories / months / rows via `board__user`); another user's ids read as unknown: 404 on their URLs, refused (400) as `board` / `category` / `mob` / reorder ids, ignored in bulk actions.
2. **Hierarchy**: `Board` -> `MOB` and `Board` -> `Category`; each `Transaction` belongs to one category and one MOB of the same board. Categories are board-level (shared by every month, stable ids), so carry-over follows a category by id across renames. There is no budget field anywhere: all plan values are transactions.
3. **MOB** = calendar Month-Of-Book (`YYYY-MM`). Any transaction date is allowed within a MOB.
4. **Categories**: names are unique per board, case-insensitive and trimmed (DB constraint + serializer validation). Every board has exactly one income category (`is_income`, created as "Income" with the board): renamable, never deletable (API and a `pre_delete` guard), gone only with its board. Its color is always `INCOME_CATEGORY_COLOR` (`#52c41a`): a color sent for it is ignored, and no other category may take that green (refused); it is not in `CATEGORY_COLOR_POOL` (19 colors, identical to the Flutter app's `categoryColorPool`). Spending categories are only created by the user (or CSV import), last in board order, with the given color or a random pool color. Deleting another category from MOB `m` deletes its rows from `m` onward and archives it (`archived_from = m`), so earlier months keep it; with no rows left it is deleted outright. Re-creating an archived name restores it (same id, history and board position; name, and color / budget mode when given, updated; restoring as flow follows rule 5's switch check). A category is shown in a MOB when not archived there or when it has rows in that MOB.
5. **Income pool, budget modes & allocations** (meaning of a row = its category + sign, see `Transaction.kind`):
   - Income category rows are real income (a negative row is a deduction). Their sum is the month's income.
   - Every spending category has a **budget mode** (board-level, applies to the category's whole history; default flow):
     - **rollover**: funded by allocations (positive rows, from the pool, not new money); negative rows are expenses; what is left (or overspent) carries over.
     - **budgeted**: funded like rollover within the month, but resets every month: its leftover or overspend goes back to the pool; only its expenses leave the pool for good.
     - **flow**: unbudgeted; its expenses come straight out of the pool; carries nothing over; takes no allocations (positive rows refused by the API and CSV import; record a refund as income).
   - Switching the budget mode recalculates earlier months (its balance moves to or from the pool). Switching to flow is refused while the category has allocation rows. The income category ignores budget modes.
   - Unallocated = income pool carry-over + this month's income rows - this month's allocations (rollover and budgeted) - this month's flow expenses. It may go negative.
   - Nothing is hard-blocked: over-allocating or overspending is allowed and shown.
6. **Transactions**: `Decimal(15, 2)`, never float. A row needs a name (trimmed) and a non-zero amount (`Amount is required.`; CSV import accepts 0). The flow rule and the zero rule are checked when a row is created or when its category or amount changes, so rows saved before a rule applied stay editable with the same values. `is_paid` (default true): paid rows are actual, unpaid rows the plan; all rows feed the "expected" figures. Ordered by `date`, then `created_at`.
7. **Carry-over** (cumulative, paid and unpaid rows, can be negative): rollover category = sum of its rows in all earlier MOBs; budgeted and flow = 0; income category = its rows in earlier MOBs - all earlier rollover allocations - all earlier budgeted and flow expenses (the unallocated pool).
8. **Ledger chaining**: real money = income-category rows + expenses of every spending category (allocations cancel out). Starting balance = real money of earlier MOBs, paid rows only; the expected starting balance counts all rows and equals the sum of all carry-overs.
9. **MOB creation**: `mob_data` creates the current month on access and any other month with `auto_create=true` (the app asks first). A new MOB copies the previous MOB's plan as unpaid rows on the same day of month (clamped to the month length), skipping categories archived in it: income rows, rollover and budgeted allocations, and every row marked **recurring** (`is_recurring`; the copy stays recurring). Other expenses are not copied. MOBs created by CSV import do not copy the plan. Copies never take photos (rule 13).
10. **Bulk actions** (the app's selection mode): pay, unpay, recurring, not recurring, delete, copy. Copy adds rows in the same month with the same category, date, amount, paid flag and note, named `<name> (Copy)`, not recurring.
11. **Suggestions**: one per transaction name used on the board (case-insensitive, trimmed): its latest row's spelling, category and signed amount, use count and last date; most used first, then most recent; up to 300. Location suggestions follow the same rule per non-empty `location_name` (carrying its latest `google_place_id`, `latitude` and `longitude`).
12. **CSV** (board level): columns `mob_date` (optional, `YYYY-MM` or a day; `/` read as `-`), `trx_date` (`YYYY-MM-DD`, a real day), `category`, `name`, `amount` (up to 2 decimals; `,` and `$` ignored), `note`, `is_paid` (optional; empty / true / 1 / yes / y / paid, or false / 0 / no / n / unpaid); header aliases in `csv_service.COLUMN_ALIASES`, any order; UTF-8, BOM allowed. Import is all or nothing: every invalid row is reported at once (`Row <n>: ...`, n = record number, header = 1), then positive rows for existing flow categories; a refused file creates nothing. Each row goes to its `mob_date` month, else the month of its `trx_date`; categories matched case-insensitively, created when missing (rollover when the file has positive rows for them, else flow; random pool color; last in order). Export writes every row of the board in the same columns, date order, `\n` line ends, amounts without separators (`-25000`, `-25000.50`), `is_paid` as `true` / `false`; an export imports back unchanged. Photos are not in the CSV.
13. **Photos** (Files standard above): `TransactionPhoto` (a row's receipt or proof of transfer), any number per row, in the user's order (`position`; an upload goes last, `transactions/{id}/reorder-photos/` reorders them as grocery rule 9; the first is the row's thumbnail in the app), deleted with their row (stored files too; bulk delete counts rows only). Copies (bulk copy, next month's plan) never take photos: a photo is proof of that one payment.

### Models (`finance/models.py`)
- `Board`: `user` (FK `auth.User`, nullable, `related_name='boards'`), `name`, `created_at`, `updated_at`; `get_period_for_mob(mob_str)`, `get_mob_for_date(date)`.
- `MOB`: `board`, `mob_str` (`YYYY-MM`), `start_date`, `end_date`, `created_at`, `updated_at`; unique `(board, mob_str)`.
- `Category`: `board`, `name` (unique per board on `Lower('name')`), `order`, `color` (`#rrggbb`, default `random_category_color()`), `is_income` (one per board, partial unique constraint), `budget_mode` (`rollover` / `budgeted` / `flow`, `FUNDED_MODES` = rollover + budgeted), `archived_from`, `created_at`; `is_funded`, `is_flow`, `is_visible_in(mob_str)`. `protect_income_category` (`pre_delete`) refuses deleting the income category unless its board is deleted. `INCOME_CATEGORY_COLOR`, `CATEGORY_COLOR_POOL`.
- `Transaction`: `category`, `mob`, `date`, `name`, `amount` (signed), `is_paid`, `is_recurring`, `note`, `location_name`, `google_place_id`, `latitude`, `longitude`, `created_at`, `updated_at`; `kind` = `income` / `allocation` / `expense`. `latitude` and `longitude` must be sent together or both null. Bulk copy and next-month plan copy carry location fields.
- `TransactionPhoto` (extends `xzapp.files.Photo`, `API_PATH = 'finance/transaction-photos/'`; migration 0006 added `thumb`): `transaction` (`related_name='photos'`), `position`; ordered by `position`, id (migration 0005 numbered existing photos in upload order); `file_path`; `delete_stored_files` receiver.

### Services (`finance/services/`)
- `mob_service.py`: `ensure_income_category`, `copy_plan_forward`, `get_or_create_mob(board, mob_str, copy_plan=True)`, `get_category_carryovers`, `get_pool_plan` (allocated, flow spent, unallocated), `get_mob_data` (the `mob_data` payload; raises a 400 for a malformed month). Row filters (`EXPENSES`, `FLOW_EXPENSES`, `ALLOCATIONS`, `ROLLOVER_ALLOCATIONS`, `REAL_MONEY`, `NO_CARRYOVER`) are module constants.
- `csv_service.py`: `import_board_csv` (returns the count, raises a 400 listing every invalid row), `export_board_csv`.
- `suggestion_service.py`: `get_name_suggestions`, `get_location_suggestions`.
- `transaction_service.py`: `bulk_update_transactions(rows, action)`.
- Validation lives in `serializers.py`: category name / color / income color / board / flow switch / restore, transaction board match, zero and flow rules, sign from `type`; related fields (`board`, `category`, `mob`) are scoped to the request user in `get_fields` (empty queryset without a request).

### Endpoints (`/api/finance/`, `finance/urls.py`)
Request and response shapes: see `README.md` ("API contract").

| Method | Path | Notes |
| :--- | :--- | :--- |
| GET, POST | `boards/` | the user's boards; create adds its Income category |
| GET, PATCH, DELETE | `boards/{id}/` | rename, delete (owner-only; cascades) |
| POST | `boards/{id}/share/`, `unshare/` | owner-only; `{"email"}` -> `{"shared_with": [...]}`; unknown email = 400 `"User does not exist"` |
| GET | `boards/{id}/mob_data/?mob=YYYY-MM[&auto_create=true]` | one month: categories with carry-over and rows, stats |
| GET | `boards/{id}/suggestions/` | name suggestions |
| GET | `boards/{id}/location_suggestions/` | past location suggestions (label, place id, coordinates) |
| POST | `boards/{id}/ocr/` | stateless Vertex AI OCR (multipart `file`, optional `mob`); returns `{date, name, amount, category, location_name}` |
| POST | `boards/{id}/import_csv/` | multipart field `file`; 201 `{success, count, message}` |
| GET | `boards/{id}/export_csv/` | CSV file (`Content-Disposition` filename, exposed to CORS) |
| GET, POST | `categories/?board={id}` | list (board order), create (`board`, `name`, `color?`, `budget_mode?`; archived name = restore) |
| GET, PATCH | `categories/{id}/` | `name`, `color`, `budget_mode` |
| DELETE | `categories/{id}/?mob=YYYY-MM` | delete rows from that month on and archive (without `mob`: delete with all rows); 400 for income |
| POST | `categories/reorder/` | `{"category_ids": [...]}`; unknown ids = 400 |
| POST | `transactions/` | create (`type` income/expense sets the sign; without it the amount keeps its sign) |
| GET, PATCH, DELETE | `transactions/{id}/` | |
| POST | `transactions/bulk/` | `{"ids": [...], "action": "pay" \| "unpay" \| "recurring" \| "not_recurring" \| "delete" \| "copy"}` -> `{"count": n}` |
| POST | `transactions/{id}/photos/` | multipart `file`; goes last |
| POST | `transactions/{id}/reorder-photos/` | `{"photo_ids": [...]}`; the first is the row's thumbnail |
| DELETE | `transaction-photos/{id}/` | |
| GET | `transaction-photos/{id}/file/`, `.../thumb/` | bytes (photo, thumbnail) |
| GET | `places/?q=&session=[&lat=&lng=]` | Google Maps place search (all place types, Indonesia) |
| GET | `places/{place_id}/?session=` | Google Maps Place Details coordinate lookup (`{latitude, longitude}`) |

## Grocery

### Product direction
Grocery plans and tracks grocery trips, like a workout logger: plan a trip (date, store, items with quantities, each showing its last purchase), run it in the store (check items into the cart with their actual price and quantity, add or remove items), finish it (tax, discount, grand total, receipt photo), copy an old trip into a new plan. A plan and its run are the same `Trip`. A store can be linked to a Google Maps place picked from a search the backend runs. Online only; a Finance link (expense row on finish), sharing and a map widget come later (`docs/grocery-later.md`).

### Core business rules (source of truth)
1. **Ownership**: items, stores and trips belong to one user; rows and photos follow their trip, row or item. Every query is filtered to the request user; another user's ids read as unknown: 404 on their URLs, 400 as `trip` in a row create. Units are global.
2. **Master items and stores** (`NamedByUser`): `display_name` = the typed name trimmed with inner spaces collapsed, case kept; `name` = that lowercased, unique per user (`save()` sets both). A typed name finds the existing row, which keeps its display name, or creates it (`find_or_create`): a row's `item_name`, a trip's `store_name` (empty = no store), `POST stores/` (201 created, 200 found); for stores with a Google Maps place, see rule 11. A rename (`display_name`) is refused when another row has that name. Deleting one still used is refused (`"<display name> is used in <n> trip(s)."`, from the RESTRICT foreign keys, which still let a user's deletion cascade through their grocery data).
3. **Units**: global `Unit` rows (`code` primary key, `name`, `position`), managed in the admin; `code` has no choices, so the admin can add any unit. `UnitCode` lists the units code refers to (pcs, kg, g, L, ml); migration `0002_seed_units` seeds them and a test fails when one is missing. Rows reference a unit by code.
4. **Trip lifecycle**: planned -> running (`start`, sets `started_at`) -> done (`finish`, sets `finished_at`). Finish is refused only unless running; it checks nothing else (an empty run finishes too). A row is bought when `checked` (in the cart); unchecked rows of a done trip stay as not bought. Done trips stay editable.
5. **Rows**: an item is at most once in a trip (`"<Item> is already in this trip."`); new rows go last (max position + 1); a row's item and trip never change (PATCH refuses them). Checked on create and on every update, against the row's other values: quantity > 0, price >= 0 when given, discount >= 0, discount <= row amount when priced, a checked row needs a price (`"Enter a price to check this item."`; any status, unchecking keeps the price). `total` = quantity x unit price rounded half up to 0.01 (`row_amount`) - discount, null without a price, set in `TripItem.save()`. Quantity, unit price and total are all stored on purpose: a later input mode will take the total and derive the unit price.
6. **Bill**: trip `tax` (added on top) and `discount`, both >= 0. Subtotal = sum of the checked rows' totals, grand total = subtotal + tax - discount; it may go negative (nothing is hard-blocked).
7. **Last purchase and history**: combines trip purchases (`purchases()`: checked rows of done trips) and standalone `PriceRecord`s (price checks not part of a trip), latest first by date, timestamp (`finished_at` / `created_at`), then id (`price_event_sort_key`). An item's `last` is its latest one; a row's `last` is the latest excluding its own trip. History = all of them with their photos. `purchase_count` counts both trip purchases and standalone price records. The trip detail's estimate sums `row_amount(quantity, last unit price)` over rows whose `last` has the same unit (`estimated_rows` = how many). No query per item: `items_of()` prefetches each item's two latest trip purchases and latest price record.
8. **Copy**: a new planned trip on the given date with the same store and note, and the same items, units, quantities and positions; no prices, discounts, checks, tax, bill discount or photos.
9. **Reorder** (`reorder()` in `xzapp/ordering.py`: trip rows, item photos): the listed objects get positions 0..n-1 in that order, the others keep theirs; an id that is not a row of the trip (a visible photo of the item) = 400.
10. **Photos** (Files standard above): `TripPhoto` (`kind` receipt (default) or other), `TripItemPhoto` (a row's), `ItemPhoto` (an item's reference look). Trip and row photos are listed in upload order and deleted with their trip or row (stored files too). `ItemPhoto` delete is a soft delete (`deleted_at`): hidden from every response, its file URL answers 404, the stored file stays (clear `deleted_at` in the admin to restore). Item photos are in the user's order (`position`; an upload goes last, `items/{id}/reorder-photos/` reorders them, rule 9); an item's `photo` and a row's `item_photo` = the `thumb` path of its first visible photo. At most `ItemPhoto.MAX_PER_ITEM` (5) visible photos per item: another upload = 400 (a deleted photo frees its place). Migration 0005 numbered existing photos in upload order. Deleting an (unused) item deletes all its photos and files.
11. **Store linking** (`find_or_create_store`: a trip's `store_name` + `google_place_id`, `POST stores/` `display_name` + `google_place_id`): a store may be linked to one Google Maps place (`google_place_id`, `''` = not linked; unique per user when set, so two users may link the same place). Without a place id it is plain `find_or_create`. With one: the user's store already linked to that place is used as is (its name unchanged); otherwise the store found by name gets the place id (`"<Name>" is already another place: change the name.` when it is linked to a different place), or a new store is created with both. A place id needs a name (`"A store name is required with a Google Maps place."`). A rename keeps the link; `PATCH stores/{id}/` never changes `google_place_id`. Clients open a linked store with `https://www.google.com/maps/search/?api=1&query=<label>&query_place_id=<place_id>`.
12. **Google Maps store search** (`GET places/`, `grocery/places.py`): the server calls Places API (New) Autocomplete (`POST https://places.googleapis.com/v1/places:autocomplete`, 10 s timeout) with `input` = `q`, `sessionToken` = `session` (one per picker opening), `includedPrimaryTypes` grocery_store, supermarket, convenience_store, market, hypermarket, `includedRegionCodes: ["id"]`; with `lat` / `lng` also a 10 km `locationBias` circle and `origin` (so places carry `distance_meters`). Place suggestions become `{place_id, name, address, distance_meters}` (query suggestions are skipped). Blank `q` = `[]` without calling Google. A Google error answer = 400 `"Google Maps search failed: <Google's error message, else HTTP <status>>"` (4xx so the app shows it); invalid `lat` / `lng` = 400 field errors, only one of them = 400 `"Send both lat and lng, or neither."`. A timeout or missing credentials raise (500). **Google Maps terms**: only the place id may be stored long term (Service Specific Terms §3); Google's names and addresses are shown, never saved by the server (Terms of Service §3.2.3); the app may prefill the user's own store label from the name (owner's decision 2026-12-06). No Places content on a non-Google map.
13. **Receipt OCR** (`POST trips/{id}/photos/` with `ocr=true`, `grocery/ocr.py`): synchronous call to Vertex AI Gemini (`VERTEX_AI_MODEL`, default `gemini-3.8-flash`; `VERTEX_AI_LOCATION`, default `global`; `VERTEX_AI_PROJECT` optional, falls back to ADC project) with the uploaded image, allowed units, existing trip rows and other master items. Prioritizes matching existing trip rows (and master items) over creating duplicates; updates or creates rows with `checked = true` and `from_ocr = true`, and updates trip `tax` and `discount` when present. Any manual `PATCH trip-items/{id}/` clears `from_ocr` to `false`. Deleting a receipt photo keeps OCR-affected rows. A Vertex AI error or timeout returns 400 `"Receipt OCR failed: ..."` and saves neither the photo nor rows.

### Models (`grocery/models.py`)
- `Unit`: `code` (PK), `name`, `position`. `UnitCode`: the code's units.
- `NamedByUser` (abstract): `user` (`related_name='grocery_<model>s'`), `name`, `display_name`, timestamps; unique `(user, name)`. `Item` and `Store` extend it; `Store` adds `google_place_id` (text, `''` = not linked; conditional unique `(user, google_place_id)` when not empty). `collapse_spaces(text)`.
- `Trip`: `user` (`grocery_trips`), `status` (`Trip.Status`), `date`, `store` (null, RESTRICT, `trips`), `note`, `tax`, `discount`, `started_at`, `finished_at`, timestamps; ordered newest date first.
- `TripItem` (a row): `trip` (CASCADE, `rows`), `item` (RESTRICT, `rows`), `unit` (PROTECT), `position`, `quantity` (12,3), `unit_price` (null), `discount`, `checked` (in the cart), `from_ocr` (set by receipt OCR, cleared on manual edit), `total` (null, set on save), timestamps; unique `(trip, item)`; ordered by position, id. `row_amount(quantity, unit_price)`.
- `PriceRecord`: `item` (RESTRICT, `price_records`), `date`, `store` (null, RESTRICT, `price_records`), `unit` (PROTECT), `unit_price` (15,2, >= 0), `note`, timestamps; ordered newest date first.
- `TripPhoto` (`trip`, `kind`), `TripItemPhoto` (`trip_item`), `PriceRecordPhoto` (`price_record`), `ItemPhoto` (`item`, `position`, `deleted_at`; ordered by position, id; `MAX_PER_ITEM`): each extends `xzapp.files.Photo` (`file`, `thumb`, `created_at`, `API_PATH`; migration 0006 added `thumb`) and has the `delete_stored_files` receiver.

### Services (`grocery/services.py`)
- Querysets read by the serializers: `items_of(user)` (items with `visible_photos` and `latest_rows`), `rows_of(user)` (rows with photos and their item as in `items_of`), `trips_of(user)` (trips with `row_count`, `checked_count`, `subtotal`, `grand_total`).
- `find_or_create(model, user, typed_name, **new_values)`, `find_or_create_store(user, typed_name, google_place_id='')` (rule 11), `purchases()`, `last_purchase(item, exclude_trip_id=None)`, `start_trip`, `finish_trip`, `copy_trip(trip, date)`; `LATEST_FIRST`. Reordering uses `xzapp/ordering.reorder` (rule 9).
- `xzapp/places.py` (shared with Finance): `search_places(q, session, lat, lng, included_primary_types)`, `get_place_location(place_id, session)`, `google_session()` (an ADC `AuthorizedSession`, created once and reused).
- Validation lives in `serializers.py` (row rules, trip tax / discount, rename conflicts); business-rule errors are raised from `validate()`, so their `detail` has no field prefix. `RowSerializer.trip` is scoped to the request user in `get_fields`. Views answer every trip write with the trip detail, read again through `trips_of` (fresh totals).

### Endpoints (`/api/grocery/`, `grocery/urls.py`)
Request and response shapes: see `README.md` ("API contract", "Files", "Grocery").

| Method | Path | Notes |
| :--- | :--- | :--- |
| GET | `units/` | global, display order |
| GET | `items/?q=` | the user's items by name; `q` matches the name |
| GET, PATCH, DELETE | `items/{id}/` | detail with photos and history; rename (`display_name`); delete refused while used |
| POST | `items/{id}/photos/` | multipart `file`; at most 5 per item |
| POST | `items/{id}/reorder-photos/` | `{"photo_ids": [...]}`; the first is the item's photo |
| DELETE | `item-photos/{id}/` | soft delete |
| GET | `item-photos/{id}/file/`, `.../thumb/` | bytes (photo, thumbnail) |
| POST | `price-records/` | standalone price record: `item_name`, `date`, `store_name?`, `google_place_id?`, `unit`, `unit_price`, `note?` |
| PATCH, DELETE | `price-records/{id}/` | `date`, `store_name`, `google_place_id`, `unit`, `unit_price`, `note`; delete takes its photos |
| POST | `price-records/{id}/photos/` | multipart `file` |
| DELETE | `price-record-photos/{id}/` | |
| GET | `price-record-photos/{id}/file/`, `.../thumb/` | bytes (photo, thumbnail) |
| GET, POST | `stores/?q=` | create = store linking (`display_name`, `google_place_id?`; 201 / 200) |
| GET | `places/?q=&session=[&lat=&lng=]` | Google Maps store search; nothing stored |
| PATCH, DELETE | `stores/{id}/` | rename; delete refused while used |
| GET, POST | `trips/?status=` | newest date first; create (`date`, `store_name?`, `google_place_id?`, `note?`) answers the trip detail |
| GET, PATCH, DELETE | `trips/{id}/` | detail; `date`, `store_name`, `google_place_id`, `note`, `tax`, `discount`; delete is owner-only (cascades to rows and photos) |
| POST | `trips/{id}/share/`, `unshare/` | owner-only; `{"email"}` -> `{"shared_with": [...]}`; unknown email = 400 `"User does not exist"` |
| POST | `trips/{id}/start/`, `trips/{id}/finish/` | status changes |
| POST | `trips/{id}/copy/` | `{"date"}`; 201 new planned trip |
| POST | `trips/{id}/reorder/` | `{"row_ids": [...]}` |
| POST | `trips/{id}/photos/` | multipart `file`, `kind?`, `ocr?` (`true` runs Vertex AI receipt OCR) |
| DELETE | `trip-photos/{id}/` | |
| GET | `trip-photos/{id}/file/`, `.../thumb/` | bytes (photo, thumbnail) |
| POST | `trip-items/` | `trip`, `item_name`, `quantity`, `unit`, `unit_price?`, `discount?`, `checked?` |
| PATCH, DELETE | `trip-items/{id}/` | `quantity`, `unit`, `unit_price`, `discount`, `checked`; delete takes its photos |
| POST | `trip-items/{id}/photos/` | multipart `file` |
| DELETE | `trip-item-photos/{id}/` | |
| GET | `trip-item-photos/{id}/file/`, `.../thumb/` | bytes (photo, thumbnail) |

## Knowledge

### Product direction
Knowledge is a fast, plain-text personal knowledge base (no markdown) for capturing thoughts, notes, snippets and screenshots on the spot and retrieving them quickly.

### Core business rules (source of truth)
1. **Ownership**: every `Entry` belongs to one user (`Entry.user`); `EntryPhoto` follows its entry. Every query is filtered to the request user; another user's ids return 404.
2. **Fields & ordering**: `title` (trimmed, max 255, required) and `description` (plain text, optional, `trim_whitespace=False` so indentation and leading/trailing newlines are preserved). Ordered newest edit first (`-updated_at`, `-id`).
3. **Search** (`GET entries/?q=`, `knowledge/views.py` `EntryViewSet.get_queryset`): splits `q` on whitespace; every word must match `title` or `description` case-insensitively (`icontains`). Blank `q` returns all entries. Future vector or hybrid search swaps behind the same `?q=` query parameter.
4. **Photos** (Files standard above): `EntryPhoto` (`API_PATH = 'knowledge/entry-photos/'`), any number per entry, in the user's order (`position`; an upload goes last, `entries/{id}/reorder-photos/` reorders them, the first is the entry's thumbnail in lists), deleted with their entry (stored files too).

### Endpoints (`/api/knowledge/`, `knowledge/urls.py`)
| Method | Path | Notes |
| :--- | :--- | :--- |
| GET, POST | `entries/?q=` | newest `updated_at` first; `q` multi-keyword match over `title` and `description` |
| GET, PATCH, DELETE | `entries/{id}/` | `title`, `description`; delete cascades to photos |
| POST | `entries/{id}/photos/` | multipart `file`; goes last |
| POST | `entries/{id}/reorder-photos/` | `{"photo_ids": [...]}`; 400 `"Some photos are not of this entry."` |
| DELETE | `entry-photos/{id}/` | |
| GET | `entry-photos/{id}/file/`, `.../thumb/` | bytes (photo, thumbnail) |

## Todo

### Core business rules (source of truth)
1. **Hierarchy**: `Project` -> `Task`; a task has an optional `parent` task in the same project. Depth 1 = top-level task, max depth 10 (`MAX_DEPTH`). Creating or moving a task beyond depth 10 is refused.
2. **Ids** are plain auto-increment integers.
3. **Completion** never cascades down: completing a parent leaves its children alone. It cascades up: completing a task whose open siblings are all done completes its parent too, and so on up the tree (reopening a subtask leaves the parent alone). Task progress = direct children completed / direct children. Project-level stats (pending / done / overdue counts) count a task as done when it or any ancestor is completed.
4. **Delete** cascades: deleting a task deletes its whole subtree; deleting a project deletes all its tasks.
5. **Deadline**: one optional datetime (`deadline`). `deadline_has_time = false` means all day, stored as 23:59:59 local time of that day. Overdue = open task with a deadline before now.
6. **Priority**: 1 (p1, highest) to 4 (p4, none, default).
7. **Tags** are global, unique case-insensitively, each with a color. Tasks set tags by name (`tag_names`); unknown names are created with a random color from the pool.
8. **Order**: siblings (same project + parent) and projects have a manual `position`. New tasks and projects go last. Reordering a subset keeps the other siblings in their slots.
9. **Move** changes the parent or project of a task and its whole subtree; a task cannot move under itself or its descendants.
10. **Cross-project views** skip archived projects. Time windows (today, upcoming) are computed by the client and sent as ISO datetimes, so the backend has no timezone logic.
11. **Not per user**: any authenticated user sees and edits all Todo data.
12. **Comments**: a task has any number of comments (`Comment`: markdown `body`, `user`, `is_mcp`), newest first, deleted with their task. The author is decided by the backend, never by the body: a request with the `X-Todo-Client: mcp` header (the MCP server) writes as the `mcp` user with `is_mcp = true`, any other as the `me` user; both `auth.User` rows are created on first use. The MCP server may only edit or delete `is_mcp` comments. Commenting never changes the task.
13. **Live updates**: every successful todo write is broadcast over Server-Sent Events (`/api/todo/events/`, token required) with the writer's `X-Todo-Client` header value. The broker is in memory, so it needs a single backend process (gunicorn runs 1 worker with threads).

### Files
- `todo/models.py`: `Project`, `Tag`, `Task`, `Comment`; `MAX_DEPTH`, `COLOR_POOL`.
- `todo/services.py`: annotated querysets, tree helpers, `place_new_task`, `set_completed`, `complete_finished_parents`, `move_task`, `reorder_tasks` / `reorder_projects`, `resolve_tags`, comment author helpers (`is_mcp_request`, `comment_author`, `check_comment_writable`).
- `todo/serializers.py`, `todo/views.py`, `todo/urls.py`: DRF viewsets under `/api/todo/`; `events` is a DRF function view with an `text/event-stream` renderer so it goes through token auth.
- `todo/events.py`: in-memory broker (`publish`, `stream`) and the `publish_changes` middleware (last in `MIDDLEWARE`).
- Aggregated querysets need an explicit `order_by`: Django ignores `Meta.ordering` on GROUP BY queries.

### Endpoints (`/api/todo/`)
| Method | Path | Notes |
| :--- | :--- | :--- |
| GET, POST | `projects/` | `?archived=false` (default) / `true` / `all`; stats: total, completed, pending, overdue |
| GET, PATCH, DELETE | `projects/{id}/` | delete cascades to tasks |
| POST | `projects/reorder/` | `{"ids": [...]}` |
| GET, POST | `tags/` | counts: `task_count`, `open_task_count` |
| GET, PATCH, DELETE | `tags/{id}/` | |
| GET, POST | `tasks/` | filters: `project`, `parent=<id>\|root`, `completed`, `deadline_before` (exclusive), `deadline_after`, `has_deadline`, `tag`, `priority`, `q`, `limit`, `include_archived` |
| GET, PATCH, DELETE | `tasks/{id}/` | delete cascades to the subtree; PATCH refuses project/parent changes |
| POST | `tasks/{id}/move/` | `{"parent": <id>}` or `{"parent": null, "project": <id>}` |
| POST | `tasks/reorder/` | `{"ids": [...]}` sibling ids |
| GET | `events/` | SSE: `retry: 2000`, `: ping` every 15 s, `data: {"version", "client"}` per write |
| GET, POST | `comments/` | GET needs `?task=<id>`; POST `{"task", "body"}` |
| GET, PATCH, DELETE | `comments/{id}/` | PATCH `{"body"}`; 403 for the MCP server on a non-MCP comment |

## Environment and deploy
- Every env var with placeholders: `.env.example` (`SECRET_KEY` required when `DEBUG` is false and `DB_HOST` is set, `DEBUG` default false, `ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS`, `CORS_ALLOWED_ORIGINS` / `CORS_ALLOWED_ORIGIN_REGEXES`, DB vars, `GOOGLE_OAUTH_CLIENT_IDS`, `ALLOWED_EMAILS`, `GS_BUCKET_NAME`, `GS_LOCATION`; MCP: `TODO_API_URL`, `XZAPP_API_TOKEN`, `TODO_TZ`). Never put real secrets in the repo.
- Google Cloud credentials: ADC only, never a service account key. Local dev uses the owner's personal account from this repo's `.config/gcloud` (gitignored, dockerignored, gcloudignored; created by `scripts/gcloud-setup.sh <project-id>`): `docker-compose.yml` sets `CLOUDSDK_CONFIG=/app/.config/gcloud`, the `Makefile` exports it for its recipes. Cloud Run uses its service account, which has `roles/storage.objectUser` on the bucket (create, read, delete objects; no ACLs).
- Places API (grocery store search): ADC too, no API key (`google.auth.default(scopes=[cloud-platform])` + `AuthorizedSession`). With the owner's user credentials google-auth sends the ADC quota project (set by `scripts/gcloud-setup.sh`) as `x-goog-user-project`, and that project is billed; on Cloud Run the service account's project is. GCP prerequisites (owner, `docs/deploy.md` step 7c): billing linked, `places.googleapis.com` enabled; grant the service account `roles/serviceusage.serviceUsageConsumer` only if calls fail with a serviceusage permission error.
- Production: Cloud Run (`us-central1`, 0-1 instance), Postgres 17 on a GCE VM over Direct VPC egress, behind a load balancer that routes `/api/*` here. The image runs `migrate` then gunicorn on `$PORT`. Runbook: `docs/deploy.md`.

## Logging rules (IMPORTANT)
- `LOGGING` in `xzapp/settings.py` streams `INFO`+ logs for all local apps (`xzapp`, `accounts`, `finance`, `grocery`, `knowledge`, `todo`) to console (`StreamHandler`, unbuffered via `PYTHONUNBUFFERED=1` in `Dockerfile`), so logs appear in `docker compose logs` and Cloud Run. Use `logger = logging.getLogger(__name__)` in each module.
- **Always log key backend events**: auth logins and rejections (`accounts/views.py`), 4xx API error details (`xzapp/exceptions.py`), photo uploads (`xzapp/files.py`), receipt OCR runs (`grocery/views.py`, `grocery/ocr.py`), trip lifecycle transitions (`start`, `finish`, `copy`), CSV import/export, bulk actions, and MOB creation (`finance/`). Keep routine read/list endpoints quiet (Django/gunicorn already log HTTP access lines).
- **Always log and persist every external API call** using `log_external_api()` + `elapsed_ms()` from `xzapp/logging.py`. Calling `log_external_api()` both writes to application logs (`INFO` on 2xx/success, `WARNING` on 4xx/5xx or error) and inserts a row into `xzapp.ExternalApiLog` (`xzapp_externalapilog`, viewable read-only in Django admin). Every outbound call (Vertex AI, Google Places, Google OAuth, Cloud Storage, or any future third-party API) MUST record:
  - `method` and `endpoint` (URL or service operation)
  - `input_bytes` (input payload size in bytes)
  - `output_bytes` (output payload size in bytes; `0` on network/client error)
  - `latency_ms` (round-trip duration in milliseconds)
  - `status` (HTTP status code) or `error` (exception type)
  - `request_body` / `response_body` (raw JSON input/output payloads when applicable; redact/replace large binary/base64 blobs, omit secrets like bearer tokens, and omit Google Places autocomplete responses per Google Maps ToS §3.2.3)
  - `metadata` (optional JSON dict for API-specific structured fields, e.g. Vertex AI `model`, `input_tokens`, `output_tokens`, `thoughts_tokens`, `total_tokens`, `trip_id`).

## Conventions
- Business logic lives in services (`finance/services/`, `todo/services.py`, `grocery/services.py`) and serializer validation; views stay thin.
- Adding a field end to end: model -> `makemigrations <app>` -> serializer (+ validation) -> service output if aggregated -> tests -> `README.md` API contract (the Flutter client reads it) -> MCP tool (todo, if useful).
- Tests: one file per app (`accounts/tests.py`, `finance/tests.py`, `todo/tests.py`, `grocery/tests.py`), authenticated with real knox tokens; run one with `uv run python manage.py test finance.tests.<Class>.<test>`. Tests run on SQLite, so avoid Postgres-only behavior in code under test.
- Finance, Todo and Grocery do not import each other's code; shared code lives in `xzapp/` (e.g. `xzapp/files.py`).

## Documentation maintenance
Update docs in the same change when you alter behavior, only in the file that owns the topic:
- Business rules, models, endpoints, services, conventions -> this file.
- API request/response shapes, setup, MCP server registration -> `README.md`.
- MCP tools -> `mcp/README.md`. Deploy steps -> `docs/deploy.md`.
Keep docs factual: describe what exists, cite file paths, and delete outdated statements rather than annotating them.
