import { readFile } from "fs/promises";
import { writeJsonAtomic } from "../utils/fs.js";
import { httpError } from "../utils/httpError.js";

// Data access layer for chapters and volumes. Today it is a JSON file; replacing it with a database only touches this file.
export function createChaptersRepository(dataFile) {
    let cache = null; // the whole file: { Chapters, Volumes, ... }
    let queue = Promise.resolve(); // serializes the writes

    async function loadDocument() {
        if (!cache) {
            cache = JSON.parse(await readFile(dataFile, "utf-8"));
        }
        return cache;
    }

    async function load() {
        return (await loadDocument()).Chapters;
    }

    return {
        findAll: () => load(),

        // volumes, sorted by number (data/data.json -> Volumes, written by `pnpm scrap`)
        async findAllVolumes() {
            const { Volumes = [] } = await loadDocument();
            return [...Volumes].sort((a, b) => a.Volume - b.Volume);
        },

        async findVolumeByNumber(number) {
            const { Volumes = [] } = await loadDocument();
            return Volumes.find((item) => item.Volume === number);
        },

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
                const document = await loadDocument();
                if (document.Chapters.some((item) => item.Chapter === chapter.Chapter)) {
                    throw httpError(409, `Chapter ${chapter.Chapter} already exists`);
                }
                // keep every other key of the file (e.g. Volumes)
                const next = { ...document, Chapters: [...document.Chapters, chapter] };
                await writeJsonAtomic(dataFile, next);
                cache = next;
                return chapter;
            });
            queue = run.catch(() => {});
            return run;
        },
    };
}
