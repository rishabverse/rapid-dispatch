/**
 * Notification worker: a separate process that consumes the SQS queue and
 * "sends" each patient SMS by logging it (scoping doc 8.2). It needs only
 * the queue settings, not the database.
 */
import { loadQueueConfig } from './config/index.js';
import { createNotificationHandler } from './events/notificationHandler.js';
import { SqsConsumer, createSqsClient } from './events/sqs.js';

const config = loadQueueConfig();
if (config.driver !== 'sqs') {
  console.error(
    '[worker] QUEUE_DRIVER must be "sqs" to run the worker. With "memory" the API ' +
      'logs the SMS itself and no worker is needed.',
  );
  process.exit(1);
}

if (config.consumeInApi) {
  console.warn(
    '[worker] SQS_CONSUMER_IN_API=true: the API consumes this queue too. Both work ' +
      '(SQS hands each message to one of them), but one consumer is enough.',
  );
}

const client = createSqsClient({ ...config, role: 'consumer' });
const consumer = new SqsConsumer(client, config.queueUrl);
consumer.start(createNotificationHandler());
console.log(`[worker] consuming ${config.queueUrl}`);

/** Finish the message in hand, then exit. */
function shutdown(signal: string): void {
  console.log(`[worker] ${signal} received, shutting down`);
  consumer
    .stop()
    .then(() => client.destroy())
    .finally(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.once('SIGTERM', () => shutdown('SIGTERM'));
process.once('SIGINT', () => shutdown('SIGINT'));
