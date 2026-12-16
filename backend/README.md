# RapidDispatch backend

REST API and notification worker. Node.js 22, Express 5, TypeScript (strict), PostgreSQL with
raw SQL (`pg`), zod, Vitest + Supertest.

## Setup

```bash
cp .env.example .env
npm install
npm run infra:up     # Postgres + LocalStack from ../docker-compose.yml
npm run dev          # migrates + seeds, then serves http://localhost:4000 with hot reload
npm run dev:worker   # only with QUEUE_DRIVER=sqs: consumes the queue, logs patient SMS
```

**API docs: http://localhost:4000/api/v1/docs** (Swagger UI; `/` and `/docs` redirect there). Every
endpoint has "Try it out" with a working example. The raw OpenAPI 3.1 spec is at
`/api/v1/openapi.json`, written in
[`src/openapi/openapi.ts`](src/openapi/openapi.ts); a unit test fails if a route is added without
being documented.

Or open [`requests.http`](requests.http) in VS Code (REST Client extension) to click through every
endpoint, including the error cases.

## Scripts

| Script                                        | What it does                                     |
| --------------------------------------------- | ------------------------------------------------ |
| `npm run dev` / `npm start`                   | API with hot reload / compiled API (`dist/`)     |
| `npm run dev:worker` / `start:worker`         | Notification worker (needs `QUEUE_DRIVER=sqs`)   |
| `npm test`                                    | All tests (unit + integration; needs `infra:up`) |
| `npm run test:unit` / `test:integration`      | One project only; unit tests need no Docker      |
| `npm run test:watch`                          | Re-run tests on change                           |
| `npm run typecheck`                           | `tsc` in strict mode, including tests            |
| `npm run lint` / `npm run format`             | ESLint / Prettier                                |
| `npm run build`                               | Compile `src/` to `dist/`                        |
| `npm run db:migrate` / `db:seed` / `db:setup` | Migrations / seed / both (all idempotent)        |
| `npm run infra:up` / `infra:down`             | Start / stop Postgres and LocalStack             |

## Endpoints

Every endpoint is versioned in the path: **`/api/v1`** (the `API_PREFIX` in `src/app.ts`). Additive
changes (new fields, new endpoints) stay in v1; a breaking change would ship as `/api/v2` alongside
it. `/health` stays at the root because it is for the platform's health checks, not for clients.
Unversioned API paths such as `/bookings` return `404 ROUTE_NOT_FOUND`.

| Method | Path                                   | Notes                                                                                 |
| ------ | -------------------------------------- | ------------------------------------------------------------------------------------- |
| GET    | `/health`                              | DB ping; 503 when the database is down                                                |
| POST   | `/api/v1/bookings`                     | Create (status `requested`); 201 + `Location`                                         |
| GET    | `/api/v1/bookings`                     | `status`, `priority` (comma lists), `active`, `q` (name or phone), `page`, `pageSize` |
| POST   | `/api/v1/bookings/:id/assign`          | Nearest suitable ambulance, race-safe; no body                                        |
| PATCH  | `/api/v1/bookings/:id/status`          | `{ status, reason? }`: next status or cancel                                          |
| GET    | `/api/v1/bookings/:id`                 | Booking + status history + patient SMS (rebuilt from history, not stored)             |
| GET    | `/api/v1/ambulances`                   | `status`, `type` filters; `currentBookingId` when on a trip                           |
| GET    | `/api/v1/hospitals`                    | Options for the create form                                                           |
| GET    | `/api/v1/reports/daily-summary`        | `date` (IST day, default today): counts per status and priority, avg time to pickup   |
| GET    | `/api/v1/docs`, `/api/v1/openapi.json` | Swagger UI and the OpenAPI spec (old `/docs`, `/openapi.json` redirect with 301)      |

Every error uses one envelope:

```json
{
  "error": { "code": "VALIDATION_ERROR", "message": "…", "details": { "fields": { "phone": "…" } } }
}
```

| Status | Codes                                                                                                                     |
| ------ | ------------------------------------------------------------------------------------------------------------------------- |
| 400    | `VALIDATION_ERROR`, `INVALID_ID`, `INVALID_QUERY`                                                                         |
| 404    | `BOOKING_NOT_FOUND`, `HOSPITAL_NOT_FOUND`, `ROUTE_NOT_FOUND`                                                              |
| 409    | `POSSIBLE_DUPLICATE`, `INVALID_TRANSITION`, `USE_ASSIGN_ENDPOINT`, `NO_AMBULANCE_AVAILABLE`, `AMBULANCE_ALREADY_ASSIGNED` |
| 413    | `PAYLOAD_TOO_LARGE` (body over 10 kb)                                                                                     |
| 415    | `UNSUPPORTED_MEDIA_TYPE` (body is not JSON)                                                                               |
| 500    | `INTERNAL_ERROR` (generic message; details only in server logs)                                                           |

