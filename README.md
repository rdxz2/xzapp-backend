# xzapp-backend

Django REST API of xzapp app suite: Finance, Grocery, Knowledge (per user), Todo (shared) + Todo MCP server. Client: Flutter app `~/Documents/Personal/repos/xzapp`. Business rules, models, layout: [CLAUDE.md](CLAUDE.md). Deploy: [docs/deploy.md](docs/deploy.md).

## Quick start
```bash
make dd        # build + run postgres and backend (autoreload)
make ddd       # same, fresh .venv volume (after adding dependencies)
make up        # start in background
make down      # stop
make migrate   # apply migrations (back up first: docs/deploy.md step 0)
make test      # tests (SQLite) + MCP tool check
```
API `http://localhost:8001/api/`, admin `/api/admin/`, Postgres `localhost:5432` (db `xzapp`). Put Google client ids and email in `.env` (see `.env.example`). Without Docker: `uv run python manage.py runserver 8000` (SQLite unless `DB_HOST` set).

## API contract
Base `/api/`, JSON. Every endpoint except `POST auth/google/` needs `Authorization: Token <token>`.

**Conventions**
- Amounts: decimal **strings**, 2 decimals (`"12.50"`, `"-25000.00"`). Requests accept string or number, max 2 decimals.
- Dates `"YYYY-MM-DD"`, months `"YYYY-MM"`, timestamps ISO 8601 UTC, ids integers.
- Errors (4xx): `{"detail": "<user-facing message>"}`, show as is. Validation errors add per-field lists next to `detail`. 401 = bad/missing token (log out), 403 = not allowed, 404 = not found or other user's object.

### Auth
| Method, path | Request | Response |
| :--- | :--- | :--- |
| `POST auth/google/` (no token) | `{"id_token": str}` | 200 `{"token": str, "user": {"email", "name"}}`; 400 bad token; 403 email not verified or not allowed |
| `GET auth/me/` | | 200 `{"email": str, "name": str}` |
| `POST auth/logout/` | | 204, deletes current token |

### Files
Photos stored private in Cloud Storage, served only through API after ownership check.
- Upload: multipart, field `file`. JPEG, PNG or WebP, max 10 MB.
- Photo JSON: `{"id", "file", "thumb", "created_at"}`. `file`, `thumb` = paths below `/api/` (e.g. `grocery/trip-photos/5/file/`). `thumb` = WebP, shorter side max 320 px. `GET` with token: bytes, `Cache-Control: private, max-age=31536000, immutable`.
- Ordered photos (finance rows, grocery items, knowledge entries): upload goes last, `reorder-photos/` with `{"photo_ids": [...]}` sets order, first = thumbnail in lists.

### Finance (`finance/`)
**Board**: `{"id", "user", "name", "created_at", "updated_at"}`

**Category**: `{"id", "board", "name", "order", "color": "#rrggbb", "is_income": bool, "budget_mode": "rollover" | "budgeted" | "flow", "archived_from": "YYYY-MM" | null, "created_at"}`

**Transaction**: `{"id", "category", "mob", "date", "name", "amount": "-25000.00", "is_paid", "is_recurring", "note", "location_name", "google_place_id", "latitude": float | null, "longitude": float | null, "type": "income" | "expense", "kind": "income" | "allocation" | "expense", "photos": [Photo], "created_at", "updated_at"}`. `amount` signed; `type` mirrors sign. `latitude` + `longitude` both or neither.

