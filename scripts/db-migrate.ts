// Applies db/migrations to the target database (DATABASE_URL, else the local one).
//   npm run db:migrate
//   npm run db:migrate -- --reset     # local database only: drop and recreate first
import postgres from 'postgres';
import { isLocalDatabaseUrl } from './lib/env';
import { targetDatabaseUrl } from './lib/local-config';
import { dropDatabase, ensureDatabase } from './lib/local-pg';
import { applyMigrations } from './lib/migrations';

async function main() {
  const url = targetDatabaseUrl();
  if (process.argv.includes('--reset')) {
    if (!isLocalDatabaseUrl(url)) {
      throw new Error('--reset is only allowed for a database on this computer.');
    }
    const parsed = new URL(url);
    const database = parsed.pathname.replace(/^\//, '');
    await dropDatabase(Number(parsed.port || 5432), database);
    await ensureDatabase(Number(parsed.port || 5432), database);
    console.log(`Recreated local database "${database}".`);
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const applied = await applyMigrations(sql, (message) => console.log(message));
    console.log(
      applied.length ? `${applied.length} migration(s) applied.` : 'Database is up to date.',
    );
  } finally {
    await sql.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
