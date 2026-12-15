import type { DomainEvent } from '../domain/notifications.js';
import type { EventConsumer, EventHandler, EventPublisher } from './queue.js';

/**
 * Both ends of the queue in one process (QUEUE_DRIVER=memory). Events are
 * delivered on a later tick, like a real queue, so the HTTP response never
 * waits for the SMS. Tests read `published` to assert what was sent.
 *
 * Mirrors SQS's retry rule: a handler that throws gets the event again, up to
 * `maxReceives` times, after which it lands in `deadLetters`.
 */
export class InMemoryQueue implements EventPublisher, EventConsumer {
  readonly published: DomainEvent[] = [];
  readonly deadLetters: DomainEvent[] = [];
  private handler: EventHandler | null = null;
  private inFlight = new Set<Promise<void>>();

  constructor(private readonly options: { maxReceives?: number } = {}) {}

  async publish(event: DomainEvent): Promise<void> {
    // A copy, as if serialised: later changes by the caller cannot leak in.
    const copy = structuredClone(event);
    this.published.push(copy);
    if (this.handler) this.track(this.deliver(this.handler, copy));
  }

  start(handler: EventHandler): void {
    this.handler = handler;
  }

  async stop(): Promise<void> {
    this.handler = null;
    await this.drain();
  }

  /** Resolves once every delivery in progress has finished (tests). */
  async drain(): Promise<void> {
    while (this.inFlight.size > 0) await Promise.allSettled([...this.inFlight]);
  }

  private track(p: Promise<void>): void {
    this.inFlight.add(p);
    void p.finally(() => this.inFlight.delete(p));
  }

  private async deliver(handler: EventHandler, event: DomainEvent): Promise<void> {
    const max = this.options.maxReceives ?? 3;
    for (let attempt = 1; attempt <= max; attempt++) {
      await new Promise((resolve) => setImmediate(resolve));
      try {
        await handler(event);
        return;
      } catch (err) {
        console.error(
          `[queue] ${event.type} ${event.eventId} failed (attempt ${attempt}/${max}):`,
          err instanceof Error ? err.message : err,
        );
      }
    }
    this.deadLetters.push(event);
  }
}
