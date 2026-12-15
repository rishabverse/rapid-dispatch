import type { Pool } from 'pg';
import { withTransaction } from '../../db/transaction.js';
import { notFound } from '../../errors.js';
import type { Booking, BookingDetail, PaginatedResponse } from '../../types/api.js';
import { hospitalExists } from '../hospitals/hospitals.repository.js';
import {
  findBookingById,
  findHistory,
  insertBooking,
  insertHistory,
  listBookings as listBookingRows,
} from './bookings.repository.js';
import type { CreateBookingInput, ListBookingsQuery } from './bookings.schemas.js';

/**
 * Creates a booking in status `requested` together with its first history
 * row, in one transaction. Assignment is a separate, explicit step.
 */
export async function createBooking(pool: Pool, input: CreateBookingInput): Promise<BookingDetail> {
  const id = await withTransaction(pool, async (client) => {
    if (!(await hospitalExists(client, input.hospitalId))) {
      throw notFound('HOSPITAL_NOT_FOUND', `Hospital ${input.hospitalId} does not exist.`);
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

/** One booking with its full status history, oldest first. */
export async function getBooking(pool: Pool, id: string): Promise<BookingDetail> {
  const booking = await findBookingById(pool, id);
  if (!booking) throw notFound('BOOKING_NOT_FOUND', `Booking ${id} does not exist.`);
  return { ...booking, history: await findHistory(pool, id) };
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
    },
    { limit: pageSize, offset: (page - 1) * pageSize },
  );
  return {
    data: rows,
    pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
  };
}
