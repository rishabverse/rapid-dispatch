# RapidDispatch

Ambulance booking and dispatch for one city (Hyderabad), end to end in TypeScript: a REST API,
a dispatcher web app, and patient SMS notifications sent through a queue. Made-up data only.

| Live               | URL                                                     |
| ------------------ | ------------------------------------------------------- |
| Dispatcher app     | https://rapid-dispatch-one.vercel.app                   |
| API docs (Swagger) | https://rapiddispatch-api-pdw2.onrender.com/api/v1/docs |
| Health             | https://rapiddispatch-api-pdw2.onrender.com/health      |

The API runs on Render's free plan and sleeps when idle: the first request can take ~50 s.

## Run it (one command)

Needs Docker with Compose v2.

```bash
docker compose up --build
```

| What                       | Where                             |
| -------------------------- | --------------------------------- |
| Dispatcher app             | http://localhost:5173             |
| API + Swagger "Try it out" | http://localhost:4000/api/v1/docs |
| Patient SMS log (consumer) | `docker compose logs -f worker`   |

Migrations and the seed (12 ambulances, 6 hospitals) run when the API starts. Reset all data with
`docker compose down -v`.

## Run without Docker Compose

Needs Node 22.12+ (`nvm use`) and Docker for Postgres / LocalStack. Stop the full stack first
(`docker compose down`): it holds ports 4000, 5432 and 4566.

Paste the case's block into `backend/.env`, then run its commands from `backend/`.

### 1. In-memory queue: SMS logged by the API

```env
DATABASE_URL=postgres://rd:rd@localhost:5432/rapiddispatch
TEST_DATABASE_URL=postgres://rd:rd@localhost:5432/rapiddispatch_test
WEB_ORIGIN=http://localhost:5173
QUEUE_DRIVER=memory
```

```bash
docker compose -f ../docker-compose.yml up -d --wait db
npm ci
npm run build
npm start              # migrates + seeds, serves http://localhost:4000
```

### 2. SQS (LocalStack) + worker: SMS logged by the worker

```env
DATABASE_URL=postgres://rd:rd@localhost:5432/rapiddispatch
TEST_DATABASE_URL=postgres://rd:rd@localhost:5432/rapiddispatch_test
WEB_ORIGIN=http://localhost:5173
QUEUE_DRIVER=sqs
AWS_REGION=ap-south-1
AWS_ACCESS_KEY_ID=test
AWS_SECRET_ACCESS_KEY=test
SQS_ENDPOINT=http://localhost:4566
SQS_QUEUE_URL=http://localhost:4566/000000000000/rapiddispatch-notifications
SQS_CONSUMER_IN_API=false
```

```bash
npm run infra:up       # Postgres + LocalStack (queue + DLQ created automatically)
npm ci
npm run build
npm start              # terminal 1: API
npm run start:worker   # terminal 2: worker, logs [SMS] lines
```

### 3. Production: AWS SQS + Lambda

```env
DATABASE_URL=<Neon connection string>
WEB_ORIGIN=https://rapid-dispatch-one.vercel.app
QUEUE_DRIVER=sqs
AWS_REGION=<queue region>
AWS_ACCESS_KEY_ID=<IAM access key>
AWS_SECRET_ACCESS_KEY=<IAM secret key>
SQS_QUEUE_URL=https://sqs.<region>.amazonaws.com/<account-id>/rapiddispatch-notifications
SQS_CONSUMER_IN_API=false
```

```bash
# API
npm ci
npm run build
npm start

# Lambda consumer
npm run build:lambda
cd ../infra/lambda
sam deploy --parameter-overrides QueueArn=arn:aws:sqs:<region>:<account-id>:rapiddispatch-notifications
```

