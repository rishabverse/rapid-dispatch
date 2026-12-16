import {
  DeleteMessageCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  SQSClient,
  type Message,
} from '@aws-sdk/client-sqs';
import { z } from 'zod';
import { NOTIFICATION_EVENT_TYPES, type DomainEvent } from '../domain/notifications.js';
import { AMBULANCE_TYPES, BOOKING_PRIORITIES } from '../types/enums.js';
import type { EventConsumer, EventHandler, EventPublisher } from './queue.js';

/** The slice of SQSClient used here, so tests can pass a fake. */
export interface SqsLike {
  send: SQSClient['send'];
}

/**
 * An SQS client for real AWS, or for LocalStack when `endpoint` is set. With
 * LocalStack and no credentials in the environment, any key works ("test").
 *
 * `role` sets the timeouts. The API publishes inside a dispatcher's request,
 * so it gives up fast (2 tries, 3 s) rather than stall the response; the
 * worker's long poll holds a request open for 20 s.
 */
export function createSqsClient(options: {
  region: string;
  endpoint?: string | undefined;
  role: 'publisher' | 'consumer';
}): SQSClient {
  const useDummyKeys = options.endpoint && !process.env.AWS_ACCESS_KEY_ID;
  const publisher = options.role === 'publisher';
  return new SQSClient({
    region: options.region,
    endpoint: options.endpoint,
    maxAttempts: publisher ? 2 : 3,
    requestHandler: {
      connectionTimeout: publisher ? 1_000 : 5_000,
      requestTimeout: publisher ? 3_000 : 30_000,
    },
    ...(useDummyKeys && { credentials: { accessKeyId: 'test', secretAccessKey: 'test' } }),
  });
}

export class SqsPublisher implements EventPublisher {
  constructor(
    private readonly sqs: SqsLike,
    private readonly queueUrl: string,
  ) {}

  async publish(event: DomainEvent): Promise<void> {
    await this.sqs.send(
      new SendMessageCommand({
        QueueUrl: this.queueUrl,
        MessageBody: JSON.stringify(event),
        MessageAttributes: { eventType: { DataType: 'String', StringValue: event.type } },
      }),
    );
  }
}

/** Shape check on what comes off the queue: anything else is not ours to handle. */
const DomainEventSchema: z.ZodType<DomainEvent> = z.object({
  eventId: z.string().min(1),
  type: z.enum(NOTIFICATION_EVENT_TYPES),
  version: z.literal(1),
  occurredAt: z.string(),
  payload: z.object({
    bookingId: z.string(),
    patientName: z.string(),
    phone: z.string(),
    priority: z.enum(BOOKING_PRIORITIES),
    ambulance: z.object({ vehicleNumber: z.string(), type: z.enum(AMBULANCE_TYPES) }).nullable(),
    hospital: z.object({ name: z.string() }),
    etaMinutes: z.number().nullable(),
  }),
});

/**
 * Long-polls the queue (WaitTimeSeconds=20) and hands each event to the
 * handler. A message is deleted only after the handler succeeds. If the
 * handler throws, or the body is not a valid event, the message is left
 * alone: it reappears after the visibility timeout, and after 3 receives the
 * queue's redrive policy moves it to the dead-letter queue.
 */
export class SqsConsumer implements EventConsumer {
  private running = false;
  private loop: Promise<void> | null = null;
  private abort: AbortController | null = null;

  constructor(
    private readonly sqs: SqsLike,
    private readonly queueUrl: string,
    private readonly options: {
      waitTimeSeconds?: number;
      /** Pause after a failed receive (queue unreachable), ms. */
      retryDelayMs?: number;
      log?: Pick<Console, 'log' | 'error'>;
      /** Log prefix: "worker" in the worker process, "api" when the API consumes. */
      label?: string;
    } = {},
  ) {}

  start(handler: EventHandler): void {
    if (this.running) throw new Error('SqsConsumer already started');
    this.running = true;
    this.loop = this.run(handler);
  }

  async stop(): Promise<void> {
    this.running = false;
    this.abort?.abort();
    await this.loop;
  }

  private get log() {
    return this.options.log ?? console;
  }

  private get tag() {
    return `[${this.options.label ?? 'worker'}]`;
  }

  private async run(handler: EventHandler): Promise<void> {
    while (this.running) {
      let messages: Message[];
      try {
        this.abort = new AbortController();
        const res = await this.sqs.send(
          new ReceiveMessageCommand({
            QueueUrl: this.queueUrl,
            MaxNumberOfMessages: 10,
            WaitTimeSeconds: this.options.waitTimeSeconds ?? 20,
            MessageSystemAttributeNames: ['ApproximateReceiveCount'],
          }),
          { abortSignal: this.abort.signal },
        );
        messages = res.Messages ?? [];
      } catch (err) {
        if (!this.running) break; // stop() aborted the long poll
        this.log.error(`${this.tag} receive failed, retrying:`, errorText(err));
        await sleep(this.options.retryDelayMs ?? 5_000);
        continue;
      }
      // Finish the batch even if stop() was called meanwhile: these are in hand.
      for (const message of messages) await this.handle(handler, message);
    }
  }

  private async handle(handler: EventHandler, message: Message): Promise<void> {
    const receives = message.Attributes?.ApproximateReceiveCount ?? '?';
    let event: DomainEvent;
    try {
      event = DomainEventSchema.parse(JSON.parse(message.Body ?? ''));
    } catch {
      this.log.error(
        `${this.tag} message ${message.MessageId} is not a valid event (receive ${receives}); ` +
          'leaving it for the dead-letter queue',
      );
      return;
    }
    try {
      await handler(event);
    } catch (err) {
      this.log.error(
        `${this.tag} ${event.type} ${event.eventId} failed (receive ${receives}), will retry:`,
        errorText(err),
      );
      return;
    }
    try {
      await this.sqs.send(
        new DeleteMessageCommand({ QueueUrl: this.queueUrl, ReceiptHandle: message.ReceiptHandle }),
      );
    } catch (err) {
      // Handled but not deleted: SQS will deliver it again and the
      // handler's de-duplication skips it.
      this.log.error(`${this.tag} could not delete ${event.eventId}:`, errorText(err));
    }
  }
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
