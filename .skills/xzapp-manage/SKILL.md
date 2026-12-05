---
name: xzapp-manage
description: Run repetitive management, testing, and development tasks for xzapp-backend (Django API for Finance + Todo, Todo MCP server): tests, migrations, dependencies, docker and deploy commands (owner-run).
---

# xzapp-backend Management Tasks

## 1. Running Tests
Everything (backend tests on SQLite + MCP tool check):
```bash
make test
```
One app or one test:
```bash
uv run python manage.py test finance          # or: accounts, todo
uv run python manage.py test finance.tests.<Class>.<test>
```
Also run `uv run python manage.py check` and `uv run python manage.py makemigrations --check --dry-run`.

## 2. Managing Migrations
Create migration files (the owner applies them; never run `migrate` yourself):
```bash
uv run python manage.py makemigrations finance                                  # or: accounts, todo
uv run python manage.py makemigrations finance --empty --name <what_it_does>   # data migration (RunPython)
```

## 3. Adding Dependencies
Always use `uv add` with double quotes for extras:
```bash
uv add "<package-name>"
```
Then tell the owner to run `make ddd`.

## 4. Docker and Deploy (owner-run only, never by an agent)
```bash
make dd        # postgres + backend (runserver) on http://localhost:8001/api/
make up / make down / make logs
make migrate   # after a pg_dump backup (docs/deploy.md step 0)
make deploy    # Cloud Build + Cloud Run (docs/deploy.md)
```
