import pg from "pg";
import { Kysely, PostgresDialect } from "kysely";

const { Pool } = pg;

// Creates a Kysely instance backed by a pg Pool. Importing this module opens no connections.
export function createDb(databaseUrl) {
    return new Kysely({
        dialect: new PostgresDialect({
            pool: new Pool({
                connectionString: databaseUrl,
                // Limits so one query or traffic spike cannot take the server down
                max: 10,
                statement_timeout: 5000,
            }),
        }),
    });
}
