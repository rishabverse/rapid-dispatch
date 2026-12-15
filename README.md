# RapidDispatch

Ambulance booking and dispatch prototype for one city (Hyderabad): a TypeScript REST API, a
notification worker fed by a queue, and a React dispatcher board. Made-up data only.

The design, decisions and build plan are in
[docs/RapidDispatch_Feature_Scoping.docx](docs/RapidDispatch_Feature_Scoping.docx).

> Work in progress. This README grows with each milestone; run steps, design notes and known
> gaps are completed in M9.

## Repository layout

```
apps/            api (Express) and web (React + Vite), added in later milestones
packages/shared  enums and types shared by API and UI
infra/           LocalStack and Postgres init scripts
docs/            feature scoping document
```

## Prerequisites

- Node.js 18.18+ (22 recommended, see `.nvmrc`) and npm 9+
- Docker with Compose v2

## Infrastructure (Docker Compose)

```bash
cp .env.example .env
npm run infra:up     # docker compose up -d --wait db localstack
```

| Service    | Port | Notes                                                                                      |
| ---------- | ---- | ------------------------------------------------------------------------------------------ |
| db         | 5432 | Postgres 16. Databases `rapiddispatch` (dev) and `rapiddispatch_test` (integration tests). |
| localstack | 4566 | SQS only. Queue `rapiddispatch-notifications` with DLQ `-dlq` after 3 failed receives.     |

Both services have healthchecks. LocalStack only reports healthy once the queue exists.
Host ports can be changed with `DB_PORT` / `LOCALSTACK_PORT`. Reset all data with
`docker compose down -v`. The test database is created only when the data volume is first created.

## Development

```bash
npm install
npm run build        # builds packages/shared
npm run typecheck    # tsc --noEmit in every workspace (strict mode)
npm run lint
```
