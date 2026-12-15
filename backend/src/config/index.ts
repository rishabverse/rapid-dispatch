import './envFile.js';
import { z } from 'zod';

const EnvSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/, error: 'must be a postgres:// URL' }),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  WEB_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  ETA_AVG_SPEED_KMH: z.coerce.number().positive().default(25),
  ETA_ROAD_FACTOR: z.coerce.number().positive().default(1.4),
});

export interface Config {
  databaseUrl: string;
  port: number;
  /** Allowed CORS origin(s); comma-separated in WEB_ORIGIN. */
  webOrigins: string[];
  eta: { avgSpeedKmh: number; roadFactor: number };
}

/**
 * Parses and validates the environment once at startup. A bad or missing
 * value stops the process with a message naming the variable.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((i) => `  ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(
      `Invalid environment configuration:\n${problems}\n(Copy .env.example to .env for local runs.)`,
    );
  }
  const e = parsed.data;
  return {
    databaseUrl: e.DATABASE_URL,
    port: e.PORT,
    webOrigins: e.WEB_ORIGIN.split(',').map((o) => o.trim()),
    eta: { avgSpeedKmh: e.ETA_AVG_SPEED_KMH, roadFactor: e.ETA_ROAD_FACTOR },
  };
}
