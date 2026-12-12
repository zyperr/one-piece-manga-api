import { sql } from "kysely";

// Image of the group (Cloudinary URL) and its other images: [{ Caption, Image }].
// organizations already belongs to the app user's grants (003), which cover new columns.
export async function up(db) {
    await db.schema
        .alterTable("organizations")
        .addColumn("image", "text")
        .addColumn("other_images", "jsonb", (col) => col.notNull().defaultTo(sql`'[]'::jsonb`))
        .execute();
}

export async function down(db) {
    await db.schema.alterTable("organizations").dropColumn("image").execute();
    await db.schema.alterTable("organizations").dropColumn("other_images").execute();
}
