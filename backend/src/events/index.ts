import type { QueueConfig } from '../config/index.js';
import { InMemoryQueue } from './memoryQueue.js';
import { createNotificationHandler } from './notificationHandler.js';
import type { EventPublisher } from './queue.js';
import { SqsPublisher, createSqsClient } from './sqs.js';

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
