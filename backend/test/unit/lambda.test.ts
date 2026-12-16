import type { SQSEvent, SQSRecord } from 'aws-lambda';
import { describe, expect, it, vi } from 'vitest';
import type { DomainEvent } from '../../src/domain/notifications.js';
import { createNotificationHandler } from '../../src/events/notificationHandler.js';
import { createSqsLambdaHandler } from '../../src/lambda/notifications.js';

const event = (id: string): DomainEvent => ({
  eventId: `booking.completed:${id}`,
  type: 'booking.completed',
  version: 1,
  occurredAt: '2026-12-16T09:30:00.000Z',
  payload: {
    bookingId: id,
    patientName: 'Ravi Kumar',
    phone: '+919876543210',
    priority: 'normal',
    ambulance: { vehicleNumber: 'TS09EA1001', type: 'BLS' },
    hospital: { name: 'CityCare Hospital' },
    etaMinutes: null,
  },
});

const record = (messageId: string, body: string): SQSRecord =>
  ({
    messageId,
    body,
    attributes: { ApproximateReceiveCount: '1' },
  }) as unknown as SQSRecord;

const batch = (...records: SQSRecord[]): SQSEvent => ({ Records: records });

describe('SQS-triggered Lambda handler', () => {
  it('logs the SMS for every valid message and reports no failures', async () => {
    const lines: string[] = [];
    const handler = createSqsLambdaHandler(
      createNotificationHandler({ log: (l) => lines.push(l) }),
    );

    const res = await handler(
      batch(record('m1', JSON.stringify(event('b1'))), record('m2', JSON.stringify(event('b2')))),
    );

    expect(res).toEqual({ batchItemFailures: [] });
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^\[SMS\] to=\+91 98XXXXX210 event=booking\.completed booking=b1 /);
  });

  it('reports only the bad messages, so the rest of the batch is not retried', async () => {
    const error = { error: vi.fn() };
    const lines: string[] = [];
    const handler = createSqsLambdaHandler(
      createNotificationHandler({ log: (l) => lines.push(l) }),
      error,
    );

    const res = await handler(
      batch(
        record('bad-json', 'not an event'),
        record('ok', JSON.stringify(event('b1'))),
        record('bad-shape', JSON.stringify({ type: 'booking.assigned' })),
      ),
    );

    expect(res.batchItemFailures).toEqual([
      { itemIdentifier: 'bad-json' },
      { itemIdentifier: 'bad-shape' },
    ]);
    expect(lines).toHaveLength(1);
    expect(error.error).toHaveBeenCalledWith(
      '[lambda] message bad-json is not a valid event (receive 1); leaving it for the dead-letter queue',
    );
  });

  it('reports a message whose handler throws, for SQS to retry', async () => {
    const error = { error: vi.fn() };
    const handler = createSqsLambdaHandler(async (e) => {
      if (e.payload.bookingId === 'b2') throw new Error('SMS provider down');
    }, error);

    const res = await handler(
      batch(record('m1', JSON.stringify(event('b1'))), record('m2', JSON.stringify(event('b2')))),
    );

    expect(res.batchItemFailures).toEqual([{ itemIdentifier: 'm2' }]);
    expect(error.error).toHaveBeenCalledWith(
      '[lambda] booking.completed booking.completed:b2 failed (receive 1), will retry:',
      'SMS provider down',
    );
  });

  it('skips a redelivered event within the same warm instance', async () => {
    const lines: string[] = [];
    const handler = createSqsLambdaHandler(
      createNotificationHandler({ log: (l) => lines.push(l) }),
    );
    const body = JSON.stringify(event('b1'));

    await handler(batch(record('m1', body)));
    const res = await handler(batch(record('m1-again', body)));

    expect(res.batchItemFailures).toEqual([]);
    expect(lines[1]).toBe(
      '[SMS] skipped duplicate event=booking.completed id=booking.completed:b1',
    );
  });
});
