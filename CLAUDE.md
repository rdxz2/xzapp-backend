# Jajan Project Guidelines & Memory

## Project Overview
Jajan is a personal financial ledger tracking monthly income and expenses across customizable boards ("buckets") using a Kanban-style board UI and an analytical insights dashboard.
- All code, UI labels, and documentation are strictly in English.
- Monorepo containing `backend/` and `frontend/`.

## Architecture & Technology Stack
- **Backend**:
  - Python 3.14 with `uv` package manager.
  - Django 6.x + Django REST Framework (`djangorestframework`).
  - PostgreSQL database (`postgres:17-alpine`) with SQLite fallback for local test execution.
  - App name: `jajan`, Project name: `jajan_project`.
  - Modular service layer under `backend/jajan/services/`:
    - `mob_service.py`: MOB period calculations, dynamic category inheritance/generation, ledger chaining, paid vs expected balance stats.
    - `insight_service.py`: Multi-board/multi-MOB metrics, weekly trends, daily cumulative cycle burn, bucket/category distributions, top expenses.
    - `csv_service.py`: Board-level & category-level CSV import with automated MOB routing, plus board CSV export.
- **Frontend**:
  - React 19 + TypeScript powered by Vite.
  - Ant Design (`antd` v6) with `@ant-design/icons` and `@ant-design/plots` for charting.
  - Ant Design standard components and design tokens via `theme.useToken()`. Pure Ant Design styling and built-in dark mode toggle (`darkAlgorithm`).
  - View routing between Kanban ledger (`/` or `/kanban`) and Insights Dashboard (`/dashboard`).
- **DevOps & Containers**:
  - 3 containers configured in `docker-compose.yml`:
    - `postgres`: `postgres:17-alpine`
    - `backend`: Python 3.14-slim with uv
    - `frontend`: Node 22-alpine with Vite dev server
  - Commands managed via `Makefile` (run `make dd` to launch everything).

## Developer Workflow & Execution Rules (IMPORTANT)
- **Do not run docker exec, service restarts, or manual container validations**:
  - Make changes directly to the codebase.
  - Run fast compile/lint/typecheck checks (e.g. `npm run build` in `frontend/` or `uv run python manage.py check` in `backend/`) to ensure no compilation or syntax errors.
  - Do **not** execute database migrations (`migrate`), `docker compose exec`, or restart containers. The user will handle migrations, service restarts, and container operations themselves.

---

## Documentation Self-Maintenance Protocol (MANDATORY FOR ALL AI AGENTS)

> [!IMPORTANT]
> **Keep Documentation Synchronized**: Whenever you make architectural changes, restructure folders, add/modify API endpoints, alter data models, introduce business logic, or change UI hierarchies, you **MUST immediately update the corresponding documentation files before concluding your task**:
> 1. Root `CLAUDE.md`: System-wide architecture, business rules, monorepo guidelines, and maintenance protocols.
> 2. Root `README.md` (and service-specific `README.md` if present): High-level feature sets, project description, setup commands, and directory layouts.
> 3. `backend/CLAUDE.md`: Models, fields, business services, API endpoints, serialization rules, and service structures.
> 4. `frontend/CLAUDE.md`: Component directory layouts, page routings, UI element mappings, state management, and API clients.

### When to Trigger Documentation Updates:
- **Model / Database Changes**: Adding, modifying, or removing fields or tables (e.g. `MOB`, `is_paid`, `income`, `monthly_budget`) -> update root `CLAUDE.md` and `backend/CLAUDE.md`.
- **API Endpoint / Service Changes**: Adding or changing endpoints, query params, actions (e.g. `insights/`, `import_csv/`, `reorder/`), or splitting logic into `services/` -> update `backend/CLAUDE.md` and `frontend/CLAUDE.md`.
- **Frontend Component Reorganization**: Moving components (e.g. moving `KanbanBoard` to `pages/Kanban.tsx` and modularizing into `pages/kanban/`), adding new pages (`pages/Dashboard.tsx`), or modifying UI interaction handlers -> update `frontend/CLAUDE.md`.
- **Business Logic Adjustments**: Changing ledger chaining calculations, budget validations, MOB rollover inheritance, or date calculations -> update root `CLAUDE.md` and `backend/CLAUDE.md`.

---

## Core Business Rules & Data Model
1. **Hierarchy**:
   - `Board` -> `MOB` -> `Category` -> `Transaction`
   - 1 Board has N MOBs.
   - 1 MOB has N Categories (dynamically customizable per MOB month).
   - 1 Category has N Transactions.
2. **Category Generation per MOB**:
   - There is **no Template model**.
   - When generating a new MOB on a board, categories and their budgets are automatically cloned from the board's latest existing MOB.
   - If no MOB exists on the board yet, it initializes with a single category `"Expenses"` with budget `0.00`.
   - When scrolling/navigating to a non-existent MOB:
     - If the target MOB contains today's date (current cycle), it is created directly without prompting.
     - If the target MOB is another period, the UI prompts the user before initializing.
3. **Standard MOB (Month-Of-Book)**:
   - Standard calendar Month-Of-Book (e.g. `YYYY-MM`).
   - `reset_day` concept is completely removed.
   - Users are free to record transactions with any date within a specific MOB; transactions map directly to the Category and MOB they are recorded under.
4. **Income, Category Budgets & Carryover**:
   - Board defines default monthly `income` and `monthly_budget`.
   - Each `MOB` has its own defined `income` (inherits board default, editable per MOB).
   - Category has `monthly_budget` (base limit) and `starting_balance` (carryover from previous month or manual starting amount).
   - Total available category quota = `monthly_budget + starting_balance`.
   - **Carryover Rule**: When auto-creating a new MOB, previous month's unrealized remaining category balance is automatically carried over into `starting_balance`.
   - **Overspending Prevention**: Hard-blocked by backend on transaction creation/update (`spent + new_expense <= total_quota`). Also validates board `monthly_budget` if configured.
   - Category budgets must not exceed unallocated MOB income; cannot be reduced below already recorded expenses.
   - Category has no `category_type` (expense/income classification is stored on each transaction).
   - Stats banner allows direct editing of MOB total income.
   - Additional positive transactions in an MOB are added to extra income.
5. **Transactions & Payment Settlement**:
   - Stored as positive decimals for income, negative decimals for expenses.
   - `is_paid` boolean flag (default `True`):
     - Paid transactions affect actual ending balance and remaining quota.
     - Unpaid transactions count towards the "Expected" balance and trajectory calculations.
     - Users can toggle paid status directly from the transaction card context menu.
   - Rendered as direct transaction cards inside category columns, ordered by transaction `date` asc, then `created_at` asc.
   - Each category column features a single "Add transaction" button at the top that opens the inline creation form with an auto-opened DatePicker defaulting to today.
6. **Ledger Chaining**:
   - Starting balance for any MOB = (prior MOBs' defined incomes) + (prior paid transactions belonging to MOBs with `mob_str < current_mob`).
   - Strict zero start for the first period.

## Common Development Commands
- `make dd`: Build and run all 3 containers with Docker Compose in one go.
- `make up` / `make down`: Start / stop background containers.
- `make test`: Run backend tests (`uv run python manage.py test`) and build frontend (`npm run build`).
- Frontend typecheck: `npm run build` in `frontend/`.
- Backend typecheck / check: `uv run python manage.py check` in `backend/`.