Validation rules for `POST /api/v1/bookings`: name trimmed, 2–100 characters; phone is an Indian mobile
(optional `+91`/`0`, 10 digits starting 6–9, spaces and hyphens ignored) stored as
`+91XXXXXXXXXX`; pickup inside Hyderabad (lat 17.20–17.65, lng 78.20–78.75); priority
`critical | urgent | normal`; notes up to 500 characters; unknown keys rejected.

**Duplicate check.** If the same phone number already has an _active_ booking (not completed or
cancelled) whose pickup is within 200 m, `POST /api/v1/bookings` answers `409 POSSIBLE_DUPLICATE` and
lists the match(es) in `details.duplicates`. Resending with `"confirmNewIncident": true` creates it
anyway (e.g. a second patient at the same accident). Both conditions are required, so another
caller at the same spot, or the same caller booking elsewhere, is never flagged. The check warns
instead of blocking, because refusing a real emergency costs far more than one extra booking.
Creates for one phone number are serialised with a transaction-scoped advisory lock, so identical
simultaneous requests cannot both get through.

## Assignment and status rules

- **Assign** (`POST /api/v1/bookings/:id/assign`): critical -> nearest **ALS**, else nearest BLS;
  urgent / normal -> nearest **BLS** (ALS kept free for critical calls), else nearest ALS.
  Straight-line (Haversine) distance; ties go to the lower vehicle number. The response explains
  the choice (`selectionReason`) and gives a rough ETA (km × 1.4 at 25 km/h, minimum 2 min).
  No free ambulance -> `409 NO_AMBULANCE_AVAILABLE`; the booking stays `requested`.
- **Status** (`PATCH /api/v1/bookings/:id/status`): `requested -> assigned -> en_route -> at_pickup ->
to_hospital -> completed`; cancel before `to_hospital`. The body names the target status, so a
  double click is a 409 and can never skip a step. Completed or cancelled frees the ambulance in
  the same transaction; on completion it moves to the destination hospital.

**Why one ambulance can never serve two bookings.** Each assign is one short transaction:

1. `SELECT ... FOR UPDATE` on the booking: two dispatchers on the same booking, or assign vs
   cancel, run one after the other; the second sees it is no longer `requested` -> 409.
2. `SELECT ... FOR UPDATE` on all available ambulances, in id order: a second assign waits;
   when the first commits, Postgres re-checks `status = 'available'` and drops the taken unit.
   Plain `FOR UPDATE`, not `SKIP LOCKED`, which could skip units the other transaction will not
   take and report a false "no ambulance". One lock order everywhere (booking, then ambulances)
   means no deadlocks.
3. Guarded updates (`... WHERE status = <expected>`) roll back if they change nothing.
4. Last line of defence: the partial unique index `uq_one_active_booking_per_ambulance`.

The fleet is small, so locking every available unit is cheap. At thousands of units, the next
step is ranking candidates in SQL and locking only the top few.

## Auto-dispatch and long waits

A booking no longer sits in `requested` until someone clicks Assign again:

- **No ambulance free.** The assign still answers `409 NO_AMBULANCE_AVAILABLE`, but the first
  time it also records `noAmbulanceSince` and texts the patient once that they are waiting
  (call 108 if it is life-threatening). Retries send nothing more.
- **Auto-dispatch.** When a trip completes or is cancelled, the dispatcher runs at once and gives
  free units to waiting bookings, critical first, then oldest, through the normal assign (same
  locks, ALS/BLS rules, history and SMS). A sweep every `AUTO_DISPATCH_INTERVAL_MS` (15 s;
  `0` = off) catches the rest, e.g. bookings created through the API without an assign. A new
  booking is left to its creator for 10 s, so the form's own assign never races it.
- **Safe to overlap.** Correctness comes from the assign's row locks; a Postgres advisory lock
  only keeps several API processes from sweeping at the same moment.
