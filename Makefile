.PHONY: dd ddd up down build logs migrate test mcp-check clean deploy help

# gcloud CLI and ADC credentials of this repo only (scripts/gcloud-setup.sh), never ~/.config/gcloud
export CLOUDSDK_CONFIG := $(CURDIR)/.config/gcloud

# Cloud Run deploy settings (`make deploy`, run by the owner only; first deploy and one-time setup: docs/deploy.md)
PROJECT_ID := <gcp-project-id>
REGION := us-central1
REPOSITORY := xzapp
SERVICE := xzapp-api
IMAGE := $(REGION)-docker.pkg.dev/$(PROJECT_ID)/$(REPOSITORY)/$(SERVICE):$(shell git rev-parse --short HEAD 2>/dev/null || echo latest)

# Default command: build and run postgres + backend in one go
dd:
	docker compose up --build

# Like dd, but also refreshes the .venv volume (run after adding dependencies)
ddd:
	docker compose up --build -V

up:
	docker compose up -d

down:
	docker compose down

build:
	docker compose build

logs:
	docker compose logs -f

# One-shot backend container that applies migrations, then exits (back up the database first: docs/deploy.md)
migrate:
	docker compose run --rm backend python manage.py migrate

test:
	uv run python manage.py test
	cd mcp && uv run python -c "import asyncio; from todo_mcp.server import mcp; print(len(asyncio.run(mcp.list_tools())), 'MCP tools')"

# Start the todo MCP server by hand (Claude Code / Claude Desktop normally launch it themselves); Ctrl+C to stop
mcp-check:
	cd mcp && uv run todo-mcp

clean:
	docker compose down -v

# Build the image with Cloud Build, push it to Artifact Registry and roll it out. The service keeps its env vars,
# secrets and network settings from the first deploy (docs/deploy.md); the container migrates on start.
deploy:
	gcloud builds submit --project $(PROJECT_ID) --tag $(IMAGE) .
	gcloud run deploy $(SERVICE) --project $(PROJECT_ID) --region $(REGION) --image $(IMAGE)

help:
	@echo "Available commands:"
	@echo "  make dd        - Build and run postgres + backend (API on http://localhost:8001/api/)"
	@echo "  make ddd       - Same as dd, plus a fresh .venv volume (after adding dependencies)"
	@echo "  make up        - Start containers in detached mode"
	@echo "  make down      - Stop and remove containers"
	@echo "  make logs      - Tail logs from containers"
	@echo "  make migrate   - Run DB migrations in a one-shot backend container"
	@echo "  make test      - Run backend tests (SQLite) and the MCP tool check"
	@echo "  make mcp-check - Start the todo MCP server by hand over stdio (Ctrl+C to stop)"
	@echo "  make clean     - Stop containers and remove volumes (deletes the local database!)"
	@echo "  make deploy    - Build, push and deploy to Cloud Run (owner only; see docs/deploy.md)"