| Method, path | Request | Response |
| :--- | :--- | :--- |
| `GET, POST boards/` | `{"name"}` | `[Board]` / 201 Board (with "Income" category) |
| `PATCH, DELETE boards/{id}/` | `{"name"}` | 200 Board / 204 (cascades) |
| `GET boards/{id}/mob_data/?mob=YYYY-MM[&auto_create=true]` | `mob` default current month | see below |
| `GET boards/{id}/suggestions/` | | `[{"name", "category", "amount", "count", "last_date"}]`, max 300 |
| `GET boards/{id}/location_suggestions/` | | `[{"location_name", "google_place_id", "latitude", "longitude", "count", "last_date"}]`, max 300 |
| `POST boards/{id}/ocr/` | multipart `file`, optional `mob` (`YYYY-MM`) | 200 `{"date", "name", "amount", "category", "location_name"}` (all nullable; stateless Vertex AI OCR) |
| `POST boards/{id}/import_csv/` | multipart `file` | 201 `{"success", "count", "message"}`; 400 `{"detail", "errors": ["Row 2: ..."]}` |
| `GET boards/{id}/export_csv/` | | `text/csv`, columns `mob_date,trx_date,category,name,amount,note,is_paid` |
| `GET categories/?board={id}` | | `[Category]` board order |
| `POST categories/` | `{"board", "name", "color"?, "budget_mode"?}` | 201 Category (archived name = restored, same id) |
| `PATCH categories/{id}/` | `name`, `color`, `budget_mode` | 200 Category |
| `DELETE categories/{id}/?mob=YYYY-MM` | | 204; 400 for income category |
| `POST categories/reorder/` | `{"category_ids": [...]}` | 200 `{"success": true}` |
| `POST transactions/` | `{"category", "mob", "date", "name", "amount", "type"?, "is_paid"? (true), "is_recurring"? (false), "note"?, "location_name"?, "google_place_id"?, "latitude"?, "longitude"?}` | 201 Transaction. `type` sets sign; without, amount keeps its sign |
| `PATCH, DELETE transactions/{id}/` | any create field | 200 Transaction / 204 |
| `POST transactions/bulk/` | `{"ids": [...], "action": "pay" \| "unpay" \| "recurring" \| "not_recurring" \| "delete" \| "copy"}` | 200 `{"count"}` |
| `POST transactions/{id}/photos/`, `.../reorder-photos/` | multipart `file` / `{"photo_ids"}` | 201 Photo / 200 |
| `DELETE transaction-photos/{id}/`, `GET .../file/`, `.../thumb/` | | 204 / bytes |
| `GET places/?q=&session=[&lat=&lng=]` | | `[Place]` (Indonesia, all types; empty `q` = `[]`) |
| `GET places/{place_id}/?session=` | | `{"latitude", "longitude"}` |

`mob_data`, month missing (not current month, no `auto_create`):
```json
{"exists": false, "mob": "2028-05", "board_id": 1, "period": {"start_date": "2028-05-01", "end_date": "2028-05-31"}}
```
Otherwise:
```json
{
  "board": Board, "mob": "2026-10", "mob_id": 12, "is_new_mob": false,
  "period": {"start_date": "2026-10-01", "end_date": "2026-10-31", "dates": ["2026-10-01", "..."]},
  "categories": [Category + {"carryover": "5000.00", "transactions": [Transaction]}],
  "stats": {
    "starting_balance", "total_income", "total_expenses", "net_change", "ending_balance", "remaining_percentage",
    "expected_starting_balance", "expected_income", "expected_expenses", "expected_net_change",
    "expected_ending_balance", "expected_percentage", "allocated", "flow_spent", "unallocated"
  }
}
```
- `categories`: shown in month, board order; `transactions` by date, then creation.
- `stats`: amount strings. Plain = paid rows, `expected_*` = all rows. `*_percentage` = numbers.

### Grocery (`grocery/`)
Quantities = decimal strings, 3 decimals (`"0.652"`). Amounts 2.

- **Unit**: `{"code": "kg", "name"}`
- **Item**: `{"id", "name", "display_name", "last": Last | null, "photo": thumb path | null, "purchase_count": int, "created_at", "updated_at"}`
- **Store**: `{"id", "name", "display_name", "google_place_id" ("" = not linked), "created_at", "updated_at"}`
- **Place**: `{"place_id", "name", "address", "distance_meters": int | null}` (never stored, except id)
- **Last** (latest purchase): `{"trip", "date", "store": str | null, "quantity", "unit", "unit_price", "discount", "total"}`
- **Trip photo**: Photo + `"kind": "receipt" | "other"`. Row photo, item photo: Photo.
- **Row**: `{"id", "trip", "item": {"id", "display_name"}, "unit", "position", "quantity", "unit_price" | null, "discount", "checked", "from_ocr": bool, "total" | null, "last": Last | null, "item_photo" | null, "photos": [row photo], "created_at", "updated_at"}`
- **Trip**: `{"id", "status": "planned" | "running" | "done", "date", "store": {"id", "display_name", "google_place_id"} | null, "note", "tax", "discount", "started_at", "finished_at", "row_count", "checked_count", "subtotal", "grand_total", "created_at", "updated_at"}`
- **Trip detail**: Trip + `{"estimated_total", "estimated_rows", "rows": [Row], "photos": [trip photo]}`
- **Item detail**: Item + `{"photos": [item photo], "history": [Last + "photos": [row photo]]}` (newest first)

