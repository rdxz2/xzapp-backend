# Jajan

Personal financial ledger that tracks monthly income and expenses across customizable boards ("buckets"), with a Kanban-style board UI and an insights dashboard.

## Stack
- **Backend** (`backend/`): Python 3.14 + `uv`, Django 6 + Django REST Framework, PostgreSQL 17 (SQLite fallback for tests).
- **Frontend** (`frontend/`): React 19 + TypeScript + Vite, Ant Design v6.
- **Containers**: `postgres`, `backend`, `frontend` via Docker Compose.

## Features
- Boards with per-month ledgers (Month-Of-Book, `YYYY-MM`), category columns with budgets and carryover.
- Paid vs. expected (unpaid) balance tracking, chained across months.
- Insights dashboard (trends, category breakdown, cycle burn).
- CSV import (with automatic month routing) and export.
- Responsive UI with dark mode.

## Quick start
```bash
make dd        # build and run all 3 containers
make up        # start in background
make down      # stop
make migrate   # apply DB migrations in a one-shot backend container
make test      # backend tests + frontend build
```
Frontend: http://localhost:5173 (proxies `/api` to the backend on port 8000).

## Layout
```
backend/    Django API   -> see backend/README.md and backend/CLAUDE.md
frontend/   React client -> see frontend/README.md and frontend/CLAUDE.md
docs/history/  Superseded planning documents (not current spec)
.skills/    Agent skills (dev-frontend, jajan-manage)
```

Business rules and contributor/agent guidelines live in [CLAUDE.md](CLAUDE.md).
