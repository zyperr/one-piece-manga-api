import { rowToFruit } from "../../db/rows.js";

const USER_COLUMNS = ["devil_fruit_id", "name", "character_id", "is_current", "note"];

function group(userRows) {
    const byFruit = new Map();
    for (const row of userRows) {
        if (!byFruit.has(row.devil_fruit_id)) byFruit.set(row.devil_fruit_id, []);
        byFruit.get(row.devil_fruit_id).push(row);
    }
    return byFruit;
}

// PostgreSQL implementation of the Devil Fruits repository (Users come from devil_fruit_users, in `position` order).
export function createDevilFruitsRepository(db) {
    return {
        async findAll() {
            const [fruitRows, userRows] = await Promise.all([
                db.selectFrom("devil_fruits").selectAll().execute(),
                db.selectFrom("devil_fruit_users").select(USER_COLUMNS).orderBy("position", "asc").execute(),
            ]);
            const byFruit = group(userRows);
            return fruitRows
                .map((row) => rowToFruit(row, byFruit.get(row.id) ?? []))
                .sort((a, b) => a.Name.localeCompare(b.Name));
        },

        async findById(id) {
            const row = await db.selectFrom("devil_fruits").selectAll().where("id", "=", id).executeTakeFirst();
            if (!row) return undefined;
            const userRows = await db
                .selectFrom("devil_fruit_users")
                .select(USER_COLUMNS)
                .where("devil_fruit_id", "=", id)
                .orderBy("position", "asc")
                .execute();
            return rowToFruit(row, userRows);
        },
    };
}
