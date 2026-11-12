// The server the browser tests run against (`npm run test:e2e` starts it):
// a throw-away PostgreSQL with the base data and the fictional test bookings,
// a production build of the site, and `next start`.
//
// Nothing here touches the local development database: it uses its own port,
// its own data folder (deleted when the server stops) and its own build folder.
//
//   E2E_PORT        web port (default 3210)
//   E2E_DB_PORT     PostgreSQL port (default 54343)
//   E2E_SKIP_BUILD  set to 1 to reuse the last build in .next-e2e
import './lib/env';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import postgres from 'postgres';
import { ensureDatabase, startLocalPostgres, superuserUrl } from './lib/local-pg';
import { applyMigrations } from './lib/migrations';
import { runNext } from './lib/run-next';

const WEB_PORT = Number(process.env.E2E_PORT ?? 3210);
const DB_PORT = Number(process.env.E2E_DB_PORT ?? 54343);
const DB_DIR = process.env.E2E_DB_DIR ?? '.local/e2e-pgdata';
const DB_NAME = 'siri_e2e';
const DIST_DIR = process.env.E2E_DIST_DIR ?? '.next-e2e';
export const E2E_ADMIN_FILE = '.local/e2e-admin.txt';

const log = (message: string) => console.log(`[e2e] ${message}`);

async function main() {
  // A previous run that was killed can leave its data folder behind.
  rmSync(resolve(DB_DIR), { recursive: true, force: true });
  rmSync(resolve(E2E_ADMIN_FILE), { force: true });

  log('Starting a throw-away PostgreSQL…');
  const pg = await startLocalPostgres({ dataDir: DB_DIR, port: DB_PORT, persistent: false });
  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    await pg.stop().catch(() => {});
    rmSync(resolve(DB_DIR), { recursive: true, force: true });
  };

  try {
    await ensureDatabase(DB_PORT, DB_NAME);
    const databaseUrl = superuserUrl(DB_PORT, DB_NAME);
    const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
    try {
      await applyMigrations(sql, () => {});
      const { seedBaseData } = await import('../db/seed/seed');
      await seedBaseData(sql);
      const { seedDemoData } = await import('../db/seed/seed-demo');
      await seedDemoData(sql);
      const { ensureDevAdmin } = await import('./lib/dev-admin');
      await ensureDevAdmin(sql, { file: E2E_ADMIN_FILE });
    } finally {
      await sql.end();
    }
    log('Database ready: base data, fictional test bookings and a test sign-in.');

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: 'production',
      NEXT_DIST_DIR: DIST_DIR,
      NEXT_TELEMETRY_DISABLED: '1',
      // Inlined at build time, so it is set for the build as well as the run.
      NEXT_PUBLIC_SITE_URL: `http://localhost:${WEB_PORT}`,
      DATABASE_URL: databaseUrl,
      SESSION_SECRET: 'e2e-only-session-secret-0123456789-abcdefghijklmnopqrstuvwxyz',
      IP_HASH_SALT: 'e2e-only-ip-hash-salt-0123456789',
      // No mail server in tests: notices are recorded as "not configured".
      SMTP_HOST: '',
      SMTP_USER: '',
      SMTP_PASSWORD: '',
    };

    const hasBuild = existsSync(resolve(DIST_DIR, 'BUILD_ID'));
    if (process.env.E2E_SKIP_BUILD === '1' && hasBuild) {
      log(`Reusing the build in ${DIST_DIR}.`);
    } else {
      log('Building the site (production)…');
      const built = await runNext(['build'], env);
      if (built !== 0) throw new Error('The production build failed.');
    }

    process.on('SIGINT', () => void stop());
    process.on('SIGTERM', () => void stop());
    log(`Starting the site on http://localhost:${WEB_PORT}`);
    const code = await runNext(['start', '-p', String(WEB_PORT)], env);
    await stop();
    process.exit(code);
  } catch (error) {
    await stop();
    throw error;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
