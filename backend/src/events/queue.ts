import type { DomainEvent } from '../domain/notifications.js';

/**
 * The queue seen from each side (scoping doc 8.2, D-05). The API only
 * publishes; the worker only consumes. QUEUE_DRIVER picks the implementation:
 * `memory` (tests, a single-process dev run) or `sqs` (LocalStack in Compose).
 */
export interface EventPublisher {
  publish(event: DomainEvent): Promise<void>;
}

export type EventHandler = (event: DomainEvent) => Promise<void>;

export interface EventConsumer {
  /** Starts delivering events to `handler`. A handler that throws means "not handled": retry. */
  start(handler: EventHandler): void;
  /** Stops receiving; resolves once the message in hand (if any) is finished. */
  stop(): Promise<void>;
}

/** Publishes nothing. For apps built without a queue (e.g. the OpenAPI test). */
export const noopPublisher: EventPublisher = { publish: async () => {} };
