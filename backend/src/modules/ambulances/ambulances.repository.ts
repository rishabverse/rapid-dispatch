import type { Queryable } from '../../db/transaction.js';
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
