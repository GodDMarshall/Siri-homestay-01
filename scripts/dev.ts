// One command for local development: `npm run dev`.
// Starts the local PostgreSQL (unless DATABASE_URL is set), creates or updates
// the tables, adds the base data and a dashboard login, then runs `next dev`.
//   npm run dev               # http://localhost:3000
//   npm run dev -- -p 3005    # another port
import './lib/env';
import { startLocalStack } from './lib/local-stack';
import { runNext } from './lib/run-next';

async function main() {
  const stack = await startLocalStack((message) => console.log(`[dev] ${message}`));
  const code = await runNext(['dev', ...process.argv.slice(2)], {
    ...process.env,
    ...stack.env,
  }).finally(() => stack.stop());
  process.exit(code);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
