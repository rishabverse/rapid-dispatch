import type { Queryable } from '../../db/transaction.js';
import { nearestArea } from '../../domain/areas.js';
import type { CallerActiveBooking } from '../../domain/duplicates.js';
import type { Booking, StatusHistoryEntry } from '../../types/api.js';
import type { AmbulanceType, BookingPriority, BookingStatus } from '../../types/enums.js';
import type { CreateBookingInput } from './bookings.schemas.js';

interface BookingRow {
  id: string;
  patient_name: string;
  phone: string;
  pickup_latitude: number;
  pickup_longitude: number;
  pickup_address: string | null;
  priority: BookingPriority;
  status: BookingStatus;
  distance_km: string | null; // numeric comes back from pg as a string
  eta_minutes: number | null;
  notes: string | null;
  no_ambulance_since: Date | null;
  created_at: Date;
  updated_at: Date;
  hospital_id: string;
  hospital_name: string;
  ambulance_id: string | null;
  ambulance_vehicle_number: string | null;
  ambulance_type: AmbulanceType | null;
}

const BOOKING_SELECT = `
  SELECT b.id, b.patient_name, b.phone, b.pickup_latitude, b.pickup_longitude, b.pickup_address,
         b.priority, b.status, b.distance_km, b.eta_minutes, b.notes,
         b.no_ambulance_since, b.created_at, b.updated_at,
         h.id AS hospital_id, h.name AS hospital_name,
         a.id AS ambulance_id, a.vehicle_number AS ambulance_vehicle_number,
         a.type AS ambulance_type
    FROM bookings b
    JOIN hospitals h ON h.id = b.hospital_id
    LEFT JOIN ambulances a ON a.id = b.ambulance_id`;

/** snake_case row -> camelCase API shape; the only place this mapping happens. */
function toBooking(r: BookingRow): Booking {
  return {
    id: r.id,
    patientName: r.patient_name,
    phone: r.phone,
    pickup: { latitude: r.pickup_latitude, longitude: r.pickup_longitude },
    pickupAddress: r.pickup_address,
    pickupArea: nearestArea({ latitude: r.pickup_latitude, longitude: r.pickup_longitude }),
    priority: r.priority,
    status: r.status,
    hospital: { id: r.hospital_id, name: r.hospital_name },
    ambulance:
      r.ambulance_id && r.ambulance_vehicle_number && r.ambulance_type
        ? { id: r.ambulance_id, vehicleNumber: r.ambulance_vehicle_number, type: r.ambulance_type }
        : null,
    distanceKm: r.distance_km === null ? null : Number(r.distance_km),
    etaMinutes: r.eta_minutes,
    notes: r.notes,
    noAmbulanceSince: r.no_ambulance_since?.toISOString() ?? null,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

/**
 * Records the first time an assign found no free ambulance. Only the first
 * attempt counts (guarded by IS NULL), and only while the booking is still
 * waiting. Returns whether this call set it.
 */
export async function markNoAmbulance(db: Queryable, id: string): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE bookings
        SET no_ambulance_since = now(), updated_at = now()
      WHERE id = $1 AND status = 'requested' AND no_ambulance_since IS NULL`,
    [id],
  );
  return rowCount === 1;
}

/**
 * Waiting bookings in dispatch order: critical first, then oldest. A booking
 * younger than `graceSeconds` is left to whoever created it (the form assigns
 * right away) unless an assign has already found no ambulance for it.
 */
export async function findWaitingBookingIds(
  db: Queryable,
  { limit, graceSeconds }: { limit: number; graceSeconds: number },
): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM bookings
      WHERE status = 'requested'
        AND (no_ambulance_since IS NOT NULL
             OR created_at < now() - make_interval(secs => $2))
      ORDER BY priority, created_at, id
      LIMIT $1`,
    [limit, graceSeconds],
  );
  return rows.map((r) => r.id);
}

export async function insertBooking(db: Queryable, input: CreateBookingInput): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO bookings
       (patient_name, phone, pickup_latitude, pickup_longitude, pickup_address,
        hospital_id, priority, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id`,
    [
      input.patientName,
      input.phone,
      input.pickup.latitude,
      input.pickup.longitude,
      input.pickupAddress,
      input.hospitalId,
      input.priority,
      input.notes,
    ],
  );
  return rows[0]!.id;
}

export async function insertHistory(
  db: Queryable,
  entry: {
    bookingId: string;
    fromStatus: BookingStatus | null;
    toStatus: BookingStatus;
    ambulanceId: string | null;
    reason?: string | null;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO booking_status_history
       (booking_id, from_status, to_status, ambulance_id, reason)
     VALUES ($1, $2, $3, $4, $5)`,
    [entry.bookingId, entry.fromStatus, entry.toStatus, entry.ambulanceId, entry.reason ?? null],
  );
}

export async function findBookingById(db: Queryable, id: string): Promise<Booking | null> {
  const { rows } = await db.query<BookingRow>(`${BOOKING_SELECT} WHERE b.id = $1`, [id]);
  return rows[0] ? toBooking(rows[0]) : null;
}

export async function findHistory(db: Queryable, bookingId: string): Promise<StatusHistoryEntry[]> {
  const { rows } = await db.query<{
    from_status: BookingStatus | null;
    to_status: BookingStatus;
    ambulance_id: string | null;
    reason: string | null;
    changed_at: Date;
  }>(
    `SELECT from_status, to_status, ambulance_id, reason, changed_at
       FROM booking_status_history
      WHERE booking_id = $1
      ORDER BY changed_at, id`,
    [bookingId],
  );
  return rows.map((r) => ({
    fromStatus: r.from_status,
    toStatus: r.to_status,
    ambulanceId: r.ambulance_id,
    reason: r.reason,
    changedAt: r.changed_at.toISOString(),
  }));
}

