import { sql } from "kysely";

export async function up(db) {
    await db.schema
        .createTable("chapters")
        .addColumn("id", "uuid", (col) => col.primaryKey())
        .addColumn("chapter", "integer", (col) => col.unique().notNull())
        .addColumn("volume", "integer", (col) => col.notNull())
        .addColumn("text", "text", (col) => col.notNull())
        .addColumn("text_japanese", "text")
        .addColumn("text_romaji", "text")
        .addColumn("cover_characters", sql`text[]`, (col) => col.notNull())
        .addColumn("total_pages_per_volume", "integer", (col) => col.notNull())
        .addColumn("volume_title", "text", (col) => col.notNull())
        .addColumn("cover", "text")
        .addColumn("short_summary", "text")
        .addColumn("cover_page_info", "text")
        .addColumn("cover_chapter", "text")
        .execute();

    await db.schema
        .createTable("volumes")
        .addColumn("volume", "integer", (col) => col.primaryKey())
        .addColumn("japan", "jsonb")
        .addColumn("us", "jsonb")
        .addColumn("cover_characters", sql`text[]`, (col) => col.notNull())
        .addColumn("chapters", sql`integer[]`, (col) => col.notNull())
        .execute();

    await db.schema
        .createTable("arcs")
        .addColumn("id", "text", (col) => col.primaryKey())
        .addColumn("arc", "text", (col) => col.notNull())
        .addColumn("saga", "text")
        .addColumn("chapter_start", "integer", (col) => col.notNull())
        .addColumn("chapter_end", "integer")
        .addColumn("volume_start", "integer")
        .addColumn("volume_end", "integer")
        .addColumn("episode_start", "integer")
        .addColumn("episode_end", "integer")
        .addColumn("episode_notes", "text")
        .addColumn("summary", "text")
        .addColumn("key_plot_points", "text")
        .execute();

    await db.schema
        .createTable("characters")
        .addColumn("id", "text", (col) => col.primaryKey())
        .addColumn("name", "text", (col) => col.notNull())
        .addColumn("japanese_name", "text")
        .addColumn("romanized_name", "text")
        .addColumn("epithet", "text")
        .addColumn("alias", sql`text[]`, (col) => col.notNull())
        .addColumn("bounty", "bigint")
        .addColumn("has_bounty", "boolean", (col) => col.notNull())
        .addColumn("bounty_at_least", "boolean", (col) => col.notNull())
        .addColumn("bounty_stars", "smallint")
        .addColumn("status", "text", (col) => col.notNull())
        .addColumn("age", "integer")
        .addColumn("birthday", "text")
        .addColumn("height_cm", "numeric")
        .addColumn("origin", "text")
        .addColumn("affiliations", sql`text[]`, (col) => col.notNull())
        .addColumn("occupations", sql`text[]`, (col) => col.notNull())
        .addColumn("debut_chapter", "integer", (col) => col.notNull())
        .addColumn("debut_episode", "integer")
        .execute();

    await db.schema
        .createTable("devil_fruits")
        .addColumn("id", "text", (col) => col.primaryKey())
        .addColumn("name", "text", (col) => col.notNull())
        .addColumn("japanese_name", "text")
        .addColumn("english_name", "text")
        .addColumn("meaning", "text")
        .addColumn("type", "text")
        .addColumn("sub_type", "text")
        .addColumn("debut_chapter", "integer", (col) => col.notNull())
        .addColumn("debut_episode", "integer")
        .addColumn("fruit_debut_chapter", "integer")
        .execute();

    await db.schema
        .createTable("devil_fruit_users")
        .addColumn("id", "serial", (col) => col.primaryKey())
        .addColumn("devil_fruit_id", "text", (col) => col.notNull().references("devil_fruits.id").onDelete("cascade"))
        .addColumn("name", "text", (col) => col.notNull())
        .addColumn("character_id", "text", (col) => col.references("characters.id").onDelete("set null"))
        .addColumn("is_current", "boolean", (col) => col.notNull())
        .addColumn("note", "text")
        .addColumn("position", "smallint", (col) => col.notNull())
        .addUniqueConstraint("devil_fruit_users_fruit_name_unique", ["devil_fruit_id", "name"])
        .execute();

    await db.schema.createIndex("chapters_volume_idx").on("chapters").column("volume").execute();
    await db.schema.createIndex("characters_bounty_idx").on("characters").column("bounty").execute();
    await db.schema.createIndex("devil_fruit_users_character_id_idx").on("devil_fruit_users").column("character_id").execute();

    // Static SQL (no external input): the app user only gets data permissions on its own tables, never DDL
    // and never the Kysely migration tables. Future migrations grant permissions on their own tables.
    // The role is created by docker/postgres/init.sql (or by the DBA in production).
    await sql`
        DO $$
        BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'onepiece_app') THEN
                RAISE NOTICE 'onepiece_app role not found: grants skipped';
                RETURN;
            END IF;
            GRANT SELECT, INSERT, UPDATE, DELETE ON chapters, volumes, arcs, characters, devil_fruits, devil_fruit_users TO onepiece_app;
            GRANT USAGE, SELECT ON SEQUENCE devil_fruit_users_id_seq TO onepiece_app;
        END
        $$
    `.execute(db);
}

export async function down(db) {
    // Dropping the tables drops their grants, so there is nothing else to revoke
    await db.schema.dropTable("devil_fruit_users").ifExists().execute();
    await db.schema.dropTable("devil_fruits").ifExists().execute();
    await db.schema.dropTable("characters").ifExists().execute();
    await db.schema.dropTable("arcs").ifExists().execute();
    await db.schema.dropTable("volumes").ifExists().execute();
    await db.schema.dropTable("chapters").ifExists().execute();
}
