# Jajan Project Guidelines

Personal financial ledger: monthly income/expenses across customizable boards ("buckets"), a Monthly Transactions page (spreadsheet-style table of one month), a needs-attention inbox plus an insights dashboard. Monorepo: `backend/` (Django API) and `frontend/` (React client). All code, UI labels and docs are in English.

## Product direction
Jajan is a tool to **plan and track** personal financial statements: the user plans where money should go (planned rows, `is_paid = false`) and tracks what actually happened (paid rows), month by month. The app informs rather than enforces: it shows plan vs. actual, over-spending and carry-over, but does not block the user from recording what really happened. It is a personal project today and is intended to be released commercially later; until it serves customers, breaking changes to models, rules and data are acceptable.

## Where to look
| Need | Read |
| :--- | :--- |
| Models, endpoints, services, backend rules | `backend/CLAUDE.md` |
| Components, UI-to-file map, state, mobile behavior | `frontend/CLAUDE.md` |
| Setup / feature overview | `README.md` (root, `backend/`, `frontend/`) |
| Repetitive tasks (tests, UI patterns) | `.skills/jajan-manage`, `.skills/dev-frontend` (`.agents/skills` is a symlink to `.skills`) |
| Original planning prompt (superseded, do not implement from it) | `docs/history/INITIAL_PROMPT.md` |

Stack: Python 3.14 + `uv`, Django 6 + DRF, PostgreSQL 17 (SQLite fallback for tests); React 19 + TypeScript + Vite, Ant Design v6 (design tokens via `theme.useToken()`, no custom CSS, dark mode via `darkAlgorithm`). Three containers (`postgres`, `backend`, `frontend`) in `docker-compose.yml`.

## Execution rules (IMPORTANT)
- Edit code directly, then run fast checks only: `npm run lint` and `npm run build` in `frontend/`, `uv run python manage.py check` (and `uv run python manage.py test`) in `backend/`.
- Do **not** run `migrate`, `docker compose exec`, container restarts or manual container validation. You may create migration files with `makemigrations`; the user applies them.
- Commands: `make dd` (build + run all), `make ddd` (same, plus fresh `node_modules` / `.venv` volumes; tell the user to run it after adding a dependency), `make up` / `make down`, `make test` (backend tests + frontend lint + build).

## Core business rules (source of truth)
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

## Conventions
- Business logic lives in `backend/jajan/services/`; views stay thin.
- Types mirror across `backend/jajan/serializers.py`, `frontend/src/types.ts` and `frontend/src/api.ts`.
- Adding a field end to end: model -> `makemigrations` -> serializer (+ validation) -> service output if aggregated -> `types.ts` -> `api.ts` -> UI -> tests in `backend/jajan/tests.py`.
- Backend tests: single file `backend/jajan/tests.py`; run one with `uv run python manage.py test jajan.tests.<Class>.<test>`. There is no frontend test runner; `npm run lint` (warnings fail) and `npm run build` (tsc + Vite) are the gate. Tests run on SQLite, so avoid Postgres-only behavior in code under test.

## Documentation maintenance
Update docs in the same change when you alter behavior, but only the file that owns the topic (do not duplicate content across files):
- Business rules / cross-cutting conventions -> this file.
- Models, endpoints, services -> `backend/CLAUDE.md`.
- Components, routing, UI mapping -> `frontend/CLAUDE.md`.
- Feature list / setup commands -> the relevant `README.md`.
Keep docs factual: describe what exists, cite file paths (not line numbers or pasted code), and delete outdated statements rather than annotating them.
