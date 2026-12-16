import type { QueueConfig } from '../config/index.js';
import { InMemoryQueue } from './memoryQueue.js';
import { createNotificationHandler } from './notificationHandler.js';
import type { EventPublisher } from './queue.js';
import { SqsConsumer, SqsPublisher, createSqsClient } from './sqs.js';

/**
 * The API's side of the queue. With QUEUE_DRIVER=memory there is no separate
 * worker, so the API consumes its own events and logs the SMS itself; with
 * sqs it only publishes and the worker process does the rest.
 */
export function createApiPublisher(config: QueueConfig): {
  events: EventPublisher;
  description: string;
  close: () => Promise<void>;
} {
  if (config.driver === 'memory') {
    const queue = new InMemoryQueue();
    queue.start(createNotificationHandler());
    return {
      events: queue,
      description: 'in-memory (SMS logged by the API)',
      close: () => queue.stop(),
    };
  }
  const client = createSqsClient({ ...config, role: 'publisher' });
  return {
    events: new SqsPublisher(client, config.queueUrl),
    description: `SQS ${config.queueUrl}`,
    close: async () => client.destroy(),
  };
}

/**
 * With QUEUE_DRIVER=sqs and SQS_CONSUMER_IN_API=true, the API also runs the
 * consumer that worker.ts runs (same SqsConsumer, same handler), for hosts
 * with no background workers. Its own client: the long poll needs the
 * consumer timeouts, not the publisher's 3 s. Returns null when the worker
 * (or the in-memory queue) does the consuming instead.
 */
export function startApiConsumer(
  config: QueueConfig,
  options: { waitTimeSeconds?: number; log?: (line: string) => void } = {},
): { description: string; close: () => Promise<void> } | null {
  if (config.driver !== 'sqs' || !config.consumeInApi) return null;
  const client = createSqsClient({ ...config, role: 'consumer' });
  const consumer = new SqsConsumer(client, config.queueUrl, {
    label: 'api',
    ...(options.waitTimeSeconds !== undefined && { waitTimeSeconds: options.waitTimeSeconds }),
  });
  consumer.start(createNotificationHandler(options.log ? { log: options.log } : {}));
  return {
    description: `consuming ${config.queueUrl} in the API (no separate worker)`,
    // Finish the batch in hand, then drop the connection.
    close: () => consumer.stop().then(() => client.destroy()),
  };
}
