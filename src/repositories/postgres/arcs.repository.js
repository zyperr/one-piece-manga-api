import { rowToArc } from "../../db/rows.js";

// PostgreSQL implementation of the arcs repository.
export function createArcsRepository(db) {
    return {
        async findAll() {
            const rows = await db.selectFrom("arcs").selectAll().orderBy("chapter_start", "asc").execute();
            return rows.map(rowToArc);
        },

        async findById(id) {
            const row = await db.selectFrom("arcs").selectAll().where("id", "=", id).executeTakeFirst();
            return row ? rowToArc(row) : undefined;
        },
    };
}
