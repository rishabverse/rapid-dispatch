import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

// Side-effect module: loads backend/.env for host runs (same relative depth
// from src/ and dist/). Real environment variables, e.g. from Docker Compose,
// always win over the file; a missing file is ignored.
dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });
