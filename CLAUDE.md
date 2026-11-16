# xzapp Project Guidelines

Personal app suite with two apps sharing one backend, one frontend and one database:
- **Finance**: personal financial ledger: monthly income/expenses across customizable boards ("buckets"), a Monthly Transactions page (spreadsheet-style table of one month), a needs-attention inbox plus an insights dashboard.
- **Todo**: projects -> tasks -> subtasks, Todoist-style quick add, tags, deadlines, priorities, markdown descriptions, task comments (by the user or by AI agents), plus an MCP server for Claude.

Monorepo: `backend/` (Django API, project package `xzapp`, apps `finance` and `todo`), `frontend/` (one React client, code split per app under `src/finance/` and `src/todo/`, shared shell in `src/App.tsx` + `src/shell/`), `mcp/` (Todo MCP server). All code, UI labels and docs are in English. Personal project: no auth, breaking changes to models, rules and data are acceptable.

## Where to look
| Need | Read |
| :--- | :--- |
| Models, endpoints, services, backend rules | `backend/CLAUDE.md` |
| Routes, menu, components, UI-to-file map, state, mobile behavior | `frontend/CLAUDE.md` |
| Todo MCP tools and setup (registered at Claude Code user scope, usable from any folder) | `mcp/README.md`, root `README.md` |
| Setup / feature overview | `README.md` (root, `backend/`, `frontend/`) |
| Repetitive tasks (tests, UI patterns) | `.skills/xzapp-manage`, `.skills/dev-frontend` |

Stack: Python 3.14 + `uv`, Django 6 + DRF, PostgreSQL 17 (SQLite fallback for tests); React 19 + TypeScript + Vite, Ant Design v6 (design tokens via `theme.useToken()`, no custom CSS beyond `src/index.css`, dark mode via `darkAlgorithm`), react-router, `@ant-design/plots` (finance), dnd-kit, TipTap + chrono-node (todo), dayjs; MCP via the official `mcp` Python SDK. Three containers (`postgres`, `backend`, `frontend`) in `docker-compose.yml` on host ports 5432 / 8001 / 5174 (containers listen on 8000 / 5173).

## URLs
- API: `/api/finance/...` (`backend/finance/urls.py`) and `/api/todo/...` (`backend/todo/urls.py`), mounted in `backend/xzapp/urls.py`.
- UI: `/finance/...` and `/todo/...`, `/settings`; `/` opens `/finance/transactions` (see `frontend/CLAUDE.md`).

## Execution rules (IMPORTANT)
- Edit code directly, then run fast checks only: `npm run lint` and `npm run build` in `frontend/`, `uv run python manage.py check` (and `uv run python manage.py test`) in `backend/`.
- Do **not** run `migrate`, `docker compose exec`, container restarts or manual container validation. You may create migration files with `makemigrations`; the user applies them (`make migrate`).
- Commands: `make dd` (build + run all), `make ddd` (same, plus fresh `node_modules` / `.venv` volumes; tell the user to run it after adding a dependency), `make up` / `make down`, `make test` (backend tests + MCP tool check + frontend lint + build).

## Finance

### Product direction
Finance is a tool to **plan and track** personal financial statements: the user plans where money should go (planned rows, `is_paid = false`) and tracks what actually happened (paid rows), month by month. The app informs rather than enforces: it shows plan vs. actual, over-spending and carry-over, but does not block the user from recording what really happened. It is a personal project today and is intended to be released commercially later; until it serves customers, breaking changes to models, rules and data are acceptable.

