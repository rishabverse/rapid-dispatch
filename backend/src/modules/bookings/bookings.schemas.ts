import { z } from 'zod';
import { BOOKING_PRIORITIES, BOOKING_STATUSES } from '../../types/enums.js';

/** Service area for pickups (assumption, scoping doc 7.3). */
export const HYDERABAD_BOUNDS = { minLat: 17.2, maxLat: 17.65, minLng: 78.2, maxLng: 78.75 };

/** "x is required" when missing, otherwise "x must be <kind>". */
const typeError = (field: string, kind: string) => ({
  error: (issue: { input?: unknown }) =>
    issue.input === undefined ? `${field} is required` : `${field} must be ${kind}`,
});

/**
 * Indian mobile: optional +91 or 0 prefix, then 10 digits starting 6-9.
 * Spaces and hyphens are ignored ("98765 43210").
 */
const INDIAN_MOBILE = /^(?:\+91|0)?([6-9]\d{9})$/;

const phone = z.string(typeError('phone', 'a string')).transform((raw, ctx) => {
  const match = INDIAN_MOBILE.exec(raw.replace(/[\s-]/g, ''));
  if (!match) {
    ctx.addIssue({
      code: 'custom',
      message: 'phone must be a valid 10-digit Indian mobile number',
      input: raw,
    });
    return z.NEVER;
  }
  return `+91${match[1]}`; // stored as E.164
});

const coordinate = (field: string) => z.number(typeError(field, 'a number'));

const pickup = z
  .strictObject(
    { latitude: coordinate('pickup.latitude'), longitude: coordinate('pickup.longitude') },
    typeError('pickup', 'an object with latitude and longitude'),
  )
  .refine(
    (p) =>
      p.latitude >= HYDERABAD_BOUNDS.minLat &&
      p.latitude <= HYDERABAD_BOUNDS.maxLat &&
      p.longitude >= HYDERABAD_BOUNDS.minLng &&
      p.longitude <= HYDERABAD_BOUNDS.maxLng,
    { message: 'pickup must be within Hyderabad service area' },
  );

const nameLength = 'patientName must be 2–100 characters';

/** POST /bookings body (scoping doc 7.3). Unknown keys are rejected. */
export const CreateBookingBody = z.strictObject(
  {
    patientName: z
      .string(typeError('patientName', 'a string'))
      .trim()
      .min(2, nameLength)
      .max(100, nameLength),
    phone,
    pickup,
    pickupAddress: z
      .string(typeError('pickupAddress', 'a string'))
      .trim()
      .max(200, 'pickupAddress must be at most 200 characters')
      .nullish()
      .transform((v) => v || null), // "" and null both mean "none given"
    hospitalId: z.uuid({
      error: (issue) =>
        issue.input === undefined ? 'hospitalId is required' : 'hospitalId must be a valid UUID',
    }),
    priority: z.enum(BOOKING_PRIORITIES, {
      error: (issue) =>
        issue.input === undefined
          ? 'priority is required'
          : `priority must be one of ${BOOKING_PRIORITIES.join(', ')}`,
    }),
    notes: z
      .string(typeError('notes', 'a string'))
      .trim()
      .max(500, 'notes must be at most 500 characters')
      .nullish()
      .transform((v) => v || null), // "" and null both mean "no notes"
    // Dispatcher override for the duplicate check (a genuine second patient).
    confirmNewIncident: z
      .boolean({ error: 'confirmNewIncident must be true or false' })
      .default(false),
  },
  { error: 'Body must be a JSON object' },
);
export type CreateBookingInput = z.output<typeof CreateBookingBody>;

/** "requested,assigned" -> ['requested', 'assigned'], each checked against `values`. */
function csvOf<const T extends readonly string[]>(values: T, field: string) {
  const message = `${field} must be a comma-separated list of: ${values.join(', ')}`;
  return z.string({ error: message }).transform((raw, ctx) => {
    const parts = [
      ...new Set(
        raw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ];
    if (parts.length === 0 || !parts.every((p) => values.includes(p))) {
      ctx.addIssue({ code: 'custom', message, input: raw });
      return z.NEVER;
    }
    return parts as T[number][];
  });
}

const wholeNumber = (field: string, min: number, max?: number) => {
  const message =
    max === undefined
      ? `${field} must be a whole number ≥ ${min}`
      : `${field} must be a whole number from ${min} to ${max}`;
  const n = z.coerce.number({ error: message }).int(message).min(min, message);
  return max === undefined ? n : n.max(max, message);
};

/** Escapes LIKE wildcards so user text is matched literally. */
const likeLiteral = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * Free-text search over patient name and phone. Becomes two LIKE patterns:
 * the name as typed (case-insensitive), and the digits only, so
 * "98480 22211", "+91 98480" and "098480" all match +919848022211.
 * A leading 0 (trunk prefix) is dropped; under 3 digits skips the phone match.
 */
const search = z
  .string()
  .trim()
  .min(1, 'q must be 1–100 characters')
  .max(100, 'q must be 1–100 characters')
  .transform((q) => {
    const digits = q.replace(/\D/g, '').replace(/^0/, '');
    return {
      namePattern: `%${likeLiteral(q)}%`,
      phonePattern: digits.length >= 3 ? `%${digits}%` : null,
    };
  });

/** GET /bookings query (scoping doc 7.4). */
export const ListBookingsQuery = z.strictObject({
  q: search.optional(),
  status: csvOf(BOOKING_STATUSES, 'status').optional(),
  priority: csvOf(BOOKING_PRIORITIES, 'priority').optional(),
  active: z
    .enum(['true', 'false'], { error: 'active must be true or false' })
    .transform((v) => v === 'true')
    .optional(),
  page: wholeNumber('page', 1).default(1),
  pageSize: wholeNumber('pageSize', 1, 100).default(20),
});
export type ListBookingsQuery = z.output<typeof ListBookingsQuery>;

/** PATCH /bookings/:id/status body: the explicit target status (never "next"). */
export const UpdateStatusBody = z
  .strictObject(
    {
      status: z.enum(BOOKING_STATUSES, {
        error: (issue) =>
          issue.input === undefined
            ? 'status is required'
            : `status must be one of ${BOOKING_STATUSES.join(', ')}`,
      }),
      reason: z
        .string(typeError('reason', 'a string'))
        .trim()
        .min(1, 'reason must not be empty')
        .max(500, 'reason must be at most 500 characters')
        .optional(),
    },
    { error: 'Body must be a JSON object' },
  )
  .refine((b) => b.reason === undefined || b.status === 'cancelled', {
    message: 'reason is only allowed when cancelling',
    path: ['reason'],
  });
export type UpdateStatusInput = z.output<typeof UpdateStatusBody>;
