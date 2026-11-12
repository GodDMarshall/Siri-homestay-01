import 'server-only';
import postgres from 'postgres';
import { databaseUrl } from './env';

// One connection pool per server process. Next.js reloads modules in
// development, so the pool is kept on globalThis to avoid leaking connections.
// All tables live in the `app` schema; queries name it explicitly.

type Sql = postgres.Sql;
const globalForDb = globalThis as unknown as { __siriSql?: Sql };

export function db(): Sql {
  if (!globalForDb.__siriSql) {
    globalForDb.__siriSql = postgres(databaseUrl(), {
      max: Number(process.env.DATABASE_POOL_MAX || 5),
      idle_timeout: 20,
      connect_timeout: 10,
      onnotice: () => {},
      // DATE columns stay 'YYYY-MM-DD' strings: stays are calendar dates in the
      // property's time zone, never JavaScript Date objects.
      types: {
        date: {
          to: 1082,
          from: [1082],
          serialize: (value: string) => value,
          parse: (value: string) => value,
        },
      },
    });
  }
  return globalForDb.__siriSql;
}

export type { Sql };
