// Runs the production build on this computer: `npm run build`, then
// `npm run start:local`. Uses the same local PostgreSQL as `npm run dev`.
import './lib/env';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { startLocalStack } from './lib/local-stack';
import { runNext } from './lib/run-next';

async function main() {
  const distDir = process.env.NEXT_DIST_DIR || '.next';
  if (!existsSync(resolve(distDir, 'BUILD_ID'))) {
    throw new Error('No production build found. Run `npm run build` first.');
  }
  const stack = await startLocalStack((message) => console.log(`[start] ${message}`));
  const code = await runNext(['start', ...process.argv.slice(2)], {
    ...process.env,
    ...stack.env,
    NODE_ENV: 'production',
  }).finally(() => stack.stop());
  process.exit(code);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
