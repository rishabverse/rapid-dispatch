import type { Queryable } from '../../db/transaction.js';
import { nearestArea } from '../../domain/areas.js';
import type { AmbulanceCandidate } from '../../domain/assignment.js';
import type { Ambulance } from '../../types/api.js';
import { ON_TRIP_STATUSES, type AmbulanceStatus, type AmbulanceType } from '../../types/enums.js';

interface AmbulanceRow {
  id: string;
  vehicle_number: string;
  type: AmbulanceType;
  status: AmbulanceStatus;
  latitude: number;
  longitude: number;
  base_area: string | null;
  updated_at: Date;
  current_booking_id: string | null;
}

const toAmbulance = (r: AmbulanceRow): Ambulance => ({
  id: r.id,
  vehicleNumber: r.vehicle_number,
  type: r.type,
  status: r.status,
  location: { latitude: r.latitude, longitude: r.longitude },
  locationArea: nearestArea({ latitude: r.latitude, longitude: r.longitude }),
  baseArea: r.base_area,
  currentBookingId: r.current_booking_id,
  updatedAt: r.updated_at.toISOString(),
});

/**
 * All ambulances, optionally filtered, sorted by vehicle number. The fleet is
 * small, so there is no pagination. The unique index guarantees at most one
 * on-trip booking per ambulance, so the LEFT JOIN never duplicates rows.
 */
export async function listAmbulances(
  db: Queryable,
  filter: { status?: AmbulanceStatus | undefined; type?: AmbulanceType | undefined },
): Promise<Ambulance[]> {
  const { rows } = await db.query<AmbulanceRow>(
    `SELECT a.id, a.vehicle_number, a.type, a.status, a.latitude, a.longitude,
            a.base_area, a.updated_at, b.id AS current_booking_id
       FROM ambulances a
       LEFT JOIN bookings b
              ON b.ambulance_id = a.id AND b.status = ANY($3::booking_status[])
      WHERE ($1::ambulance_status IS NULL OR a.status = $1)
        AND ($2::ambulance_type IS NULL OR a.type = $2)
      ORDER BY a.vehicle_number`,
    [filter.status ?? null, filter.type ?? null, ON_TRIP_STATUSES],
  );
  return rows.map(toAmbulance);
}

/**
 * Locks every currently available ambulance (scoping doc 6.3, race R2) and
 * returns them as assignment candidates. Plain FOR UPDATE, in id order:
 *  - a concurrent assign waits here; once the first commits, Postgres
 *    re-checks status = 'available' and drops the ambulance it took;
 *  - one global lock order (booking first, then ambulances by id) means
 *    assign, status change and cancel cannot deadlock each other;
 *  - not SKIP LOCKED, which could skip units the other transaction will not
 *    take and report a false "no ambulance available" (doc 6.4).
 */
export async function lockAvailableAmbulances(db: Queryable): Promise<AmbulanceCandidate[]> {
  const { rows } = await db.query<{
    id: string;
    vehicle_number: string;
    type: AmbulanceType;
    latitude: number;
    longitude: number;
  }>(
    `SELECT id, vehicle_number, type, latitude, longitude
       FROM ambulances
      WHERE status = 'available'
      ORDER BY id
        FOR UPDATE`,
  );
  return rows.map((r) => ({
    id: r.id,
    vehicleNumber: r.vehicle_number,
    type: r.type,
    latitude: r.latitude,
    longitude: r.longitude,
  }));
}

export async function markAmbulanceBusy(db: Queryable, id: string): Promise<void> {
  await db.query(`UPDATE ambulances SET status = 'busy', updated_at = now() WHERE id = $1`, [id]);
}

/**
 * Makes the ambulance available again. On completion it is now at the
 * destination hospital, so its location moves there (scoping doc 5.1).
 */
export async function releaseAmbulance(
  db: Queryable,
  id: string,
  moveToHospitalId: string | null,
): Promise<void> {
  await db.query(
    `UPDATE ambulances
        SET status = 'available',
            -- no hospital given (cancel): the location stays as it is
            latitude  = COALESCE((SELECT latitude  FROM hospitals WHERE id = $2), latitude),
            longitude = COALESCE((SELECT longitude FROM hospitals WHERE id = $2), longitude),
            updated_at = now()
      WHERE id = $1`,
    [id, moveToHospitalId],
  );
}
