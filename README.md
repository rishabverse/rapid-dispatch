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

- Node.js 22.12+ (see `.nvmrc`; `nvm use`) and npm 10+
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

## Database

```bash
npm run db:setup     # apply pending migrations, then seed (both idempotent)
npm run db:migrate   # migrations only
npm run db:seed      # seed only
```

- Migrations are plain SQL in `apps/api/migrations/`, applied in filename order by a small
  runner (`apps/api/src/db/migrate.ts`): one transaction per file, recorded in
  `schema_migrations`, with an advisory lock so two processes never migrate at once.
- Seed: 12 fictional ambulances around Hyderabad (5 ALS, 7 BLS) and 6 fictional hospitals.
  Existing rows are left untouched, so re-seeding never resets a busy ambulance.
- The database itself refuses a double assignment: the partial unique index
  `uq_one_active_booking_per_ambulance` allows only one active booking per ambulance.

## Tests

```bash
npm test                                    # all tests (Vitest)
npm run test:watch -w @rapid-dispatch/api   # re-run on change
```

Unit tests (`apps/api/test/unit`) need no infrastructure:

- **State machine** (`stateMachine.test.ts`): all 49 from/to pairs against the 9 legal moves,
  cancel rules, `nextStatus`, and the API rules (assign only via `/assign`, double click is a 409).
- **Assignment** (`assignment.test.ts`): ALS for critical, BLS kept for non-critical, fallbacks,
  no candidates, deterministic tie-break.
- **Geo / ETA** (`geo.test.ts`): Haversine against a known distance, ETA rounding and minimum.

## Development

```bash
npm install
npm run build        # builds packages/shared
npm run typecheck    # tsc --noEmit in every workspace (strict mode)
npm run lint
```
