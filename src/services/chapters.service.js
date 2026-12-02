import { v4 as uuidv4 } from "uuid";
import { pagination } from "../utils/pagination.js";
import { httpError } from "../utils/httpError.js";
import { withDeliveryCover } from "../utils/coverUrl.js";
import { withArc } from "../utils/arcs.js";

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

const noArcs = { findAll: async () => [] }; // services built without arcs (tests) just do not add them

// Business logic. It doesn't know about Express or about where the data/images are stored.
export function createChaptersService({ chaptersRepository, arcsRepository = noArcs, imageService, coverWidth = 600 }) {
    // the arc of the chapter (computed from the arc ranges) and the reduced cover
    const present = (chapter, arcs) => withDeliveryCover(withArc(chapter, arcs), coverWidth);

    async function listByVolume(volume) {
        const chapters = await chaptersRepository.findByVolume(parseVolume(volume));
        return toResult(chapters, { pages: 1, currentPage: 1 });
    }

    function paginate(chapters, page, perPage) {
        const paged = pagination(chapters, page, perPage);
        return { ...toResult(paged.elements, paged), totalItems: paged.totalItems };
    }

    async function listByArc(id, page, perPage) {
        const arc = await arcsRepository.findById(id);
        if (!arc) {
            throw httpError(404, `arc ${id} not found`);
        }
        return paginate(await chaptersRepository.findByRange(arc.ChapterStart, arc.ChapterEnd), page, perPage);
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

    function listResult({ page, perPage, volume, arc }) {
        if (volume) return listByVolume(volume);
        if (arc) return listByArc(arc, page, perPage);
        return chaptersRepository.findAll().then((chapters) => paginate(chapters, page, perPage));
    }

    return {
        async list({ page = 1, perPage = 10, volume, arc } = {}) {
            const result = await listResult({ page, perPage, volume, arc });
            if (result.dataPerPage === 0) {
                throw httpError(404, "No items found");
            }
            const arcs = await arcsRepository.findAll();
            return { ...result, chapters: result.chapters.map((chapter) => present(chapter, arcs)) };
        },

        async getById(id) {
            const chapter = await chaptersRepository.findById(id);
            if (!chapter) {
                throw httpError(404, `chapter ${id} not found`);
            }
            return present(chapter, await arcsRepository.findAll());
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
            return present(await chaptersRepository.create(chapter), await arcsRepository.findAll());
        },
    };
}
