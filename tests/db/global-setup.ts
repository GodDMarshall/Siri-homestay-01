// Starts a throw-away PostgreSQL, applies every migration and the base data.
// Runs once per `vitest --project db` run.
import { rmSync } from 'node:fs';
import postgres from 'postgres';
import { seedBaseData } from '../../db/seed/seed';
import { ensureDatabase, startLocalPostgres } from '../../scripts/lib/local-pg';
import { applyMigrations } from '../../scripts/lib/migrations';
import { TEST_DATABASE_URL, TEST_DB_DIR, TEST_DB_NAME, TEST_DB_PORT } from './config';

/**
 * embedded-postgres registers async-exit-hook, which ends the process with
 * process.exit(0) on 'beforeExit'. Vitest reports failed tests only through
 * process.exitCode, so that explicit 0 would turn a failed run into a passing
 * one. A 0 never replaces a failure code that is already set.
 */
function keepFailureExitCode(): void {
  const exit = process.exit.bind(process);
  process.exit = ((code?: number | string | null) =>
    exit(code === 0 && process.exitCode ? process.exitCode : code)) as typeof process.exit;
}

export default async function setup() {
  keepFailureExitCode();
  rmSync(TEST_DB_DIR, { recursive: true, force: true });
  const pg = await startLocalPostgres({
    dataDir: TEST_DB_DIR,
    port: TEST_DB_PORT,
    persistent: false,
  });
  await ensureDatabase(TEST_DB_PORT, TEST_DB_NAME);
  const sql = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} });
  try {
    await applyMigrations(sql);
    await seedBaseData(sql);
  } finally {
    await sql.end();
  }
  return async () => {
    await pg.stop();
    rmSync(TEST_DB_DIR, { recursive: true, force: true });
  };
}
