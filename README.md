# RapidDispatch

Ambulance booking and dispatch for one city (Hyderabad), end to end in TypeScript: a REST API,
a dispatcher web app, and patient SMS notifications sent through a queue. Made-up data only.

| Live               | URL                                                     |
| ------------------ | ------------------------------------------------------- |
| Dispatcher app     | https://rapid-dispatch-one.vercel.app                   |
| API docs (Swagger) | https://rapiddispatch-api-pdw2.onrender.com/api/v1/docs |
| Health             | https://rapiddispatch-api-pdw2.onrender.com/health      |

The API runs on Render's free plan and sleeps when idle: the first request can take ~50 s.

## Run it locally

Needs Docker with Compose v2.

```bash
docker compose up --build
```

- Dispatcher app: http://localhost:5173
- API + Swagger "Try it out": http://localhost:4000/api/v1/docs
- Patient SMS log: `docker compose logs -f worker`

Migrations and the seed (12 ambulances, 6 hospitals) run when the API starts. Reset with
`docker compose down -v`. To work on one side without Docker, see
[backend/README.md](backend/README.md) and [frontend/README.md](frontend/README.md)
(Node 22.12+, `nvm use`).

Tests: `cd backend && npm test` (236 tests, unit + integration against Postgres; needs
`docker compose up -d db localstack`) and `cd frontend && npm test` (45 tests).

## Architecture

```
 Dispatcher (React, Vercel)
        │  polls every few seconds, /api/v1/*
        ▼
 API (Express, Render) ──── SQL, row locks ────► PostgreSQL (Neon)
        │  publish after commit
        ▼
 SQS rapiddispatch-notifications ──3 failed receives──► DLQ
        │  event source mapping
        ▼
 Lambda (same handler as the local worker) ──► "[SMS] ..." log line (CloudWatch)
```

Locally, Docker Compose runs the same pieces: Postgres, LocalStack (SQS), the API, a `worker`
container in place of the Lambda, and the web app behind nginx.

| Layer    | Choice                                                        |
| -------- | ------------------------------------------------------------- |
| Backend  | Node 22, Express 5, TypeScript strict, raw SQL with `pg`, zod |
| Database | PostgreSQL 16, plain SQL migrations                           |
| Queue    | AWS SQS + DLQ (LocalStack locally), Lambda via AWS SAM        |
| Frontend | React 19, Vite, TanStack Query, React Router, plain CSS       |
| Tests    | Vitest, Supertest, Testing Library                            |

## How the brief maps to the code

