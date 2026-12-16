import { randomUUID } from 'node:crypto';
import {
  CreateQueueCommand,
  DeleteQueueCommand,
  GetQueueAttributesCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  type SQSClient,
} from '@aws-sdk/client-sqs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DomainEvent } from '../../src/domain/notifications.js';
import { createApiPublisher, startApiConsumer } from '../../src/events/index.js';
import { createNotificationHandler } from '../../src/events/notificationHandler.js';
import { SqsConsumer, SqsPublisher, createSqsClient } from '../../src/events/sqs.js';

/**
 * The real thing against LocalStack (started by `npm run infra:up`): each run
 * makes its own throwaway queue + DLQ (visibility 1 s, 2 receives before the
 * DLQ) so it never touches the app's queue. Skipped if LocalStack is down.
 */
const ENDPOINT = process.env.SQS_ENDPOINT ?? 'http://localhost:4566';
const reachable = await fetch(`${ENDPOINT}/_localstack/health`, {
  signal: AbortSignal.timeout(1_000),
})
  .then((r) => r.ok)
  .catch(() => false);
if (!reachable) console.warn(`[sqs.test] LocalStack not reachable at ${ENDPOINT}; skipping`);

const event: DomainEvent = {
  eventId: `booking.assigned:${randomUUID()}`,
  type: 'booking.assigned',
  version: 1,
  occurredAt: new Date().toISOString(),
  payload: {
    bookingId: randomUUID(),
    patientName: 'Ravi Kumar',
    phone: '+919876543210',
    priority: 'critical',
    ambulance: { vehicleNumber: 'TS09EA1001', type: 'ALS' },
    hospital: { name: 'CityCare Hospital' },
    etaMinutes: 7,
  },
};

describe.skipIf(!reachable)('SQS on LocalStack', () => {
  let sqs: SQSClient;
  let queueUrl: string;
  let dlqUrl: string;

  beforeAll(async () => {
    sqs = createSqsClient({ region: 'ap-south-1', endpoint: ENDPOINT, role: 'consumer' });
    const name = `rd-test-${randomUUID().slice(0, 8)}`;
    dlqUrl = (await sqs.send(new CreateQueueCommand({ QueueName: `${name}-dlq` }))).QueueUrl!;
    const dlqArn = (
      await sqs.send(
        new GetQueueAttributesCommand({ QueueUrl: dlqUrl, AttributeNames: ['QueueArn'] }),
      )
    ).Attributes!.QueueArn!;
    queueUrl = (
      await sqs.send(
        new CreateQueueCommand({
          QueueName: name,
          Attributes: {
            VisibilityTimeout: '1',
            RedrivePolicy: JSON.stringify({ deadLetterTargetArn: dlqArn, maxReceiveCount: '2' }),
          },
        }),
      )
    ).QueueUrl!;
  });

  afterAll(async () => {
    if (!sqs) return;
    await sqs.send(new DeleteQueueCommand({ QueueUrl: queueUrl }));
    await sqs.send(new DeleteQueueCommand({ QueueUrl: dlqUrl }));
    sqs.destroy();
  });

  const depth = async (url: string) => {
    const { Attributes } = await sqs.send(
      new GetQueueAttributesCommand({
        QueueUrl: url,
        AttributeNames: ['ApproximateNumberOfMessages', 'ApproximateNumberOfMessagesNotVisible'],
      }),
    );
    return (
      Number(Attributes!.ApproximateNumberOfMessages) +
      Number(Attributes!.ApproximateNumberOfMessagesNotVisible)
    );
  };

  it('publishes, consumes, logs the SMS once and deletes the message', async () => {
    const lines: string[] = [];
    const consumer = new SqsConsumer(sqs, queueUrl, { waitTimeSeconds: 1 });
    consumer.start(createNotificationHandler({ log: (l) => lines.push(l) }));
    try {
      const publisher = new SqsPublisher(sqs, queueUrl);
      await publisher.publish(event);
      await publisher.publish(event); // the same event twice: at-least-once delivery
      await vi.waitFor(() => expect(lines).toHaveLength(2), { timeout: 10_000 });
    } finally {
      await consumer.stop();
    }
    expect(lines[0]).toMatch(/^\[SMS\] to=\+91 98XXXXX210 event=booking\.assigned /);
    expect(lines[1]).toBe(`[SMS] skipped duplicate event=booking.assigned id=${event.eventId}`);
    expect(await depth(queueUrl)).toBe(0);
  });

  it('with SQS_CONSUMER_IN_API the API publishes and consumes on its own', async () => {
    expect(
      startApiConsumer({
        driver: 'sqs',
        region: 'ap-south-1',
        endpoint: ENDPOINT,
        queueUrl,
        consumeInApi: false,
      }),
    ).toBeNull(); // flag off: the worker's job

    const config = {
      driver: 'sqs',
      region: 'ap-south-1',
      endpoint: ENDPOINT,
      queueUrl,
      consumeInApi: true,
    } as const;
    const lines: string[] = [];
    const consumer = startApiConsumer(config, { waitTimeSeconds: 1, log: (l) => lines.push(l) })!;
    const api = createApiPublisher(config);
    try {
      await api.events.publish({ ...event, eventId: `booking.assigned:${randomUUID()}` });
      await vi.waitFor(() => expect(lines).toHaveLength(1), { timeout: 10_000 });
    } finally {
      await consumer.close();
      await api.close();
    }
    expect(lines[0]).toMatch(/^\[SMS\] to=\+91 98XXXXX210 event=booking\.assigned /);
    expect(await depth(queueUrl)).toBe(0);
  });

  it('moves a message that keeps failing to the dead-letter queue', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await sqs.send(new SendMessageCommand({ QueueUrl: queueUrl, MessageBody: 'not an event' }));
    const consumer = new SqsConsumer(sqs, queueUrl, { waitTimeSeconds: 1 });
    consumer.start(async () => {});
    try {
      await vi.waitFor(
        async () => {
          const { Messages } = await sqs.send(
            new ReceiveMessageCommand({ QueueUrl: dlqUrl, VisibilityTimeout: 0 }),
          );
          expect(Messages?.[0]?.Body).toBe('not an event');
        },
        { timeout: 15_000, interval: 500 },
      );
    } finally {
      await consumer.stop();
      error.mockRestore();
    }
    expect(await depth(queueUrl)).toBe(0);
  }, 20_000);
});
