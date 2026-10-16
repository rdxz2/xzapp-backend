# Jajan Project Guidelines

Personal financial ledger: monthly income/expenses across customizable boards ("buckets"), Kanban board UI plus an insights dashboard. Monorepo: `backend/` (Django API) and `frontend/` (React client). All code, UI labels and docs are in English.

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
- Commands: `make dd` (build + run all), `make up` / `make down`, `make test` (backend tests + frontend lint + build).

## Core business rules (source of truth)
1. **Hierarchy**: `Board` -> `MOB` -> `Category` -> `Transaction` (1:N each). There is no Template model.
2. **MOB** = calendar Month-Of-Book (`YYYY-MM`). `reset_day` no longer exists. Any transaction date is allowed within a MOB.
3. **MOB creation**: new MOBs clone categories (name, order, `monthly_budget`) from the board's latest MOB; with no prior MOB, one `"Expenses"` category with budget `0.00` is created. The UI auto-creates the MOB containing today, and prompts before creating any other period.
4. **Income & budgets**:
   - Board has default `income` and `monthly_budget`; each MOB has its own editable `income` (defaults to board's).
   - Category has `monthly_budget` and `starting_balance` (carryover); planned budget = `monthly_budget + starting_balance` (0 = no limit). For a budgeted category, quota = planned budget + its income transactions (paid or not), so extra income (e.g. a side payment) is logged as an income transaction in the category it funds, with no change to the MOB income.
   - Carryover on auto-create: `max(0, prev quota - prev spent)` per category, where spent counts all negative transactions (paid or not).
   - Transaction create/update/delete is hard-blocked if category spent would exceed quota (this includes lowering, flipping, moving or deleting income), and expenses are blocked if the board `monthly_budget` (when > 0) would be exceeded; category income does not raise the board cap.
   - Category budget cannot exceed unallocated MOB income, nor make the quota drop below already recorded expenses.
   - Category has no type; income/expense is the sign of each transaction. Extra positive transactions count as extra income.
5. **Transactions**: income positive, expense negative (`Decimal`, never float). `is_paid` (default `True`): paid affects actual balance; all (paid + unpaid) feed the "Expected" figures. Ordered by `date` asc, then `created_at` asc.
6. **Ledger chaining**: MOB starting balance = sum of `income` of MOBs with `mob_str` < current + sum of paid transactions in those MOBs. First MOB starts at 0.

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
