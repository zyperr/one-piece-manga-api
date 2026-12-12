import { sql } from "kysely";

// Users that log in with GitHub (only the minimum is stored: no email, no tokens) and their login sessions.
export async function up(db) {
    await db.schema
        .createTable("users")
        .addColumn("id", "uuid", (col) => col.primaryKey())
        .addColumn("github_id", "bigint", (col) => col.notNull().unique())
        .addColumn("login", "text", (col) => col.notNull())
        .addColumn("avatar_url", "text")
        // Fixed SQL, no external input: the two roles the API knows
        .addColumn("role", "text", (col) => col.notNull().defaultTo("user").check(sql`role IN ('user', 'admin')`))
        .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
        .addColumn("last_login_at", "timestamptz")
        .execute();

    await db.schema
        .createTable("sessions")
        // SHA-256 of the session identifier: the identifier itself only lives in the user's cookie
        .addColumn("id_hash", "text", (col) => col.primaryKey())
        .addColumn("user_id", "uuid", (col) => col.notNull().references("users.id").onDelete("cascade"))
        .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
        .addColumn("expires_at", "timestamptz", (col) => col.notNull())
        .execute();

    await db.schema.createIndex("sessions_user_id_idx").on("sessions").column("user_id").execute();
    await db.schema.createIndex("sessions_expires_at_idx").on("sessions").column("expires_at").execute();

    // Static SQL (no external input): data permissions only for the app user on the new tables (same as 003).
    await sql`
        DO $$
        BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'onepiece_app') THEN
                RAISE NOTICE 'onepiece_app role not found: grants skipped';
                RETURN;
            END IF;
            GRANT SELECT, INSERT, UPDATE, DELETE ON users, sessions TO onepiece_app;
        END
        $$
    `.execute(db);
}

export async function down(db) {
    // Dropping the tables drops their grants and indexes
    await db.schema.dropTable("sessions").ifExists().execute();
    await db.schema.dropTable("users").ifExists().execute();
}
