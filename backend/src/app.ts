import cors from 'cors';
import express, { type Express } from 'express';
import type { Pool } from 'pg';
import { docsRoutes } from './docs/docs.routes.js';
import { DEFAULT_ETA_OPTIONS, type EtaOptions } from './domain/eta.js';
import { noopPublisher, type EventPublisher } from './events/queue.js';
import { errorHandler, routeNotFound } from './middleware/errorHandler.js';
import { requestLog } from './middleware/requestLog.js';
import { requireJson } from './middleware/requireJson.js';
import { ambulanceRoutes } from './modules/ambulances/ambulances.routes.js';
import { bookingRoutes } from './modules/bookings/bookings.routes.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { hospitalRoutes } from './modules/hospitals/hospitals.routes.js';
import { reportRoutes } from './modules/reports/reports.routes.js';

export interface AppDeps {
  pool: Pool;
  /** Allowed CORS origins (the dispatcher UI). */
  webOrigins: string[];
  /** ETA constants (defaults: 25 km/h, road factor 1.4). */
  eta?: EtaOptions;
  /** Where patient-SMS events go after a commit (default: nowhere). */
  events?: EventPublisher;
  /** Auto-dispatch, kicked when a trip frees an ambulance (default: off). */
  dispatch?: { kick: () => void };
  /** One log line per request; off in tests to keep output readable. */
  logRequests?: boolean;
}

/**
 * Builds the Express app without starting a server, so tests can drive it
 * in-process with Supertest against the test database.
 */
export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');

  if (deps.logRequests ?? true) app.use(requestLog);
  app.use(cors({ origin: deps.webOrigins }));
  app.use(requireJson);
  app.use(express.json({ limit: '10kb' }));

  app.use(docsRoutes());
  app.use(healthRoutes(deps.pool));
  app.use(
    bookingRoutes(deps.pool, {
      eta: deps.eta ?? DEFAULT_ETA_OPTIONS,
      events: deps.events ?? noopPublisher,
      dispatch: deps.dispatch ?? { kick: () => {} },
    }),
  );
  app.use(ambulanceRoutes(deps.pool));
  app.use(hospitalRoutes(deps.pool));
  app.use(reportRoutes(deps.pool));

  app.use(routeNotFound);
  app.use(errorHandler);
  return app;
}
