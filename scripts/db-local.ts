// Runs only the local PostgreSQL: `npm run db:start`. Keep it open in its own
// terminal; Ctrl-C stops it. (`npm run dev` starts the database by itself.)
import { ensureDatabase, startLocalPostgres } from './lib/local-pg';
import { LOCAL_DB_DIR, LOCAL_DB_NAME, LOCAL_DB_PORT } from './lib/local-config';

async function main() {
  const pg = await startLocalPostgres({
    dataDir: LOCAL_DB_DIR,
    port: LOCAL_DB_PORT,
    persistent: true,
  });
  await ensureDatabase(LOCAL_DB_PORT, LOCAL_DB_NAME);
  console.log(`Local PostgreSQL ready on 127.0.0.1:${LOCAL_DB_PORT}, database "${LOCAL_DB_NAME}".`);
  console.log('Next: npm run db:migrate, then npm run db:seed');

  const stop = async () => {
    console.log('\nStopping local PostgreSQL…');
    await pg.stop();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  setInterval(() => {}, 1 << 30);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
