import { pagination } from "../utils/pagination.js";
import { httpError } from "../utils/httpError.js";
import { withDeliveryCover } from "../utils/coverUrl.js";

// Business logic of the volumes. The cover is not stored in the volume: it is the one its chapters have.
export function createVolumesService({ chaptersRepository, volumesRepository, coverWidth = 600 }) {
    async function withCovers(volumes) {
        const covers = new Map();
        for (const chapter of await chaptersRepository.findAll()) {
            if (chapter.Cover && !covers.has(chapter.Volume)) covers.set(chapter.Volume, chapter.Cover);
        }
        return volumes.map((volume) => withDeliveryCover({ ...volume, Cover: covers.get(volume.Volume) ?? null }, coverWidth));
    }

    return {
        async list({ page = 1, perPage = 10 } = {}) {
            const paged = pagination(await volumesRepository.findAll(), page, perPage);
            if (paged.elements.length === 0) {
                throw httpError(404, "No items found");
            }
            return {
                volumes: await withCovers(paged.elements),
                totalItems: paged.totalItems,
                pages: paged.pages,
                dataPerPage: paged.elements.length,
                currentPage: paged.currentPage,
            };
        },

        async getByNumber(number) {
            const volume = await volumesRepository.findByNumber(number);
            if (!volume) {
                throw httpError(404, `volume ${number} not found`);
            }
            const [withCover] = await withCovers([volume]);
            return withCover;
        },
    };
}
