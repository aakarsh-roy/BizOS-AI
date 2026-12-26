# Local development without containers. Needs Python 3.12+, Node 22+ and a MongoDB on localhost:27017.
.PHONY: setup dev seed check test e2e eval

setup:
	python3 -m venv backend/.venv
	backend/.venv/bin/pip install -q -r backend/requirements-dev.txt
	cd frontend && npm ci
	cd e2e && npm ci

dev:
	@trap 'kill 0' INT TERM EXIT; \
	(cd backend && ENVIRONMENT=development LOG_FORMAT=text .venv/bin/uvicorn app.main:app --reload --port 8000) & \
	(cd frontend && npm run dev) & wait

seed:
	cd backend && ENVIRONMENT=development .venv/bin/python -m app.demo.seed --reset

check:
	cd backend && .venv/bin/ruff check . && .venv/bin/mypy app
	cd frontend && npm run lint && npm run typecheck

test:
	cd backend && .venv/bin/python -m pytest -q
	cd frontend && npm test

e2e:
	cd e2e && npm test

eval:
	cd backend && .venv/bin/python -m evals.run
