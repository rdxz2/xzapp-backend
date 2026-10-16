.PHONY: dd up down build logs migrate test clean help

# Default command: build and run docker apps in one go
dd:
	docker compose up --build

up:
	docker compose up -d

down:
	docker compose down

build:
	docker compose build

logs:
	docker compose logs -f

# One-shot backend container that applies migrations, then exits
migrate:
	docker compose run --rm backend uv run python manage.py migrate

test:
	cd backend && uv run python manage.py test
	cd frontend && npm run lint
	cd frontend && npm run build

clean:
	docker compose down -v

help:
	@echo "Available commands:"
	@echo "  make dd     - Build and run all 3 docker containers in one go"
	@echo "  make up     - Start containers in detached mode"
	@echo "  make down   - Stop and remove containers"
	@echo "  make logs   - Tail logs from containers"
	@echo "  make migrate - Run DB migrations in a one-shot backend container"
	@echo "  make test   - Run backend tests, frontend lint and build"
	@echo "  make clean  - Stop containers and remove volumes"
