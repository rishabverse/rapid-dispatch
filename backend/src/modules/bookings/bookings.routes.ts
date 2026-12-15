import { Router } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import { IdParam, parseOrThrow } from '../../validation.js';
import { CreateBookingBody, ListBookingsQuery } from './bookings.schemas.js';
import { createBooking, getBooking, listBookings } from './bookings.service.js';

const BookingParams = z.object({ id: IdParam });

/** HTTP layer only: parse input, call the service, send the response. */
export function bookingRoutes(pool: Pool): Router {
  const router = Router();

  // F-03: 201 + Location header; the body is the new booking with its history.
  router.post('/bookings', async (req, res) => {
    const input = parseOrThrow(CreateBookingBody, req.body ?? {}, 'VALIDATION_ERROR');
    const booking = await createBooking(pool, input);
    res.status(201).location(`/bookings/${booking.id}`).json(booking);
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

  return router;
}
