/**
 * Patient-SMS consumer as an AWS Lambda, triggered by SQS (bonus option).
 *
 * AWS's event source mapping long-polls the queue and calls this with up to
 * 10 messages. Each body goes through the same schema and the same
 * notification handler as the worker. A message that fails is reported in
 * batchItemFailures, so only it is retried (after the visibility timeout);
 * after 3 receives the queue's redrive policy moves it to the DLQ. Messages
 * that succeed are deleted by AWS, not by this code.
 *
 * Bundled with esbuild (`npm run build:lambda`) and deployed with SAM
 * (infra/lambda/template.yaml). It needs no database and no env vars.
 */
import type { SQSBatchItemFailure, SQSBatchResponse, SQSEvent } from 'aws-lambda';
import { createNotificationHandler } from '../events/notificationHandler.js';
import type { EventHandler } from '../events/queue.js';
import { parseEventBody } from '../events/schema.js';

export function createSqsLambdaHandler(
  notify: EventHandler,
  log: Pick<Console, 'error'> = console,
): (event: SQSEvent) => Promise<SQSBatchResponse> {
  return async (event) => {
    const batchItemFailures: SQSBatchItemFailure[] = [];
    for (const record of event.Records) {
      const receives = record.attributes.ApproximateReceiveCount;
      const domainEvent = parseEventBody(record.body);
      if (!domainEvent) {
        log.error(
          `[lambda] message ${record.messageId} is not a valid event (receive ${receives}); ` +
            'leaving it for the dead-letter queue',
        );
        batchItemFailures.push({ itemIdentifier: record.messageId });
        continue;
      }
      try {
        await notify(domainEvent);
      } catch (err) {
        log.error(
          `[lambda] ${domainEvent.type} ${domainEvent.eventId} failed (receive ${receives}), will retry:`,
          err instanceof Error ? err.message : String(err),
        );
        batchItemFailures.push({ itemIdentifier: record.messageId });
      }
    }
    return { batchItemFailures };
  };
}

// Created once per Lambda instance: the duplicate check lasts while it stays warm.
export const handler = createSqsLambdaHandler(createNotificationHandler());
