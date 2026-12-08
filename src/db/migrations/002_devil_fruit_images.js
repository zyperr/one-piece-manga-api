import { sql } from "kysely";

// Image of the fruit (Cloudinary URL) and the images of the user's transformation forms: [{ Name, Image }].
// devil_fruits already belongs to the app user's grants (001), which cover new columns.
export async function up(db) {
    await db.schema
        .alterTable("devil_fruits")
        .addColumn("image", "text")
        .addColumn("forms", "jsonb", (col) => col.notNull().defaultTo(sql`'[]'::jsonb`))
        .execute();
}

export async function down(db) {
    await db.schema.alterTable("devil_fruits").dropColumn("image").execute();
    await db.schema.alterTable("devil_fruits").dropColumn("forms").execute();
}
