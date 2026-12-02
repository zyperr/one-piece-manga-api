import { validate } from "jsonschema";
import { v4 as uuidv4 } from "uuid";
import chaptersSchema from "../schemas/chapters.schema.js";
import { pagination } from "../utils/pagination.js";
import { httpError } from "../utils/httpError.js";
import { normalizeChapterBody } from "../validators/chapters.validators.js";

// "Volume_12" / "volume_12" -> 12
const parseVolume = (volume) => parseInt(String(volume).split("_")[1], 10);

// Business logic. It doesn't know about Express or about where the data/images are stored.
export function createChaptersService({ chaptersRepository, imageService }) {
    return {
        async list({ page = 1, perPage = 10, volume } = {}) {
            let result;
            if (volume) {
                const chapters = await chaptersRepository.findByVolume(parseVolume(volume));
                result = {
                    chapters,
                    totalItems: chapters.length,
                    pages: 1,
                    dataPerPage: chapters.length,
                    currentPage: 1,
                };
            } else {
                const paged = pagination(await chaptersRepository.findAll(), page, perPage);
                result = {
                    chapters: paged.elements,
                    totalItems: paged.totalItems,
                    pages: paged.pages,
                    dataPerPage: paged.elements.length,
                    currentPage: paged.currentPage,
                };
            }
            if (result.dataPerPage === 0) {
                throw httpError(404, "No items found");
            }
            return result;
        },

        async getById(id) {
            const chapter = await chaptersRepository.findById(id);
            if (!chapter) {
                throw httpError(404, `chapter ${id} not found`);
            }
            return chapter;
        },

        async create(rawBody, coverFile) {
            const chapter = normalizeChapterBody(rawBody);
            const result = validate(chapter, chaptersSchema);
            if (!result.valid) {
                const err = httpError(400, result.errors[0].stack);
                err.details = result.errors.map((e) => e.stack);
                throw err;
            }
            // Fail early, before spending an upload (the repository checks it again atomically)
            if (await chaptersRepository.findByChapterNumber(chapter.Chapter)) {
                throw httpError(409, `Chapter ${chapter.Chapter} already exists`);
            }

            chapter.id = uuidv4();
            if (coverFile) {
                const { url } = await imageService.uploadVolumeCover(coverFile.buffer, chapter.Volume);
                chapter.Cover = url;
            } else {
                // no image uploaded: reuse the cover of the volume if it already exists
                const sameVolume = (await chaptersRepository.findByVolume(chapter.Volume)).find((item) => item.Cover);
                if (sameVolume) chapter.Cover = sameVolume.Cover;
            }
            return chaptersRepository.create(chapter);
        },
    };
}
