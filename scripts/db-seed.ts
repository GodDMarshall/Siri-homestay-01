// Adds the base data to the target database (DATABASE_URL, else the local one):
// the property, its room type and five villas, the booking channels and two
// unpublished draft rates. Safe to run again: it only adds what is missing.
//   npm run db:seed
import postgres from 'postgres';
import { seedBaseData } from '../db/seed/seed';
import { targetDatabaseUrl } from './lib/local-config';

const TABLES = [
  { table: 'properties', label: 'Property' },
  { table: 'room_types', label: 'Room types' },
  { table: 'units', label: 'Villas (units)' },
  { table: 'channels', label: 'Booking channels' },
  { table: 'rate_plans', label: 'Rate plans' },
] as const;

type TableName = (typeof TABLES)[number]['table'];
type Counts = Record<TableName, number>;

async function countRows(sql: postgres.Sql): Promise<Counts> {
  const rows = await sql<Counts[]>`
    select
      (select count(*)::int from app.properties) as properties,
      (select count(*)::int from app.room_types) as room_types,
      (select count(*)::int from app.units) as units,
      (select count(*)::int from app.channels) as channels,
      (select count(*)::int from app.rate_plans) as rate_plans
  `;
  const counts = rows[0];
  if (!counts) throw new Error('Could not count the base data.');
  return counts;
}

/** Host, port and database only: the password in the URL is never printed. */
function describeTarget(url: string): string {
  const parsed = new URL(url);
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  return `"${database}" on ${parsed.hostname}:${parsed.port || '5432'}`;
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  return typeof error.code === 'string' ? error.code : undefined;
}

async function main() {
  const url = targetDatabaseUrl();
  console.log(`Seeding base data into ${describeTarget(url)}`);
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const before = await countRows(sql);
    await seedBaseData(sql);
    const after = await countRows(sql);

    let added = 0;
    for (const { table, label } of TABLES) {
      const difference = after[table] - before[table];
      added += difference;
      const change = difference > 0 ? `added ${difference}` : 'nothing to add';
      console.log(`  ${label.padEnd(18)} ${String(after[table]).padStart(3)}  (${change})`);
    }
    console.log(
      added > 0
        ? `Done: ${added} row(s) added. No guests, enquiries, reservations or blocks are created.`
        : 'Done: the base data was already in place, nothing changed.',
    );
  } catch (error) {
    const code = errorCode(error);
    // 3F000: schema does not exist. 42P01: table does not exist.
    if (code === '3F000' || code === '42P01') {
      throw new Error('The tables do not exist yet. Run "npm run db:migrate" first, then seed.');
    }
    if (code === 'ECONNREFUSED') {
      throw new Error(
        'Could not reach the database. For the local one, start it with "npm run db:start" in ' +
          'another terminal, or use "npm run dev", which starts and seeds it for you.',
      );
    }
    throw error;
  } finally {
    await sql.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
