import { sql } from "kysely";

// Health check of PostgreSQL: a round trip to the database.
export function createPgHealthCheck(db) {
    return async () => {
        // Manual SQL on purpose: Kysely has no builder for a bare `select 1`. Fixed text, no external data.
        await sql`select 1`.execute(db);
    };
}
