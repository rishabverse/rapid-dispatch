import { Router } from 'express';
import type { Pool } from 'pg';

/** GET /health: liveness plus a database ping. Used by the Docker healthcheck. */
export function healthRoutes(pool: Pool): Router {
  const router = Router();
  router.get('/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ status: 'ok', db: 'up' });
    } catch {
      res.status(503).json({ status: 'unavailable', db: 'down' });
    }
  });
  return router;
}
