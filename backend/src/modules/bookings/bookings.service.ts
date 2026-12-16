import type { Pool, PoolClient } from 'pg';
import { withTransaction } from '../../db/transaction.js';
import { selectAmbulance } from '../../domain/assignment.js';
import { DUPLICATE_RADIUS_METERS, findPossibleDuplicates } from '../../domain/duplicates.js';
import { etaMinutes as estimateEta, type EtaOptions } from '../../domain/eta.js';
import {
  bookingEvent,
  notificationsFor,
  type NotificationEventType,
} from '../../domain/notifications.js';
import { TRANSITIONS, checkStatusChange } from '../../domain/stateMachine.js';
import { AppError, notFound } from '../../shared/errors.js';
import type { EventPublisher } from '../../events/queue.js';
import type {
  AssignResponse,
  Assignment,
  Booking,
  BookingDetail,
  PaginatedResponse,
} from '../../types/api.js';
import type { BookingStatus } from '../../types/enums.js';
import {
  lockAvailableAmbulances,
  markAmbulanceBusy,
  releaseAmbulance,
} from '../ambulances/ambulances.repository.js';
import { hospitalExists } from '../hospitals/hospitals.repository.js';
import {
  findActiveBookingsByPhone,
  findBookingById,
  findHistory,
  insertBooking,
  insertHistory,
  listBookings as listBookingRows,
  lockBooking,
  markBookingAssigned,
  markNoAmbulance,
  setBookingStatus,
  type LockedBooking,
} from './bookings.repository.js';
import type { CreateBookingInput, ListBookingsQuery } from './bookings.schemas.js';

/**
 * Creates a booking in status `requested` together with its first history
 * row, in one transaction. Assignment is a separate, explicit step.
 *
 * Duplicate check: if the same phone already has an active booking within
 * 200 m, answer 409 POSSIBLE_DUPLICATE (listing them) unless the dispatcher
 * sent confirmNewIncident: true. A transaction-scoped advisory lock on the
 * phone number serialises every create for one caller, so two identical
 * requests arriving together cannot both pass the check.
 */
export async function createBooking(pool: Pool, input: CreateBookingInput): Promise<BookingDetail> {
  const id = await withTransaction(pool, async (client) => {
    if (!(await hospitalExists(client, input.hospitalId))) {
      throw notFound('HOSPITAL_NOT_FOUND', `Hospital ${input.hospitalId} does not exist.`);
    }
    // Held until COMMIT/ROLLBACK: one create at a time per phone number.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [input.phone]);
    if (!input.confirmNewIncident) {
      const duplicates = findPossibleDuplicates(
        input.pickup,
        await findActiveBookingsByPhone(client, input.phone),
      );
      if (duplicates.length > 0) {
        throw new AppError(
          409,
          'POSSIBLE_DUPLICATE',
          `This caller already has ${duplicates.length === 1 ? 'an active booking' : 'active bookings'} ` +
            `within ${DUPLICATE_RADIUS_METERS} m. Resend with "confirmNewIncident": true ` +
            'if this is a different patient or incident.',
          { duplicates },
        );
      }
    }
    const bookingId = await insertBooking(client, input);
    await insertHistory(client, {
      bookingId,
      fromStatus: null,
      toStatus: 'requested',
      ambulanceId: null,
    });
    return bookingId;
  });
  return getBooking(pool, id);
}

/**
 * One booking with its full status history and the patient SMS that history
 * triggered (rebuilt, not stored), both oldest first.
 */
export async function getBooking(pool: Pool, id: string): Promise<BookingDetail> {
  const booking = await findBookingById(pool, id);
  if (!booking) throw notFound('BOOKING_NOT_FOUND', `Booking ${id} does not exist.`);
  const history = await findHistory(pool, id);
  return { ...booking, history, notifications: notificationsFor(booking, history) };
}

export async function listBookings(
  pool: Pool,
  query: ListBookingsQuery,
): Promise<PaginatedResponse<Booking>> {
  const { page, pageSize } = query;
  const { rows, total } = await listBookingRows(
    pool,
    {
      statuses: query.status ?? null,
      priorities: query.priority ?? null,
      activeOnly: query.active ?? false,
      search: query.q ?? null,
    },
    { limit: pageSize, offset: (page - 1) * pageSize },
  );
  return {
    data: rows,
    pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
  };
}

/**
 * Publishes a patient-SMS event for a change that has already committed
 * (D-09: never an SMS for a rolled-back assignment). A failed publish is
 * logged and swallowed: the booking is correct and the dispatcher's action
 * succeeded; only the SMS is lost. A transactional outbox would close that
 * gap (scoping doc section 14).
 */
async function publishAfterCommit(
  events: EventPublisher,
  type: NotificationEventType,
  booking: BookingDetail,
): Promise<void> {
  const status = type === 'booking.assigned' ? 'assigned' : 'completed';
  const changedAt =
    (type === 'booking.waiting'
      ? booking.noAmbulanceSince
      : [...booking.history].reverse().find((h) => h.toStatus === status)?.changedAt) ??
    new Date().toISOString();
  try {
    await events.publish(bookingEvent(type, booking, changedAt));
  } catch (err) {
    console.error(
      `[events] could not publish ${type} for booking ${booking.id}; the SMS is lost:`,
      err instanceof Error ? err.message : err,
    );
  }
}

const ONE_ACTIVE_BOOKING_INDEX = 'uq_one_active_booking_per_ambulance';

