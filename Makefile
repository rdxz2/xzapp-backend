.PHONY: dd ddd up down build logs migrate test clean help lan-url mcp-check

# This machine's LAN IP (macOS en0/en1, then Linux), used to print URLs reachable from phones on the same Wi-Fi
LAN_IP := $(shell ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || hostname -I 2>/dev/null | awk '{print $$1}')

lan-url:
	@echo ""
	@echo "  Local:   http://localhost:5173"
	@if [ -n "$(LAN_IP)" ]; then echo "  Network: http://$(LAN_IP):5173  (open this on devices in the same Wi-Fi)"; else echo "  Network: LAN IP not detected"; fi
	@echo ""

# Default command: build and run docker apps in one go
dd: lan-url
	docker compose up --build

# Like dd, but also refreshes node_modules / .venv volumes (run after adding dependencies)
ddd: lan-url
	docker compose up --build -V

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
	cd mcp && uv run python -c "import asyncio; from todo_mcp.server import mcp; print(len(asyncio.run(mcp.list_tools())), 'MCP tools')"
	cd frontend && npm run lint
	cd frontend && npm run build

# Start the todo MCP server by hand (Claude Code / Claude Desktop normally launch it themselves); Ctrl+C to stop
mcp-check:
	cd mcp && uv run todo-mcp

clean:
	docker compose down -v

help:
	@echo "Available commands:"
	@echo "  make dd     - Build and run all 3 docker containers in one go (prints the LAN URL for phones)"
	@echo "  make ddd    - Same as dd, plus fresh node_modules/.venv volumes (after adding dependencies)"
	@echo "  make up     - Start containers in detached mode"
	@echo "  make down   - Stop and remove containers"
	@echo "  make logs   - Tail logs from containers"
	@echo "  make migrate - Run DB migrations in a one-shot backend container"
	@echo "  make test   - Run backend tests, MCP tool check, frontend lint and build"
	@echo "  make mcp-check - Start the todo MCP server by hand over stdio (Ctrl+C to stop)"
	@echo "  make clean  - Stop containers and remove volumes"
	@echo "  make lan-url - Print the frontend URL reachable from other devices on the same network"
