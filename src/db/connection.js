import pg from "pg";
import { Kysely, PostgresDialect } from "kysely";

const { Pool } = pg;

// A serverless database (Neon Free) suspends its compute when idle: the first connection after that can take
// several seconds while it wakes up, so the connect timeout is generous. Idle connections are closed after 30 s.
export const CONNECTION_TIMEOUT_MS = 10_000;
export const IDLE_TIMEOUT_MS = 30_000;

// Pool settings (pure: easy to test). TLS comes from the URL (`sslmode=verify-full`): pg then verifies the certificate.
export function buildPoolConfig(databaseUrl) {
    return {
        connectionString: databaseUrl,
        // Limits so one query or traffic spike cannot take the server down
        max: 10,
        statement_timeout: 5000,
        connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
        idleTimeoutMillis: IDLE_TIMEOUT_MS,
    };
}

// The pg Pool, with the listener that keeps an idle failure from crashing the process. Opens no connections.
export function createPool(databaseUrl, { logger = console } = {}) {
    const pool = new Pool(buildPoolConfig(databaseUrl));
    // An idle connection that the server closes (a suspended Neon compute, a restart) emits "error" on the pool;
    // without a listener Node would crash the process. The pool discards that connection and opens another one.
    // Fixed message: the error text could carry connection details.
    pool.on("error", () => logger.warn("An idle PostgreSQL connection failed: it was discarded"));
    return pool;
}

// Creates a Kysely instance backed by a pg Pool. Importing this module opens no connections.
export function createDb(databaseUrl, options) {
    return new Kysely({ dialect: new PostgresDialect({ pool: createPool(databaseUrl, options) }) });
}
