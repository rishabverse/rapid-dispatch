import { ApiError } from '../../api/client';
import type { Notice } from '../../components/Notice';
import { STATUS_LABEL } from '../../lib/status';
import type { AssignResponse, Booking } from '../../types/api';

/** What the dispatcher reads after a successful assign. */
export function assignedNotice(result: AssignResponse): Notice {
  const { ambulance, distanceKm, etaMinutes, selectionReason } = result.assignment;
  return {
    kind: 'ok',
    title: 'Assigned',
    text:
      `${ambulance.vehicleNumber} (${ambulance.type}) to ${result.patientName} · ` +
      `${distanceKm} km, ETA ${etaMinutes} min. ${selectionReason}.`,
  };
}

/** Turns a failed action into a message. The board refetches after every action anyway. */
export function errorNotice(error: unknown, booking?: Pick<Booking, 'patientName'>): Notice {
  const who = booking ? booking.patientName : 'This booking';
  if (!(error instanceof ApiError)) {
    return { kind: 'error', title: 'Something went wrong', text: String(error) };
  }
  switch (error.code) {
    case 'NO_AMBULANCE_AVAILABLE':
      return {
        kind: 'error',
        title: 'No ambulance available',
        text:
          `Every ambulance is on a trip. ${who} is waiting in Requested and will be ` +
          'auto-assigned as soon as one is free; the patient has been told by SMS.',
      };
    case 'AMBULANCE_ALREADY_ASSIGNED':
    case 'INVALID_TRANSITION': {
      const current = error.details.from; // the status it was in when we tried
      const now =
        typeof current === 'string' && current in STATUS_LABEL
          ? ` It is now ${STATUS_LABEL[current as keyof typeof STATUS_LABEL]}.`
          : '';
      return {
        kind: 'warn',
        title: 'Another dispatcher got there first',
        text: `${who} was already changed.${now} The board has been refreshed.`,
      };
    }
    case 'BOOKING_NOT_FOUND':
      return { kind: 'warn', title: 'Booking not found', text: `${who} no longer exists.` };
    case 'NETWORK_ERROR':
      return {
        kind: 'error',
        title: 'Connection lost',
        text: 'Nothing was changed. Check the connection and try again.',
      };
    default:
      return { kind: 'error', title: `Could not save (${error.code})`, text: error.message };
  }
}