| Method, path | Request | Response |
| :--- | :--- | :--- |
| `GET units/` | | `[Unit]` |
| `GET items/?q=` | | `[Item]` by name |
| `GET, PATCH, DELETE items/{id}/` | `{"display_name"}` | Item detail / Item / 204; 400 name taken or item used |
| `POST items/{id}/photos/`, `.../reorder-photos/` | multipart `file` / `{"photo_ids"}` | 201 item photo (max 5) / 200 |
| `DELETE item-photos/{id}/`, `GET .../file/`, `.../thumb/` | | 204 (soft delete) / bytes |
| `GET, POST stores/?q=` | `{"display_name", "google_place_id"?}` | `[Store]` / 201 new or 200 found |
| `PATCH, DELETE stores/{id}/` | `{"display_name"}` | Store / 204; 400 name taken or store used |
| `GET places/?q=&session=[&lat=&lng=]` | `session` = one token per picker opening | `[Place]` (Indonesia, grocery types); 400 `"Google Maps search failed: ..."` |
| `GET, POST trips/?status=` | `{"date", "store_name"?, "google_place_id"?, "note"?}` | `[Trip]` newest first / 201 Trip detail |
| `GET, PATCH, DELETE trips/{id}/` | `date`, `store_name` (`""` = none), `google_place_id`, `note`, `tax`, `discount` | Trip detail / 204 |
| `POST trips/{id}/start/`, `.../finish/` | | Trip detail; 400 unless planned / running |
| `POST trips/{id}/copy/` | `{"date"}` | 201 Trip detail (new planned) |
| `POST trips/{id}/reorder/` | `{"row_ids": [...]}` | 200 `{"success": true}` |
| `POST trips/{id}/photos/` | multipart `file`, `kind`?, `ocr`? (`true` scans receipt & updates rows/tax/discount) | 201 trip photo |
| `DELETE trip-photos/{id}/`, `GET .../file/`, `.../thumb/` | | 204 / bytes |
| `POST trip-items/` | `{"trip", "item_name", "quantity", "unit", "unit_price"?, "discount"?, "checked"?}` | 201 Row; 400 item already in trip |
| `PATCH, DELETE trip-items/{id}/` | `quantity`, `unit`, `unit_price`, `discount`, `checked` | Row / 204 |
| `POST trip-items/{id}/photos/` | multipart `file` | 201 row photo |
| `DELETE trip-item-photos/{id}/`, `GET .../file/`, `.../thumb/` | | 204 / bytes |

### Knowledge (`knowledge/`)
**Entry**: `{"id", "title", "description" (whitespace kept), "photos": [Photo], "created_at", "updated_at"}`

| Method, path | Request | Response |
| :--- | :--- | :--- |
| `GET, POST entries/?q=` | `{"title", "description"?}` | `[Entry]` newest `updated_at` first (every `q` word matches title or description) / 201 Entry |
| `GET, PATCH, DELETE entries/{id}/` | `title`, `description` | Entry / 204 |
| `POST entries/{id}/photos/`, `.../reorder-photos/` | multipart `file` / `{"photo_ids"}` | 201 Photo / 200 |
| `DELETE entry-photos/{id}/`, `GET .../file/`, `.../thumb/` | | 204 / bytes |

### Todo (`todo/`)
See `CLAUDE.md` ("Todo" endpoints).

## MCP server
Calls Todo API with token. Make one after first Google login: `uv run python manage.py create_token <email> --name mcp` (production: `docs/deploy.md` step 9). Tools: `mcp/README.md`.

Claude Code (user scope):
```bash
claude mcp add --scope user todo -e TODO_API_URL=http://localhost:8001/api/todo -e XZAPP_API_TOKEN=<token> \
  -- /Users/xz2/.local/bin/uv --directory /Users/xz2/Documents/Personal/repos/xzapp-backend/mcp run todo-mcp
```
Claude Desktop: same command, args and env under `mcpServers.todo` in `~/Library/Application Support/Claude/claude_desktop_config.json`. Use absolute `uv` path (Desktop not load shell `PATH`). Optional env `TODO_TZ` (IANA name). Deployed API: `TODO_API_URL=https://<domain>/api/todo`.
