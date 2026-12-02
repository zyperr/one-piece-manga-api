import { readFile } from "fs/promises";
import { writeJsonAtomic } from "../utils/fs.js";
import { httpError } from "../utils/httpError.js";

// Data access layer. Today it is a JSON file; replacing it with a database only touches this file.
export function createChaptersRepository(dataFile) {
    let cache = null;
    let queue = Promise.resolve(); // serializes the writes

    async function load() {
        if (!cache) {
            cache = JSON.parse(await readFile(dataFile, "utf-8")).Chapters;
        }
        return cache;
    }

    return {
        findAll: () => load(),

        async findById(id) {
            return (await load()).find((item) => item.id === id);
        },

        async findByVolume(volume) {
            return (await load()).filter((item) => item.Volume === volume);
        },

        async findByChapterNumber(chapter) {
            return (await load()).find((item) => item.Chapter === chapter);
        },

        // The duplicate check and the write happen inside the queue, so two concurrent requests can't clash
        create(chapter) {
            const run = queue.then(async () => {
                const chapters = await load();
                if (chapters.some((item) => item.Chapter === chapter.Chapter)) {
                    throw httpError(409, `Chapter ${chapter.Chapter} already exists`);
                }
                const next = [...chapters, chapter];
                await writeJsonAtomic(dataFile, { Chapters: next });
                cache = next;
                return chapter;
            });
            queue = run.catch(() => {});
            return run;
        },
    };
}