For hot reload use `npm run dev` / `npm run dev:worker` instead of `build` + `start`. All
variables and their defaults: [backend configuration](backend/README.md#configuration).

### Frontend

From `frontend/`, with the API running on port 4000:

```bash
npm ci
npm run dev            # http://localhost:5173
```

To use another API, set `VITE_API_URL` in `frontend/.env.local` (for example
`VITE_API_URL=https://rapiddispatch-api-pdw2.onrender.com`). For production: `npm run build`
(static files in `dist/`); on Vercel set `VITE_API_URL` in the project settings. More in
[frontend/README.md](frontend/README.md).

## Tests

```bash
cd backend && npm run infra:up && npm test   # unit + integration against Postgres and LocalStack
cd frontend && npm test                      # components and helpers
```

`npm run test:unit` in `backend/` needs no Docker. The tests the brief asks for:

| Rule                                | Tests                                                                                                                                                |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status order, cancel rule, 409      | [`unit/stateMachine.test.ts`](backend/test/unit/stateMachine.test.ts), [`integration/lifecycle.test.ts`](backend/test/integration/lifecycle.test.ts) |
| Nearest ambulance, ALS for critical | [`unit/assignment.test.ts`](backend/test/unit/assignment.test.ts), [`integration/lifecycle.test.ts`](backend/test/integration/lifecycle.test.ts)     |
| One ambulance never on two bookings | [`integration/concurrency.test.ts`](backend/test/integration/concurrency.test.ts)                                                                    |

Full coverage list: [backend tests](backend/README.md#tests).

## Architecture

```
 Dispatcher (React, Vercel)
        │  polls every 3 s, /api/v1/*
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

| Requirement                                 | Where                                                                                                                            |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 1. Data model, 10+ ambulances seeded        | [`migrations/001_initial_schema.sql`](backend/migrations/001_initial_schema.sql), [`db/seedData.ts`](backend/src/db/seedData.ts) |
| 2. REST API with validation and clear 4xx   | [`modules/bookings/`](backend/src/modules/bookings), [`shared/validation.ts`](backend/src/shared/validation.ts)                  |
| 2. Nearest ambulance, ALS for critical      | [`domain/assignment.ts`](backend/src/domain/assignment.ts)                                                                       |
| 3. Status order, cancel rule, 409 otherwise | [`domain/stateMachine.ts`](backend/src/domain/stateMachine.ts)                                                                   |
| 3. One ambulance never on two bookings      | [`bookings.service.ts`](backend/src/modules/bookings/bookings.service.ts) (`assignBooking`)                                      |
| 4. Events to a queue, separate consumer     | [`events/`](backend/src/events), [`worker.ts`](backend/src/worker.ts), [`lambda/`](backend/src/lambda)                           |
| 5. Dispatcher board, form, actions, polling | [`frontend/src/features/`](frontend/src/features)                                                                                |
| Tests for status rules and assignment       | [`backend/test/`](backend/test)                                                                                                  |

All endpoints live under `/api/v1` (for example `POST /api/v1/bookings`). This is a deliberate
change from the paths in the brief, so a breaking change can ship as v2 later. The brief's paths
still work: `/bookings…`, `/ambulances` and the others answer `308` to the same path under
`/api/v1`, keeping the method and body (`curl -L` follows it). `/health` stays at the root.

## Design choices

**Data model.** `ambulances`, `hospitals`, `bookings` and `booking_status_history` in plain SQL
with Postgres enums for type, status and priority. Every status change writes a history row in
the same transaction, which gives the timestamp for each status. → [Database](backend/README.md#database)

**API.** zod validation at the edge (400 with a message per field), one error shape
`{ error: { code, message, details } }`, `201` + `Location`, paginated and filterable lists, and
an OpenAPI 3.1 spec kept in step with the routes by a test. → [API reference](backend/README.md#api-reference)

**Status rules.** One transition table: `requested → assigned → en_route → at_pickup →
to_hospital → completed`, cancel allowed before `to_hospital`, anything else
`409 INVALID_TRANSITION`. Completed and cancelled free the ambulance in the same transaction.
→ [Status rules and assignment](backend/README.md#status-rules-and-assignment)

**Assignment.** Straight-line (haversine) distance. Critical → nearest ALS, else nearest BLS;
urgent and normal → nearest BLS, else ALS, which keeps the scarce ALS units for critical calls.
ETA = distance × 1.4 road factor ÷ 25 km/h. → [Status rules and assignment](backend/README.md#status-rules-and-assignment)

**Concurrency.** Each assign is one transaction that locks the booking, then all free
ambulances (`SELECT ... FOR UPDATE`, one lock order everywhere, so no deadlocks). A second
dispatcher waits a few milliseconds and gets the next nearest unit or a 409. A partial unique
index makes a double assignment impossible even if the code had a bug. Tested with real
parallel requests. → [Concurrency](backend/README.md#concurrency-one-ambulance-never-goes-to-two-bookings)

**Queue: real SQS, behind an interface.** The code depends on `EventPublisher` /
`EventConsumer`, with an in-memory version (tests, quick runs) and an SQS one, switched by
`QUEUE_DRIVER`. I used SQS because what matters in production (retries, a dead-letter queue,
at-least-once delivery, a consumer in another process) only shows up with a real queue. Events
are published after the commit, so an SMS never goes out for a rolled-back change; duplicates
are skipped by a fixed event id. → [Events and the queue](backend/README.md#events-and-the-queue)

**Dispatcher page.** One column per status with critical bookings at the top of every column (then
urgent, then normal), TanStack Query polling
every 3 s, and API error codes mapped to clear messages. Pages: board, booking detail (history
and patient SMS), fleet, daily summary. → [frontend/README.md](frontend/README.md)

## Bonus items

| Bonus                                  | Status                                                                  |
| -------------------------------------- | ----------------------------------------------------------------------- |
| Frontend on Vercel                     | Done, plus the API on Render and Postgres on Neon                       |
| Notification consumer as Lambda on SQS | Done with AWS SAM: [Lambda consumer](backend/README.md#lambda-consumer) |
| Daily summary endpoint                 | `GET /api/v1/reports/daily-summary?date=` and the Summary page          |
| ETA on assignment                      | Returned on assign, shown on the cards and in the SMS                   |

Also added: [auto-dispatch](backend/README.md#auto-dispatch-and-long-waits) of waiting
bookings, an over-target-wait warning per priority,
[duplicate-call detection](backend/README.md#duplicate-calls), search by name or phone, and API
versioning.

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

- **Boilerplate and first drafts.** Claude Code set up the project (Docker Compose, config,
  tooling) and wrote the first, basic implementation of the APIs.
- **The harder parts: my design, Claude assisting with the implementation.** As the work went
  on, I decided how these should work:
  - concurrency handling (row locks plus a unique index)
  - auto-dispatch of waiting bookings
  - the over-target-wait warning per priority
  - duplicate-call detection (same phone within 200 m)
  - the SQS queue and its Lambda consumer
- **Plan first, then build.** Throughout, I used Claude Code's plan mode: Claude proposed a plan,
  I reviewed and adjusted it, and only then was it implemented.
- **Review.** I reviewed every change before committing.
