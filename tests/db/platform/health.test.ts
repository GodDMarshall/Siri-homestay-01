import { createServer, type AddressInfo, type Socket } from 'node:net';
import postgres from 'postgres';
import { afterAll, describe, expect, it } from 'vitest';
import { GET, dynamic } from '@/app/api/health/route';
import { closeDb } from './helpers';

afterAll(closeDb);

describe('GET /api/health', () => {
  it('answers ok with the database up, and is never cached', async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok', database: 'up' });
    expect(response.headers.get('cache-control')).toBe('private, no-store, max-age=0');
    expect(response.headers.get('content-type')).toMatch(/^application\/json/);
    expect(dynamic).toBe('force-dynamic');
  });

  it('says nothing but the two fields: no version, no host, no secrets', async () => {
    const response = await GET();
    const text = await response.clone().text();
    expect(Object.keys((await response.json()) as object).sort()).toEqual(['database', 'status']);
    expect(text).not.toMatch(/postgres|127\.0\.0\.1|version|node|next|secret|password/i);
    expect([...response.headers.keys()].sort()).toEqual(['cache-control', 'content-type']);
  });

  it('still answers ok within about a second when the database does not respond', async () => {
    // A local port that accepts the connection and then says nothing, like a database that hangs.
    const sockets = new Set<Socket>();
    const silent = createServer((socket) => {
      sockets.add(socket);
      socket.on('error', () => {});
    });
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    const { port } = silent.address() as AddressInfo;

    const holder = globalThis as unknown as { __siriSql?: unknown };
    const real = holder.__siriSql;
    const hanging = postgres(`postgres://postgres:postgres@127.0.0.1:${port}/nowhere`, {
      max: 1,
      connect_timeout: 30,
      onnotice: () => {},
    });
    holder.__siriSql = hanging;
    try {
      const started = performance.now();
      const response = await GET();
      const elapsed = performance.now() - started;
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ status: 'ok', database: 'down' });
      expect(elapsed).toBeGreaterThanOrEqual(900);
      expect(elapsed).toBeLessThan(2500);
    } finally {
      holder.__siriSql = real;
      for (const socket of sockets) socket.destroy();
      await hanging.end({ timeout: 0 }).catch(() => {});
      await new Promise<void>((resolve) => silent.close(() => resolve()));
    }
  });

  it('answers down at once when the database refuses the connection or is not configured', async () => {
    const holder = globalThis as unknown as { __siriSql?: unknown };
    const real = holder.__siriSql;
    // Port 1 on this computer: the connection is refused immediately.
    const refused = postgres('postgres://postgres:postgres@127.0.0.1:1/nowhere', {
      max: 1,
      connect_timeout: 5,
      onnotice: () => {},
    });
    holder.__siriSql = refused;
    try {
      const response = await GET();
      expect(await response.json()).toEqual({ status: 'ok', database: 'down' });
    } finally {
      holder.__siriSql = real;
      await refused.end({ timeout: 0 });
    }

    const databaseUrl = process.env.DATABASE_URL;
    holder.__siriSql = undefined;
    delete process.env.DATABASE_URL;
    try {
      const response = await GET();
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ status: 'ok', database: 'down' });
    } finally {
      process.env.DATABASE_URL = databaseUrl;
      holder.__siriSql = real;
    }
  });
});
