import cors from 'cors';
import express, { Router, type Express } from 'express';
import type { Pool } from 'pg';
import { docsRoutes } from './openapi/docs.routes.js';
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

/**
 * Every app endpoint lives under this prefix (URI versioning). A breaking
 * change would ship as /api/v2 next to it; additive changes stay in v1.
 * /health stays unversioned: it is for the platform's probes, not clients.
 */
export const API_PREFIX = '/api/v1';

/** Resource paths as written in the brief, without the version prefix. */
const BRIEF_PATHS = ['/bookings', '/ambulances', '/hospitals', '/reports'];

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

  app.use(healthRoutes(deps.pool));
  app.use(docsRoutes(API_PREFIX));

  const v1 = Router();
  v1.use(
    bookingRoutes(deps.pool, {
      eta: deps.eta ?? DEFAULT_ETA_OPTIONS,
      events: deps.events ?? noopPublisher,
      dispatch: deps.dispatch ?? { kick: () => {} },
    }),
  );
  v1.use(ambulanceRoutes(deps.pool));
  v1.use(hospitalRoutes(deps.pool));
  v1.use(reportRoutes(deps.pool));
  app.use(API_PREFIX, v1);

  // The brief's unversioned paths (/bookings, /bookings/:id/assign, ...)
  // redirect to v1. 308 keeps the method and body, so POST and PATCH work too.
  app.use(BRIEF_PATHS, (req, res) => res.redirect(308, API_PREFIX + req.originalUrl));

  app.use(routeNotFound);
  app.use(errorHandler);
  return app;
}
