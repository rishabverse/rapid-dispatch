# RapidDispatch

Ambulance booking and dispatch prototype for one city (Hyderabad): a TypeScript REST API, a
notification worker fed by a queue, and a React dispatcher board. Made-up data only.

The design, decisions and build plan are in
[docs/RapidDispatch_Feature_Scoping.docx](docs/RapidDispatch_Feature_Scoping.docx).

> Work in progress. This README grows with each milestone; run steps, design notes and known
> gaps are completed in M9.

## Repository layout

One repository, two independent projects. Each has its own `package.json`, lockfile, tooling,
Dockerfile and README, so each can be built, tested and deployed on its own (e.g. the API as a
container, the UI on Vercel).

```
backend/     Node.js + Express + TypeScript API and notification worker  -> backend/README.md
frontend/    React + Vite dispatcher web app                            -> frontend/README.md
infra/       LocalStack and Postgres init scripts used by docker-compose
docs/        feature scoping document
docker-compose.yml   runs everything locally with one command
```

The frontend does not import backend code. It keeps its own copy of the API types, mirrored
from `backend/src/types/`. This replaces the npm-workspaces monorepo in the scoping doc (D-12),
to keep the two deployables fully separate.

## Prerequisites

- Node.js 22.12+ (see `.nvmrc`; `nvm use`) and npm 10+
- Docker with Compose v2

## Run everything (Docker Compose)

```bash
docker compose up --build        # db + localstack + api + web
```

- Dispatcher app: **http://localhost:5173**
- API docs with "Try it out": **http://localhost:4000/api/v1/docs** (Swagger UI; every endpoint is under `/api/v1`)

The API container applies migrations and the seed on start, so a fresh clone needs nothing else.
For backend development, start only the infrastructure and run the API on the host:

```bash
docker compose up -d --wait db localstack     # or: cd backend && npm run infra:up
```

| Service    | Port | Notes                                                                                      |
| ---------- | ---- | ------------------------------------------------------------------------------------------ |
| db         | 5432 | Postgres 16. Databases `rapiddispatch` (dev) and `rapiddispatch_test` (integration tests). |
| localstack | 4566 | SQS only. Queue `rapiddispatch-notifications` with DLQ `-dlq` after 3 failed receives.     |
| api        | 4000 | REST API (`backend/Dockerfile`). Healthcheck on `/health`. Publishes SMS events to SQS.    |
| worker     | -    | Same image, `node dist/worker.js`: consumes SQS, logs each patient SMS (masked phone).     |
| web        | 5173 | Dispatcher app: static build served by nginx (`frontend/Dockerfile`), API URL baked in.    |

All services have healthchecks. LocalStack only reports healthy once the queue exists. Host
ports can be changed with `DB_PORT` / `LOCALSTACK_PORT` / `API_PORT` in a repo-root `.env`. Reset all data
with `docker compose down -v`. The test database is created only when the data volume is first
created.

## Backend quick start

```bash
cd backend
cp .env.example .env
npm install
npm run db:setup     # migrations + seed
npm test
```

Details: [backend/README.md](backend/README.md).

## Frontend quick start

```bash
cd frontend
npm install
npm run dev          # http://localhost:5173, uses the API on :4000
npm test
```

Details: [frontend/README.md](frontend/README.md).
