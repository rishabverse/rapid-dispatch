import type { Pool } from 'pg';
import { SEED_AMBULANCES, SEED_HOSPITALS } from './seedData.js';

export interface SeedResult {
  ambulancesInserted: number;
  hospitalsInserted: number;
}

/**
 * Inserts the fixed fleet and hospitals. Idempotent: rows that already exist
 * (matched on vehicle_number / hospital id or name) are left untouched, so re-running never
 * resets an ambulance that is busy on a live booking.
 */
export async function seed(pool: Pool): Promise<SeedResult> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const ambulances = await client.query(
      `INSERT INTO ambulances (vehicle_number, type, base_area, latitude, longitude)
       SELECT * FROM unnest($1::text[], $2::ambulance_type[], $3::text[],
                            $4::double precision[], $5::double precision[])
       ON CONFLICT (vehicle_number) DO NOTHING`,
      [
        SEED_AMBULANCES.map((a) => a.vehicleNumber),
        SEED_AMBULANCES.map((a) => a.type),
        SEED_AMBULANCES.map((a) => a.baseArea),
        SEED_AMBULANCES.map((a) => a.latitude),
        SEED_AMBULANCES.map((a) => a.longitude),
      ],
    );

    const hospitals = await client.query(
      `INSERT INTO hospitals (id, name, area, latitude, longitude)
       SELECT * FROM unnest($1::uuid[], $2::text[], $3::text[],
                            $4::double precision[], $5::double precision[])
       ON CONFLICT DO NOTHING`,
      [
        SEED_HOSPITALS.map((h) => h.id),
        SEED_HOSPITALS.map((h) => h.name),
        SEED_HOSPITALS.map((h) => h.area),
        SEED_HOSPITALS.map((h) => h.latitude),
        SEED_HOSPITALS.map((h) => h.longitude),
      ],
    );

    await client.query('COMMIT');
    return {
      ambulancesInserted: ambulances.rowCount ?? 0,
      hospitalsInserted: hospitals.rowCount ?? 0,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
