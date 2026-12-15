import type { Booking } from '../types/api';
import { WAIT_TARGET_MINUTES } from '../types/enums';
import { minutesSince } from './format';

export interface WaitState {
  /** Whole minutes since the request. */
  minutes: number;
  /** Target wait for this priority (WAIT_TARGET_MINUTES, shared with the API). */
  target: number;
  /** Still waiting for an ambulance and past the target. */
  overdue: boolean;
}

/** How long a requested booking has waited against its priority's target; null once assigned. */
export function waitState(booking: Booking, now: number): WaitState | null {
  if (booking.status !== 'requested') return null;
  const minutes = minutesSince(booking.createdAt, now);
  const target = WAIT_TARGET_MINUTES[booking.priority];
  return { minutes, target, overdue: minutes >= target };
}
