import { httpError } from "../../utils/httpError.js";
import { chapterToRow, rowToChapter } from "../../db/rows.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// PostgreSQL implementation of the chapters repository.
export function createChaptersRepository(db) {
    return {
        async findAll() {
            const rows = await db.selectFrom("chapters").selectAll().orderBy("chapter", "asc").execute();
            return rows.map(rowToChapter);
        },

        async findById(id) {
            if (!UUID_RE.test(id)) return undefined;
            const row = await db.selectFrom("chapters").selectAll().where("id", "=", id).executeTakeFirst();
            return row ? rowToChapter(row) : undefined;
        },

        async findByVolume(volume) {
            const rows = await db
                .selectFrom("chapters")
                .selectAll()
                .where("volume", "=", volume)
                .orderBy("chapter", "asc")
                .execute();
            return rows.map(rowToChapter);
        },

        async findByChapterNumber(chapter) {
            const row = await db.selectFrom("chapters").selectAll().where("chapter", "=", chapter).executeTakeFirst();
            return row ? rowToChapter(row) : undefined;
        },

        async findByRange(start, end) {
            let query = db.selectFrom("chapters").selectAll().where("chapter", ">=", start);
            if (end !== null) query = query.where("chapter", "<=", end);
            const rows = await query.orderBy("chapter", "asc").execute();
            return rows.map(rowToChapter);
        },

        async create(chapter) {
            try {
                await db.insertInto("chapters").values(chapterToRow(chapter)).execute();
                return chapter;
            } catch (err) {
                if (err?.code === "23505") {
                    throw httpError(409, `Chapter ${chapter.Chapter} already exists`);
                }
                throw err;
            }
        },
    };
}