export interface BookingFilter {
  statuses: BookingStatus[] | null;
  priorities: BookingPriority[] | null;
  /** true: only bookings that are not completed or cancelled. */
  activeOnly: boolean;
  /** Name or phone search; patterns are already LIKE-escaped. */
  search: { namePattern: string; phonePattern: string | null } | null;
}

/**
 * One static query; NULL parameters switch a filter off, so no SQL is built
 * from strings. Postgres sorts enums in declaration order, so ORDER BY
 * priority puts critical first; then oldest waiting first.
 */
const FILTER_WHERE = `
  WHERE ($1::booking_status[] IS NULL OR b.status = ANY($1))
    AND ($2::booking_priority[] IS NULL OR b.priority = ANY($2))
    AND (NOT $3::boolean OR b.status NOT IN ('completed', 'cancelled'))
    AND ($4::text IS NULL
         OR b.patient_name ILIKE $4
         OR ($5::text IS NOT NULL AND b.phone LIKE $5))`;

export async function listBookings(
  db: Queryable,
  filter: BookingFilter,
  page: { limit: number; offset: number },
): Promise<{ rows: Booking[]; total: number }> {
  const params = [
    filter.statuses,
    filter.priorities,
    filter.activeOnly,
    filter.search?.namePattern ?? null,
    filter.search?.phonePattern ?? null,
  ];
  const [list, count] = await Promise.all([
    db.query<BookingRow>(
      `${BOOKING_SELECT} ${FILTER_WHERE}
       ORDER BY b.priority, b.created_at, b.id
       LIMIT $6 OFFSET $7`,
      [...params, page.limit, page.offset],
    ),
    db.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM bookings b ${FILTER_WHERE}`,
      params,
    ),
  ]);
  return { rows: list.rows.map(toBooking), total: count.rows[0]?.total ?? 0 };
}

/**
 * Active (not completed/cancelled) bookings raised from this phone number,
 * for the duplicate check on create. Uses idx_bookings_phone_active.
 */
export async function findActiveBookingsByPhone(
  db: Queryable,
  phone: string,
): Promise<CallerActiveBooking[]> {
  const { rows } = await db.query<{
    id: string;
    patient_name: string;
    status: BookingStatus;
    pickup_latitude: number;
    pickup_longitude: number;
    created_at: Date;
  }>(
    `SELECT id, patient_name, status, pickup_latitude, pickup_longitude, created_at
       FROM bookings
      WHERE phone = $1 AND status NOT IN ('completed', 'cancelled')
      ORDER BY created_at`,
    [phone],
  );
  return rows.map((r) => ({
    id: r.id,
    patientName: r.patient_name,
    status: r.status,
    pickup: { latitude: r.pickup_latitude, longitude: r.pickup_longitude },
    createdAt: r.created_at.toISOString(),
  }));
}

/** The fields a status change or assignment needs, read under a row lock. */
export interface LockedBooking {
  id: string;
  status: BookingStatus;
  priority: BookingPriority;
  pickup: { latitude: number; longitude: number };
  hospitalId: string;
  ambulanceId: string | null;
}

/**
 * SELECT ... FOR UPDATE on one booking: every assign, status change and
 * cancel takes this lock first, so changes to one booking run one at a time
 * (races R1, R3). Returns null if the booking does not exist.
 */
export async function lockBooking(db: Queryable, id: string): Promise<LockedBooking | null> {
  const { rows } = await db.query<{
    id: string;
    status: BookingStatus;
    priority: BookingPriority;
    pickup_latitude: number;
    pickup_longitude: number;
    hospital_id: string;
    ambulance_id: string | null;
  }>(
    `SELECT id, status, priority, pickup_latitude, pickup_longitude, hospital_id, ambulance_id
       FROM bookings
      WHERE id = $1
        FOR UPDATE`,
    [id],
  );
  const r = rows[0];
  return r
    ? {
        id: r.id,
        status: r.status,
        priority: r.priority,
        pickup: { latitude: r.pickup_latitude, longitude: r.pickup_longitude },
        hospitalId: r.hospital_id,
        ambulanceId: r.ambulance_id,
      }
    : null;
}

/** Returns false if the booking was no longer `requested` (nothing changed). */
export async function markBookingAssigned(
  db: Queryable,
  a: { bookingId: string; ambulanceId: string; distanceKm: number; etaMinutes: number },
): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE bookings
        SET status = 'assigned', ambulance_id = $2, distance_km = $3, eta_minutes = $4,
            updated_at = now()
      WHERE id = $1 AND status = 'requested'`,
    [a.bookingId, a.ambulanceId, a.distanceKm, a.etaMinutes],
  );
  return rowCount === 1;
}

/**
 * Moves a booking from `from` to `to`. The `AND status = $2` guard means the
 * update only applies if nobody changed the status meanwhile.
 */
export async function setBookingStatus(
  db: Queryable,
  id: string,
  from: BookingStatus,
  to: BookingStatus,
): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE bookings SET status = $3, updated_at = now() WHERE id = $1 AND status = $2`,
    [id, from, to],
  );
  return rowCount === 1;
}