- **Long waits escalate, never cancel.** Each priority has a target wait (`WAIT_TARGET_MINUTES`:
  critical 2 min, urgent 5, normal 10). The board flags bookings past it; nothing is cancelled
  automatically.

## Patient SMS (events)

The patient is texted once when no ambulance is free yet, when one is assigned, and when the
trip completes; a cancellation sends nothing. "Sending" is
a log line in the worker, with the phone masked:

```
[SMS] to=+91 98XXXXX210 event=booking.assigned booking=… text="RapidDispatch: Hi Ravi, ambulance TS09EA1001 (ALS) is on its way to you. ETA ~7 min. You will be taken to CityCare Hospital."
```

- **After commit.** The service publishes `booking.assigned` / `booking.completed` once the
  transaction has committed, so a rolled-back assignment never texts anyone. If the publish
  fails, the error is logged and the dispatcher still gets 200: the booking is right and only
  the SMS is lost. A transactional outbox would close that gap.
- **Queue.** `EventPublisher` / `EventConsumer` interfaces, picked by `QUEUE_DRIVER`:
  `memory` (default; tests and a single-process dev run, where the API logs the SMS itself) or
  `sqs` (Docker Compose: the API publishes to LocalStack, the `worker` service long-polls).
- **Who consumes.** Three interchangeable runners of the same handler: an **AWS Lambda**
  triggered by SQS (production, see below), the `worker` process (`node dist/worker.js`,
  Docker Compose), or the API itself. With
  `SQS_CONSUMER_IN_API=true` the API starts the same `SqsConsumer` and handler itself, for
  hosts with no background workers (Render's free plan). Messages stay durable in SQS either
  way: one the API had in hand when it stopped is delivered again after the visibility
  timeout. A separate worker is still the better shape when the host allows it: a slow SMS
  provider cannot take CPU from dispatch, and workers scale on their own.
- **Retries.** The worker deletes a message only after handling it. A failure leaves it to
  reappear after the 30 s visibility timeout; after 3 receives SQS moves it to
  `rapiddispatch-notifications-dlq`. Malformed messages take the same path.
- **At least once.** The event id is `<type>:<bookingId>` (each happens once per booking), and
  the worker skips ids it has already handled. Kept in memory for the prototype; a
  `processed_events` table is the production version.
- **One template, nothing stored.** `src/domain/notifications.ts` builds the event, the SMS text
  and the log line. `GET /api/v1/bookings/:id` rebuilds the same events from the status history and
  returns their texts as `notifications`, word for word what the worker logged. The trade-off:
  the list shows what was triggered, so an SMS lost to a queue outage still appears there. Watch it live with `docker compose logs -f worker`.

## Lambda consumer (bonus: SQS-triggered Lambda with SAM)

In production the patient-SMS consumer is an AWS Lambda. AWS's event source mapping long-polls
`rapiddispatch-notifications` and calls `src/lambda/notifications.ts` with up to 10 messages.
Each body is checked with the shared schema (`src/events/schema.ts`) and handed to the same
`notificationHandler` the worker uses. A record that fails is returned in `batchItemFailures`,
so only it is retried after the 30 s visibility timeout; after 3 receives SQS moves it to
`rapiddispatch-notifications-dlq`. AWS deletes the records that succeed. The API only publishes.

```
API (Render) --SendMessage--> SQS --3 failed receives--> DLQ
                               | event source mapping (AWS polls)
                               v
                     Lambda rapiddispatch-notifications --> [SMS] lines in CloudWatch
```

| File                                     | What                                                       |
| ---------------------------------------- | ---------------------------------------------------------- |
| `src/lambda/notifications.ts`            | `handler(SQSEvent)`: partial batch failures                |
| `../infra/lambda/template.yaml`          | SAM: function (Node 22, arm64, 128 MB, 10 s), SQS trigger  |
| `../infra/lambda/samconfig.toml`         | Stack name `rapiddispatch-notifications`, `ap-southeast-1` |
| `../infra/lambda/events/sqs-sample.json` | One good and one bad record, for `sam local invoke`        |

**Deploy** (needs the AWS CLI, the SAM CLI and a profile allowed to create CloudFormation stacks,
Lambda functions, IAM roles, log groups and the SAM artifacts bucket; not the Render key):

```bash
cd backend && npm run build:lambda        # esbuild -> dist-lambda/notifications.mjs
cd ../infra/lambda
sam deploy --parameter-overrides \
  QueueArn=arn:aws:sqs:ap-southeast-1:<account-id>:rapiddispatch-notifications
```

Then set `SQS_CONSUMER_IN_API=false` on the API (otherwise the API and the Lambda compete for
messages; nothing breaks, but the SMS lines split between two log streams). Watch the SMS with
`sam logs -n NotificationsFunction --stack-name rapiddispatch-notifications --tail`.

Try it locally without AWS: `sam local invoke NotificationsFunction -e events/sqs-sample.json`
(from `infra/lambda`, after `npm run build:lambda`): the first record logs an SMS, the second
comes back in `batchItemFailures`.

**Roll back** to the in-API consumer: `sam delete --stack-name rapiddispatch-notifications`, then
`SQS_CONSUMER_IN_API=true` on the API. The queue and its messages are untouched either way.

Trade-offs: the SMS log moves to CloudWatch; the first message after an idle spell waits for a
cold start (a few hundred ms); the event source mapping polls SQS around the clock (about half of
SQS's 1M free requests a month). Concurrency is capped at 2, plenty for this traffic. Docker
Compose keeps the `worker` against LocalStack, so the one-command local run is unchanged.

## Layout

```
src/
  server.ts      entry: config -> migrate + seed -> listen, graceful shutdown
  worker.ts      entry: notification worker (SQS long-poll -> SMS log line)
  lambda/        SQS-triggered Lambda entry (same handler, partial batch failures)
  app.ts         builds the Express app without listening (tests use it in-process)
  config/        env parsing and validation (zod)
  modules/       one folder per feature: *.routes.ts -> *.service.ts -> *.repository.ts,
                 plus *.schemas.ts (zod request schemas)
  domain/        pure business rules, no I/O: state machine, assignment, geo, ETA, SMS template
  events/        queue interfaces, in-memory and SQS implementations, notification handler
  db/            pool, transaction helper, migration runner, seed, CLI
  middleware/    error handler, require-JSON, request log
  openapi/       OpenAPI spec + Swagger UI routes
  types/         enums + API contract (src/types/api.ts); the frontend mirrors these
  shared/        cross-cutting helpers: errors.ts (AppError, the error envelope's source),
                 validation.ts (zod -> 400 with per-field messages)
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
- **Notifications**: event contract, SMS texts, phone masking, an event delivered twice is
  logged once (T-50, T-51), in-memory retries and dead letters; the SQS consumer against a fake
  client (deletes only handled messages, survives an unreachable queue, stops mid-poll).

**Integration** (`test/integration`, needs `npm run infra:up`): the real app against the
`rapiddispatch_test` database, emptied and reseeded before every test, files run one at a time.
The setup refuses any database whose name does not end in `_test`.

- **Bookings**: create (normalisation, history row), every validation rule, unknown hospital,
  list ordering, filters, pagination, get by id (400 / 404 / 200).
- **Lifecycle** (T-25..T-32): ALS for critical, BLS for normal, already assigned, none free,
  fallback, full trip to completed (ambulance freed and moved to hospital), skip / backwards /
  double click / assign via PATCH, cancel with reason, cancel refused after `to_hospital`.
- **Concurrency** (T-40..T-43): 10 assigns on one booking -> exactly 1 wins; 15 bookings vs 12
  ambulances -> 12 distinct ambulances, 3 refused; complete vs cancel; to_hospital vs cancel;
  assign vs cancel; the unique index refuses a forced double booking. Each race is forced (the
  requests are held inside the database until all are waiting) and each test fails when the
  matching row lock is removed from the code.
- **Duplicates**: same phone within 200 m -> 409 with details; confirm override; same phone far
  away, other phone same spot, finished earlier booking all allowed; 5 identical simultaneous
  requests -> exactly one created (the test forces the race and fails without the lock).
- **Catalog and HTTP**: ambulance and hospital lists and filters, health, 404 route, 413, 415,
  CORS, and a generic 500 that leaks nothing.
- **Auto-dispatch**: a unit freed by a completed or cancelled trip goes to the most urgent
  waiting booking; nothing free changes nothing; overlapping passes never double-assign; the
  grace period for new bookings.
- **Events**: one waiting SMS however many assigns fail; assign and complete publish exactly one
  event each, with the right payload and time; cancel and refused actions publish nothing; a queue
  outage still answers 200.
- **SQS** (LocalStack, skipped if it is down): on a throwaway queue, publish -> consume -> SMS
  logged once -> message deleted; a poison message reaches the dead-letter queue.
