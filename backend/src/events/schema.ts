import { z } from 'zod';
import { NOTIFICATION_EVENT_TYPES, type DomainEvent } from '../domain/notifications.js';
import { AMBULANCE_TYPES, BOOKING_PRIORITIES } from '../types/enums.js';

/** Shape check on what comes off the queue: anything else is not ours to handle. */
export const DomainEventSchema: z.ZodType<DomainEvent> = z.object({
  eventId: z.string().min(1),
  type: z.enum(NOTIFICATION_EVENT_TYPES),
  version: z.literal(1),
  occurredAt: z.string(),
  payload: z.object({
    bookingId: z.string(),
    patientName: z.string(),
    phone: z.string(),
    priority: z.enum(BOOKING_PRIORITIES),
    ambulance: z.object({ vehicleNumber: z.string(), type: z.enum(AMBULANCE_TYPES) }).nullable(),
    hospital: z.object({ name: z.string() }),
    etaMinutes: z.number().nullable(),
  }),
});

/** The event in a message body, or null when the body is not one of ours. */
export function parseEventBody(body: string | undefined): DomainEvent | null {
  try {
    return DomainEventSchema.parse(JSON.parse(body ?? ''));
  } catch {
    return null;
  }
}