### Core business rules (source of truth)
1. **Hierarchy**: `Board` -> `MOB` and `Board` -> `Category`; each `Transaction` belongs to one category and one MOB of the same board. Categories are board-level (shared by every month, stable ids), so carry-over follows a category by id across renames. There is no Template model and no budget field anywhere: all plan values are transactions.
2. **MOB** = calendar Month-Of-Book (`YYYY-MM`). Any transaction date is allowed within a MOB.
3. **Categories**: names are unique per board, case-insensitive and trimmed (DB constraint + serializer validation). Every board has exactly one income category (`is_income`, created as "Income" with the board); it can be renamed but never deleted, with or without rows (refused by the API and by a `pre_delete` guard on the model), and only disappears when its board is deleted. Spending categories are only created by the user (or by CSV import); none are added automatically. Every category has a color (`#rrggbb`): chosen in the UI when created or edited, or a random pick from a fixed 20-color pool when created without one (the board's Income category, CSV import). Deleting another category from MOB `m` deletes its rows from `m` onward and archives it (`archived_from = m`), so earlier months keep it; with no rows left it is deleted outright. Re-creating an archived name restores it. A category is shown in a MOB when not archived there or when it has rows in that MOB.
4. **Income pool, budget modes & allocations** (meaning of a row = its category + sign, see `Transaction.kind`):
   - Income category rows are real income (a negative row is a deduction). Their sum is the month's income.
   - Every spending category has a **budget mode** (`budget_mode`, board-level, applies to the category's whole history; new categories default to flow):
     - **rollover**: a funded category whose balance rolls over. A positive row is an **allocation** from the income pool (not new money), a negative row an **expense**; what is left (or overspent) carries over.
     - **budgeted**: a funded category that resets every month (a plain monthly budget). Allocations and expenses work as in a rollover category within the month, but it carries nothing over: its leftover or overspend goes back to the pool, so only its expenses leave the pool for good.
     - **flow**: an unbudgeted category (spending varies month to month). Its expenses come straight out of the income pool and it carries nothing over. It takes no allocations: positive rows are refused (API, CSV import; record a refund as income).
   - **Every positive row of a spending category is an allocation** (shown with a blue amount and an "Allocation" tag), never income.
   - **Switching the budget mode** applies to the category's whole history and recalculates earlier months (its balance moves to or from the pool; the ledger stays consistent). Switching to flow is refused while the category has allocation rows: delete or move them first.
   - A category can take any share of total income; allocations are not tied to an income source.
   - Unallocated = income pool carry-over + this month's income rows - this month's allocations (rollover and budgeted) - this month's flow expenses. It may go negative (over-allocated or over-spent).
   - Nothing is hard-blocked: over-allocating or overspending is allowed and shown, not prevented (see "Product direction").
5. **Transactions**: `Decimal`, never float. `is_paid` (default `True`): paid rows are actual, unpaid rows are the plan; all rows feed the "Expected" figures. Ordered by `date` asc, then `created_at` asc.
6. **Carry-over** (cumulative, paid and unpaid rows, can be negative): rollover category = sum of its rows in all earlier MOBs (allocations - expenses); budgeted and flow categories = 0; income category = sum of its rows in earlier MOBs - all earlier rollover allocations - all earlier budgeted and flow expenses (the unallocated pool).
7. **Ledger chaining**: real money = income-category rows + expenses of every spending category (allocations cancel out). MOB starting balance = real money of earlier MOBs, paid rows only; the expected starting balance counts all rows and equals the sum of all category carry-overs.
8. **MOB creation**: the UI auto-creates the MOB containing today and prompts before creating any other period. A new MOB copies the previous MOB's plan as unpaid rows on the same day of month (clamped to the month length), skipping archived categories: income rows, rollover and budgeted allocations, and every row marked **recurring** (`is_recurring`, e.g. installments, subscriptions, insurance; the copy stays recurring). Other expenses are not copied. MOBs created by CSV import do not copy the plan.
9. **Month-end review**: a MOB can be marked reviewed (`reviewed_at`) and reopened. Reviewing settles its unpaid rows: mark them paid, delete them, or move them into the next MOB (created with the plan copied forward when missing; same day of month, clamped, still unpaid). The UI only moves one-off rows (not recurring, income or allocations), since the next month's plan already has those. Reviewing never blocks editing.
10. **Needs attention** (read only, across boards, never creates a MOB): unpaid rows dated before today (overdue), unpaid rows due in the next 7 days, funded categories with a negative remaining balance (paid and unpaid rows) in the current MOB, a negative unallocated pool in the current MOB, and the previous month when it exists and is not reviewed. Everything but the due-soon rows counts toward the sidebar badge.

## Todo

### Core business rules (source of truth)
1. **Hierarchy**: `Project` -> `Task`; a task has an optional `parent` task in the same project. Depth 1 = top-level task, max depth 10 (`MAX_DEPTH`). Creating or moving a task beyond depth 10 is refused.
2. **Ids** are plain auto-increment integers (no UUIDs). URLs carry them: `/todo/projects/<id>`, `/todo/tasks/<id>`.
3. **Completion** never cascades down: completing a parent leaves its children alone. It cascades up: completing a task whose open siblings are all done completes its parent too, and so on up the tree (reopening a subtask leaves the parent alone). The parent's progress bar shows `direct children completed / direct children`. Project-level stats (pending / done / overdue counts, project progress, sidebar badge) count a task as done when it or any ancestor is completed, so completing a parent drops its open subtasks from the project's pending count while they stay open in task lists.
4. **Delete** cascades: deleting a task deletes its whole subtree; deleting a project deletes all its tasks. The UI always confirms first.
5. **Deadline**: one optional, editable datetime (`deadline`). `deadline_has_time = false` means all day, stored as 23:59:59 local time of that day and shown without a time. Overdue = open task with a deadline before now.
6. **Priority**: 1 (p1, highest, red) to 4 (p4, none, default).
7. **Tags** are global, unique case-insensitively, each with a color. Tasks set tags by name (`tag_names`); unknown names are created with a random color from the shared pool.
8. **Order**: siblings (same project + parent) and projects have a manual `position`. New tasks and projects go last. Reordering a subset (e.g. only open tasks) keeps the other siblings in their slots.
9. **Move** changes the parent or project of a task and its whole subtree (project and depth updated); a task cannot move under itself or its descendants.
10. **Cross-project views** (Today, Upcoming, tag lists) skip archived projects. Today = open tasks with a deadline before tomorrow; Upcoming = open tasks before today + N days, grouped by day, overdue first. Time windows are computed by the client and sent as ISO datetimes, so the backend has no timezone logic.
11. **Comments**: a task has any number of comments (`Comment`: markdown `body`, `user`, `is_mcp`), listed newest first and deleted with their task. The app has no login, so the author is decided by the backend, never by the request body: a request carrying the `X-Todo-Client: mcp` header (sent by the MCP server) writes as the `mcp` user with `is_mcp = true`, any other request as the `me` user; both `auth.User` rows are created on first use. The MCP server may only edit or delete `is_mcp` comments; the UI deletes any comment and edits only the user's own. Commenting never changes the task (no auto-complete).
12. **Live updates**: every successful todo write is broadcast over Server-Sent Events (`/api/todo/events/`), and every open UI tab reloads its todo views without a loading state, except the tab that made the write. Each browser tab sends its own `X-Todo-Client: web-<id>` (a random id per page load) header; the MCP server sends `mcp`. The broker is in memory, so it needs a single backend process.

## Conventions
- Business logic lives in services: `backend/finance/services/` and `backend/todo/services.py`; views stay thin.
- Types mirror across the app's serializers, `frontend/src/<app>/types.ts` and `frontend/src/<app>/api.ts` (todo also: the output shaping in `mcp/src/todo_mcp/server.py`).
- Adding a field end to end: model -> `makemigrations <app>` -> serializer (+ validation) -> service output if aggregated -> `types.ts` -> `api.ts` -> UI -> MCP tool (todo, if useful) -> tests in `backend/<app>/tests.py`.
- Backend tests: one file per app (`backend/finance/tests.py`, `backend/todo/tests.py`); run one with `uv run python manage.py test finance.tests.<Class>.<test>`. There is no frontend test runner; `npm run lint` (warnings fail) and `npm run build` (tsc + Vite) are the gate. Tests run on SQLite, so avoid Postgres-only behavior in code under test.
- Toasts only for errors and refused writes, the task-complete Undo, copy-to-clipboard confirmations and CSV import/export; a successful action shows no toast (the UI change is the feedback).
- The two apps do not import each other's code (backend or frontend); only the frontend shell (`src/App.tsx`, `src/shell/`) knows both.

## Documentation maintenance
Update docs in the same change when you alter behavior, but only the file that owns the topic (do not duplicate content across files):
- Business rules / cross-cutting conventions -> this file.
- Models, endpoints, services -> `backend/CLAUDE.md`.
- Components, routing, menu, UI mapping -> `frontend/CLAUDE.md`.
- MCP tools -> `mcp/README.md`.
- Feature list / setup commands -> the relevant `README.md`.
Keep docs factual: describe what exists, cite file paths (not line numbers or pasted code), and delete outdated statements rather than annotating them.