| Requirement                                   | Where                                                                                                                            |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Data model, 10+ ambulances seeded             | [`migrations/001_initial_schema.sql`](backend/migrations/001_initial_schema.sql), [`db/seedData.ts`](backend/src/db/seedData.ts) |
| REST API with validation and clear 4xx        | [`modules/bookings/`](backend/src/modules/bookings), [`shared/validation.ts`](backend/src/shared/validation.ts)                  |
| Nearest ambulance, ALS for critical           | [`domain/assignment.ts`](backend/src/domain/assignment.ts)                                                                       |
| Status order, cancel rule, 409 otherwise      | [`domain/stateMachine.ts`](backend/src/domain/stateMachine.ts)                                                                   |
| One ambulance never on two bookings           | [Concurrency](#concurrency-one-ambulance-never-goes-to-two-bookings)                                                             |
| Events to a queue, separate consumer          | [Events and the queue](#events-and-the-queue)                                                                                    |
| Dispatcher board, form, actions, live updates | [`frontend/src/features/`](frontend/src/features)                                                                                |
| Tests for status rules and assignment         | [`backend/test/`](backend/test)                                                                                                  |

All endpoints live under `/api/v1` (for example `POST /api/v1/bookings`). This is a deliberate
change from the paths in the brief, so a breaking change can ship as v2 later. `/health` stays
at the root.

---

## Concurrency: one ambulance never goes to two bookings

**The problem.** Two dispatchers click Assign at the same moment, on the same booking or on two
bookings near the same free ambulance. A naive "read free ambulances, pick the nearest, update"
lets both requests read the same ambulance as free, and both assign it.

**The fix: two layers, in one transaction** ([`assignBooking`](backend/src/modules/bookings/bookings.service.ts)).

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
   `status = 'assigned'` after the wait and gets `409 INVALID_TRANSITION`.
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
- **Auto-dispatch** (assigns waiting bookings when a unit frees up) calls the same
  `assignBooking`, plus `pg_try_advisory_lock` so only one sweep runs across API instances.

**Tested with real parallel requests**
([`concurrency.test.ts`](backend/test/integration/concurrency.test.ts)): 10 simultaneous
assigns on one booking (exactly one wins); 15 bookings racing for 12 ambulances (12 distinct
units, 3 refused); complete vs cancel; assign vs cancel; and a direct insert showing the index
refuses a second active booking.

---

## Events and the queue

**The requirement:** when a booking is assigned or completed, publish an event to a queue; a
separate consumer "notifies" the patient by logging the SMS.

**The choice: real AWS SQS, behind a small interface.** The code depends on two interfaces,
[`EventPublisher` and `EventConsumer`](backend/src/events/queue.ts), with an in-memory
implementation (tests and quick local runs) and an SQS one. I used SQS rather than only the
in-memory version because the parts that matter in production (retries, a dead-letter queue,
at-least-once delivery, a consumer in another process) only show up with a real queue.
`QUEUE_DRIVER=memory|sqs` switches between them with no code change.

**Flow**

```
1. API: change committed (assign / complete)          bookings.service.ts
2. API: publish { eventId, type, payload } to SQS     publishAfterCommit()
3. Consumer receives the message                      Lambda (prod) or worker (local)
4. notificationHandler builds the SMS and logs it     events/notificationHandler.ts
   [SMS] to=+91 98XXXXX210 event=booking.assigned booking=... text="... ambulance TS09EA1001 (ALS) ... ETA ~7 min"
5. Success: message deleted. Failure: retried, then moved to the DLQ.
```

**Design points**

- **Publish after commit, never inside the transaction.** An SMS must never go out for a change
  that was rolled back. If publishing fails, it is logged and the request still succeeds:
  dispatch must not stall because the notification system is down.
- **At-least-once delivery, handled.** SQS can deliver a message twice. Every event has a fixed
  id per booking and type (`booking.assigned:<bookingId>`), and the handler skips ids it has
  already processed.
- **Validated input.** The consumer checks each message against a zod schema
  ([`events/schema.ts`](backend/src/events/schema.ts)). Anything else is not acknowledged and
  ends up in the DLQ instead of crashing the consumer.
- **Retries and the DLQ come from the queue itself.** A message is deleted only after the
  handler succeeds. On failure it stays in the queue, reappears after the 30 s visibility
  timeout, and after 3 receives SQS moves it to `rapiddispatch-notifications-dlq` (about 90 s in
  the worst case).
- **Events:** `booking.assigned` (ambulance, type, ETA) and `booking.completed`, plus
  `booking.waiting`, sent once when no ambulance is free so the patient knows the request is
  held. No SMS on cancel.
- **The booking detail page shows the same SMS texts**, rebuilt from the status history with the
  same template, so the dispatcher sees what the patient was told.

**One handler, three runners.** The consumer logic does not depend on where it runs.

| Runner                                                                                                             | Used for                          | Who polls and deletes         |
| ------------------------------------------------------------------------------------------------------------------ | --------------------------------- | ----------------------------- |
| AWS Lambda with an SQS trigger ([`lambda/`](backend/src/lambda/notifications.ts), [`infra/lambda/`](infra/lambda)) | Production (bonus item)           | AWS event source mapping      |
| `worker` process ([`worker.ts`](backend/src/worker.ts))                                                            | Docker Compose + LocalStack       | Our long-poll loop (20 s)     |
| Inside the API (`SQS_CONSUMER_IN_API=true`)                                                                        | Fallback on hosts without workers | Same loop, in the API process |

The Lambda reports partial batch failures (`ReportBatchItemFailures`), so one bad message in a
batch of 10 is retried on its own instead of redoing the other nine.

**Failure modes**

| What fails                             | What happens                                                             |
| -------------------------------------- | ------------------------------------------------------------------------ |
| SQS down when publishing               | The booking change succeeds; the publish times out in ~2 s and is logged |
| Consumer down                          | Messages wait in SQS (kept 4 days) and are processed when it is back     |
| Handler throws or message is invalid   | Retried after 30 s; after 3 receives moved to the DLQ                    |
| Same message delivered twice           | The second copy is skipped by its event id                               |
| API crashes between commit and publish | **The event is lost.** See known gaps: transactional outbox              |

---

## Other design notes

- **Status rules.** One transition table ([`stateMachine.ts`](backend/src/domain/stateMachine.ts)):
  `requested → assigned → en_route → at_pickup → to_hospital → completed`, cancel allowed
  before `to_hospital`, anything else `409 INVALID_TRANSITION` (including the same status
  twice). Every change writes a history row in the same transaction; completed and cancelled
  free the ambulance. Assigning only happens through `POST /assign`, because it needs an
  ambulance.
- **Assignment.** Straight-line (haversine) distance. Critical → nearest ALS, else nearest BLS;
  urgent and normal → nearest BLS, else ALS, which keeps the scarce ALS units for critical
  calls. ETA = distance × 1.4 road factor ÷ 25 km/h.
- **Duplicate calls.** The same phone with an active booking within 200 m returns
  `409 POSSIBLE_DUPLICATE`; the dispatcher can open the existing booking or create anyway.
- **API conventions.** zod validation at the edge (400 with a message per field), one error
  shape `{ error: { code, message, details } }`, `201` + `Location`, paginated lists, and an
  OpenAPI 3.1 spec kept in step with the routes by a test.
- **Frontend.** A board with one column per status (critical first in Requested), TanStack
  Query polling every few seconds, and API error codes mapped to clear messages. Pages: board,
  booking detail (history and SMS), fleet, daily summary.
- **Structure.** Backend: `modules/<feature>/{routes, service, repository, schemas}` for HTTP,
  transactions and SQL; `domain/` for pure business rules; `events/` for the queue. Frontend:
  `features/<page>/`. The frontend keeps a checked copy of the API types
  (`npm run types:check`), so the two apps deploy independently.

## Bonus items

| Bonus                                  | Status                                                                        |
| -------------------------------------- | ----------------------------------------------------------------------------- |
| Frontend on Vercel                     | Done, plus the API on Render and Postgres on Neon                             |
| Notification consumer as Lambda on SQS | Done with AWS SAM: [`infra/lambda/template.yaml`](infra/lambda/template.yaml) |
| Daily summary endpoint                 | `GET /api/v1/reports/daily-summary?date=` and the Summary page                |
| ETA on assignment                      | Returned on assign, shown on the cards and in the SMS                         |

Also added: auto-dispatch of waiting bookings, an over-target-wait warning per priority,
duplicate-call detection, search by name or phone, and API versioning.

## Known gaps and what I would do next

- **Transactional outbox.** Write each event to an `outbox` table in the same transaction and
  publish from there, so a crash between commit and publish cannot lose an SMS.
- **Durable de-duplication.** Processed event ids are kept in memory per consumer; a
  `processed_events` table (or DynamoDB) would survive restarts.
- **Authentication and roles** for dispatchers; there are none yet.
- **Real road distance and ETA** from a routing API, and PostGIS nearest-neighbour search at
  scale.
- **Push instead of polling** (Server-Sent Events) once there are many dispatchers.
- **CI** (GitHub Actions running lint, typecheck and tests) and browser end-to-end tests.
- **Real SMS** through a provider; the notification handler is the one place to change.

## How I used AI tools

I built this with Claude Code as a pair programmer. I set the plan (a scoping document split
into milestones), made the design calls (two-layer locking, publish after commit, the duplicate
rule of same phone within 200 m, auto-dispatch, the UI layout) and reviewed every change before
committing. Claude wrote most first drafts: SQL, services, tests, React components, the SAM
template and the deployment steps. Where I had to correct it: it added a co-author trailer to
commits, which I removed from the history; it once committed with a failing test because a
`grep` hid the test runner's exit code; a scripted refactor broke JSX props and had to be redone
by hand; and many UI details (card links, KPI wording, the phone field) went through several
rounds of my feedback. I can explain and change any part of it.
