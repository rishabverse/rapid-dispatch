import type { Pool } from 'pg';
import type { EtaOptions } from '../../domain/eta.js';
import { AppError } from '../../shared/errors.js';
import type { EventPublisher } from '../../events/queue.js';
import { findWaitingBookingIds } from '../bookings/bookings.repository.js';
import { assignBooking } from '../bookings/bookings.service.js';

/** Same key in every API process: one dispatch run at a time, cluster-wide. */
const DISPATCH_LOCK_KEY = 'rapiddispatch:auto-dispatch';
const BATCH = 50;

export interface DispatcherOptions {
  eta: EtaOptions;
  events: EventPublisher;
  /** Background sweep period; 0 = no sweep (kick() still works). */
  intervalMs: number;
  /** New bookings are left to their creator this long (the form assigns at once). */
  graceSeconds?: number;
  log?: Pick<Console, 'log' | 'error'>;
}

export interface Dispatcher {
  /** Run soon, without waiting. A kick during a run makes it run once more. */
  kick(): void;
  /** One pass over the waiting bookings; resolves with how many were assigned. */
  runOnce(): Promise<number>;
  /** Resolves once no run is in progress (tests, shutdown). */
  idle(): Promise<void>;
  start(): void;
  stop(): Promise<void>;
}

/**
 * Auto-dispatch: gives free ambulances to waiting bookings without a click.
 * Each pass takes the `requested` bookings critical first, then oldest, and
 * runs the normal assign for each (same row locks, ALS/BLS rules, history
 * and SMS), stopping at the first "no ambulance free". It runs when a trip
 * frees an ambulance (kick) and on a timer as a safety net.
 *
 * Correctness never depends on running once: assign locks the booking and
 * the ambulances, so overlapping passes cannot double-assign. The advisory
 * lock only avoids wasted work when several API processes sweep together.
 */
export function createDispatcher(pool: Pool, options: DispatcherOptions): Dispatcher {
  const log = options.log ?? console;
  const deps = { eta: options.eta, events: options.events };
  let running: Promise<void> | null = null;
  let again = false;
  let timer: NodeJS.Timeout | null = null;

  async function runOnce(): Promise<number> {
    const client = await pool.connect();
    let assigned = 0;
    try {
      const { rows } = await client.query<{ locked: boolean }>(
        'SELECT pg_try_advisory_lock(hashtext($1)) AS locked',
        [DISPATCH_LOCK_KEY],
      );
      if (!rows[0]?.locked) return 0; // another process is dispatching right now
      try {
        const ids = await findWaitingBookingIds(client, {
          limit: BATCH,
          graceSeconds: options.graceSeconds ?? 10,
        });
        for (const id of ids) {
          try {
            const res = await assignBooking(pool, id, deps);
            assigned += 1;
            const { ambulance } = res.assignment;
            log.log(
              `[dispatch] auto-assigned ${ambulance.vehicleNumber} (${ambulance.type}) to ` +
                `booking ${id} (${res.priority}): ${res.assignment.selectionReason}`,
            );
          } catch (err) {
            if (!(err instanceof AppError)) throw err;
            // Nothing free of either type: later bookings cannot get one either.
            if (err.code === 'NO_AMBULANCE_AVAILABLE') break;
            // Assigned or cancelled meanwhile, or the unit was just taken: move on.
            if (err.code === 'INVALID_TRANSITION' || err.code === 'AMBULANCE_ALREADY_ASSIGNED') {
              continue;
            }
            throw err;
          }
        }
      } finally {
        await client.query('SELECT pg_advisory_unlock(hashtext($1))', [DISPATCH_LOCK_KEY]);
      }
    } finally {
      client.release();
    }
    return assigned;
  }

  function kick(): void {
    if (running) {
      again = true;
      return;
    }
    running = (async () => {
      do {
        again = false;
        try {
          await runOnce();
        } catch (err) {
          log.error('[dispatch] run failed:', err instanceof Error ? err.message : err);
        }
      } while (again);
    })().finally(() => {
      running = null;
    });
  }

  return {
    kick,
    runOnce,
    idle: async () => {
      while (running) await running;
    },
    start() {
      if (options.intervalMs > 0 && !timer) {
        timer = setInterval(kick, options.intervalMs);
        timer.unref();
        kick(); // catch anything left waiting while the API was down
      }
    },
    async stop() {
      if (timer) clearInterval(timer);
      timer = null;
      while (running) await running;
    },
  };
}
