---
name: xzapp-manage
description: Run repetitive management, testing, and development tasks for the xzapp monorepo (Finance + Todo apps: backend migrations, test suites, MCP check, docker management).
---

# xzapp Monorepo Management Tasks

When executing tasks or workflows in the xzapp codebase, refer to these standardized instructions:

## 1. Running Tests
Everything (backend tests, MCP tool check, frontend lint and build):
```bash
make test
```
Backend only, or one app / one test:
```bash
cd backend && uv run python manage.py test
cd backend && uv run python manage.py test finance          # or: todo
cd backend && uv run python manage.py test finance.tests.<Class>.<test>
```

## 2. Managing Migrations
Create migration files (the user applies them with `make migrate`; never run `migrate` yourself):
```bash
cd backend && uv run python manage.py makemigrations finance   # or: todo
```

## 3. Adding Backend Dependencies
Always use `uv add` with double quotes for extras:
```bash
cd backend && uv add "<package-name>"
```
Then tell the user to run `make ddd`.

## 4. Building & Typechecking Frontend
```bash
cd frontend && npm run lint && npm run build
```

## 5. Docker Stack Management (user-run)
Launch the 3 containers (`frontend`, `backend`, `postgres`):
```bash
make dd
```
Or in detached mode:
```bash
make up
make logs
```
