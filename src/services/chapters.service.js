import { v4 as uuidv4 } from "uuid";
import { pagination } from "../utils/pagination.js";
import { httpError } from "../utils/httpError.js";
import { withDeliveryCover } from "../utils/coverUrl.js";

// "Volume_12" / "volume_12" -> 12
const parseVolume = (volume) => parseInt(String(volume).split("_")[1], 10);

function toResult(chapters, { pages, currentPage }) {
    return {
        chapters,
        totalItems: chapters.length,
        pages,
        dataPerPage: chapters.length,
        currentPage,
    };
}

// Business logic. It doesn't know about Express or about where the data/images are stored.
export function createChaptersService({ chaptersRepository, imageService, coverWidth = 600 }) {
    const present = (chapter) => withDeliveryCover(chapter, coverWidth);

    async function listByVolume(volume) {
        const chapters = await chaptersRepository.findByVolume(parseVolume(volume));
        return toResult(chapters, { pages: 1, currentPage: 1 });
    }

    async function listPage(page, perPage) {
        const paged = pagination(await chaptersRepository.findAll(), page, perPage);
        return { ...toResult(paged.elements, paged), totalItems: paged.totalItems };
    }

    // The uploaded image, or else the cover that the volume already has (undefined if none)
    async function resolveCover(chapter, coverFile) {
        if (coverFile) {
            const { url } = await imageService.uploadVolumeCover(coverFile.buffer, chapter.Volume);
            return url;
        }
        const sameVolume = (await chaptersRepository.findByVolume(chapter.Volume)).find((item) => item.Cover);
        return sameVolume?.Cover;
    }

    return {
        async list({ page = 1, perPage = 10, volume } = {}) {
            const result = volume
                ? await listByVolume(volume)
                : await listPage(page, perPage);
            if (result.dataPerPage === 0) {
                throw httpError(404, "No items found");
            }
            return { ...result, chapters: result.chapters.map(present) };
        },

        async getById(id) {
            const chapter = await chaptersRepository.findById(id);
            if (!chapter) {
                throw httpError(404, `chapter ${id} not found`);
            }
            return present(chapter);
        },

        // `data` was already validated and converted by the Joi schema (see schemas/chapters.schema.js)
        async create(data, coverFile) {
            const chapter = { ...data };
            // Fail early, before spending an upload (the repository checks it again atomically)
            if (await chaptersRepository.findByChapterNumber(chapter.Chapter)) {
                throw httpError(409, `Chapter ${chapter.Chapter} already exists`);
            }

            chapter.id = uuidv4();
            const cover = await resolveCover(chapter, coverFile);
            if (cover) chapter.Cover = cover;
            return present(await chaptersRepository.create(chapter));
        },
    };
}
