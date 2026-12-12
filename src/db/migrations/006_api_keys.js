import { sql } from "kysely";

// API keys of the users. Only the HMAC of the key is stored (never the key); `prefix` is shown to identify it.
export async function up(db) {
    await db.schema
        .createTable("api_keys")
        .addColumn("id", "uuid", (col) => col.primaryKey())
        .addColumn("user_id", "uuid", (col) => col.notNull().references("users.id").onDelete("cascade"))
        // Fixed SQL, no external input: the name is 1 to 50 characters
        .addColumn("name", "text", (col) => col.notNull().check(sql`char_length(name) BETWEEN 1 AND 50`))
        .addColumn("prefix", "text", (col) => col.notNull())
        .addColumn("key_hash", "text", (col) => col.notNull().unique())
        .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
        .addColumn("last_used_at", "timestamptz")
        .addColumn("revoked_at", "timestamptz")
        .execute();

    await db.schema.createIndex("api_keys_user_id_idx").on("api_keys").column("user_id").execute();

    // Static SQL (no external input): data permissions only for the app user on the new table (same as 003 and 005).
    await sql`
        DO $$
        BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'onepiece_app') THEN
                RAISE NOTICE 'onepiece_app role not found: grants skipped';
                RETURN;
            END IF;
            GRANT SELECT, INSERT, UPDATE, DELETE ON api_keys TO onepiece_app;
        END
        $$
    `.execute(db);
}

export async function down(db) {
    // Dropping the table drops its grants and index
    await db.schema.dropTable("api_keys").ifExists().execute();
}
