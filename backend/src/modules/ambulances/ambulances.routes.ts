import { Router } from 'express';
import type { Pool } from 'pg';
import type { Ambulance, ListResponse } from '../../types/api.js';
import { parseOrThrow } from '../../shared/validation.js';
import { listAmbulances } from './ambulances.repository.js';
import { ListAmbulancesQuery } from './ambulances.schemas.js';

/** GET /ambulances: the fleet and each unit's status (F-08). */
export function ambulanceRoutes(pool: Pool): Router {
  const router = Router();
  router.get('/ambulances', async (req, res) => {
    const filter = parseOrThrow(ListAmbulancesQuery, req.query, 'INVALID_QUERY');
    const body: ListResponse<Ambulance> = { data: await listAmbulances(pool, filter) };
    res.json(body);
  });
  return router;
}
