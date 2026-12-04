import { rowToCharacter } from "../../db/rows.js";

const FRUIT_COLUMNS = [
    "dfu.character_id",
    "dfu.is_current",
    "df.id",
    "df.name",
    "df.english_name",
    "df.meaning",
    "df.type",
    "df.sub_type",
];

function toCharacterFruit(row) {
    return {
        id: row.id,
        Name: row.name,
        EnglishName: row.english_name ?? null,
        Meaning: row.meaning ?? null,
        Type: row.type ?? null,
        SubType: row.sub_type ?? null,
        Current: Boolean(row.is_current),
    };
}

// PostgreSQL implementation of the characters repository (DevilFruits assembled from devil_fruit_users).
export function createCharactersRepository(db) {
    return {
        async findAll() {
            const [charRows, fruitRows] = await Promise.all([
                db.selectFrom("characters").selectAll().execute(),
                db
                    .selectFrom("devil_fruit_users as dfu")
                    .innerJoin("devil_fruits as df", "df.id", "dfu.devil_fruit_id")
                    .select(FRUIT_COLUMNS)
                    .where("dfu.character_id", "is not", null)
                    .orderBy("dfu.is_current", "desc")
                    .orderBy("df.name", "asc")
                    .execute(),
            ]);

            const byCharacter = new Map();
            for (const row of fruitRows) {
                if (!byCharacter.has(row.character_id)) byCharacter.set(row.character_id, []);
                byCharacter.get(row.character_id).push(toCharacterFruit(row));
            }

            return charRows
                .map(rowToCharacter)
                .sort((a, b) => a.Name.localeCompare(b.Name))
                .map((c) => ({ ...c, DevilFruits: byCharacter.get(c.id) ?? [] }));
        },

        async findById(id) {
            const row = await db.selectFrom("characters").selectAll().where("id", "=", id).executeTakeFirst();
            if (!row) return undefined;

            const fruitRows = await db
                .selectFrom("devil_fruit_users as dfu")
                .innerJoin("devil_fruits as df", "df.id", "dfu.devil_fruit_id")
                .select(FRUIT_COLUMNS)
                .where("dfu.character_id", "=", id)
                .orderBy("dfu.is_current", "desc")
                .orderBy("df.name", "asc")
                .execute();

            return {
                ...rowToCharacter(row),
                DevilFruits: fruitRows.map(toCharacterFruit),
            };
        },
    };
}
