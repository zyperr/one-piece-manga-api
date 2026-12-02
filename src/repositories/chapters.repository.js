import { httpError } from "../utils/httpError.js";

// Data access for the chapters (data/data.json -> Chapters)
export function createChaptersRepository(store) {
    const load = async () => (await store.read()).Chapters;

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

        // chapters from `start` to `end` (both included); `end` null = no upper limit (arc still running)
        async findByRange(start, end) {
            return (await load()).filter((item) => item.Chapter >= start && (end === null || item.Chapter <= end));
        },

        async create(chapter) {
            await store.update((document) => {
                if (document.Chapters.some((item) => item.Chapter === chapter.Chapter)) {
                    throw httpError(409, `Chapter ${chapter.Chapter} already exists`);
                }
                // keep every other key of the file (Volumes, Arcs...)
                return { ...document, Chapters: [...document.Chapters, chapter] };
            });
            return chapter;
        },
    };
}
