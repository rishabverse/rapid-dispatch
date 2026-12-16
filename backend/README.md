# RapidDispatch backend

REST API, notification worker and Lambda consumer. Node.js 22, Express 5, TypeScript (strict),
PostgreSQL with raw SQL (`pg`), zod, Vitest + Supertest.

Run steps (Docker Compose, in-memory queue, SQS + worker, production) are in the
[root README](../README.md#run-it-one-command). This file covers configuration, the API and the
design in depth.

- [Configuration](#configuration)
- [Scripts](#scripts)
- [API reference](#api-reference)
- [Status rules and assignment](#status-rules-and-assignment)
- [Concurrency: one ambulance never goes to two bookings](#concurrency-one-ambulance-never-goes-to-two-bookings)
- [Auto-dispatch and long waits](#auto-dispatch-and-long-waits)
- [Events and the queue](#events-and-the-queue)
- [Lambda consumer](#lambda-consumer)
- [Database](#database)
- [Code layout](#code-layout)
- [Tests](#tests)

## Configuration

Read from the environment at startup and validated with zod: a missing or bad value stops the
process with a message naming the variable. For host runs, `backend/.env` is loaded too; real
environment variables (e.g. from Docker Compose) win over it.
[`.env.example`](.env.example) is set up for SQS on LocalStack.

| Variable                    | Read by     | Default                 | Meaning                                             |
| --------------------------- | ----------- | ----------------------- | --------------------------------------------------- |
| `DATABASE_URL`              | api         | required                | `postgres://` URL                                   |
| `TEST_DATABASE_URL`         | tests       | required for `npm test` | must name a database ending in `_test`              |
| `PORT`                      | api         | `4000`                  |                                                     |
| `WEB_ORIGIN`                | api         | `http://localhost:5173` | allowed CORS origins, comma-separated               |
| `ETA_AVG_SPEED_KMH`         | api         | `25`                    | ETA = km × road factor ÷ speed                      |
| `ETA_ROAD_FACTOR`           | api         | `1.4`                   |                                                     |
| `AUTO_DISPATCH_INTERVAL_MS` | api         | `15000`                 | auto-dispatch sweep period; `0` turns it off        |
| `QUEUE_DRIVER`              | api, worker | `memory`                | `memory` (in-process) or `sqs`                      |
| `AWS_REGION`                | api, worker | `ap-south-1`            |                                                     |
| `SQS_ENDPOINT`              | api, worker | unset                   | LocalStack URL; leave unset for real AWS            |
| `SQS_QUEUE_URL`             | api, worker | —                       | required when `QUEUE_DRIVER=sqs`                    |
| `SQS_CONSUMER_IN_API`       | api         | `false`                 | `true`: the API also consumes the queue (no worker) |
| `AWS_ACCESS_KEY_ID`         | api, worker | —                       | any value for LocalStack (falls back to `test`)     |
| `AWS_SECRET_ACCESS_KEY`     | api, worker | —                       |                                                     |

Docker Compose host ports (`DB_PORT`, `LOCALSTACK_PORT`, `API_PORT`) are overridden in a
repo-root `.env`, not this one.

## Scripts

| Script                                        | What it does                                     |
| --------------------------------------------- | ------------------------------------------------ |
| `npm run dev` / `npm start`                   | API with hot reload / compiled API (`dist/`)     |
| `npm run dev:worker` / `start:worker`         | Notification worker (needs `QUEUE_DRIVER=sqs`)   |
| `npm run build` / `build:lambda`              | Compile to `dist/` / bundle the Lambda           |
| `npm test`                                    | All tests (unit + integration; needs `infra:up`) |
| `npm run test:unit` / `test:integration`      | One project only; unit tests need no Docker      |
| `npm run test:watch`                          | Re-run tests on change                           |
| `npm run typecheck`                           | `tsc` in strict mode, including tests            |
| `npm run lint` / `npm run format`             | ESLint / Prettier                                |
| `npm run db:migrate` / `db:seed` / `db:setup` | Migrations / seed / both (all idempotent)        |
| `npm run infra:up` / `infra:down`             | Start / stop Postgres and LocalStack             |

## API reference

**Swagger UI: http://localhost:4000/api/v1/docs** (`/` and `/docs` redirect there). Every
endpoint has "Try it out" with a working example. The OpenAPI 3.1 spec is at
`/api/v1/openapi.json`, written in [`src/openapi/openapi.ts`](src/openapi/openapi.ts); a unit
test fails if a route is added without being documented. [`requests.http`](requests.http)
(VS Code REST Client) clicks through every endpoint, including the error cases.

Every endpoint is versioned in the path: **`/api/v1`**. Additive changes stay in v1; a breaking
change would ship as `/api/v2` alongside it. `/health` stays at the root because it is for the
platform's health checks, not for clients. The brief's unversioned paths (`/bookings…`,
`/ambulances`, `/hospitals`, `/reports…`) answer `308 Permanent Redirect` to the same path and
query under `/api/v1`; 308 keeps the method and body, so `curl -L -X POST /bookings` works. Any
other unknown path is `404 ROUTE_NOT_FOUND`.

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

**Validation for `POST /api/v1/bookings`.** Name trimmed, 2–100 characters; phone is an Indian
mobile (optional `+91`/`0`, 10 digits starting 6–9, spaces and hyphens ignored) stored as
`+91XXXXXXXXXX`; pickup inside Hyderabad (lat 17.20–17.65, lng 78.20–78.75); priority
`critical | urgent | normal`; notes up to 500 characters; unknown keys rejected.

### Duplicate calls

If the same phone number already has an _active_ booking (not completed or cancelled) whose
pickup is within 200 m, `POST /api/v1/bookings` answers `409 POSSIBLE_DUPLICATE` and lists the
match(es) in `details.duplicates`. Resending with `"confirmNewIncident": true` creates it anyway
(e.g. a second patient at the same accident). Both conditions are required, so another caller at
the same spot, or the same caller booking elsewhere, is never flagged. The check warns instead
of blocking, because refusing a real emergency costs far more than one extra booking. Creates
for one phone number are serialised with a transaction-scoped advisory lock, so identical
simultaneous requests cannot both get through.

## Status rules and assignment

- **Status** (`PATCH /api/v1/bookings/:id/status`): one transition table
  ([`domain/stateMachine.ts`](src/domain/stateMachine.ts)):
  `requested → assigned → en_route → at_pickup → to_hospital → completed`; cancel before
  `to_hospital`; anything else is `409 INVALID_TRANSITION`, including the same status twice.
  The body names the target status, so a double click is a 409 and can never skip a step.
  Assigning only happens through `POST /assign` (`409 USE_ASSIGN_ENDPOINT`), because it needs an
  ambulance. Every change writes a history row in the same transaction. Completed or cancelled
  frees the ambulance in that transaction; on completion it moves to the destination hospital.
- **Assign** (`POST /api/v1/bookings/:id/assign`, [`domain/assignment.ts`](src/domain/assignment.ts)):
  critical → nearest **ALS**, else nearest BLS; urgent / normal → nearest **BLS** (ALS kept free
  for critical calls), else nearest ALS. Straight-line (haversine) distance; ties go to the lower
  vehicle number. The response explains the choice (`selectionReason`) and gives a rough ETA
  (km × 1.4 at 25 km/h, minimum 2 min). No free ambulance → `409 NO_AMBULANCE_AVAILABLE`; the
  booking stays `requested`.

## Concurrency: one ambulance never goes to two bookings

**The problem.** Two dispatchers click Assign at the same moment, on the same booking or on two
bookings near the same free ambulance. A naive "read free ambulances, pick the nearest, update"
lets both requests read the same ambulance as free, and both assign it.

**The fix: two layers, in one transaction** ([`assignBooking`](src/modules/bookings/bookings.service.ts)).

```sql
BEGIN;
SELECT ... FROM bookings   WHERE id = $1            FOR UPDATE;  -- 1. lock the booking
SELECT ... FROM ambulances WHERE status = 'available'
                           ORDER BY id              FOR UPDATE;  -- 2. lock the free ambulances
-- pick the nearest in code (ALS first for critical)
UPDATE bookings   SET status = 'assigned', ambulance_id = ... WHERE id = $1 AND status = 'requested';
UPDATE ambulances SET status = 'busy' WHERE id = ...;
INSERT INTO booking_status_history ...;
COMMIT;
```

1. **Row locks.** The second transaction waits on the same rows until the first commits.
   Postgres then re-checks `WHERE status = 'available'` against the committed data, so the
   ambulance just taken drops out of the list and the second request gets the next nearest one
   (or `409 NO_AMBULANCE_AVAILABLE`). Two clicks on the _same_ booking: the second one sees
   `status = 'assigned'` after the wait and gets `409 INVALID_TRANSITION`. Guarded updates
   (`... WHERE status = <expected>`) roll back if they change nothing.
2. **The database as a safety net.** A partial unique index makes a double assignment
   impossible even if the application code had a bug:

   ```sql
   CREATE UNIQUE INDEX uq_one_active_booking_per_ambulance ON bookings (ambulance_id)
     WHERE status IN ('assigned', 'en_route', 'at_pickup', 'to_hospital');
   ```

   A violation (Postgres error `23505`) is returned as `409 AMBULANCE_ALREADY_ASSIGNED`.

```
Dispatcher A                          Dispatcher B
BEGIN; lock booking 1                 BEGIN; lock booking 2
lock free ambulances (gets AMB-7)     lock free ambulances ── waits for A ──┐
assign AMB-7, mark busy, COMMIT  ───────────────────────────────────────────┘
                                      re-check: AMB-7 is no longer available
                                      assign the next nearest (AMB-3), COMMIT
```

**Choices behind it**

- **One lock order everywhere:** booking first, then ambulances by id. Assign, status change
  and cancel all follow it, so they cannot deadlock each other.
- **Not `SKIP LOCKED`.** It skips ambulances another transaction has only _locked_, not taken,
  so a request could get a farther unit or a false "none available".
- **Not optimistic locking.** Clicks on the same unit really do collide in a busy hour. Waiting
  a few milliseconds on a lock is simpler and deterministic, with no retry loop.
- **Status changes take the same booking lock**, so "complete" racing "cancel" applies exactly
  one of them, and the ambulance is freed exactly once, in the same transaction.
- **Scale.** The fleet is small, so locking every available unit is cheap. At thousands of
  units, the next step is ranking candidates in SQL and locking only the top few.

**Tested with real parallel requests**
([`concurrency.test.ts`](test/integration/concurrency.test.ts)): 10 simultaneous assigns on one
booking (exactly one wins); 15 bookings racing for 12 ambulances (12 distinct units, 3 refused);
complete vs cancel; assign vs cancel; and a direct insert showing the index refuses a second
active booking. Each race is forced (the requests are held inside the database until all are
waiting) and each test fails when the matching row lock is removed from the code.

## Auto-dispatch and long waits

A booking no longer sits in `requested` until someone clicks Assign again:

- **No ambulance free.** The assign still answers `409 NO_AMBULANCE_AVAILABLE`, but the first
  time it also records `noAmbulanceSince` and texts the patient once that they are waiting
  (call 108 if it is life-threatening). Retries send nothing more.
- **Auto-dispatch** ([`modules/dispatch/dispatcher.ts`](src/modules/dispatch/dispatcher.ts)).
  When a trip completes or is cancelled, the dispatcher runs at once and gives free units to
  waiting bookings, critical first, then oldest, through the normal assign (same locks, ALS/BLS
  rules, history and SMS). A sweep every `AUTO_DISPATCH_INTERVAL_MS` catches the rest, e.g.
  bookings created through the API without an assign. A new booking is left to its creator for
  10 s, so the form's own assign never races it.
- **Safe to overlap.** Correctness comes from the assign's row locks; a Postgres advisory lock
  (`pg_try_advisory_lock`) only keeps several API processes from sweeping at the same moment.
- **Long waits escalate, never cancel.** Each priority has a target wait (critical 2 min,
  urgent 5, normal 10). The board flags bookings past it; nothing is cancelled automatically.

## Events and the queue

**The requirement:** when a booking is assigned or completed, publish an event to a queue; a
separate consumer "notifies" the patient by logging the SMS.

**The choice: real AWS SQS, behind a small interface.** The code depends on two interfaces,
[`EventPublisher` and `EventConsumer`](src/events/queue.ts), with an in-memory implementation
(tests and quick local runs) and an SQS one. I used SQS rather than only the in-memory version
because the parts that matter in production (retries, a dead-letter queue, at-least-once
delivery, a consumer in another process) only show up with a real queue.
`QUEUE_DRIVER=memory|sqs` switches between them with no code change.

**Flow**

```
1. API: change committed (assign / complete)          bookings.service.ts
2. API: publish { eventId, type, payload } to SQS     publishAfterCommit()
3. Consumer receives the message                      Lambda (prod) or worker (local)
4. notificationHandler builds the SMS and logs it     events/notificationHandler.ts
5. Success: message deleted. Failure: retried, then moved to the DLQ.
```

```
[SMS] to=+91 98XXXXX210 event=booking.assigned booking=… text="RapidDispatch: Hi Ravi, ambulance TS09EA1001 (ALS) is on its way to you. ETA ~7 min. You will be taken to CityCare Hospital."
```

**Design points**

- **Publish after commit, never inside the transaction.** An SMS must never go out for a change
  that was rolled back. If publishing fails, it is logged and the request still succeeds:
  dispatch must not stall because the notification system is down.
- **Events.** `booking.assigned` (ambulance, type, ETA) and `booking.completed`, plus
  `booking.waiting`, sent once when no ambulance is free so the patient knows the request is
  held. No SMS on cancel.
- **At-least-once delivery, handled.** SQS can deliver a message twice. Every event has a fixed
  id per booking and type (`booking.assigned:<bookingId>`), and the handler skips ids it has
  already processed (kept in memory for the prototype).
- **Validated input.** The consumer checks each message against a zod schema
  ([`events/schema.ts`](src/events/schema.ts)). Anything else is not acknowledged and ends up in
  the DLQ instead of crashing the consumer.
- **Retries and the DLQ come from the queue itself.** A message is deleted only after the
  handler succeeds. On failure it stays in the queue, reappears after the 30 s visibility
  timeout, and after 3 receives SQS moves it to `rapiddispatch-notifications-dlq`.
- **One template, nothing stored.** [`domain/notifications.ts`](src/domain/notifications.ts)
  builds the event, the SMS text and the log line. `GET /api/v1/bookings/:id` rebuilds the same
  events from the status history, so the dispatcher sees word for word what the patient was
  told. The trade-off: an SMS lost to a queue outage still appears there.

**One handler, four runners.** The consumer logic does not depend on where it runs; all of them
call `createNotificationHandler()`.

| Runner                                                   | Used for                         | Who polls and deletes         |
| -------------------------------------------------------- | -------------------------------- | ----------------------------- |
| AWS Lambda with an SQS trigger ([`lambda/`](src/lambda)) | Production (bonus item)          | AWS event source mapping      |
| `worker` process ([`worker.ts`](src/worker.ts))          | Docker Compose, host runs        | Our long-poll loop (20 s)     |
| Inside the API (`SQS_CONSUMER_IN_API=true`)              | Hosts without background workers | Same loop, in the API process |
| In-memory queue (`QUEUE_DRIVER=memory`)                  | Tests, quick runs                | In process, no SQS            |

**Failure modes**

| What fails                             | What happens                                                             |
| -------------------------------------- | ------------------------------------------------------------------------ |
| SQS down when publishing               | The booking change succeeds; the publish times out in ~2 s and is logged |
| Consumer down                          | Messages wait in SQS (kept 4 days) and are processed when it is back     |
| Handler throws or message is invalid   | Retried after 30 s; after 3 receives moved to the DLQ                    |
| Same message delivered twice           | The second copy is skipped by its event id                               |
| API crashes between commit and publish | **The event is lost.** Fix: a transactional outbox                       |

## Lambda consumer

In production the patient-SMS consumer is an AWS Lambda. Nothing calls it over HTTP: AWS's event
source mapping long-polls `rapiddispatch-notifications` and invokes
[`src/lambda/notifications.ts`](src/lambda/notifications.ts) with up to 10 messages. Each body
is checked with the shared schema and handed to the same `notificationHandler` the worker uses.
A record that fails is returned in `batchItemFailures`, so only it is retried; AWS deletes the
records that succeed. The API only publishes.

```
API (Render) --SendMessage--> SQS --3 failed receives--> DLQ
                               | event source mapping (AWS polls)
                               v
                     Lambda rapiddispatch-notifications --> [SMS] lines in CloudWatch
```

**How the code gets there.** `npm run build:lambda` bundles the handler and everything it
imports into one file, `dist-lambda/notifications.mjs` (no Express, no database). `sam deploy`
zips that folder and uploads it; `Handler: notifications.handler` points at its `handler`
export. The Lambda runs the bundle from the last deploy, so a code change needs a rebuild and a
redeploy.

| File                                     | What                                                       |
| ---------------------------------------- | ---------------------------------------------------------- |
| `src/lambda/notifications.ts`            | `handler(SQSEvent)`: partial batch failures                |
| `../infra/lambda/template.yaml`          | SAM: function (Node 22, arm64, 128 MB, 10 s), SQS trigger  |
| `../infra/lambda/samconfig.toml`         | Stack name `rapiddispatch-notifications`, `ap-southeast-1` |
| `../infra/lambda/events/sqs-sample.json` | One good and one bad record, for `sam local invoke`        |

**Deploy** (needs the AWS CLI, the SAM CLI and a profile allowed to create CloudFormation stacks,
Lambda functions, IAM roles, log groups and the SAM artifacts bucket):

```bash
cd backend && npm run build:lambda
cd ../infra/lambda
sam deploy --parameter-overrides \
  QueueArn=arn:aws:sqs:<region>:<account-id>:rapiddispatch-notifications
```

Then set `SQS_CONSUMER_IN_API=false` on the API, otherwise the API and the Lambda compete for
messages (nothing breaks, but the SMS lines split between two log streams). Watch the SMS with
`sam logs -n NotificationsFunction --stack-name rapiddispatch-notifications --tail`.

- **Try it without AWS:** `sam local invoke NotificationsFunction -e events/sqs-sample.json`
  (from `infra/lambda`, after `npm run build:lambda`): the first record logs an SMS, the second
  comes back in `batchItemFailures`.
- **Roll back** to the in-API consumer: `sam delete --stack-name rapiddispatch-notifications`,
  then `SQS_CONSUMER_IN_API=true` on the API. The queue and its messages are untouched.
- **Trade-offs:** the SMS log moves to CloudWatch; the first message after an idle spell waits
  for a cold start (a few hundred ms); the event source mapping polls SQS around the clock.
  Concurrency is capped at 2, plenty for this traffic.

## Database

- **Schema** ([`migrations/`](migrations)): `ambulances`, `hospitals`, `bookings` and
  `booking_status_history`, with Postgres enums for ambulance type and status, booking priority
  and status. The history table holds one row per status change, with its timestamp and an
  optional reason.
- **Migrations** are plain SQL, applied in filename order by a small runner
  ([`src/db/migrate.ts`](src/db/migrate.ts)): one transaction per file, recorded in
  `schema_migrations`, with an advisory lock so two processes never migrate at once. The API
  runs them on start.
- **Seed:** 12 fictional ambulances around Hyderabad (5 ALS, 7 BLS) and 6 fictional hospitals
  with fixed ids (so the docs examples work on any machine). Existing rows are left untouched,
  so re-seeding never resets a busy ambulance.
- **Test database:** `rapiddispatch_test` is created by
  [`infra/postgres/init-test-db.sql`](../infra/postgres/init-test-db.sql) on the **first** start
  of the Postgres volume. If the volume is older than that script, run `docker compose down -v`.

## Code layout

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
  shared/        errors.ts (AppError, the error envelope's source),
                 validation.ts (zod -> 400 with per-field messages)
migrations/      plain SQL, applied in filename order
test/unit/       domain tests, no infrastructure needed
test/integration/ API + database tests (Supertest, rapiddispatch_test database)
```

Rules: routes only parse input and shape responses; services own transactions; repositories own
SQL and the snake_case → camelCase mapping; `domain/` never imports Express or `pg`.

## Tests

`npm test` runs both projects; `npm run test:unit` needs no Docker.

**Unit** (`test/unit`, no infrastructure):

- **State machine**: all 49 from/to pairs against the 9 legal moves, cancel rules, `nextStatus`,
  and the API rules (assign only via `/assign`, double click is a 409).
- **Assignment**: ALS for critical, BLS kept for non-critical, fallbacks, no candidates,
  deterministic tie-break.
- **Geo / ETA**: haversine against a known distance, ETA rounding and minimum.
- **Notifications**: event contract, SMS texts, phone masking, an event delivered twice is
  logged once, in-memory retries and dead letters; the SQS consumer against a fake client
  (deletes only handled messages, survives an unreachable queue, stops mid-poll); the Lambda
  handler's partial batch failures.
- **Config and OpenAPI**: queue env validation; every route documented.

**Integration** (`test/integration`, needs `npm run infra:up`): the real app against the
`rapiddispatch_test` database, emptied and reseeded before every test, files run one at a time.
The setup refuses any database whose name does not end in `_test`.

- **Bookings**: create (normalisation, history row), every validation rule, unknown hospital,
  list ordering, filters, pagination, get by id (400 / 404 / 200).
- **Lifecycle**: ALS for critical, BLS for normal, already assigned, none free, fallback, full
  trip to completed (ambulance freed and moved to hospital), skip / backwards / double click /
  assign via PATCH, cancel with reason, cancel refused after `to_hospital`.
- **Concurrency**: see [above](#concurrency-one-ambulance-never-goes-to-two-bookings).
- **Duplicates**: same phone within 200 m → 409 with details; confirm override; same phone far
  away, other phone same spot, finished earlier booking all allowed; 5 identical simultaneous
  requests → exactly one created.
- **Catalog and HTTP**: ambulance and hospital lists and filters, health, 404 route, 413, 415,
  CORS, and a generic 500 that leaks nothing.
- **Auto-dispatch**: a unit freed by a completed or cancelled trip goes to the most urgent
  waiting booking; nothing free changes nothing; overlapping passes never double-assign; the
  grace period for new bookings.
- **Events**: one waiting SMS however many assigns fail; assign and complete publish exactly one
  event each, with the right payload and time; cancel and refused actions publish nothing; a
  queue outage still answers 200.
- **Reports**: daily summary counts per status, average requested → at_pickup, the IST day
  boundary, an empty day.
- **SQS** (LocalStack, skipped if it is down): on a throwaway queue, publish → consume → SMS
  logged once → message deleted; a poison message reaches the dead-letter queue.
