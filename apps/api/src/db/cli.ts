/**
 * Database CLI: `tsx src/db/cli.ts migrate|seed|setup` (or node dist/db/cli.js ...).
 */
import { config } from '../config/index.js';
import { runMigrations } from './migrate.js';
import { createPool } from './pool.js';

const command = process.argv[2];
const pool = createPool(config.databaseUrl);

async function migrate(): Promise<void> {
  const applied = await runMigrations(pool);
  console.log(
    applied.length ? `[db] applied: ${applied.join(', ')}` : '[db] schema already up to date',
  );
}

try {
  switch (command) {
    case 'migrate':
    case 'setup':
      await migrate();
      break;
    default:
      console.error('Usage: cli.ts <migrate|setup>');
      process.exitCode = 1;
  }
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
