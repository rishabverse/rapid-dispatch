import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

// Load the repo-root .env for host runs. Same relative depth from src/ and dist/.
// Real environment variables (e.g. from Docker Compose) always win over the file.
dotenv.config({ path: fileURLToPath(new URL('../../../../.env', import.meta.url)) });

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing env var ${name}. Copy .env.example to .env or set it explicitly.`);
  }
  return value;
}

export const config = {
  databaseUrl: required('DATABASE_URL'),
} as const;
