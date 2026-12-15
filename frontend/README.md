# RapidDispatch web

Dispatcher web app: React 19 + Vite + TypeScript (strict), TanStack Query for
data and polling, React Router for pages. Plain CSS with the design's tokens
(`src/styles/tokens.css`); no UI library.

## Run

```bash
nvm use 22            # Node 22.12+
npm install
npm run dev           # http://localhost:5173, talks to the API on :4000
```

Start the API first (`docker compose up -d api` from the repo root, or
`npm run dev` in `backend/`). To use another API, set `VITE_API_URL` in
`frontend/.env.local` (see `.env.example`).

## Scripts

| Script                               | What it does                                        |
| ------------------------------------ | --------------------------------------------------- |
| `npm run dev`                        | Vite dev server on 5173                             |
| `npm run build`                      | Type-check, then build static files into `dist/`    |
| `npm test`                           | Vitest + Testing Library (jsdom)                    |
| `npm run typecheck` / `lint`         | `tsc -b` / ESLint                                   |
| `npm run types:check` / `types:sync` | Guard / refresh the copy of the backend's API types |

## Layout

```
src/
  app/         router, layout (top nav), query client
  api/         fetch client (ApiError from the error envelope), endpoint calls, query keys
  types/       copy of backend/src/types: the API contract (do not edit here)
  features/    one folder per screen: board, bookings
  components/  shared UI pieces
  lib/         formatting and status helpers
  styles/      tokens and global CSS
```

`src/types` is copied rather than shared because `backend/` and `frontend/`
deploy separately with no shared package. `npm run types:check` fails if the
copy drifts from the backend.
