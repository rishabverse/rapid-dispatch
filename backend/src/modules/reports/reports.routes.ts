import { Router } from 'express';
import type { Pool } from 'pg';
import type { DailySummary } from '../../types/api.js';
import { parseOrThrow } from '../../shared/validation.js';
import { DailySummaryQuery, todayInIst } from './reports.schemas.js';
import { dailySummary } from './reports.service.js';

/** GET /reports/daily-summary: counts per status and average time to pickup (F-21). */
export function reportRoutes(pool: Pool): Router {
  const router = Router();
  router.get('/reports/daily-summary', async (req, res) => {
    const query = parseOrThrow(DailySummaryQuery, req.query, 'INVALID_QUERY');
    const body: DailySummary = await dailySummary(pool, query.date ?? todayInIst());
    res.json(body);
  });
  return router;
}
