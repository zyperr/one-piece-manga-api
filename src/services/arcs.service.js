import { pagination } from "../utils/pagination.js";
import { httpError } from "../utils/httpError.js";
import { presentArc } from "../utils/arcs.js";

// Business logic of the story arcs
export function createArcsService({ arcsRepository }) {
    return {
        async list({ page = 1, perPage = 10, saga } = {}) {
            const all = await arcsRepository.findAll();
            const arcs = saga ? all.filter((arc) => arc.Saga?.toLowerCase() === saga.toLowerCase()) : all;
            if (arcs.length === 0) {
                throw httpError(404, "No items found");
            }
            const paged = pagination(arcs, page, perPage);
            return {
                arcs: paged.elements.map(presentArc),
                totalItems: paged.totalItems,
                pages: paged.pages,
                dataPerPage: paged.elements.length,
                currentPage: paged.currentPage,
            };
        },

        async getById(id) {
            const arc = await arcsRepository.findById(id);
            if (!arc) {
                throw httpError(404, `arc ${id} not found`);
            }
            return presentArc(arc);
        },
    };
}
