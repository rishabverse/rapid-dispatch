# RapidDispatch web

Dispatcher web app: React 19 + Vite + TypeScript (strict), TanStack Query for data and polling,
React Router for pages. Plain CSS with the design's tokens (`src/styles/tokens.css`); no UI
library.

## Run

Needs Node 22.12+ (`nvm use`) and the API running on port 4000 (see the
[root README](../README.md#run-it-one-command)).

```bash
npm ci
npm run dev            # http://localhost:5173
```

## Configuration

| Variable       | Default                 | Meaning                                           |
| -------------- | ----------------------- | ------------------------------------------------- |
| `VITE_API_URL` | `http://localhost:4000` | API origin only; the client adds `/api/v1` itself |

- Set it in `frontend/.env.local` (see [`.env.example`](.env.example)), for example
  `VITE_API_URL=https://rapiddispatch-api-pdw2.onrender.com`.
- It is read **at build time** (Vite inlines `VITE_*`), so a change needs a rebuild or redeploy.
- The API must allow this app's origin in `WEB_ORIGIN`. The dev server and `npm run preview`
  both use port 5173, the API's default.
- Refresh rates are constants, not env: the board and booking detail poll every 3 s
  (`POLL_MS` in [`src/app/queryClient.ts`](src/app/queryClient.ts)), today's summary every 30 s.

## Pages

| Route           | Page                                                                                                 |
| --------------- | ---------------------------------------------------------------------------------------------------- |
| `/`             | Board: one column per status, critical first in every column, new booking form, assign / next status |
| `/bookings/:id` | Booking detail: status history, patient SMS, actions                                                 |
| `/ambulances`   | Fleet: every ambulance, its status and current booking                                               |
| `/summary`      | Daily summary: counts per status and priority, average time to pickup                                |

## Scripts

| Script                               | What it does                                        |
| ------------------------------------ | --------------------------------------------------- |
| `npm run dev`                        | Vite dev server on 5173                             |
| `npm run build`                      | Type-check, then build static files into `dist/`    |
| `npm run preview`                    | Serve the built `dist/` on 5173                     |
| `npm test` / `test:watch`            | Vitest + Testing Library (jsdom)                    |
| `npm run typecheck` / `lint`         | `tsc -b` / ESLint                                   |
| `npm run format`                     | Prettier                                            |
| `npm run types:check` / `types:sync` | Guard / refresh the copy of the backend's API types |

## API types

`src/types` is a copy of `backend/src/types` (the API contract), not a shared package, because
`backend/` and `frontend/` deploy separately. Do not edit it here: change the backend, then run
`npm run types:sync`. `npm run types:check` fails if the copy drifts.

## Deploy

- **Docker** ([`Dockerfile`](Dockerfile)): builds `dist/` with `VITE_API_URL` passed as a build
  arg, then serves it from nginx on port 8080 ([`nginx.conf`](nginx.conf): SPA fallback,
  long-lived caching for `/assets`, `/healthz`). Docker Compose maps it to 5173.
- **Vercel** ([`vercel.json`](vercel.json)): `npm ci`, `npm run build`, output `dist/`, every
  route rewritten to `index.html`. Set `VITE_API_URL` in the project's environment variables,
  then redeploy.

## Layout

```
src/
  app/         router, layout (top nav), query client
  api/         fetch client (ApiError from the error envelope), endpoint calls, query keys
  types/       copy of backend/src/types: the API contract (do not edit here)
  features/    one folder per screen: board, bookings, fleet, summary
  components/  shared UI pieces (badges, dialog, notices, connection banner)
  lib/         formatting, ordering and status helpers
  styles/      tokens and global CSS
```
