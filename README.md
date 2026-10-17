# Jajan

Personal financial ledger that tracks monthly income and expenses across customizable boards ("buckets"), with a Monthly Transactions page (spreadsheet-style table of one month) and an insights dashboard.

The goal is a tool to both **plan** (where income should go) and **track** (what was actually earned and spent) personal finances. It is a personal project for now, intended for a commercial release later.

## Stack
- **Backend** (`backend/`): Python 3.14 + `uv`, Django 6 + Django REST Framework, PostgreSQL 17 (SQLite fallback for tests).
- **Frontend** (`frontend/`): React 19 + TypeScript + Vite, Ant Design v6.
- **Containers**: `postgres`, `backend`, `frontend` via Docker Compose.

## Features
- Boards with per-month ledgers (Month-Of-Book, `YYYY-MM`) and board-wide categories.
- An income category (the month's income pool) feeding spending categories: rollover categories (funded with allocations, leftovers carry over), budgeted categories (a monthly budget that resets every month) or flow categories (unbudgeted, spending straight from the pool); everything, including the plan, is a transaction.
- Paid (actual) vs. unpaid (planned) rows, cumulative carry-over per category, balances chained across months.
- Each new month copies the previous month's income, allocations and recurring rows (installments, subscriptions) as planned rows.
- Quick add in one line (`coffee 25k food`) and name autocomplete that fills in a known name's category and amount.
- Month-end review: plan vs. actual per category, biggest overspend, and settling the month's unpaid rows (mark paid, delete, move to next month) before marking it reviewed.
- Needs-attention inbox with a sidebar badge: overdue and upcoming planned rows, over-budget categories, a negative unallocated pool and last month's review.
- Insights dashboard (trends, category breakdown, cycle burn).
- CSV import (with automatic month routing) and export.
- Responsive UI with dark mode.

## Quick start
```bash
make dd        # build and run all 3 containers
make ddd       # same, plus fresh node_modules/.venv volumes (after adding dependencies)
make up        # start in background
make down      # stop
make migrate   # apply DB migrations in a one-shot backend container
make test      # backend tests + frontend build
```
Frontend: http://localhost:5173 (proxies `/api` to the backend on port 8000). `make dd` / `make ddd` also print the LAN URL (`http://<this machine's IP>:5173`) for opening the app from a phone on the same Wi-Fi; `make lan-url` prints it on its own.

## Layout
```
backend/    Django API   -> see backend/README.md and backend/CLAUDE.md
frontend/   React client -> see frontend/README.md and frontend/CLAUDE.md
docs/history/  Superseded planning documents (not current spec)
.skills/    Agent skills (dev-frontend, jajan-manage)
```

Business rules and contributor/agent guidelines live in [CLAUDE.md](CLAUDE.md).
