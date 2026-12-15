import type { Booking, PatientNotification, StatusHistoryEntry } from '../types/api.js';
import type { AmbulanceType, BookingPriority } from '../types/enums.js';

/**
 * Patient SMS (scoping doc 8). The patient is texted when no ambulance is
 * free yet (once), when one is assigned and when the trip completes (Q7: a
 * cancellation does not). Nothing here is stored: the
 * worker builds the text from the event it receives, and GET /bookings/:id
 * rebuilds the same events from the status history, so both go through one
 * template and always agree.
 */

export const NOTIFICATION_EVENT_TYPES = [
  'booking.waiting',
  'booking.assigned',
  'booking.completed',
] as const;
export type NotificationEventType = (typeof NOTIFICATION_EVENT_TYPES)[number];

/** The message on the queue (scoping doc 8.1), version 1. */
export interface DomainEvent {
  /**
   * `<type>:<bookingId>`. Each booking is assigned and completed at most once,
   * so the id is deterministic: a republished or redelivered event carries the
   * same id and the consumer's de-duplication catches it.
   */
  eventId: string;
  type: NotificationEventType;
  version: 1;
  occurredAt: string;
  payload: {
    bookingId: string;
    patientName: string;
    phone: string;
    priority: BookingPriority;
    ambulance: { vehicleNumber: string; type: AmbulanceType } | null;
    hospital: { name: string };
    /** booking.assigned only. */
    etaMinutes: number | null;
  };
}

export function eventId(type: NotificationEventType, bookingId: string): string {
  return `${type}:${bookingId}`;
}

/** The event for one booking, from its current row. */
export function bookingEvent(
  type: NotificationEventType,
  booking: Booking,
  occurredAt: string,
): DomainEvent {
  return {
    eventId: eventId(type, booking.id),
    type,
    version: 1,
    occurredAt,
    payload: {
      bookingId: booking.id,
      patientName: booking.patientName,
      phone: booking.phone,
      priority: booking.priority,
      ambulance: booking.ambulance
        ? { vehicleNumber: booking.ambulance.vehicleNumber, type: booking.ambulance.type }
        : null,
      hospital: { name: booking.hospital.name },
      etaMinutes: type === 'booking.assigned' ? booking.etaMinutes : null,
    },
  };
}

/** The status change that triggers each history-based event. */
const TRIGGER: Partial<Record<NotificationEventType, StatusHistoryEntry['toStatus']>> = {
  'booking.assigned': 'assigned',
  'booking.completed': 'completed',
};

/**
 * The SMS this booking's history has triggered, oldest first: the same event
 * the service published after each change, through the same template. A
 * booking is assigned at most once, so its current ambulance and ETA are the
 * ones the assignment SMS carried.
 */
export function notificationsFor(
  booking: Booking,
  history: readonly StatusHistoryEntry[],
): PatientNotification[] {
  const sms = (type: NotificationEventType, at: string): PatientNotification => ({
    event: type,
    at,
    to: booking.phone,
    text: smsText(bookingEvent(type, booking, at)),
  });
  const fromHistory = history.flatMap((entry) => {
    const type = NOTIFICATION_EVENT_TYPES.find((t) => TRIGGER[t] === entry.toStatus);
    return type ? [sms(type, entry.changedAt)] : [];
  });
  // The waiting SMS is not a status change: it comes from no_ambulance_since.
  const waiting = booking.noAmbulanceSince
    ? [sms('booking.waiting', booking.noAmbulanceSince)]
    : [];
  return [...waiting, ...fromHistory].sort((a, b) => a.at.localeCompare(b.at));
}

/** "Ravi" from "Ravi Kumar": an SMS greets by first name. */
function firstName(patientName: string): string {
  return patientName.trim().split(/\s+/)[0] ?? patientName;
}

/** The SMS text for an event (scoping doc 8.3). */
export function smsText(event: DomainEvent): string {
  const p = event.payload;
  const name = firstName(p.patientName);
  switch (event.type) {
    case 'booking.waiting':
      return (
        `RapidDispatch: Hi ${name}, we have your request. All ambulances are busy right now; ` +
        'the nearest one will be sent to you as soon as it is free. ' +
        'In a life-threatening emergency also call 108.'
      );
    case 'booking.assigned': {
      const unit = p.ambulance
        ? `ambulance ${p.ambulance.vehicleNumber} (${p.ambulance.type})`
        : 'an ambulance';
      const eta = p.etaMinutes === null ? '' : ` ETA ~${p.etaMinutes} min.`;
      return (
        `RapidDispatch: Hi ${name}, ${unit} is on its way to you.${eta} ` +
        `You will be taken to ${p.hospital.name}.`
      );
    }
    case 'booking.completed':
      return `RapidDispatch: ${name}, you have reached ${p.hospital.name}. Wishing you a quick recovery.`;
  }
}

/**
 * "+91 98XXXXX210": country code, the first two and last three digits. Logs
 * never carry a full phone number, even with fake data.
 */
export function maskPhone(e164: string): string {
  const m = /^\+91(\d{10})$/.exec(e164);
  if (!m) return `${e164.slice(0, 3)}…${e164.slice(-3)}`;
  const n = m[1]!;
  return `+91 ${n.slice(0, 2)}XXXXX${n.slice(-3)}`;
}

/** `[SMS] to=+91 98XXXXX210 event=booking.assigned booking=… text="…"` */
export function smsLogLine(event: DomainEvent): string {
  return (
    `[SMS] to=${maskPhone(event.payload.phone)} event=${event.type} ` +
    `booking=${event.payload.bookingId} text=${JSON.stringify(smsText(event))}`
  );
}
