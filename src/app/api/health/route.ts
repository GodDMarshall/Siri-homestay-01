import { db } from '@/lib/db';

// Liveness check for a load balancer or an uptime monitor.
//
// The answer is always 200 with `status: 'ok'` while the site itself is
// serving: the public pages do not need the database, so a database outage is
// reported in `database` and does not make the site look down. Nothing else is
// said: no version, no host names, no error text.

// Evaluated on every request, never at build time.
export const dynamic = 'force-dynamic';

const PING_TIMEOUT_MS = 1000;

async function databaseIsUp(): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const ping = db()`select 1`;
    const timeout = new Promise<false>((resolve) => {
      timer = setTimeout(() => {
        ping.cancel();
        resolve(false);
      }, PING_TIMEOUT_MS);
    });
    return await Promise.race([ping.then(() => true), timeout]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(): Promise<Response> {
  const database = (await databaseIsUp()) ? 'up' : 'down';
  return Response.json(
    { status: 'ok', database },
    { status: 200, headers: { 'Cache-Control': 'private, no-store, max-age=0' } },
  );
}