/** Postgres unique_violation on the "one active booking per ambulance" index. */
function isDoubleAssignment(err: unknown): boolean {
  const e = err as { code?: unknown; constraint?: unknown } | null;
  return e?.code === '23505' && e.constraint === ONE_ACTIVE_BOOKING_INDEX;
}

/** Defence in depth: a guarded UPDATE found the status already changed. */
const statusChangedMeanwhile = () =>
  new AppError(
    409,
    'INVALID_TRANSITION',
    'The booking was changed by someone else meanwhile. Reload and try again.',
  );

async function lockBookingOrThrow(client: PoolClient, id: string): Promise<LockedBooking> {
  const booking = await lockBooking(client, id);
  if (!booking) throw notFound('BOOKING_NOT_FOUND', `Booking ${id} does not exist.`);
  return booking;
}

/**
 * POST /bookings/:id/assign (scoping doc 6.3). One short transaction:
 *   1. lock the booking (R1: two dispatchers, same booking; R3: vs cancel)
 *   2. it must still be `requested`
 *   3. lock all available ambulances in id order (R2: same nearest ambulance)
 *   4. pick one with the pure selectAmbulance(); mark it busy; update the
 *      booking with ambulance, distance and ETA; write the history row
 * The partial unique index is the last line of defence (R4).
 */
export async function assignBooking(
  pool: Pool,
  id: string,
  deps: { eta: EtaOptions; events: EventPublisher },
): Promise<AssignResponse> {
  const { eta } = deps;
  let assignment: Assignment;
  try {
    assignment = await withTransaction(pool, async (client) => {
      const booking = await lockBookingOrThrow(client, id);
      if (booking.status !== 'requested') {
        throw new AppError(
          409,
          'INVALID_TRANSITION',
          `Cannot assign: booking is '${booking.status}'. Only 'requested' bookings can be assigned.`,
          { from: booking.status, to: 'assigned', allowedNext: TRANSITIONS[booking.status] },
        );
      }

      const candidates = await lockAvailableAmbulances(client);
      const selection = selectAmbulance(booking, candidates);
      if (!selection) {
        throw new AppError(
          409,
          'NO_AMBULANCE_AVAILABLE',
          'No ambulances available. The booking stays requested; try again shortly.',
        );
      }

      const distanceKm = Math.round(selection.distanceKm * 100) / 100;
      const etaMinutes = estimateEta(selection.distanceKm, eta);
      const ambulanceId = selection.ambulance.id;

      // Guarded UPDATE (... AND status = 'requested'): the row lock makes this
      // always succeed; if it ever does not, roll everything back.
      if (
        !(await markBookingAssigned(client, { bookingId: id, ambulanceId, distanceKm, etaMinutes }))
      ) {
        throw statusChangedMeanwhile();
      }
      await markAmbulanceBusy(client, ambulanceId);
      await insertHistory(client, {
        bookingId: id,
        fromStatus: 'requested',
        toStatus: 'assigned',
        ambulanceId,
      });

      return {
        ambulance: {
          id: ambulanceId,
          vehicleNumber: selection.ambulance.vehicleNumber,
          type: selection.ambulance.type,
        },
        distanceKm,
        etaMinutes,
        selectionReason: selection.selectionReason,
      };
    });
  } catch (err) {
    // No free ambulance: the first time, record it and tell the patient
    // they are waiting (one SMS, however many attempts follow).
    if (err instanceof AppError && err.code === 'NO_AMBULANCE_AVAILABLE') {
      if (await markNoAmbulance(pool, id)) {
        await publishAfterCommit(deps.events, 'booking.waiting', await getBooking(pool, id));
      }
    }
    if (isDoubleAssignment(err)) {
      throw new AppError(
        409,
        'AMBULANCE_ALREADY_ASSIGNED',
        'That ambulance was just assigned to another booking. Try again.',
      );
    }
    throw err;
  }

  const booking = await getBooking(pool, id);
  await publishAfterCommit(deps.events, 'booking.assigned', booking);
  return { ...booking, assignment };
}

/**
 * PATCH /bookings/:id/status. Locks the booking, checks the move against the
 * state machine, and in the same transaction frees the ambulance on
 * completed / cancelled (moving it to the hospital on completion).
 */
export async function changeBookingStatus(
  pool: Pool,
  id: string,
  change: { status: BookingStatus; reason: string | null },
  deps: { events: EventPublisher },
): Promise<BookingDetail> {
  const publishesCompleted = await withTransaction(pool, async (client) => {
    const booking = await lockBookingOrThrow(client, id);
    const check = checkStatusChange(booking.status, change.status);
    if (!check.ok) {
      throw new AppError(409, check.code, check.message, {
        from: booking.status,
        to: change.status,
        allowedNext: check.allowedNext,
      });
    }

    if (!(await setBookingStatus(client, id, booking.status, change.status))) {
      throw statusChangedMeanwhile();
    }
    if (check.freesAmbulance && booking.ambulanceId) {
      await releaseAmbulance(
        client,
        booking.ambulanceId,
        change.status === 'completed' ? booking.hospitalId : null,
      );
    }
    await insertHistory(client, {
      bookingId: id,
      fromStatus: booking.status,
      toStatus: change.status,
      ambulanceId: booking.ambulanceId,
      reason: change.reason,
    });
    return check.publishesCompleted;
  });

  const booking = await getBooking(pool, id);
  if (publishesCompleted) await publishAfterCommit(deps.events, 'booking.completed', booking);
  return booking;
}
