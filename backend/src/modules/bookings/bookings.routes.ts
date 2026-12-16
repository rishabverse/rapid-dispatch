import { Router } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { EtaOptions } from '../../domain/eta.js';
import type { EventPublisher } from '../../events/queue.js';
import { IdParam, parseOrThrow } from '../../shared/validation.js';
import { CreateBookingBody, ListBookingsQuery, UpdateStatusBody } from './bookings.schemas.js';
import {
  assignBooking,
  changeBookingStatus,
  createBooking,
  getBooking,
  listBookings,
} from './bookings.service.js';

const BookingParams = z.object({ id: IdParam });

/** HTTP layer only: parse input, call the service, send the response. */
export function bookingRoutes(
  pool: Pool,
  deps: {
    eta: EtaOptions;
    events: EventPublisher;
    /** Auto-dispatch: told when a trip frees an ambulance. */
    dispatch: { kick: () => void };
  },
): Router {
  const router = Router();

  // F-03: 201 + Location header; the body is the new booking with its history.
  router.post('/bookings', async (req, res) => {
    const input = parseOrThrow(CreateBookingBody, req.body ?? {}, 'VALIDATION_ERROR');
    const booking = await createBooking(pool, input);
    res.status(201).location(`${req.baseUrl}/bookings/${booking.id}`).json(booking);
  });

  // F-04: filters + offset pagination, critical first then oldest first.
  router.get('/bookings', async (req, res) => {
    const query = parseOrThrow(ListBookingsQuery, req.query, 'INVALID_QUERY');
    res.json(await listBookings(pool, query));
  });

  // F-05: one booking with its status history.
  router.get('/bookings/:id', async (req, res) => {
    const { id } = parseOrThrow(BookingParams, req.params, 'INVALID_ID');
    res.json(await getBooking(pool, id));
  });

  // F-06: nearest suitable ambulance, race-safe. No body.
  router.post('/bookings/:id/assign', async (req, res) => {
    const { id } = parseOrThrow(BookingParams, req.params, 'INVALID_ID');
    res.json(await assignBooking(pool, id, deps));
  });

  // F-07: explicit target status; illegal moves are 409 with allowedNext.
  router.patch('/bookings/:id/status', async (req, res) => {
    const { id } = parseOrThrow(BookingParams, req.params, 'INVALID_ID');
    const body = parseOrThrow(UpdateStatusBody, req.body ?? {}, 'VALIDATION_ERROR');
    const booking = await changeBookingStatus(
      pool,
      id,
      { status: body.status, reason: body.reason ?? null },
      deps,
    );
    // Completed or cancelled may have freed an ambulance for someone waiting.
    if (booking.status === 'completed' || booking.status === 'cancelled') deps.dispatch.kick();
    res.json(booking);
  });

  return router;
}
