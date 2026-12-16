import './envFile.js';
import { z } from 'zod';

const EnvSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/, error: 'must be a postgres:// URL' }),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  WEB_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  ETA_AVG_SPEED_KMH: z.coerce.number().positive().default(25),
  ETA_ROAD_FACTOR: z.coerce.number().positive().default(1.4),
  AUTO_DISPATCH_INTERVAL_MS: z.coerce.number().int().min(0).default(15_000),
});

const QueueEnvSchema = z
  .object({
    QUEUE_DRIVER: z.enum(['memory', 'sqs']).default('memory'),
    AWS_REGION: z.string().min(1).default('ap-south-1'),
    SQS_ENDPOINT: z.url().optional(),
    SQS_QUEUE_URL: z.url().optional(),
    // "true": the API also consumes the queue (no separate worker process),
    // for hosts with no background workers, such as Render's free plan.
    SQS_CONSUMER_IN_API: z
      .enum(['true', 'false'], { error: 'must be "true" or "false"' })
      .default('false')
      .transform((v) => v === 'true'),
  })
  .refine((e) => e.QUEUE_DRIVER !== 'sqs' || e.SQS_QUEUE_URL, {
    path: ['SQS_QUEUE_URL'],
    error: 'is required when QUEUE_DRIVER=sqs',
  });

export type QueueConfig =
  | { driver: 'memory' }
  | {
      driver: 'sqs';
      region: string;
      /** LocalStack (http://localstack:4566); unset means real AWS. */
      endpoint: string | undefined;
      queueUrl: string;
      /** The API runs the consumer itself instead of a separate worker. */
      consumeInApi: boolean;
    };

export interface Config {
  databaseUrl: string;
  port: number;
  /** Allowed CORS origin(s); comma-separated in WEB_ORIGIN. */
  webOrigins: string[];
  eta: { avgSpeedKmh: number; roadFactor: number };
  /** Auto-dispatch sweep period in ms; 0 turns auto-dispatch off. */
  autoDispatchIntervalMs: number;
  queue: QueueConfig;
}

function parseEnv<T>(schema: z.ZodType<T>, env: NodeJS.ProcessEnv): T {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((i) => `  ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(
      `Invalid environment configuration:\n${problems}\n(Copy .env.example to .env for local runs.)`,
    );
  }
  return parsed.data;
}

/**
 * Queue settings alone: the worker needs these and nothing else (no
 * database). QUEUE_DRIVER=memory (the default) keeps everything in-process.
 */
export function loadQueueConfig(env: NodeJS.ProcessEnv = process.env): QueueConfig {
  const e = parseEnv(QueueEnvSchema, env);
  return e.QUEUE_DRIVER === 'memory'
    ? { driver: 'memory' }
    : {
        driver: 'sqs',
        region: e.AWS_REGION,
        endpoint: e.SQS_ENDPOINT,
        queueUrl: e.SQS_QUEUE_URL!,
        consumeInApi: e.SQS_CONSUMER_IN_API,
      };
}

/**
 * Parses and validates the environment once at startup. A bad or missing
 * value stops the process with a message naming the variable.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const e = parseEnv(EnvSchema, env);
  return {
    databaseUrl: e.DATABASE_URL,
    port: e.PORT,
    webOrigins: e.WEB_ORIGIN.split(',').map((o) => o.trim()),
    eta: { avgSpeedKmh: e.ETA_AVG_SPEED_KMH, roadFactor: e.ETA_ROAD_FACTOR },
    autoDispatchIntervalMs: e.AUTO_DISPATCH_INTERVAL_MS,
    queue: loadQueueConfig(env),
  };
}
