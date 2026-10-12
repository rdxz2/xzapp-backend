# Jajan Project Guidelines & Memory

## Project Overview
Jajan is a personal financial ledger tracking monthly income and expenses across customizable boards ("buckets") using a Kanban-style board UI.
- All code, UI labels, and documentation are strictly in English.
- Monorepo containing `backend/` and `frontend/`.

## Architecture & Technology Stack
- **Backend**:
  - Python 3.14 with `uv` package manager.
  - Django 6.x + Django REST Framework (`djangorestframework`).
  - PostgreSQL database (with SQLite fallback for local test execution).
  - App name: `jajan`, Project name: `jajan_project`.
- **Frontend**:
  - React 19 + TypeScript powered by Vite.
  - Ant Design (`antd`) with standard components and design tokens. No custom CSS hacking; pure default Ant Design styling and built-in dark mode toggle (`darkAlgorithm`).
- **DevOps & Containers**:
  - 3 containers configured in `docker-compose.yml`:
    - `postgres`: `postgres:17-alpine`
    - `backend`: Python 3.14-slim with uv
    - `frontend`: Node 22-alpine with Vite dev server
  - Commands managed via `Makefile` (run `make dd` to launch everything).

## Core Business Rules & MOB Calculation
1. **MOB (Month-Of-Book)**:
   - A board has a configured `reset_day` (1-28, default: 25).
   - If `reset_day == 1`, the MOB corresponds to the standard calendar month (e.g. 1 Feb - 28/29 Feb = Feb MOB).
   - If `reset_day > 1`, the period starts on day `reset_day` of the previous month and ends on `reset_day - 1` of the MOB month (e.g. reset day 25 gives 25 Jan - 24 Feb as Feb MOB).
2. **Category & Amount Conventions**:
   - Board default categories: "Income" (type income) and "Expenses" (type expense).
   - Dynamic categories can be added via the "+" button on the right side of the board.
   - User always inputs a positive amount. The category type automatically determines the database sign (positive decimals for income, negative decimals for expenses).
3. **Transaction Interactions**:
   - Each date in the MOB period has a "+" button. Clicking "+" changes the button into an in-place input card prefilled with that date.
   - Canceling retains the entered text buffer, allowing the user to click another date's "+" without retyping.
   - Transactions can be copied (prefills input with existing values) and moved to other dates within the same category.
4. **Ledger Chaining**:
   - Board has an `initial_starting_balance` (optional, defaults to 0.00).
   - Starting balance for any MOB is calculated automatically from initial starting balance + all transactions before that MOB's start date.

## Common Development Commands
- `make dd`: Run all 3 containers with Docker Compose in one go.
- `make up` / `make down`: Start / stop background containers.
- `make test`: Run backend tests (`uv run python manage.py test`) and frontend typecheck/build (`npm run build`).
