import {
  DeleteMessageCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  type Message,
} from '@aws-sdk/client-sqs';
import { describe, expect, it, vi } from 'vitest';
import type { DomainEvent } from '../../src/domain/notifications.js';
import { SqsConsumer, SqsPublisher, type SqsLike } from '../../src/events/sqs.js';

const QUEUE = 'http://localstack:4566/000000000000/rapiddispatch-notifications';

const event: DomainEvent = {
  eventId: 'booking.assigned:b1',
  type: 'booking.assigned',
  version: 1,
  occurredAt: '2026-12-15T10:21:04.000Z',
  payload: {
    bookingId: 'b1',
    patientName: 'Ravi Kumar',
    phone: '+919876543210',
    priority: 'critical',
    ambulance: { vehicleNumber: 'TS09EA1001', type: 'ALS' },
    hospital: { name: 'CityCare Hospital' },
    etaMinutes: 7,
  },
};

const message = (id: string, body: unknown): Message => ({
  MessageId: id,
  ReceiptHandle: `rh-${id}`,
  Body: typeof body === 'string' ? body : JSON.stringify(body),
  Attributes: { ApproximateReceiveCount: '1' },
});

/**
 * A fake SQS: each receive returns the next scripted batch (or throws it if
 * it is an Error); once the script is used up, a receive waits until aborted,
 * like an empty long poll. Every command is recorded.
 */
function fakeSqs(batches: (Message[] | Error)[]) {
  const commands: unknown[] = [];
  const send = vi.fn(async (command: unknown, options?: { abortSignal?: AbortSignal }) => {
    commands.push(command);
    if (command instanceof ReceiveMessageCommand) {
      const next = batches.shift();
      if (next instanceof Error) throw next;
      if (next) return { Messages: next };
      return new Promise((_, reject) =>
        options?.abortSignal?.addEventListener('abort', () => reject(new Error('aborted'))),
      );
    }
    return {};
  });
  const deleted = () =>
    commands
      .filter((c): c is DeleteMessageCommand => c instanceof DeleteMessageCommand)
      .map((c) => c.input.ReceiptHandle);
  return { sqs: { send } as unknown as SqsLike, commands, deleted };
}

const quietLog = () => ({ log: vi.fn(), error: vi.fn() });

describe('SqsPublisher', () => {
  it('sends the event as JSON with its type as a message attribute', async () => {
    const { sqs, commands } = fakeSqs([]);
    await new SqsPublisher(sqs, QUEUE).publish(event);
    const [command] = commands as SendMessageCommand[];
    expect(command).toBeInstanceOf(SendMessageCommand);
    expect(command!.input).toEqual({
      QueueUrl: QUEUE,
      MessageBody: JSON.stringify(event),
      MessageAttributes: { eventType: { DataType: 'String', StringValue: 'booking.assigned' } },
    });
  });
});

describe('SqsConsumer', () => {
  it('long-polls, and deletes only the messages the handler finished', async () => {
    const { sqs, commands, deleted } = fakeSqs([
      [
        message('ok', event),
        message('bad-json', 'not json'),
        message('bad-shape', { ...event, type: 'booking.cancelled' }),
        message('fails', { ...event, eventId: 'booking.completed:b1', type: 'booking.completed' }),
      ],
    ]);
    const log = quietLog();
    const handled: string[] = [];
    const consumer = new SqsConsumer(sqs, QUEUE, { log });
    consumer.start(async (e) => {
      if (e.type === 'booking.completed') throw new Error('sms gateway down');
      handled.push(e.eventId);
    });
    await vi.waitFor(() => expect(commands.length).toBeGreaterThanOrEqual(3));
    await consumer.stop();

    const receive = commands[0] as ReceiveMessageCommand;
    expect(receive.input).toMatchObject({ QueueUrl: QUEUE, WaitTimeSeconds: 20 });
    expect(handled).toEqual(['booking.assigned:b1']);
    expect(deleted()).toEqual(['rh-ok']);
    expect(log.error.mock.calls.map(([line]) => line)).toEqual([
      '[worker] message bad-json is not a valid event (receive 1); leaving it for the dead-letter queue',
      '[worker] message bad-shape is not a valid event (receive 1); leaving it for the dead-letter queue',
      '[worker] booking.completed booking.completed:b1 failed (receive 1), will retry:',
    ]);
  });

  it('keeps polling after the queue is unreachable', async () => {
    const { sqs, deleted } = fakeSqs([new Error('connect ECONNREFUSED'), [message('ok', event)]]);
    const log = quietLog();
    const handler = vi.fn(async () => {});
    const consumer = new SqsConsumer(sqs, QUEUE, { log, retryDelayMs: 0 });
    consumer.start(handler);
    await vi.waitFor(() => expect(deleted()).toEqual(['rh-ok']));
    await consumer.stop();
    expect(handler).toHaveBeenCalledExactlyOnceWith(event);
    expect(log.error).toHaveBeenCalledWith(
      '[worker] receive failed, retrying:',
      'connect ECONNREFUSED',
    );
  });

  it('stop() ends a long poll in progress', async () => {
    const { sqs } = fakeSqs([]);
    const consumer = new SqsConsumer(sqs, QUEUE, { log: quietLog() });
    consumer.start(async () => {});
    await new Promise((r) => setTimeout(r, 10));
    await expect(consumer.stop()).resolves.toBeUndefined();
  });
});
