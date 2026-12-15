/**
 * Database CLI: `tsx src/db/cli.ts migrate|seed|setup` (or node dist/db/cli.js ...).
 */
import { loadConfig } from '../config/index.js';
import { runMigrations } from './migrate.js';
import { createPool } from './pool.js';
import { seed } from './seed.js';

const command = process.argv[2];
const pool = createPool(loadConfig().databaseUrl);

async function migrate(): Promise<void> {
  const applied = await runMigrations(pool);
  console.log(
    applied.length ? `[db] applied: ${applied.join(', ')}` : '[db] schema already up to date',
  );
}

async function runSeed(): Promise<void> {
  const r = await seed(pool);
  console.log(`[db] seed: +${r.ambulancesInserted} ambulances, +${r.hospitalsInserted} hospitals`);
}

try {
  switch (command) {
    case 'migrate':
      await migrate();
      break;
    case 'seed':
      await runSeed();
      break;
    case 'setup':
      await migrate();
      await runSeed();
      break;
    default:
      console.error('Usage: cli.ts <migrate|seed|setup>');
      process.exitCode = 1;
  }
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
