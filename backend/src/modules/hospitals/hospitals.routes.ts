import { Router } from 'express';
import type { Pool } from 'pg';
import type { Hospital, ListResponse } from '../../types/api.js';
import { listHospitals } from './hospitals.repository.js';

/** GET /hospitals: options for the create-booking form's dropdown. */
export function hospitalRoutes(pool: Pool): Router {
  const router = Router();
  router.get('/hospitals', async (_req, res) => {
    const body: ListResponse<Hospital> = { data: await listHospitals(pool) };
    res.json(body);
  });
  return router;
}
