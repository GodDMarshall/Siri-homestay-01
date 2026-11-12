import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const serverOnlyStub = fileURLToPath(
  new URL('./tests/support/server-only-stub.ts', import.meta.url),
);
const src = fileURLToPath(new URL('./src', import.meta.url));
const testDbPort = Number(process.env.TEST_DB_PORT ?? 54342);

// Inline projects extend this file (Vitest 5), inheriting plugins and aliases.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': src,
      'server-only': serverOnlyStub,
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['tests/unit/**/*.test.{ts,tsx}'],
          environment: 'node',
          setupFiles: ['tests/support/unit-setup.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'db',
          include: ['tests/db/**/*.test.ts'],
          environment: 'node',
          globalSetup: ['tests/db/global-setup.ts'],
          testTimeout: 30_000,
          hookTimeout: 120_000,
          fileParallelism: false,
          env: {
            NODE_ENV: 'test',
            DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${testDbPort}/siri_homestay_test`,
            SESSION_SECRET: 'test-session-secret-for-automated-tests-only-0123456789',
            NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
          },
        },
      },
    ],
  },
});
