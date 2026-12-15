import { smsLogLine } from '../domain/notifications.js';
import type { EventHandler } from './queue.js';

/**
 * The patient-SMS consumer. "Sending" is a log line (real SMS delivery is out
 * of scope). SQS delivers at least once, so an event already handled is
 * skipped: the processed ids are kept in memory for the prototype; a
 * processed_events table is the production path (scoping doc 8.2).
 */
export function createNotificationHandler(
  options: { log?: (line: string) => void; maxRemembered?: number } = {},
): EventHandler & { processed: ReadonlySet<string> } {
  const log = options.log ?? ((line) => console.log(line));
  const maxRemembered = options.maxRemembered ?? 10_000;
  const processed = new Set<string>();

  const handler = async (event: Parameters<EventHandler>[0]) => {
    if (processed.has(event.eventId)) {
      log(`[SMS] skipped duplicate event=${event.type} id=${event.eventId}`);
      return;
    }
    log(smsLogLine(event));
    processed.add(event.eventId);
    // Bounded memory: forget the oldest ids (a Set iterates in insertion order).
    if (processed.size > maxRemembered) {
      processed.delete(processed.values().next().value!);
    }
  };
  return Object.assign(handler, { processed });
}
