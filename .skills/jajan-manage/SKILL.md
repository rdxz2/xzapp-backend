---
name: jajan-manage
description: Run repetitive management, testing, and development tasks for the Jajan monorepo (backend migrations, test suites, docker management).
---

# Jajan Monorepo Management Tasks

When executing tasks or workflows in the Jajan codebase, refer to these standardized instructions:

## 1. Running Backend Tests
Run the Django test suite using uv in the backend directory:
```bash
cd backend && uv run python manage.py test
```

## 2. Managing Migrations
To create and apply new database migrations:
```bash
cd backend && uv run python manage.py makemigrations jajan
cd backend && uv run python manage.py migrate
```

## 3. Adding Backend Dependencies
Always use `uv add` with double quotes for extras:
```bash
cd backend && uv add "<package-name>"
```

## 4. Building & Typechecking Frontend
Verify TypeScript types and Vite bundle:
```bash
cd frontend && npm run build
```

## 5. Docker Stack Management
Launch the 3 containers (`frontend`, `backend`, `postgres`):
```bash
make dd
```
Or in detached mode:
```bash
make up
make logs
```
