// Throw-away PostgreSQL for `vitest --project db`. Never the development database.
export const TEST_DB_PORT = Number(process.env.TEST_DB_PORT ?? 54342);
export const TEST_DB_NAME = 'siri_homestay_test';
export const TEST_DB_DIR = process.env.TEST_DB_DIR ?? '.local/test-pgdata';
export const TEST_DATABASE_URL = `postgres://postgres:postgres@127.0.0.1:${TEST_DB_PORT}/${TEST_DB_NAME}`;
