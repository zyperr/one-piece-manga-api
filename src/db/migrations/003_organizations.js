import { sql } from "kysely";

// Crews and organizations, and who belongs to them (members are characters of the characters table).
export async function up(db) {
    await db.schema
        .createTable("organizations")
        .addColumn("id", "text", (col) => col.primaryKey())
        .addColumn("name", "text", (col) => col.notNull())
        // Fixed SQL, no external input: the two kinds the API knows
        .addColumn("kind", "text", (col) => col.notNull().check(sql`kind IN ('crew', 'organization')`))
        .addColumn("japanese_name", "text")
        .addColumn("romanized_name", "text")
        .addColumn("english_name", "text")
        .addColumn("debut_chapter", "integer", (col) => col.notNull())
        .addColumn("debut_episode", "integer")
        .addColumn("status", "text")
        .addColumn("occupation", "text")
        .addColumn("residency", "text")
        .addColumn("total_bounty", "bigint")
        .addColumn("total_bounty_at_least", "boolean", (col) => col.notNull())
        .addColumn("ships", "jsonb", (col) => col.notNull().defaultTo(sql`'[]'::jsonb`))
        .addColumn("leaders", "jsonb", (col) => col.notNull().defaultTo(sql`'[]'::jsonb`))
        .addColumn("affiliations", "jsonb", (col) => col.notNull().defaultTo(sql`'[]'::jsonb`))
        .execute();

    await db.schema
        .createTable("organization_members")
        .addColumn("organization_id", "text", (col) => col.notNull().references("organizations.id").onDelete("cascade"))
        .addColumn("character_id", "text", (col) => col.notNull().references("characters.id").onDelete("cascade"))
        .addColumn("is_current", "boolean", (col) => col.notNull())
        .addColumn("note", "text")
        .addPrimaryKeyConstraint("organization_members_pk", ["organization_id", "character_id"])
        .execute();

    await db.schema.createIndex("organization_members_character_id_idx").on("organization_members").column("character_id").execute();

    // Static SQL (no external input): data permissions only for the app user on the new tables (same as 001).
    await sql`
        DO $$
        BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'onepiece_app') THEN
                RAISE NOTICE 'onepiece_app role not found: grants skipped';
                RETURN;
            END IF;
            GRANT SELECT, INSERT, UPDATE, DELETE ON organizations, organization_members TO onepiece_app;
        END
        $$
    `.execute(db);
}

export async function down(db) {
    // Dropping the tables drops their grants and indexes
    await db.schema.dropTable("organization_members").ifExists().execute();
    await db.schema.dropTable("organizations").ifExists().execute();
}
