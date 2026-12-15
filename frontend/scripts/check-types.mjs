// Keeps src/types/ an exact copy of the backend's API contract.
//
// The repo deliberately has no shared package (backend/ and frontend/ deploy
// on their own), so the contract is copied. This script is the guard:
//   npm run types:check   fails if a copy has drifted (run before committing)
//   npm run types:sync    rewrites the copies from backend/src/types
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, '..', 'backend', 'src', 'types');
const target = join(root, 'src', 'types');
const FILES = ['enums.ts', 'api.ts', 'areas.ts'];
const HEADER =
  '// Copied from backend/src/types by `npm run types:sync`. Do not edit here:\n' +
  '// change the backend file, then sync. `npm run types:check` guards drift.\n\n';

const write = process.argv.includes('--write');
let drifted = 0;

for (const file of FILES) {
  const expected = HEADER + readFileSync(join(source, file), 'utf8');
  const path = join(target, file);
  let actual = null;
  try {
    actual = readFileSync(path, 'utf8');
  } catch {
    // missing copy: treated as drift
  }
  if (actual === expected) continue;
  if (write) {
    writeFileSync(path, expected);
    console.log(`synced src/types/${file}`);
  } else {
    console.error(`src/types/${file} differs from backend/src/types/${file}`);
    drifted++;
  }
}

if (drifted > 0) {
  console.error('Run `npm run types:sync` to update the copies.');
  process.exit(1);
}
if (!write) console.log('src/types matches backend/src/types');
