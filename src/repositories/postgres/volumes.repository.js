import { rowToVolume } from "../../db/rows.js";

// PostgreSQL implementation of the volumes repository.
export function createVolumesRepository(db) {
    return {
        async findAll() {
            const rows = await db.selectFrom("volumes").selectAll().orderBy("volume", "asc").execute();
            return rows.map(rowToVolume);
        },

        async findByNumber(number) {
            const row = await db.selectFrom("volumes").selectAll().where("volume", "=", number).executeTakeFirst();
            return row ? rowToVolume(row) : undefined;
        },
    };
}
