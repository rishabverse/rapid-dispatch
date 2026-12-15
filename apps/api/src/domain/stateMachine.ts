import { TRANSITIONS, canTransition, type BookingStatus } from '@rapid-dispatch/shared';

/**
 * API-level rules for PATCH /bookings/:id/status (scoping doc 5.2), on top of
 * the shared transition table. Pure: no I/O, so it is fully unit-testable.
 */
export type StatusChangeCheck =
  | {
      ok: true;
      /** completed / cancelled: the ambulance (if any) becomes available again. */
      freesAmbulance: boolean;
      /** completed: publish booking.completed after commit. */
      publishesCompleted: boolean;
    }
  | {
      ok: false;
      code: 'USE_ASSIGN_ENDPOINT' | 'INVALID_TRANSITION';
      message: string;
      allowedNext: readonly BookingStatus[];
    };

export function checkStatusChange(from: BookingStatus, to: BookingStatus): StatusChangeCheck {
  const allowedNext = TRANSITIONS[from];

  // Assignment needs an ambulance, so it only happens through POST /assign.
  if (to === 'assigned') {
    return {
      ok: false,
      code: 'USE_ASSIGN_ENDPOINT',
      message: 'Use POST /bookings/:id/assign to assign an ambulance.',
      allowedNext,
    };
  }

  // Covers skipping, going backwards, late cancels, terminal states and
  // "same status again" (a double click), which is a 409, never a silent 200.
  if (!canTransition(from, to)) {
    return {
      ok: false,
      code: 'INVALID_TRANSITION',
      message: `Cannot move booking from '${from}' to '${to}'.`,
      allowedNext,
    };
  }

  return {
    ok: true,
    freesAmbulance: to === 'completed' || to === 'cancelled',
    publishesCompleted: to === 'completed',
  };
}
