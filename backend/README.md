# RapidDispatch backend

REST API and notification worker. Node.js 22, Express 5, TypeScript (strict), PostgreSQL with
raw SQL (`pg`), zod, Vitest + Supertest.

## Setup

```bash
cp .env.example .env
npm install
npm run infra:up     # Postgres + LocalStack from ../docker-compose.yml
npm run dev          # migrates + seeds, then serves http://localhost:4000 with hot reload
```

**API docs: http://localhost:4000/docs** (Swagger UI; `/` redirects there). Every endpoint has
"Try it out" with a working example. The raw OpenAPI 3.1 spec is at `/openapi.json`, written in
[`src/docs/openapi.ts`](src/docs/openapi.ts); a unit test fails if a route is added without
being documented.

Or open [`requests.http`](requests.http) in VS Code (REST Client extension) to click through every
endpoint, including the error cases.

## Scripts

| Script                                        | What it does                                     |
| --------------------------------------------- | ------------------------------------------------ |
| `npm run dev` / `npm start`                   | API with hot reload / compiled API (`dist/`)     |
| `npm test`                                    | All tests (unit + integration; needs `infra:up`) |
| `npm run test:unit` / `test:integration`      | One project only; unit tests need no Docker      |
| `npm run test:watch`                          | Re-run tests on change                           |
| `npm run typecheck`                           | `tsc` in strict mode, including tests            |
| `npm run lint` / `npm run format`             | ESLint / Prettier                                |
| `npm run build`                               | Compile `src/` to `dist/`                        |
| `npm run db:migrate` / `db:seed` / `db:setup` | Migrations / seed / both (all idempotent)        |
| `npm run infra:up` / `infra:down`             | Start / stop Postgres and LocalStack             |

## Endpoints

| Method | Path                     | Notes                                                            |
| ------ | ------------------------ | ---------------------------------------------------------------- |
| GET    | `/health`                | DB ping; 503 when the database is down                           |
| POST   | `/bookings`              | Create (status `requested`); 201 + `Location`                    |
| GET    | `/bookings`              | `status`, `priority` (comma lists), `active`, `page`, `pageSize` |
| GET    | `/bookings/:id`          | Booking + status history                                         |
| GET    | `/ambulances`            | `status`, `type` filters; `currentBookingId` when on a trip      |
| GET    | `/hospitals`             | Options for the create form                                      |
| GET    | `/docs`, `/openapi.json` | Swagger UI and the OpenAPI spec                                  |

Assign and status changes arrive in M5. Every error uses one envelope:

```json
{
  "error": { "code": "VALIDATION_ERROR", "message": "…", "details": { "fields": { "phone": "…" } } }
}
```

| Status | Codes                                                           |
| ------ | --------------------------------------------------------------- |
| 400    | `VALIDATION_ERROR`, `INVALID_ID`, `INVALID_QUERY`               |
| 404    | `BOOKING_NOT_FOUND`, `HOSPITAL_NOT_FOUND`, `ROUTE_NOT_FOUND`    |
| 409    | `POSSIBLE_DUPLICATE`                                            |
| 413    | `PAYLOAD_TOO_LARGE` (body over 10 kb)                           |
| 415    | `UNSUPPORTED_MEDIA_TYPE` (body is not JSON)                     |
| 500    | `INTERNAL_ERROR` (generic message; details only in server logs) |

Validation rules for `POST /bookings`: name trimmed, 2–100 characters; phone is an Indian mobile
(optional `+91`/`0`, 10 digits starting 6–9, spaces and hyphens ignored) stored as
`+91XXXXXXXXXX`; pickup inside Hyderabad (lat 17.20–17.65, lng 78.20–78.75); priority
`critical | urgent | normal`; notes up to 500 characters; unknown keys rejected.

**Duplicate check.** If the same phone number already has an _active_ booking (not completed or
cancelled) whose pickup is within 200 m, `POST /bookings` answers `409 POSSIBLE_DUPLICATE` and
lists the match(es) in `details.duplicates`. Resending with `"confirmNewIncident": true` creates it
anyway (e.g. a second patient at the same accident). Both conditions are required, so another
caller at the same spot, or the same caller booking elsewhere, is never flagged. The check warns
instead of blocking, because refusing a real emergency costs far more than one extra booking.
Creates for one phone number are serialised with a transaction-scoped advisory lock, so identical
simultaneous requests cannot both get through.

## Layout

```
src/
  server.ts      entry: config -> migrate + seed -> listen, graceful shutdown
  app.ts         builds the Express app without listening (tests use it in-process)
  config/        env parsing and validation (zod)
  modules/       one folder per feature: *.routes.ts -> *.service.ts -> *.repository.ts,
                 plus *.schemas.ts (zod request schemas)
  domain/        pure business rules, no I/O: state machine, assignment, geo, ETA
  db/            pool, transaction helper, migration runner, seed, CLI
  middleware/    error handler, require-JSON, request log
  docs/          OpenAPI spec + Swagger UI routes
  types/         enums + API contract (src/types/api.ts); the frontend mirrors these
  errors.ts      AppError
  validation.ts  zod -> 400 with per-field messages
migrations/      plain SQL, applied in filename order
test/unit/       domain tests, no infrastructure needed
test/integration/ API + database tests (Supertest, rapiddispatch_test database)
```

Rules: routes only parse input and shape responses; services own transactions; repositories own
SQL and the snake_case -> camelCase mapping; `domain/` never imports Express or `pg`.

## Database

- Migrations are plain SQL in `migrations/`, applied in filename order by a small runner
  (`src/db/migrate.ts`): one transaction per file, recorded in `schema_migrations`, with an
  advisory lock so two processes never migrate at once. The API runs them on start.
- Seed: 12 fictional ambulances around Hyderabad (5 ALS, 7 BLS) and 6 fictional hospitals with
  fixed ids (so the docs example works on any machine).
  Existing rows are left untouched, so re-seeding never resets a busy ambulance.
- The database itself refuses a double assignment: the partial unique index
  `uq_one_active_booking_per_ambulance` allows only one active booking per ambulance.

## Tests

**Unit** (`test/unit`, no infrastructure):

- **State machine**: all 49 from/to pairs against the 9 legal moves, cancel rules, `nextStatus`,
  and the API rules (assign only via `/assign`, double click is a 409).
- **Assignment**: ALS for critical, BLS kept for non-critical, fallbacks, no candidates,
  deterministic tie-break.
- **Geo / ETA**: Haversine against a known distance, ETA rounding and minimum.

**Integration** (`test/integration`, needs `npm run infra:up`): the real app against the
`rapiddispatch_test` database, emptied and reseeded before every test, files run one at a time.
The setup refuses any database whose name does not end in `_test`.

- **Bookings**: create (normalisation, history row), every validation rule, unknown hospital,
  list ordering, filters, pagination, get by id (400 / 404 / 200).
- **Duplicates**: same phone within 200 m -> 409 with details; confirm override; same phone far
  away, other phone same spot, finished earlier booking all allowed; 5 identical simultaneous
  requests -> exactly one created (the test forces the race and fails without the lock).
- **Catalog and HTTP**: ambulance and hospital lists and filters, health, 404 route, 413, 415,
  CORS, and a generic 500 that leaks nothing.
