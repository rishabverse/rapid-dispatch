# RapidDispatch backend

REST API and notification worker. Node.js 22, Express, TypeScript (strict), PostgreSQL with
raw SQL (`pg`), Vitest.

## Setup

```bash
cp .env.example .env
npm install
npm run infra:up     # Postgres + LocalStack from ../docker-compose.yml
npm run db:setup     # apply pending migrations, then seed (both idempotent)
```

## Scripts

| Script                            | What it does                                    |
| --------------------------------- | ----------------------------------------------- |
| `npm test` / `npm run test:watch` | Vitest, once / on change                        |
| `npm run typecheck`               | `tsc` in strict mode, including tests           |
| `npm run lint` / `npm run format` | ESLint / Prettier                               |
| `npm run build`                   | Compile `src/` to `dist/`                       |
| `npm run db:migrate` / `db:seed`  | Migrations only / seed only (`db:setup` = both) |
| `npm run infra:up` / `infra:down` | Start / stop Postgres and LocalStack            |

## Layout

```
src/
  config/        env parsing
  db/            pool, migration runner, seed, CLI
  domain/        pure business rules, no I/O: state machine, assignment, geo, ETA
  types/         enums (must match the SQL enums); the frontend mirrors these
migrations/      plain SQL, applied in filename order
test/unit/       domain tests, no infrastructure needed
```

Feature modules (`src/modules/<feature>/` with routes, schemas, service, repository), the
Express app and the events/worker code are added in the following milestones.

## Database

- Migrations are plain SQL in `migrations/`, applied in filename order by a small runner
  (`src/db/migrate.ts`): one transaction per file, recorded in `schema_migrations`, with an
  advisory lock so two processes never migrate at once.
- Seed: 12 fictional ambulances around Hyderabad (5 ALS, 7 BLS) and 6 fictional hospitals.
  Existing rows are left untouched, so re-seeding never resets a busy ambulance.
- The database itself refuses a double assignment: the partial unique index
  `uq_one_active_booking_per_ambulance` allows only one active booking per ambulance.

## Tests

Unit tests (`test/unit`) need no infrastructure:

- **State machine** (`stateMachine.test.ts`): all 49 from/to pairs against the 9 legal moves,
  cancel rules, `nextStatus`, and the API rules (assign only via `/assign`, double click is a 409).
- **Assignment** (`assignment.test.ts`): ALS for critical, BLS kept for non-critical, fallbacks,
  no candidates, deterministic tie-break.
- **Geo / ETA** (`geo.test.ts`): Haversine against a known distance, ETA rounding and minimum.
